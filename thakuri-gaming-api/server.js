const express = require('express');
const http = require('node:http');
const cors = require('cors');
const path = require('node:path');
const fs = require('node:fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });

// Initialize MongoDB connection
const { connectDB, SiteSettings, mongoose } = require('./database/db');
const { initWebSocket } = require('./services/ws_service');

const authRoutes = require('./routes/auth');
const gamesRoutes = require('./routes/games');
const ordersRoutes = require('./routes/orders');
const paymentRoutes = require('./routes/payment');
const adminRoutes = require('./routes/admin');
const mediaRoutes = require('./routes/media');
const webhookRoutes = require('./routes/webhooks');
const cronRoutes = require('./routes/cron');
const { mergeAndSanitizeSiteDesign } = require('./utils/siteDesign');

const app = express();
const PORT = process.env.PORT || 5000;

// Trust first reverse proxy (Nginx / Cloudflare / Render / Railway) for HTTPS & accurate rate-limit IPs
app.set('trust proxy', 1);

// Basic Security Headers
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
});

// Security & Parsing Middleware
const envOrigins = (process.env.FRONTEND_URL || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

const vercelOrigins = [
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
].filter(Boolean);

const allowedOrigins = [
    'https://thakuri-gaming-store.vercel.app',
    'https://thakuritopupcenter100.com',
    'https://www.thakuritopupcenter100.com',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:5173',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://127.0.0.1:5173',
    ...envOrigins,
    ...vercelOrigins,
];

const corsOptions = {
    origin: function (origin, callback) {
        // Allow requests with no origin (mobile apps, curl, etc.)
        if (!origin) {
            return callback(null, true);
        }
        const isLocalDevOrigin = process.env.NODE_ENV !== 'production' &&
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
        if (allowedOrigins.includes(origin) || isLocalDevOrigin) {
            return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Website-Editor-Token', 'X-Owner-Token'],
};

app.use(cors(corsOptions));
app.use(express.json({
    verify: (req, res, buf) => {
        if (buf && buf.length) {
            req.rawBody = buf.toString('utf8');
        }
    }
}));
app.use(express.urlencoded({ extended: true }));

// Ensure upload & asset directories exist (use /tmp/uploads on Vercel serverless)
const uploadsDir = process.env.VERCEL
    ? path.join('/tmp', 'uploads')
    : path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// Serve Static Assets & Uploads
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

// Ensure MongoDB connection on serverless invocations
app.use('/api', async (req, res, next) => {
    try {
        await connectDB();
    } catch (err) {
        console.warn('[DB Middleware] Connection warning:', err.message);
    }
    next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/games', gamesRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/cron', cronRoutes);

// Health Check Endpoint (verifies server & MongoDB connection without exposing credentials)
app.get('/api/health', (req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res.status(dbReady ? 200 : 503).json({
        success: dbReady,
        status: dbReady ? 'connected' : 'disconnected',
        database: dbReady ? mongoose.connection.name : null
    });
});

// Public Site Config / Contact details
app.get('/api/info', async (req, res) => {
    try {
        const settings = await SiteSettings.findOne({ id: 1 }).lean();
        res.setHeader('Cache-Control', 'no-store');
        res.json({
            success: true,
            site_name: settings ? settings.site_name : 'THAKURI TOPUP CENTER100',
            phone: settings ? settings.phone : '9717877741',
            whatsapp: settings ? settings.whatsapp : '9717877741',
            facebook: settings ? settings.facebook : 'THAKURITOPUPCENTER100',
            tiktok: settings ? settings.tiktok : 'THAKURITOPUPCENTER100',
            announcement: settings ? settings.announcement : 'Welcome to THAKURI TOPUP CENTER100!',
            orders_paused: Boolean(settings && Number(settings.orders_paused) === 1),
            paused_at: settings?.paused_at || null,
            website_design: mergeAndSanitizeSiteDesign(settings?.website_design),
            website_design_updated_at: settings?.website_design_updated_at || null
        });
    } catch (e) {
        res.json({
            success: true,
            site_name: 'THAKURI TOPUP CENTER100',
            whatsapp: '9717877741',
            orders_paused: false,
            website_design: mergeAndSanitizeSiteDesign(null)
        });
    }
});

// Admin Route (served by React SPA)
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Single Page Application Fallback
app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
        return res.sendFile(path.join(__dirname, 'public', 'index.html'));
    }
    next();
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Server error:', err);
    res.status(500).json({
        success: false,
        error: err.message || 'Something went wrong on the server!'
    });
});

if (!process.env.VERCEL) {
    const server = http.createServer(app);
    initWebSocket(server);

    // Connect to MongoDB and then start server
    connectDB()
        .then(() => {
            server.listen(PORT, () => {
                console.log(`=======================================================`);
                console.log(`🎮 THAKURI TOPUP CENTER100 (MongoDB Engine) ON PORT ${PORT}`);
                console.log(`🌐 Website: http://localhost:${PORT}`);
                console.log(`🛡️ Admin:   http://localhost:${PORT}/admin`);
                console.log(`=======================================================`);
            });
        })
        .catch((err) => {
            console.warn(`[Warning] MongoDB not connected: ${err.message}`);
            console.log(`Starting server in offline/setup mode on port ${PORT}...`);
            server.listen(PORT, () => {
                console.log(`Website: http://localhost:${PORT}`);
                console.log(`Please configure MONGODB_URI in .env file to enable full database operations.`);
            });
        });
}

module.exports = app;
