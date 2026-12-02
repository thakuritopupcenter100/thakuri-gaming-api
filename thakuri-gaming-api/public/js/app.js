/**
 * THAKURI TOPUP CENTER100 - Client Application Engine
 */

let allGames = [];
let selectedGame = null;
let selectedPackage = null;
let selectedPaymentMethod = 'esewa';
let paymentAccounts = [];
let currentUser = null;

// DOM Ready
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    checkAuthSession();
    await fetchPaymentAccounts();
    await fetchGames();
    setupEventListeners();
}

// 1. Auth Management
function checkAuthSession() {
    const token = localStorage.getItem('tk_token');
    const userStr = localStorage.getItem('tk_user');

    if (token && userStr) {
        try {
            currentUser = JSON.parse(userStr);
            renderNavAuth();
            fetchUserProfile(); // Refresh latest balance & stats
        } catch (e) {
            logout();
        }
    } else {
        renderNavAuth();
    }
}

async function fetchUserProfile() {
    const token = localStorage.getItem('tk_token');
    if (!token) return;

    try {
        const res = await fetch('/api/auth/profile', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) {
            currentUser = data.user;
            localStorage.setItem('tk_user', JSON.stringify(data.user));
            renderNavAuth();
        }
    } catch (err) {
        console.error('Fetch profile err:', err);
    }
}

function renderNavAuth() {
    const authActions = document.getElementById('nav-auth-actions');
    if (!authActions) return;

    if (currentUser) {
        authActions.innerHTML = `
            <div class="user-chip" onclick="openUserProfileModal()">
                <span>👤 ${escapeHtml(currentUser.name)}</span>
                <span class="user-wallet">💰 Rs. ${currentUser.wallet_balance || 0}</span>
            </div>
            <button class="btn btn-outline btn-sm" onclick="logout()">Logout</button>
        `;
    } else {
        authActions.innerHTML = `
            <button class="btn btn-outline btn-sm" onclick="openAuthModal('login')">Login</button>
            <button class="btn btn-primary btn-sm" onclick="openAuthModal('register')">Register</button>
        `;
    }
}

function logout() {
    localStorage.removeItem('tk_token');
    localStorage.removeItem('tk_user');
    currentUser = null;
    renderNavAuth();
    showToast('Logged out successfully', 'info');
}

// 2. Fetch Data
async function fetchGames() {
    try {
        const res = await fetch('/api/games');
        const data = await res.json();
        if (data.success) {
            allGames = data.games;
            renderGamesGrid(allGames);
        }
    } catch (err) {
        console.error('Failed to load games:', err);
        showToast('Error loading games', 'error');
    }
}

async function fetchPaymentAccounts() {
    try {
        const res = await fetch('/api/payment/accounts');
        const data = await res.json();
        if (data.success) {
            paymentAccounts = data.accounts;
        }
    } catch (err) {
        console.error('Failed to load payment accounts:', err);
    }
}

// 3. Render Games
function renderGamesGrid(games) {
    const grid = document.getElementById('games-grid');
    if (!grid) return;

    if (games.length === 0) {
        grid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; padding: 40px;">No games available.</div>';
        return;
    }

    grid.innerHTML = games.map(game => `
        <div class="game-card" onclick="openTopupModal('${game.slug}')">
            <div class="game-card-media">
                <img src="${game.image_url || '/assets/games/default.png'}" alt="${escapeHtml(game.name)}" loading="lazy">
                <span class="game-badge">⚡ Instant</span>
            </div>
            <div class="game-card-content">
                <h3 class="game-name">${escapeHtml(game.name)}</h3>
                <p class="game-category">${escapeHtml(game.category || 'Online Game')}</p>
                <div class="game-card-footer">
                    <span class="instant-tag">● 100% Safe Topup</span>
                    <button class="btn btn-primary btn-sm">Top-Up</button>
                </div>
            </div>
        </div>
    `).join('');
}

