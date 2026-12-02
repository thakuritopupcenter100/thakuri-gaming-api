/**
 * Mongoose Models and Schema Validation Suite for THAKURI TOPUP CENTER100
 */
const {
    User,
    Game,
    Package,
    Order,
    PaymentAccount,
    SupplierSettings,
    SiteSettings,
    hashPassword,
    verifyPassword
} = require('./database/db');

const { generateToken, verifyToken } = require('./services/auth_service');

let passed = 0;
let failed = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`✅ PASS: ${message}`);
        passed++;
    } else {
        console.error(`❌ FAIL: ${message}`);
        failed++;
    }
}

async function runModelTests() {
    console.log('====================================================');
    console.log('🍃 TESTING MONGOOSE SCHEMAS & BUSINESS LOGIC');
    console.log('====================================================\n');

    // 1. Test User Schema Validation
    console.log('--- 1. User Model Validation ---');
    const { hash, salt } = hashPassword('Admin@12345');
    const validUser = new User({
        id: 1,
        name: 'Admin Thakuri',
        email: 'admin@thakuri.com',
        phone: '9717877741',
        password_hash: hash,
        salt: salt,
        role: 'admin',
        wallet_balance: 5000.0,
        status: 'active'
    });
    const userValError = validUser.validateSync();
    assert(!userValError, 'Valid User schema passes validation');

    // Check invalid user (missing required email)
    const invalidUser = new User({ name: 'Test' });
    const invalidUserErr = invalidUser.validateSync();
    assert(invalidUserErr && invalidUserErr.errors['email'], 'User without email correctly fails validation');

    // 2. Test Password Hashing & Verification
    console.log('\n--- 2. Cryptographic Security ---');
    const passwordMatch = verifyPassword('Admin@12345', hash, salt);
    assert(passwordMatch === true, 'Correct password verifies successfully');
    const passwordMismatch = verifyPassword('WrongPassword', hash, salt);
    assert(passwordMismatch === false, 'Wrong password correctly rejected');

    // 3. Test JWT Token Generation & Verification
    console.log('\n--- 3. JWT Authentication ---');
    const token = generateToken({ id: 1, name: 'Admin Thakuri', role: 'admin' });
    assert(typeof token === 'string' && token.split('.').length === 3, 'JWT token generated in correct format');
    const decoded = verifyToken(token);
    assert(decoded && decoded.id === 1 && decoded.role === 'admin', 'JWT token decoded and verified successfully');

    // 4. Test Game Schema Validation
    console.log('\n--- 4. Game Model Validation ---');
    const validGame = new Game({
        id: 1,
        slug: 'free-fire',
        name: 'Free Fire',
        category: 'Battle Royale',
        requires_server_id: 0,
        player_id_label: 'Player UID',
        currency_name: 'Diamonds',
        image_url: '/assets/games/freefire.svg'
    });
    assert(!validGame.validateSync(), 'Valid Game schema passes validation');

    // 5. Test Package Schema Validation
    console.log('\n--- 5. Package Model Validation ---');
    const validPackage = new Package({
        id: 1,
        game_id: 1,
        name: '115 Diamonds',
        amount: 115,
        price: 110,
        original_price: 130,
        badge: 'STARTER',
        supplier_sku: 'FF-115'
    });
    assert(!validPackage.validateSync(), 'Valid Package schema passes validation');

    // 6. Test Order Schema Validation
    console.log('\n--- 6. Order Model Validation ---');
    const validOrder = new Order({
        id: 'TK-100891',
        user_id: 1,
        user_name: 'Aayush Shrestha',
        user_phone: '9801234567',
        game_id: 1,
        game_name: 'Free Fire',
        package_id: 1,
        package_name: '115 Diamonds',
        price: 110,
        player_id: '1982736450',
        payment_method: 'esewa',
        status: 'pending'
    });
    assert(!validOrder.validateSync(), 'Valid Order schema passes validation');

    // Check invalid status value
    const invalidOrder = new Order({
        id: 'TK-999',
        game_id: 1,
        game_name: 'FF',
        package_id: 1,
        package_name: 'P',
        price: 100,
        player_id: '123',
        payment_method: 'esewa',
        status: 'unknown_status'
    });
    const invOrderErr = invalidOrder.validateSync();
    assert(invOrderErr && invOrderErr.errors['status'], 'Order with invalid status enum rejected');

    // 7. Test Payment Account Schema Validation
    console.log('\n--- 7. Payment Account Model Validation ---');
    const validPayment = new PaymentAccount({
        id: 'esewa',
        title: 'eSewa Nepal',
        account_name: 'THAKURI TOPUP CENTER',
        account_number: '9717877741',
        qr_image: '/assets/qr/esewa-qr.svg'
    });
    assert(!validPayment.validateSync(), 'Valid Payment Account schema passes validation');

    // 8. Test Supplier Settings Schema
    console.log('\n--- 8. Supplier Settings Model Validation ---');
    const validSupplier = new SupplierSettings({
        id: 1,
        provider_name: 'SmileOne International',
        balance: 38500,
        currency: 'NPR',
        mock_mode: 1
    });
    assert(!validSupplier.validateSync(), 'Valid Supplier Settings schema passes validation');

    // 9. Test Site Settings Schema
    console.log('\n--- 9. Site Settings Model Validation ---');
    const validSite = new SiteSettings({
        id: 1,
        site_name: 'THAKURI TOPUP CENTER100',
        phone: '9717877741',
        whatsapp: '9717877741',
        facebook: 'THAKURITOPUPCENTER100',
        tiktok: 'THAKURITOPUPCENTER100'
    });
    assert(!validSite.validateSync(), 'Valid Site Settings schema passes validation');

    console.log('\n====================================================');
    console.log(`MONGOOSE SUITE: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================');

    process.exit(failed > 0 ? 1 : 0);
}

runModelTests();
