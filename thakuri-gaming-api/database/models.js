const mongoose = require('mongoose');
const { Schema } = mongoose;

// 1. Counter Schema for Atomic Auto-Increment Sequences
const CounterSchema = new Schema({
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 }
});
const Counter = mongoose.models.Counter || mongoose.model('Counter', CounterSchema);

async function getNextSequence(name) {
    const counter = await Counter.findByIdAndUpdate(
        name,
        { $inc: { seq: 1 } },
        { returnDocument: 'after', upsert: true }
    );
    return counter.seq;
}

// 2. User Schema
const UserSchema = new Schema({
    id: { type: Number, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true, default: '' },
    password_hash: { type: String, required: true },
    salt: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    wallet_balance: { type: Number, default: 0.0 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    created_at: { type: Date, default: Date.now }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 3. Game Schema
const GameSchema = new Schema({
    id: { type: Number, unique: true, index: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: 'Mobile Games' },
    requires_server_id: { type: Number, default: 0 },
    server_id_label: { type: String, default: 'Server ID' },
    player_id_label: { type: String, default: 'Player ID' },
    player_id_placeholder: { type: String, default: 'Enter Player ID' },
    server_id_placeholder: { type: String, default: 'Enter Server/Zone ID' },
    id_guide_text: { type: String, default: '' },
    currency_name: { type: String, default: 'Diamonds' },
    image_url: { type: String, default: '/assets/games/default.png' },
    banner_url: { type: String, default: '' },
    is_active: { type: Number, default: 1 },
    sort_order: { type: Number, default: 0 }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 4. Package Schema
const PackageSchema = new Schema({
    id: { type: Number, unique: true, index: true },
    game_id: { type: Number, required: true, index: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: '' },
    amount: { type: Number, default: 0 },
    price: { type: Number, required: true },
    original_price: { type: Number, default: null },
    badge: { type: String, default: '' },
    supplier_sku: { type: String, default: '' },
    is_active: { type: Number, default: 1 },
    sort_order: { type: Number, default: 0 }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 5. Order Schema
const OrderSchema = new Schema({
    id: { type: String, required: true, unique: true, index: true },
    user_id: { type: Number, default: null, index: true },
    user_name: { type: String, default: '' },
    user_phone: { type: String, default: '' },
    user_email: { type: String, default: '' },
    game_id: { type: Number, required: true, index: true },
    game_name: { type: String, required: true },
    package_id: { type: Number, required: true },
    package_name: { type: String, required: true },
    amount_currency: { type: String, default: 'Diamonds' },
    price: { type: Number, required: true },
    expected_amount: { type: Number, default: null },
    paid_amount: { type: Number, default: null },
    player_id: { type: String, required: true, index: true },
    server_id: { type: String, default: null },
    account_password: { type: String, default: null, select: false },
    payment_method: { type: String, required: true },
    transaction_code: { type: String, default: '', index: true },
    transaction_code_normalized: { type: String, default: '' },
    confirmed_transaction_code: { type: String, default: '' },
    pidx: { type: String, default: '', index: true },
    screenshot_path: { type: String, default: null },
    payment_verified: { type: String, enum: ['unverified', 'verified', 'rejected'], default: 'unverified', index: true },
    verified_by: { type: String, default: null },
    verified_at: { type: Date, default: null },
    verification_note: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'processing', 'completed', 'failed', 'cancelled'], default: 'pending', index: true },
    admin_notes: { type: String, default: '' },
    messages: {
        type: [{
            sender: { type: String, enum: ['customer', 'admin'], required: true },
            sender_name: { type: String, default: '' },
            text: { type: String, required: true },
            created_at: { type: Date, default: Date.now }
        }],
        default: []
    },
    supplier_order_id: { type: String, default: null },
    supplier_status: { type: String, default: null },
    supplier_response: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 6. Payment Accounts Schema
const PaymentAccountSchema = new Schema({
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    account_name: { type: String, default: '' },
    account_number: { type: String, default: '' },
    qr_image: { type: String, default: '' },
    instructions: { type: String, default: '' },
    is_active: { type: Number, default: 1 }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 7. Supplier Settings Schema
const SupplierSettingsSchema = new Schema({
    id: { type: Number, default: 1, unique: true },
    provider_name: { type: String, default: 'SmileOne International' },
    api_key: { type: String, default: '' },
    merchant_id: { type: String, default: '' },
    secret_key: { type: String, default: '' },
    base_url: { type: String, default: 'https://api.supplier-gaming.com/v1' },
    auto_dispatch: { type: Number, default: 0 },
    mock_mode: { type: Number, default: 1 },
    balance: { type: Number, default: 38500.00 },
    currency: { type: String, default: 'NPR' }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 8. Site Settings Schema
const SiteSettingsSchema = new Schema({
    id: { type: Number, default: 1, unique: true },
    site_name: { type: String, default: 'THAKURI TOPUP CENTER100' },
    phone: { type: String, default: '9717877741' },
    whatsapp: { type: String, default: '9717877741' },
    facebook: { type: String, default: 'THAKURITOPUPCENTER100' },
    tiktok: { type: String, default: 'THAKURITOPUPCENTER100' },
    announcement: { type: String, default: '⚡ स्वागत छ! THAKURI TOPUP CENTER100 मा 100% Safe र Instant Game Top-Up सेवा उपलब्ध छ। 24/7 WhatsApp: 9717877741' }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

const User = mongoose.models.User || mongoose.model('User', UserSchema);
const Game = mongoose.models.Game || mongoose.model('Game', GameSchema);
const Package = mongoose.models.Package || mongoose.model('Package', PackageSchema);
OrderSchema.index(
    { transaction_code_normalized: 1 },
    {
        unique: true,
        partialFilterExpression: {
            transaction_code_normalized: { $gt: '' },
            payment_verified: { $in: ['unverified', 'verified'] }
        }
    }
);

const Order = mongoose.models.Order || mongoose.model('Order', OrderSchema);
const PaymentAccount = mongoose.models.PaymentAccount || mongoose.model('PaymentAccount', PaymentAccountSchema);
const SupplierSettings = mongoose.models.SupplierSettings || mongoose.model('SupplierSettings', SupplierSettingsSchema);
const SiteSettings = mongoose.models.SiteSettings || mongoose.model('SiteSettings', SiteSettingsSchema);

module.exports = {
    Counter,
    getNextSequence,
    User,
    Game,
    Package,
    Order,
    PaymentAccount,
    SupplierSettings,
    SiteSettings
};