// 4. Top-Up Wizard & Modal
function openTopupModal(gameSlug) {
    const game = allGames.find(g => g.slug === gameSlug);
    if (!game) return;

    selectedGame = game;
    selectedPackage = game.packages && game.packages.length > 0 ? game.packages[0] : null;
    selectedPaymentMethod = 'esewa';

    // Set Game Header in Modal
    document.getElementById('modal-game-name').innerText = game.name;
    document.getElementById('modal-game-thumb').src = game.image_url;

    // Render Packages
    renderPackages(game.packages || []);

    // Setup Player ID & Server ID inputs
    const serverIdGroup = document.getElementById('server-id-group');
    const playerIdLabel = document.getElementById('player-id-label');
    const playerIdInput = document.getElementById('player-id-input');
    const idGuideText = document.getElementById('id-guide-text');

    playerIdLabel.innerText = game.player_id_label || 'Player ID';
    playerIdInput.placeholder = game.player_id_placeholder || 'Enter Player ID';
    idGuideText.innerText = game.id_guide_text || 'Enter your in-game numerical ID.';

    if (game.requires_server_id) {
        serverIdGroup.style.display = 'flex';
        document.getElementById('server-id-label').innerText = game.server_id_label || 'Server ID';
        document.getElementById('server-id-input').placeholder = game.server_id_placeholder || 'Enter Server ID';
    } else {
        serverIdGroup.style.display = 'none';
    }

    // Auto-fill user credentials if logged in
    if (currentUser) {
        document.getElementById('customer-name-input').value = currentUser.name || '';
        document.getElementById('customer-phone-input').value = currentUser.phone || '';
        document.getElementById('customer-email-input').value = currentUser.email || '';
    }

    // Render Payment Options
    renderPaymentMethods();

    // Update Bottom Summary
    updateCheckoutSummary();

    // Show modal
    document.getElementById('topup-modal').classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeTopupModal() {
    document.getElementById('topup-modal').classList.remove('active');
    document.body.style.overflow = 'auto';
}

function renderPackages(packages) {
    const grid = document.getElementById('packages-grid');
    if (!grid) return;

    grid.innerHTML = packages.map((pkg, idx) => `
        <div class="pkg-card ${selectedPackage && selectedPackage.id === pkg.id ? 'selected' : ''}" 
             onclick="selectPackage(${pkg.id})">
            ${pkg.badge ? `<span class="pkg-badge">${escapeHtml(pkg.badge)}</span>` : ''}
            <div class="pkg-title">${escapeHtml(pkg.name)}</div>
            <div class="pkg-price-row">
                <span class="pkg-price">Rs. ${pkg.price}</span>
                ${pkg.original_price ? `<span class="pkg-original-price">Rs. ${pkg.original_price}</span>` : ''}
            </div>
        </div>
    `).join('');
}

function selectPackage(pkgId) {
    if (!selectedGame) return;
    const pkg = selectedGame.packages.find(p => p.id === pkgId);
    if (!pkg) return;

    selectedPackage = pkg;
    renderPackages(selectedGame.packages);
    updateCheckoutSummary();
}

function renderPaymentMethods() {
    const grid = document.getElementById('payment-grid');
    if (!grid) return;

    grid.innerHTML = paymentAccounts.map(acc => `
        <div class="pay-card ${selectedPaymentMethod === acc.id ? 'selected' : ''}" 
             onclick="selectPaymentMethod('${acc.id}')">
            <div class="pay-card-title">${escapeHtml(acc.title)}</div>
            ${acc.account_number ? `<div class="pay-number-tag">${escapeHtml(acc.account_number)}</div>` : ''}
        </div>
    `).join('');

    renderPaymentDetails();
}

function selectPaymentMethod(methodId) {
    selectedPaymentMethod = methodId;
    renderPaymentMethods();
    renderPaymentDetails();
}

function renderPaymentDetails() {
    const detailBox = document.getElementById('payment-instruction-box');
    const acc = paymentAccounts.find(a => a.id === selectedPaymentMethod);

    if (!acc) return;

    // Screenshot section toggle
    const uploadSection = document.getElementById('screenshot-upload-section');
    const txnCodeGroup = document.getElementById('txn-code-group');

    if (selectedPaymentMethod === 'wallet') {
        uploadSection.style.display = 'none';
        txnCodeGroup.style.display = 'none';
        detailBox.innerHTML = `
            <div class="instruction-details">
                <h4>Instant Wallet Checkout</h4>
                <p class="instruction-text">${escapeHtml(acc.instructions)}</p>
                <p style="color: var(--accent-gold); font-weight: 700;">
                    Your Balance: Rs. ${currentUser ? currentUser.wallet_balance : 0}
                </p>
            </div>
        `;
    } else {
        uploadSection.style.display = 'block';
        txnCodeGroup.style.display = 'flex';
        detailBox.innerHTML = `
            ${acc.qr_image ? `<img src="${acc.qr_image}" alt="QR" class="qr-preview">` : ''}
            <div class="instruction-details">
                <h4>Payment Instructions (${escapeHtml(acc.title)})</h4>
                <p class="instruction-text">${escapeHtml(acc.instructions)}</p>
                ${acc.account_number ? `
                    <div class="copy-box">
                        <span>Number:</span>
                        <span class="copy-number" id="copy-target">${escapeHtml(acc.account_number)}</span>
                        <button class="copy-btn" onclick="copyToClipboard('${escapeHtml(acc.account_number)}')">Copy</button>
                    </div>
                ` : ''}
            </div>
        `;
    }
}

function updateCheckoutSummary() {
    if (!selectedPackage) return;
    document.getElementById('summary-price').innerText = `Rs. ${selectedPackage.price}`;
    document.getElementById('summary-desc').innerText = `${selectedGame.name} - ${selectedPackage.name}`;
}

// 5. Submit Order
async function submitOrder() {
    if (!selectedGame || !selectedPackage) {
        showToast('Please select a game package', 'warning');
        return;
    }

    const playerId = document.getElementById('player-id-input').value.trim();
    const serverId = document.getElementById('server-id-input').value.trim();
    const txnCode = document.getElementById('transaction-code-input').value.trim();
    const custName = document.getElementById('customer-name-input').value.trim();
    const custPhone = document.getElementById('customer-phone-input').value.trim();
    const custEmail = document.getElementById('customer-email-input').value.trim();
    const screenshotFile = document.getElementById('screenshot-file-input').files[0];

    // Validation
    if (!playerId) {
        showToast(`Please enter your ${selectedGame.player_id_label || 'Player ID'}`, 'warning');
        return;
    }

    if (selectedGame.requires_server_id && !serverId) {
        showToast(`Please enter your ${selectedGame.server_id_label || 'Server ID'}`, 'warning');
        return;
    }

    if (selectedPaymentMethod !== 'wallet' && !screenshotFile && !txnCode) {
        showToast('Please upload payment screenshot or provide Transaction ID', 'warning');
        return;
    }

    const submitBtn = document.getElementById('submit-order-btn');
    submitBtn.disabled = true;
    submitBtn.innerText = 'Processing Order...';

    const formData = new FormData();
    formData.append('game_id', selectedGame.id);
    formData.append('package_id', selectedPackage.id);
    formData.append('player_id', playerId);
    if (serverId) formData.append('server_id', serverId);
    formData.append('payment_method', selectedPaymentMethod);
    if (txnCode) formData.append('transaction_code', txnCode);
    if (custName) formData.append('customer_name', custName);
    if (custPhone) formData.append('customer_phone', custPhone);
    if (custEmail) formData.append('customer_email', custEmail);
    if (screenshotFile) formData.append('screenshot', screenshotFile);

    try {
        const token = localStorage.getItem('tk_token');
        const headers = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch('/api/orders', {
            method: 'POST',
            headers: headers,
            body: formData
        });

        const data = await res.json();

        if (data.success) {
            closeTopupModal();
            openOrderSuccessModal(data.order);
            fetchUserProfile(); // update balance if wallet was used
        } else {
            showToast(data.error || 'Failed to place order', 'error');
        }
    } catch (err) {
        console.error('Submit order err:', err);
        showToast('Network error while placing order', 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerText = 'Confirm & Place Order 🚀';
    }
}

// 6. Order Success Receipt Modal
function openOrderSuccessModal(order) {
    const modal = document.getElementById('order-success-modal');
    if (!modal) return;

    document.getElementById('success-order-id').innerText = order.id;
    document.getElementById('success-game-package').innerText = `${order.game_name} - ${order.package_name}`;
    document.getElementById('success-player-id').innerText = order.player_id + (order.server_id ? ` (${order.server_id})` : '');
    document.getElementById('success-amount').innerText = `Rs. ${order.price}`;
    document.getElementById('success-status').innerText = order.status.toUpperCase();
    document.getElementById('success-status').className = `status-badge status-${order.status}`;

    modal.classList.add('active');
}

function closeOrderSuccessModal() {
    document.getElementById('order-success-modal').classList.remove('active');
}

// 7. Track Order Lookup
async function trackOrder() {
    const query = document.getElementById('track-order-input').value.trim();
    if (!query) {
        showToast('Please enter an Order ID or Transaction Code', 'warning');
        return;
    }

    try {
        const res = await fetch(`/api/orders/track/${encodeURIComponent(query)}`);
        const data = await res.json();

        const resultCard = document.getElementById('tracking-result-box');
        if (data.success) {
            const o = data.order;
            resultCard.style.display = 'block';
            resultCard.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                    <div>
                        <h4 style="color: var(--primary-cyan); font-size: 1.1rem;">Order #${escapeHtml(o.id)}</h4>
                        <span style="font-size: 0.8rem; color: var(--text-dim);">${new Date(o.created_at).toLocaleString()}</span>
                    </div>
                    <span class="status-badge status-${o.status}">${escapeHtml(o.status.toUpperCase())}</span>
                </div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 0.9rem;">
                    <div><strong>Game:</strong> ${escapeHtml(o.game_name)}</div>
                    <div><strong>Package:</strong> ${escapeHtml(o.package_name)}</div>
                    <div><strong>Player ID:</strong> ${escapeHtml(o.player_id)} ${o.server_id ? `(${escapeHtml(o.server_id)})` : ''}</div>
                    <div><strong>Price:</strong> Rs. ${o.price}</div>
                    <div><strong>Payment:</strong> ${escapeHtml(o.payment_method.toUpperCase())}</div>
                    <div><strong>Supplier:</strong> ${o.supplier_status ? escapeHtml(o.supplier_status) : 'Pending Dispatch'}</div>
                </div>
                ${o.admin_notes ? `<div style="margin-top: 12px; padding: 8px; background: rgba(0,242,254,0.08); border-radius: 6px; font-size: 0.85rem;"><strong>Admin Note:</strong> ${escapeHtml(o.admin_notes)}</div>` : ''}
            `;
            showToast('Order details retrieved!', 'info');
        } else {
            resultCard.style.display = 'block';
            resultCard.innerHTML = `<p style="color: var(--accent-red);">${escapeHtml(data.error || 'Order not found')}</p>`;
        }
    } catch (err) {
        showToast('Error tracking order', 'error');
    }
}

// 8. Auth Modals (Login & Register)
function openAuthModal(mode = 'login') {
    const modal = document.getElementById('auth-modal');
    const title = document.getElementById('auth-modal-title');
    const registerFields = document.getElementById('auth-register-fields');
    const submitBtn = document.getElementById('auth-submit-btn');
    const switchText = document.getElementById('auth-switch-text');

    if (mode === 'login') {
        title.innerText = 'Gamer Login';
        registerFields.style.display = 'none';
        submitBtn.innerText = 'Login Now ⚡';
        switchText.innerHTML = `Don't have an account? <a href="javascript:void(0)" onclick="openAuthModal('register')" style="color: var(--primary-cyan);">Register here</a>`;
        modal.dataset.mode = 'login';
    } else {
        title.innerText = 'Create Account';
        registerFields.style.display = 'block';
        submitBtn.innerText = 'Register Account 🚀';
        switchText.innerHTML = `Already have an account? <a href="javascript:void(0)" onclick="openAuthModal('login')" style="color: var(--primary-cyan);">Login here</a>`;
        modal.dataset.mode = 'register';
    }

    modal.classList.add('active');
}

function closeAuthModal() {
    document.getElementById('auth-modal').classList.remove('active');
}

async function handleAuthSubmit() {
    const modal = document.getElementById('auth-modal');
    const mode = modal.dataset.mode || 'login';

    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;

    if (!email || !password) {
        showToast('Please provide both email and password', 'warning');
        return;
    }

    if (mode === 'register') {
        const name = document.getElementById('auth-name').value.trim();
        const phone = document.getElementById('auth-phone').value.trim();
        if (!name) {
            showToast('Please provide your name', 'warning');
            return;
        }

        try {
            const res = await fetch('/api/auth/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, email, phone, password })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.setItem('tk_token', data.token);
                localStorage.setItem('tk_user', JSON.stringify(data.user));
                currentUser = data.user;
                closeAuthModal();
                renderNavAuth();
                showToast('Registration successful! Welcome!', 'info');
            } else {
                showToast(data.error || 'Registration failed', 'error');
            }
        } catch (err) {
            showToast('Network error during registration', 'error');
        }
    } else {
        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            const data = await res.json();
            if (data.success) {
                localStorage.setItem('tk_token', data.token);
                localStorage.setItem('tk_user', JSON.stringify(data.user));
                currentUser = data.user;
                closeAuthModal();
                renderNavAuth();
                showToast('Welcome back, ' + currentUser.name, 'info');
            } else {
                showToast(data.error || 'Login failed', 'error');
            }
        } catch (err) {
            showToast('Network error during login', 'error');
        }
    }
}

// 9. User Profile & Order History Modal
async function openUserProfileModal() {
    if (!currentUser) return;
    const modal = document.getElementById('user-profile-modal');
    modal.classList.add('active');

    document.getElementById('profile-name').innerText = currentUser.name;
    document.getElementById('profile-email').innerText = currentUser.email;
    document.getElementById('profile-phone').innerText = currentUser.phone || 'Not set';
    document.getElementById('profile-balance').innerText = `Rs. ${currentUser.wallet_balance || 0}`;

    // Fetch User orders
    try {
        const token = localStorage.getItem('tk_token');
        const res = await fetch('/api/orders/my-orders', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        const ordersList = document.getElementById('user-orders-list');
        if (data.success && data.orders.length > 0) {
            ordersList.innerHTML = data.orders.map(o => `
                <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <div style="font-weight: 700;">${escapeHtml(o.game_name)} - ${escapeHtml(o.package_name)}</div>
                        <div style="font-size: 0.8rem; color: var(--text-dim);">ID: #${escapeHtml(o.id)} | Player: ${escapeHtml(o.player_id)}</div>
                    </div>
                    <div style="text-align: right;">
                        <div style="font-weight: 800; color: var(--accent-gold);">Rs. ${o.price}</div>
                        <span class="status-badge status-${o.status}">${escapeHtml(o.status.toUpperCase())}</span>
                    </div>
                </div>
            `).join('');
        } else {
            ordersList.innerHTML = '<p style="color: var(--text-dim); text-align: center; padding: 20px;">No top-up orders yet.</p>';
        }
    } catch (err) {
        console.error('Fetch my-orders err:', err);
    }
}

function closeUserProfileModal() {
    document.getElementById('user-profile-modal').classList.remove('active');
}

// Utility Helpers
function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
        showToast(`Copied ${text} to clipboard!`, 'info');
    }).catch(() => {
        showToast('Failed to copy', 'error');
    });
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.style.position = 'fixed';
        container.style.bottom = '30px';
        container.style.left = '30px';
        container.style.zIndex = '9999';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.gap = '10px';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.style.background = type === 'error' ? '#ef4444' : type === 'warning' ? '#f59e0b' : '#00f2fe';
    toast.style.color = type === 'info' ? '#000' : '#fff';
    toast.style.fontWeight = '700';
    toast.style.fontSize = '0.9rem';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '8px';
    toast.style.boxShadow = '0 6px 20px rgba(0,0,0,0.4)';
    toast.style.animation = 'fadeIn 0.3s ease';
    toast.innerText = message;

    container.appendChild(toast);
    setTimeout(() => {
        toast.remove();
    }, 3500);
}

function setupEventListeners() {
    // Screenshot file preview
    const fileInput = document.getElementById('screenshot-file-input');
    if (fileInput) {
        fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            const preview = document.getElementById('screenshot-preview-img');
            if (file && preview) {
                const reader = new FileReader();
                reader.onload = (evt) => {
                    preview.src = evt.target.result;
                    preview.style.display = 'block';
                };
                reader.readAsDataURL(file);
            }
        });
    }
}
