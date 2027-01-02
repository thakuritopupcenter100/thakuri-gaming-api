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
    matrix_product_id: { type: String, default: '' },
    matrix_variant_id: { type: String, default: '' },
    matrix_player_fields: { type: [String], default: [] },
    matrix_rate: { type: Number, default: null },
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
    quantity: { type: Number, default: 1, min: 1 },
    unit_price: { type: Number, default: null },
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
    status: { type: String, enum: ['pending', 'processing', 'on_hold', 'completed', 'failed', 'cancelled'], default: 'pending', index: true },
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
    supplier_provider: { type: String, default: null },
    supplier_status: { type: String, default: null },
    supplier_response: { type: String, default: null },
    supplier_idempotency_key: { type: String, default: null },
    supplier_last_checked_at: { type: Date, default: null },
    supplier_failure_reason: { type: String, default: null },
    last_webhook_event_id: { type: String, default: null },
    last_webhook_at: { type: Date, default: null },
    was_on_hold: { type: Boolean, default: false },
    order_type: { type: String, enum: ['auto', 'customer_support'], default: 'auto', index: true },
    manual_topup_confirmed: { type: Boolean, default: false },
    manual_topup_confirmed_at: { type: Date, default: null },
    manual_topup_confirmed_by: { type: String, default: null },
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
    announcement: { type: String, default: '⚡ स्वागत छ! THAKURI TOPUP CENTER100 मा 100% Safe र Instant Game Top-Up सेवा उपलब्ध छ। 24/7 WhatsApp: 9717877741' },
    orders_paused: { type: Number, default: 0 },
    paused_at: { type: Date, default: null },
    paused_by: { type: String, default: null },
    website_design: { type: Schema.Types.Mixed, default: null },
    website_design_updated_at: { type: Date, default: null },
    website_design_updated_by: { type: String, default: null },
    owner_pin_hash: { type: String, default: null, select: false }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// 9. Media Schema (Payment QR & Order Proof images stored in MongoDB)
const MediaSchema = new Schema({
    id: { type: String, required: true, unique: true, index: true },
    kind: { type: String, enum: ['payment_qr', 'order_proof', 'site_asset'], required: true, index: true },
    filename: { type: String, default: '' },
    mime_type: { type: String, required: true },
    size: { type: Number, default: 0 },
    data: { type: Buffer, required: true },
    order_id: { type: String, default: null, index: true },
    user_id: { type: Number, default: null, index: true },
    payment_account_id: { type: String, default: null, index: true },
    created_at: { type: Date, default: Date.now }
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

OrderSchema.index(
    { supplier_idempotency_key: 1 },
    {
        name: 'supplier_idempotency_key_unique',
        unique: true,
        partialFilterExpression: {
            supplier_idempotency_key: { $type: 'string', $gt: '' }
        }
    }
);

const Order = mongoose.models.Order || mongoose.model('Order', OrderSchema);
const PaymentAccount = mongoose.models.PaymentAccount || mongoose.model('PaymentAccount', PaymentAccountSchema);
const SupplierSettings = mongoose.models.SupplierSettings || mongoose.model('SupplierSettings', SupplierSettingsSchema);
const SiteSettings = mongoose.models.SiteSettings || mongoose.model('SiteSettings', SiteSettingsSchema);
const Media = mongoose.models.Media || mongoose.model('Media', MediaSchema);

const WebhookEventSchema = new mongoose.Schema({
    event_id: { type: String, required: true, unique: true, index: true },
    payload_id: { type: String, default: null },
    type: { type: String, default: null },
    order_id: { type: String, default: null, index: true },
    supplier_order_id: { type: String, default: null, index: true },
    client_order_id: { type: String, default: null, index: true },
    status: { type: String, default: null },
    created_at_supplier: { type: String, default: null },
    outcome: { type: String, default: 'received' },
    received_at: { type: Date, default: Date.now }
});

const WebhookEvent = mongoose.models.WebhookEvent || mongoose.model('WebhookEvent', WebhookEventSchema);

const DistributedLockSchema = new mongoose.Schema({
    key: { type: String, required: true, unique: true, index: true },
    owner: { type: String, default: null },
    locked_until: { type: Date, default: null },
    updated_at: { type: Date, default: Date.now }
});

const DistributedLock = mongoose.models.DistributedLock || mongoose.model('DistributedLock', DistributedLockSchema);

const PasswordAccessRequestSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true, index: true },
    order_id: { type: String, required: true, index: true },
    requested_by: { type: String, required: true },
    reason: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'expired', 'revoked'], default: 'pending', index: true },
    approved_by: { type: String, default: null },
    approved_at: { type: Date, default: null },
    expires_at: { type: Date, default: null },
    accessed_count: { type: Number, default: 0 },
    last_accessed_at: { type: Date, default: null },
    created_at: { type: Date, default: Date.now }
});

const PasswordAccessRequest = mongoose.models.PasswordAccessRequest || mongoose.model('PasswordAccessRequest', PasswordAccessRequestSchema);

const PasswordAccessAuditSchema = new mongoose.Schema({
    order_id: { type: String, required: true, index: true },
    request_id: { type: String, default: null },
    action: { type: String, enum: ['requested', 'approved', 'rejected', 'viewed', 'copied', 'hidden', 'denied'], required: true },
    actor: { type: String, required: true },
    actor_role: { type: String, default: 'admin' },
    ip: { type: String, default: '' },
    details: { type: String, default: '' },
    created_at: { type: Date, default: Date.now }
});

const PasswordAccessAudit = mongoose.models.PasswordAccessAudit || mongoose.model('PasswordAccessAudit', PasswordAccessAuditSchema);

module.exports = {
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
};
