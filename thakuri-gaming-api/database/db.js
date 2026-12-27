const mongoose = require('mongoose');
const crypto = require('node:crypto');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const {
    Counter,
    getNextSequence,
    User,
    Game,
    Package,
    Order,
    PaymentAccount,
    SupplierSettings,
    SiteSettings,
    Media,
    WebhookEvent,
    DistributedLock,
    PasswordAccessRequest,
    PasswordAccessAudit
} = require('./models');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/thakuri_gaming';
let isConnected = false;

// Password hashing helpers
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return { hash, salt };
}

function verifyPassword(password, hash, salt) {
    const testHash = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(testHash, 'hex'), Buffer.from(hash, 'hex'));
}

async function connectDB(customUriOrOptions, maybeOptions = {}) {
    let customUri = null;
    let options = maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
    if (customUriOrOptions && typeof customUriOrOptions === 'object') {
        options = customUriOrOptions;
        customUri = options.uri || null;
    } else if (typeof customUriOrOptions === 'string') {
        customUri = customUriOrOptions;
    }

    if (isConnected && mongoose.connection.readyState === 1) {
        return;
    }

    let uri = customUri || process.env.MONGODB_URI || MONGODB_URI;
    const dbPassword = process.env.DB_PASSWORD || process.env.MONGODB_PASSWORD || process.env.MONGO_PASSWORD;
    if (uri.includes('<db_password>') && dbPassword) {
        uri = uri.replace('<db_password>', encodeURIComponent(dbPassword));
    }

    if (uri.includes('<db_password>')) {
        const err = new Error('MongoDB Atlas password placeholder <db_password> has not been replaced. Set DB_PASSWORD in your local environment or update MONGODB_URI in .env.');
        console.error(`⚠️ MongoDB Connection Error: ${err.message}`);
        throw err;
    }

    try {
        const connectOptions = process.env.VERCEL
            ? { serverSelectionTimeoutMS: 10000 }
            : { serverSelectionTimeoutMS: 20000, family: 4 };
        await mongoose.connect(uri, connectOptions);
        isConnected = true;
        console.log(`🍃 Connected to MongoDB: ${uri.replace(/\/\/([^:]+):([^@]+)@/, '//***:***@')}`);

        // Seed initial collections unless explicitly skipped (e.g., least-privilege background sync)
        if (!options.skipSeed) {
            await seedInitialData();
        }
    } catch (err) {
        console.error(`⚠️ MongoDB Connection Error: ${err.message}`);
        console.warn(`👉 To connect MongoDB, set MONGODB_URI in .env or start MongoDB on mongodb://127.0.0.1:27017/thakuri_gaming`);
        throw err;
    }
}

