/**
 * Create a lightweight in-memory IP rate-limiting middleware.
 * @param {{ windowMs: number, max: number, message: string }} options
 */
function createRateLimiter({ windowMs, max, message }) {
    const hits = new Map();

    // Periodically prune expired entries to prevent unbounded memory growth
    const cleanupInterval = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
            if (entry.resetAt <= now) {
                hits.delete(key);
            }
        }
    }, Math.max(windowMs, 60000));
    if (typeof cleanupInterval.unref === 'function') {
        cleanupInterval.unref();
    }

    return function rateLimiter(req, res, next) {
        const ip = req.ip || req.socket?.remoteAddress || 'unknown';
        const now = Date.now();
        let entry = hits.get(ip);

        if (!entry || entry.resetAt <= now) {
            entry = { count: 1, resetAt: now + windowMs };
            hits.set(ip, entry);
            return next();
        }

        entry.count += 1;
        if (entry.count > max) {
            const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
            res.setHeader('Retry-After', String(retryAfterSec));
            return res.status(429).json({
                success: false,
                error: `${message} Please try again in ${retryAfterSec}s.`
            });
        }

        return next();
    };
}

module.exports = { createRateLimiter };
