const crypto = require('node:crypto');

const INSECURE_DEFAULT_SECRETS = new Set([
    'thakuri_topup_center_super_secret_key_2026',
    'thakuri_topup_center_super_secret_jwt_key_2026',
    'changeme',
    'secret'
]);

const JWT_ISSUER = 'thakuri-topup-api';

function resolveRuntimeEnv() {
    const vercelEnv = String(process.env.VERCEL_ENV || '').trim().toLowerCase();
    if (vercelEnv === 'production' || vercelEnv === 'preview' || vercelEnv === 'development') {
        return vercelEnv;
    }
    return String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production'
        ? 'production'
        : 'development';
}

function resolveJwtAudience(env = resolveRuntimeEnv()) {
    return `thakuri-topup-${env}`;
}

function resolveJwtSecret() {
    const raw = (process.env.JWT_SECRET || '').trim();
    const runtimeEnv = resolveRuntimeEnv();
    const isStrictEnv = runtimeEnv === 'production' || runtimeEnv === 'preview';

    if (!raw) {
        throw new Error(
            'FATAL SECURITY ERROR: JWT_SECRET environment variable is required. Set a strong secret in .env.'
        );
    }

    if (isStrictEnv) {
        if (raw.length < 32 || INSECURE_DEFAULT_SECRETS.has(raw)) {
            throw new Error(
                `FATAL SECURITY ERROR: JWT_SECRET must be set to a unique random string of at least 32 characters in ${runtimeEnv}.`
            );
        }
        return raw;
    }

    if (raw.length < 32 || INSECURE_DEFAULT_SECRETS.has(raw)) {
        console.warn('[Security Warning] Development JWT_SECRET is weak or default. Use a unique 32+ char secret before deploying.');
    }
    return raw;
}

const JWT_SECRET = resolveJwtSecret();

// Base64url helpers
function base64UrlEncode(str) {
    return Buffer.from(str)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function base64UrlDecode(str) {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
        base64 += '=';
    }
    return Buffer.from(base64, 'base64').toString('utf8');
}

// Generate JWT token
function generateToken(payload, expiresInSeconds = 7 * 24 * 3600) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const issuedAt = Math.floor(Date.now() / 1000);
    const exp = issuedAt + expiresInSeconds;
    const env = resolveRuntimeEnv();

    const fullPayload = {
        ...payload,
        env,
        iss: JWT_ISSUER,
        aud: resolveJwtAudience(env),
        iat: issuedAt,
        exp
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));

    const signature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

    return `${encodedHeader}.${encodedPayload}.${signature}`;
}

// Verify JWT token
function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, signature] = parts;

    const expectedSignature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

    // Constant-time comparison
    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSignature);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
    }

    try {
        const payload = JSON.parse(base64UrlDecode(encodedPayload));
        const now = Math.floor(Date.now() / 1000);
        if (payload.exp !== undefined) {
            if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp < now) {
                return null; // Expired or malformed exp
            }
        } else if (resolveRuntimeEnv() !== 'production') {
            return null; // Require exp in preview/development
        }

        const currentEnv = resolveRuntimeEnv();
        const expectedAud = resolveJwtAudience(currentEnv);
        const hasAnyIsolationClaim =
            payload.env !== undefined ||
            payload.iss !== undefined ||
            payload.aud !== undefined;

        if (hasAnyIsolationClaim) {
            // If any isolation claim is present, all three must strictly match current runtime
            if (payload.env !== currentEnv || payload.iss !== JWT_ISSUER || payload.aud !== expectedAud) {
                return null;
            }
        } else {
            // Strict fail-closed in preview/development (and opt-in strict mode in production via JWT_REQUIRE_CLAIMS=true).
            // Preserves compatibility for existing legacy production sessions issued before env/iss/aud claims existed.
            const requireClaimsInProd = String(process.env.JWT_REQUIRE_CLAIMS || 'false').trim().toLowerCase() === 'true';
            if (currentEnv !== 'production' || requireClaimsInProd) {
                return null;
            }
        }

        return payload;
    } catch (e) {
        return null;
    }
}

// Authentication Middleware
function authMiddleware(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
        return res.status(401).json({ success: false, error: 'Authentication required. Please login.' });
    }

    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
    const decoded = verifyToken(token);

    if (!decoded) {
        return res.status(401).json({ success: false, error: 'Invalid or expired session. Please login again.' });
    }

    req.user = decoded;
    next();
}

// Optional Auth Middleware (for guest or logged in user)
function optionalAuthMiddleware(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (authHeader) {
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
        const decoded = verifyToken(token);
        if (decoded) {
            req.user = decoded;
        }
    }
    next();
}

// Admin only Middleware
function adminMiddleware(req, res, next) {
    authMiddleware(req, res, () => {
        if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'owner')) {
            return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
        }
        next();
    });
}

function isAuthorizedOwner(req) {
    if (req.user && (req.user.role === 'owner' || req.user.is_owner === true)) {
        return true;
    }
    const ownerEmails = (process.env.OWNER_EMAILS || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
    if (req.user?.email && ownerEmails.includes(String(req.user.email).toLowerCase())) {
        return true;
    }
    const ownerHeader = req.headers && (req.headers['x-owner-token'] || req.headers['X-Owner-Token']);
    if (ownerHeader && typeof ownerHeader === 'string') {
        const decodedOwner = verifyToken(ownerHeader.trim());
        if (decodedOwner && decodedOwner.role === 'owner') {
            req.ownerUser = decodedOwner;
            return true;
        }
    }
    return false;
}

function ownerMiddleware(req, res, next) {
    authMiddleware(req, res, () => {
        if (!isAuthorizedOwner(req)) {
            return res.status(403).json({ success: false, error: 'Owner authorization required.' });
        }
        next();
    });
}

module.exports = {
    generateToken,
    verifyToken,
    authMiddleware,
    optionalAuthMiddleware,
    adminMiddleware,
    isAuthorizedOwner,
    ownerMiddleware
};