async function seedInitialData() {
    try {
        // Never auto-seed default Admin or Demo User accounts with hardcoded passwords in production
        if (['development', 'test'].includes(process.env.NODE_ENV)) {
            // 1. Seed Admin User (non-production only)
            const adminCheck = await User.findOne({ email: 'admin@thakuri.com' });
            if (!adminCheck) {
                const { hash, salt } = hashPassword('Admin@12345');
                const adminId = await getNextSequence('user_id');
                await User.create({
                    id: adminId,
                    name: 'Admin Thakuri',
                    email: 'admin@thakuri.com',
                    phone: '9717877741',
                    password_hash: hash,
                    salt: salt,
                    role: 'admin',
                    wallet_balance: 5000.0,
                    status: 'active'
                });
                console.log('-> MongoDB: Seeded default admin user (credentials not logged).');
            }

            // Demo Gamer User (non-production only)
            const userCheck = await User.findOne({ email: 'gamer@thakuri.com' });
            if (!userCheck) {
                const { hash, salt } = hashPassword('Gamer@123');
                const userId = await getNextSequence('user_id');
                await User.create({
                    id: userId,
                    name: 'Suman Thapa',
                    email: 'gamer@thakuri.com',
                    phone: '9812345678',
                    password_hash: hash,
                    salt: salt,
                    role: 'user',
                    wallet_balance: 1200.0,
                    status: 'active'
                });
                console.log('-> MongoDB: Seeded default demo gamer user (credentials not logged).');
            }
        }

        // 2. Seed Default Games & Packages
        const gamesCount = await Game.countDocuments();
        if (gamesCount === 0) {
            const defaultGames = [
                {
                    slug: 'free-fire',
                    name: 'Free Fire',
                    category: 'Battle Royale',
                    requires_server_id: 0,
                    player_id_label: 'Player UID',
                    player_id_placeholder: 'उदा: 1234567890 (In-game UID)',
                    id_guide_text: 'Tap your profile icon on the top-left of the main screen to find your Free Fire UID.',
                    currency_name: 'Diamonds',
                    image_url: '/assets/games/freefire.svg',
                    banner_url: '',
                    sort_order: 1,
                    packages: [
                        { name: '115 Diamonds', amount: 115, price: 115, original_price: 130, badge: 'STARTER', sku: 'FF-115' },
                        { name: '240 Diamonds', amount: 240, price: 220, original_price: 260, badge: 'POPULAR', sku: 'FF-240' },
                        { name: '355 Diamonds', amount: 355, price: 330, original_price: 390, badge: '', sku: 'FF-355' },
                        { name: '480 Diamonds', amount: 480, price: 450, original_price: 520, badge: '', sku: 'FF-480' },
                        { name: '610 Diamonds', amount: 610, price: 550, original_price: 640, badge: 'HOT DEAL', sku: 'FF-610' },
                        { name: '850 Diamonds', amount: 850, price: 760, original_price: 880, badge: '', sku: 'FF-850' },
                        { name: '1090 Diamonds', amount: 1090, price: 980, original_price: 1150, badge: 'BEST VALUE', sku: 'FF-1090' },
                        { name: '1240 Diamonds', amount: 1240, price: 1100, original_price: 1300, badge: '', sku: 'FF-1240' },
                        { name: '2530 Diamonds', amount: 2530, price: 2190, original_price: 2600, badge: 'PRO PACK', sku: 'FF-2530' },
                        { name: 'Weekly Lite Membership', amount: 0, price: 80, original_price: 95, badge: 'MEMBERSHIP', sku: 'FF-WKLITE' },
                        { name: 'Weekly Membership', amount: 0, price: 250, original_price: 290, badge: 'SUPER SAVE', sku: 'FF-WK' },
                        { name: 'Monthly Membership', amount: 0, price: 1130, original_price: 1350, badge: 'VIP PASS', sku: 'FF-MONTHLY' },
                        { name: 'Complete Level Up Pass', amount: 0, price: 750, original_price: 890, badge: 'LEVEL UP', sku: 'FF-LVLPASS' }
                    ]
                },
                {
                    slug: 'pubg-mobile',
                    name: 'PUBG Mobile',
                    category: 'Battle Royale',
                    requires_server_id: 0,
                    player_id_label: 'Character ID (PUBG ID)',
                    player_id_placeholder: 'उदा: 5123456789',
                    id_guide_text: 'Open your PUBG Mobile profile. Tap your avatar to copy your numerical Character ID.',
                    currency_name: 'UC',
                    image_url: '/assets/games/pubg.svg',
                    banner_url: '',
                    sort_order: 2,
                    packages: [
                        { name: '60 UC', amount: 60, price: 135, original_price: 155, badge: '', sku: 'PUBG-60' },
                        { name: '325 UC', amount: 325, price: 680, original_price: 750, badge: 'POPULAR', sku: 'PUBG-325' },
                        { name: '660 UC', amount: 660, price: 1350, original_price: 1490, badge: 'ROYALE PASS', sku: 'PUBG-660' },
                        { name: '1800 UC', amount: 1800, price: 3450, original_price: 3800, badge: 'ELITE PLUS', sku: 'PUBG-1800' },
                        { name: '3850 UC', amount: 3850, price: 6900, original_price: 7600, badge: 'BEST VALUE', sku: 'PUBG-3850' },
                        { name: '8100 UC', amount: 8100, price: 13800, original_price: 15200, badge: 'MYTHIC PACK', sku: 'PUBG-8100' }
                    ]
                },
                {
                    slug: 'mobile-legends',
                    name: 'Mobile Legends: Bang Bang',
                    category: 'MOBA',
                    requires_server_id: 1,
                    player_id_label: 'User ID',
                    player_id_placeholder: 'उदा: 12345678',
                    server_id_label: 'Zone / Server ID',
                    server_id_placeholder: 'उदा: 2024',
                    id_guide_text: 'In MLBB profile, your ID looks like: 12345678 (2024). First part is User ID, inside brackets is Zone ID.',
                    currency_name: 'Diamonds',
                    image_url: '/assets/games/mlbb.svg',
                    banner_url: '',
                    sort_order: 3,
                    packages: [
                        { name: '86 Diamonds', amount: 86, price: 195, original_price: 230, badge: 'STARTER', sku: 'MLBB-86' },
                        { name: '172 Diamonds', amount: 172, price: 385, original_price: 450, badge: '', sku: 'MLBB-172' },
                        { name: '257 Diamonds', amount: 257, price: 575, original_price: 660, badge: 'POPULAR', sku: 'MLBB-257' },
                        { name: '344 Diamonds', amount: 344, price: 765, original_price: 880, badge: '', sku: 'MLBB-344' },
                        { name: '706 Diamonds', amount: 706, price: 1540, original_price: 1750, badge: 'HOT DEAL', sku: 'MLBB-706' },
                        { name: '2195 Diamonds', amount: 2195, price: 4600, original_price: 5200, badge: 'COLLECTOR', sku: 'MLBB-2195' },
                        { name: 'Weekly Diamond Pass', amount: 0, price: 275, original_price: 330, badge: 'BEST VALUE', sku: 'MLBB-WKPASS' },
                        { name: 'Twilight Pass', amount: 0, price: 1390, original_price: 1600, badge: 'EXCLUSIVE', sku: 'MLBB-TWILIGHT' }
                    ]
                },
                {
                    slug: 'roblox',
                    name: 'Roblox',
                    category: 'Sandbox / Metaverse',
                    requires_server_id: 0,
                    player_id_label: 'Roblox Username',
                    player_id_placeholder: 'उदा: ThakuriGamer99',
                    id_guide_text: 'Enter your exact Roblox username (case sensitive).',
                    currency_name: 'Robux',
                    image_url: '/assets/games/roblox.svg',
                    banner_url: '',
                    sort_order: 4,
                    packages: [
                        { name: '80 Robux', amount: 80, price: 150, original_price: 180, badge: '', sku: 'RBX-80' },
                        { name: '400 Robux', amount: 400, price: 720, original_price: 820, badge: 'POPULAR', sku: 'RBX-400' },
                        { name: '800 Robux', amount: 800, price: 1420, original_price: 1600, badge: 'HOT', sku: 'RBX-800' },
                        { name: '1700 Robux', amount: 1700, price: 2950, original_price: 3300, badge: 'VALUE PACK', sku: 'RBX-1700' },
                        { name: '4500 Robux', amount: 4500, price: 7400, original_price: 8200, badge: 'PREMIUM', sku: 'RBX-4500' }
                    ]
                },
                {
                    slug: 'clash-of-clans',
                    name: 'Clash of Clans',
                    category: 'Strategy',
                    requires_server_id: 0,
                    player_id_label: 'Player Tag',
                    player_id_placeholder: 'उदा: #9PYLR82Q',
                    id_guide_text: 'In Clash of Clans, tap your profile level in the top left. Copy your Player Tag starting with #.',
                    currency_name: 'Gems',
                    image_url: '/assets/games/coc.svg',
                    banner_url: '',
                    sort_order: 5,
                    packages: [
                        { name: '80 Gems', amount: 80, price: 145, original_price: 170, badge: '', sku: 'COC-80' },
                        { name: '500 Gems', amount: 500, price: 690, original_price: 780, badge: 'POPULAR', sku: 'COC-500' },
                        { name: '1200 Gems', amount: 1200, price: 1390, original_price: 1580, badge: 'HOT', sku: 'COC-1200' },
                        { name: 'Gold Pass', amount: 0, price: 950, original_price: 1100, badge: 'SEASON PASS', sku: 'COC-GOLDPASS' },
                        { name: '2500 Gems', amount: 2500, price: 2850, original_price: 3200, badge: 'BEST DEAL', sku: 'COC-2500' }
                    ]
                },
                {
                    slug: 'genshin-impact',
                    name: 'Genshin Impact',
                    category: 'RPG / Open World',
                    requires_server_id: 1,
                    player_id_label: 'UID',
                    player_id_placeholder: 'उदा: 812345678',
                    server_id_label: 'Server Region',
                    server_id_placeholder: 'Asia / America / Europe / TW_HK_MO',
                    id_guide_text: 'Your Genshin UID is in the bottom-right corner of the game screen or inside Paimon menu.',
                    currency_name: 'Genesis Crystals',
                    image_url: '/assets/games/genshin.svg',
                    banner_url: '',
                    sort_order: 6,
                    packages: [
                        { name: 'Blessing of the Welkin Moon', amount: 0, price: 720, original_price: 820, badge: 'BEST VALUE', sku: 'GEN-WELKIN' },
                        { name: '60 Genesis Crystals', amount: 60, price: 145, original_price: 170, badge: '', sku: 'GEN-60' },
                        { name: '300+30 Genesis Crystals', amount: 330, price: 720, original_price: 820, badge: 'POPULAR', sku: 'GEN-300' },
                        { name: '980+110 Genesis Crystals', amount: 1090, price: 2150, original_price: 2450, badge: 'HOT', sku: 'GEN-980' },
                        { name: '1980+260 Genesis Crystals', amount: 2240, price: 4300, original_price: 4900, badge: '', sku: 'GEN-1980' }
                    ]
                }
            ];

            for (const g of defaultGames) {
                const gameId = await getNextSequence('game_id');
                const createdGame = await Game.create({
                    id: gameId,
                    slug: g.slug,
                    name: g.name,
                    category: g.category,
                    requires_server_id: g.requires_server_id,
                    server_id_label: g.server_id_label || 'Server ID',
                    player_id_label: g.player_id_label,
                    player_id_placeholder: g.player_id_placeholder,
                    server_id_placeholder: g.server_id_placeholder || 'Enter Server ID',
                    id_guide_text: g.id_guide_text,
                    currency_name: g.currency_name,
                    image_url: g.image_url,
                    banner_url: g.banner_url,
                    sort_order: g.sort_order,
                    is_active: 1
                });

                let sort = 1;
                for (const pkg of g.packages) {
                    const pkgId = await getNextSequence('package_id');
                    await Package.create({
                        id: pkgId,
                        game_id: gameId,
                        name: pkg.name,
                        amount: pkg.amount,
                        price: pkg.price,
                        original_price: pkg.original_price,
                        badge: pkg.badge,
                        supplier_sku: pkg.sku,
                        sort_order: sort++,
                        is_active: 1
                    });
                }
            }
            console.log('-> MongoDB: Seeded default games and packages.');
        }

        // 3. Seed Payment Accounts (Only 3 Personal QR methods; remove/deactivate old wallet)
        const paymentCount = await PaymentAccount.countDocuments();
        if (paymentCount === 0) {
            await PaymentAccount.create([
                {
                    id: 'esewa',
                    title: 'eSewa Personal QR',
                    account_name: 'THAKURITOPUPCENTER100',
                    account_number: '9717877741',
                    qr_image: '/assets/qr/esewa-qr.jpg',
                    instructions: 'ESEWA APP खोल्नुहोस् -> QR स्क्यान गर्नुहोस् -> ठ्याक्कै रकम तिर्नुहोस् -> REMARKS मा आफ्नो NAME राख्नुहोस् -> TRANSACTION ID र SCREENSHOT अपलोड गर्नुहोस्। (PLEASE WRITE YOUR NAME IN REMARKS)',
                    is_active: 1
                },
                {
                    id: 'khalti',
                    title: 'Khalti Personal QR',
                    account_name: 'THAKURITOPUPCENTER100',
                    account_number: '9717877741',
                    qr_image: '/assets/qr/khalti-qr.jpg',
                    instructions: 'KHALTI APP खोल्नुहोस् -> QR स्क्यान गर्नुहोस् -> ठ्याक्कै रकम तिर्नुहोस् -> REMARKS मा आफ्नो NAME राख्नुहोस् -> TRANSACTION ID र SCREENSHOT अपलोड गर्नुहोस्। (PLEASE WRITE YOUR NAME IN REMARKS)',
                    is_active: 1
                },
                {
                    id: 'bank_transfer',
                    title: 'NIMB Bank Personal QR (Fonepay)',
                    account_name: 'THAKURITOPUPCENTER100',
                    account_number: 'NIMB Bank Fonepay QR',
                    qr_image: '/assets/qr/nimb-qr.jpg',
                    instructions: 'NIMB BANK वा FONEPAY बाट QR स्क्यान गरी ठ्याक्कै रकम तिर्नुहोस् -> REMARKS मा आफ्नो NAME राख्नुहोस् -> TRANSACTION ID र SCREENSHOT अपलोड गर्नुहोस्। (PLEASE WRITE YOUR NAME IN REMARKS)',
                    is_active: 1
                }
            ]);
            console.log('-> MongoDB: Seeded payment accounts.');
        } else {
            // Migrate legacy QR paths, titles, and remove manual remarks requirement; deactivate wallet
            await PaymentAccount.updateOne(
                { id: 'wallet' },
                { $set: { is_active: 0 } }
            );
            await PaymentAccount.updateOne(
                { id: 'khalti' },
                {
                    $set: {
                        title: 'Khalti Personal QR',
                        account_name: 'THAKURITOPUPCENTER100',
                        instructions: 'Khalti App खोल्नुहोस् -> QR स्क्यान गर्नुहोस् -> देखाइएको Exact Amount तिर्नुहोस् -> Transaction ID र Screenshot अपलोड गरी Submit Payment गर्नुहोस्। (Remarks लेख्नु पर्दैन)'
                    }
                }
            );
            await PaymentAccount.updateOne(
                { id: 'khalti', qr_image: { $in: ['', '/assets/qr/khalti-qr.svg'] } },
                { $set: { qr_image: '/assets/qr/khalti-qr.jpg' } }
            );
            await PaymentAccount.updateOne(
                { id: 'bank_transfer' },
                {
                    $set: {
                        title: 'NIMB Bank Personal QR (Fonepay)',
                        account_name: 'THAKURITOPUPCENTER100',
                        instructions: 'NIMB Bank वा कुनै पनि Mobile Banking / Fonepay बाट QR स्क्यान गरी देखाइएको Exact Amount तिर्नुहोस् -> Transaction ID र Screenshot अपलोड गरी Submit Payment गर्नुहोस्। (Remarks लेख्नु पर्दैन)'
                    }
                }
            );
            await PaymentAccount.updateOne(
                { id: 'bank_transfer', qr_image: { $in: ['', '/assets/qr/fonepay-qr.svg'] } },
                { $set: { qr_image: '/assets/qr/nimb-qr.jpg' } }
            );
            await PaymentAccount.updateOne(
                { id: 'esewa' },
                {
                    $set: {
                        title: 'eSewa Personal QR',
                        account_name: 'THAKURITOPUPCENTER100',
                        instructions: 'eSewa App खोल्नुहोस् -> QR स्क्यान गर्नुहोस् -> देखाइएको Exact Amount तिर्नुहोस् -> Transaction ID र Screenshot अपलोड गरी Submit Payment गर्नुहोस्। (Remarks लेख्नु पर्दैन)'
                    }
                }
            );
            await PaymentAccount.updateOne(
                { id: 'esewa', qr_image: { $in: ['', '/assets/qr/esewa-qr.svg'] } },
                { $set: { qr_image: '/assets/qr/esewa-qr.jpg' } }
            );
        }

        // 4. Seed Supplier Settings
        const supplierCheck = await SupplierSettings.findOne({ id: 1 });
        if (!supplierCheck) {
            await SupplierSettings.create({
                id: 1,
                provider_name: 'SmileOne International',
                api_key: 'sk_live_thakuri_topup_center_99182',
                merchant_id: 'MERC-TK100-NP',
                secret_key: 'sec_smileone_tk99x',
                base_url: 'https://api.smileone.com/v1',
                auto_dispatch: 0,
                mock_mode: 1,
                balance: 38500.00,
                currency: 'NPR'
            });
            console.log('-> MongoDB: Seeded supplier settings.');
        }

        // 5. Seed Site Settings
        const siteCheck = await SiteSettings.findOne({ id: 1 });
        if (!siteCheck) {
            await SiteSettings.create({
                id: 1,
                site_name: 'THAKURI TOPUP CENTER100',
                phone: '9717877741/971787741',
                whatsapp: '9717877741',
                facebook: 'THAKURITOPUPCENTER100',
                tiktok: 'THAKURITOPUPCENTER100',
                announcement: '⚡ स्वागत छ! THAKURI TOPUP CENTER100 मा 100% Safe र Instant Game Top-Up सेवा उपलब्ध छ। 24/7 WhatsApp Support: 9717877741'
            });
            console.log('-> MongoDB: Seeded site settings.');
        }

        // 6. Seed Demo Orders only once on a truly fresh database (never re-seed after admin deletes orders)
        const demoOrdersSeeded = await Counter.findById('demo_orders_seeded').lean();
        if (!demoOrdersSeeded) {
            const orderCount = await Order.countDocuments();
            const hasExistingUsersOrSettings = Boolean(adminCheck || userCheck || gamesCount > 0);
            if (orderCount === 0 && !hasExistingUsersOrSettings) {
                await Order.create([
                    {
                        id: 'TK-100891',
                        user_name: 'Aayush Shrestha',
                        user_phone: '9801234567',
                        user_email: 'aayush@gmail.com',
                        game_id: 1,
                        game_name: 'Free Fire',
                        package_id: 2,
                        package_name: '240 Diamonds',
                        amount_currency: 'Diamonds',
                        price: 220,
                        player_id: '1982736450',
                        server_id: '',
                        payment_method: 'esewa',
                        transaction_code: 'ESW-99812401',
                        screenshot_path: '/assets/demo-receipt.png',
                        status: 'completed',
                        supplier_order_id: 'SML-908123',
                        supplier_status: 'SUCCESS'
                    },
                    {
                        id: 'TK-100892',
                        user_name: 'Bikash Gurung',
                        user_phone: '9841928374',
                        user_email: 'bikash@gmail.com',
                        game_id: 3,
                        game_name: 'Mobile Legends: Bang Bang',
                        package_id: 7,
                        package_name: 'Weekly Diamond Pass',
                        amount_currency: 'Diamonds',
                        price: 275,
                        player_id: '87654321',
                        server_id: '2024',
                        payment_method: 'khalti',
                        transaction_code: 'KHL-77123940',
                        screenshot_path: '/assets/demo-receipt.png',
                        status: 'pending',
                        supplier_order_id: null,
                        supplier_status: null
                    },
                    {
                        id: 'TK-100893',
                        user_name: 'Rohan Rai',
                        user_phone: '9861002938',
                        user_email: 'rohan@gmail.com',
                        game_id: 2,
                        game_name: 'PUBG Mobile',
                        package_id: 3,
                        package_name: '660 UC',
                        amount_currency: 'UC',
                        price: 1350,
                        player_id: '5192837461',
                        server_id: '',
                        payment_method: 'bank_transfer',
                        transaction_code: 'FP-10928374',
                        screenshot_path: '/assets/demo-receipt.png',
                        status: 'processing',
                        supplier_order_id: 'SML-908124',
                        supplier_status: 'PROCESSING'
                    }
                ]);
                console.log('-> MongoDB: Seeded demo orders.');
            }
            await Counter.findByIdAndUpdate(
                'demo_orders_seeded',
                { $setOnInsert: { seq: 1 } },
                { upsert: true }
            );
        }
    } catch (err) {
        console.error('MongoDB Seeding error:', err);
    }
}

module.exports = {
    connectDB,
    Counter,
    getNextSequence,
    User,
    Game,
    Package,
    Order,
    PaymentAccount,
    SupplierSettings,
    SiteSettings,
    Media,
    WebhookEvent,
    DistributedLock,
    PasswordAccessRequest,
    PasswordAccessAudit,
    hashPassword,
    verifyPassword,
    mongoose
};
