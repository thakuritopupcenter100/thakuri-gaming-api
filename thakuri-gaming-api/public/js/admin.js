/**
 * THAKURI TOPUP CENTER100 - Admin Portal Engine
 */

let adminToken = localStorage.getItem('tk_admin_token');
let currentTab = 'overview';
let cachedGames = [];
let editingGameId = null;
let editingPackageId = null;

document.addEventListener('DOMContentLoaded', () => {
    initAdmin();
});

async function initAdmin() {
    if (adminToken) {
        verifyAdminSession();
    } else {
        showLoginOverlay();
    }
}

// 1. Authentication
async function verifyAdminSession() {
    try {
        const res = await fetch('/api/admin/stats', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            hideLoginOverlay();
            renderDashboardOverview(data);
            loadAdminGames();
        } else {
            showLoginOverlay();
        }
    } catch (err) {
        showLoginOverlay();
    }
}

async function adminLogin() {
    const email = document.getElementById('admin-login-email').value.trim();
    const password = document.getElementById('admin-login-pass').value;

    if (!email || !password) {
        alert('Please enter both email and password.');
        return;
    }

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json();

        if (data.success && data.user.role === 'admin') {
            adminToken = data.token;
            localStorage.setItem('tk_admin_token', adminToken);
            localStorage.setItem('tk_admin_user', JSON.stringify(data.user));
            document.getElementById('admin-user-name').innerText = data.user.name;
            hideLoginOverlay();
            switchTab('overview');
        } else {
            alert(data.error || 'Access denied. You do not have administrator privileges.');
        }
    } catch (err) {
        alert('Login failed. Please check server connectivity.');
    }
}

function adminLogout() {
    localStorage.removeItem('tk_admin_token');
    localStorage.removeItem('tk_admin_user');
    adminToken = null;
    showLoginOverlay();
}

function showLoginOverlay() {
    document.getElementById('admin-login-overlay').style.display = 'flex';
    document.getElementById('admin-main-panel').style.display = 'none';
}

function hideLoginOverlay() {
    document.getElementById('admin-login-overlay').style.display = 'none';
    document.getElementById('admin-main-panel').style.display = 'flex';
}

// 2. Navigation Tabs
function switchTab(tab) {
    currentTab = tab;

    // Update nav items
    document.querySelectorAll('.admin-nav-item').forEach(el => el.classList.remove('active'));
    const activeNav = document.getElementById(`nav-tab-${tab}`);
    if (activeNav) activeNav.classList.add('active');

    // Hide all sections
    ['overview', 'orders', 'games', 'packages', 'users', 'payments', 'supplier'].forEach(s => {
        const sec = document.getElementById(`section-${s}`);
        if (sec) sec.style.display = 'none';
    });

    const activeSec = document.getElementById(`section-${tab}`);
    if (activeSec) activeSec.style.display = 'block';

    const titleMap = {
        overview: 'Admin Dashboard Overview',
        orders: 'Customer Orders Management',
        games: 'Games Catalog Management',
        packages: 'Packages & Pricing Management',
        users: 'Customer Management',
        payments: 'Payment Accounts Settings',
        supplier: 'Gaming Supplier API Settings'
    };
    document.getElementById('tab-title').innerText = titleMap[tab] || 'Admin Dashboard';

    // Load data for selected tab
    if (tab === 'overview') loadAdminStats();
    if (tab === 'orders') loadAdminOrders();
    if (tab === 'games') loadAdminGames();
    if (tab === 'packages') loadAdminPackages();
    if (tab === 'users') loadAdminUsers();
    if (tab === 'payments') loadAdminPayments();
    if (tab === 'supplier') loadAdminSupplierSettings();
}

function refreshCurrentTab() {
    switchTab(currentTab);
}

// 3. Overview & Stats
async function loadAdminStats() {
    try {
        const res = await fetch('/api/admin/stats', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            renderDashboardOverview(data);
        }
    } catch (err) {
        console.error('Stats error:', err);
    }
}

function renderDashboardOverview(data) {
    const s = data.stats;
    document.getElementById('metric-revenue').innerText = `Rs. ${s.totalRevenue.toLocaleString()}`;
    document.getElementById('metric-orders').innerText = s.totalOrders;
    document.getElementById('metric-pending').innerText = s.pendingOrders;
    document.getElementById('metric-supplier-balance').innerText = `Rs. ${s.supplierBalance.toLocaleString()}`;

    // Render Recent orders
    const tbody = document.getElementById('overview-orders-tbody');
    if (!tbody) return;

    if (!data.recentOrders || data.recentOrders.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">No orders yet.</td></tr>';
        return;
    }

    tbody.innerHTML = data.recentOrders.map(o => `
        <tr>
            <td><strong style="color: var(--primary-cyan);">#${escapeHtml(o.id)}</strong></td>
            <td>${escapeHtml(o.user_name || 'Guest')} <br><small style="color: var(--text-dim);">${escapeHtml(o.user_phone || '')}</small></td>
            <td><strong>${escapeHtml(o.game_name)}</strong><br><small style="color: var(--text-muted);">${escapeHtml(o.package_name)}</small></td>
            <td><code>${escapeHtml(o.player_id)}</code></td>
            <td style="color: var(--accent-gold); font-weight: 700;">Rs. ${o.price}</td>
            <td><span style="text-transform: uppercase;">${escapeHtml(o.payment_method)}</span></td>
            <td><span class="status-badge status-${o.status}">${escapeHtml(o.status.toUpperCase())}</span></td>
            <td>
                <button class="btn btn-primary btn-sm" onclick="switchTab('orders')">Manage</button>
            </td>
        </tr>
    `).join('');
}

// 4. Orders Management
async function loadAdminOrders() {
    const status = document.getElementById('order-status-filter').value;
    const search = document.getElementById('order-search-input').value.trim();

    try {
        let url = `/api/admin/orders?status=${encodeURIComponent(status)}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;

        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        const tbody = document.getElementById('admin-orders-tbody');

        if (!data.success || data.orders.length === 0) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; padding: 30px;">No matching orders found.</td></tr>';
            return;
        }

        tbody.innerHTML = data.orders.map(o => `
            <tr>
                <td>
                    <strong style="color: var(--primary-cyan);">#${escapeHtml(o.id)}</strong><br>
                    <small style="color: var(--text-dim);">${new Date(o.created_at).toLocaleDateString()} ${new Date(o.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</small>
                </td>
                <td>
                    <strong>${escapeHtml(o.user_name || 'Guest')}</strong><br>
                    <small style="color: var(--text-muted);">${escapeHtml(o.user_phone || '')}</small>
                </td>
                <td>
                    <strong>${escapeHtml(o.game_name)}</strong><br>
                    <span style="color: var(--primary-blue); font-size: 0.8rem;">${escapeHtml(o.package_name)}</span>
                </td>
                <td>
                    <code>${escapeHtml(o.player_id)}</code>
                    ${o.server_id ? `<br><small style="color: var(--accent-gold);">Server: ${escapeHtml(o.server_id)}</small>` : ''}
                </td>
                <td style="color: var(--accent-gold); font-weight: 800;">Rs. ${o.price}</td>
                <td>
                    <small>Txn: <strong>${escapeHtml(o.transaction_code || 'None')}</strong></small><br>
                    ${o.screenshot_path ? `<button class="btn btn-outline btn-sm" style="padding: 3px 8px; font-size: 0.75rem;" onclick="viewProof('${o.screenshot_path}')">View Proof 🖼️</button>` : '<span style="color: var(--text-dim); font-size: 0.75rem;">No screenshot</span>'}
                </td>
                <td><span class="status-badge status-${o.status}">${escapeHtml(o.status.toUpperCase())}</span></td>
                <td>
                    ${o.supplier_order_id ? `<span style="color: var(--accent-green); font-size: 0.8rem;">${escapeHtml(o.supplier_status || 'OK')} (${escapeHtml(o.supplier_order_id)})</span>` : '<span style="color: var(--text-dim); font-size: 0.8rem;">Not Dispatched</span>'}
                </td>
                <td>
                    <div class="action-btns">
                        ${o.status !== 'completed' ? `
                            <button class="btn-icon" style="background: var(--accent-green); color: #fff;" onclick="updateOrderStatus('${o.id}', 'completed')" title="Approve & Complete">✓</button>
                            <button class="btn-icon" style="background: var(--primary-cyan); color: #000;" onclick="dispatchSupplierOrder('${o.id}')" title="Dispatch to Supplier API">⚡ API</button>
                            <button class="btn-icon" style="background: var(--accent-red); color: #fff;" onclick="updateOrderStatus('${o.id}', 'cancelled')" title="Cancel Order">&times;</button>
                        ` : '<span style="color: var(--accent-green); font-size: 0.8rem; font-weight: 700;">Completed ✓</span>'}
                    </div>
                </td>
            </tr>
        `).join('');
    } catch (err) {
        console.error('Fetch admin orders err:', err);
    }
}

async function updateOrderStatus(orderId, status) {
    const notes = prompt(`Update Order #${orderId} to '${status.toUpperCase()}'. Optional admin notes:`, '');
    if (notes === null) return; // User cancelled prompt

    try {
        const res = await fetch(`/api/admin/orders/${orderId}/status`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ status, admin_notes: notes })
        });
        const data = await res.json();
        if (data.success) {
            alert(`Order #${orderId} marked as ${status}!`);
            loadAdminOrders();
        } else {
            alert(data.error || 'Failed to update order');
        }
    } catch (err) {
        alert('Network error');
    }
}

async function dispatchSupplierOrder(orderId) {
    if (!confirm(`Are you sure you want to dispatch Order #${orderId} to the Gaming Supplier API?`)) return;

    try {
        const res = await fetch(`/api/admin/orders/${orderId}/dispatch-supplier`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            alert(`Success: ${data.message}`);
            loadAdminOrders();
        } else {
            alert(`Dispatch Error: ${data.error}`);
        }
    } catch (err) {
        alert('Supplier API request failed');
    }
}

function viewProof(path) {
    document.getElementById('proof-modal-img').src = path;
    document.getElementById('proof-modal').classList.add('active');
}

function closeProofModal() {
    document.getElementById('proof-modal').classList.remove('active');
}

// 5. Games Management
async function loadAdminGames() {
    try {
        const res = await fetch('/api/admin/games', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            cachedGames = data.games;
            const tbody = document.getElementById('admin-games-tbody');
            tbody.innerHTML = data.games.map(g => `
                <tr>
                    <td><img src="${g.image_url || '/assets/games/default.png'}" style="width: 32px; height: 32px; border-radius: 6px; object-fit: cover;"></td>
                    <td><strong>${escapeHtml(g.name)}</strong></td>
                    <td><code>${escapeHtml(g.slug)}</code></td>
                    <td>${escapeHtml(g.category)}</td>
                    <td>${escapeHtml(g.currency_name)}</td>
                    <td>${g.requires_server_id ? '<span style="color: var(--accent-gold);">Yes (Zone ID)</span>' : 'No'}</td>
                    <td><span class="status-badge status-${g.is_active ? 'completed' : 'failed'}">${g.is_active ? 'ACTIVE' : 'DISABLED'}</span></td>
                    <td>
                        <button class="btn btn-outline btn-sm" onclick="deleteGame('${g.id}', '${escapeHtml(g.name)}')">Delete</button>
                    </td>
                </tr>
            `).join('');

            // Also populate game selector in package modal
            const pkgSelect = document.getElementById('pkg-input-game');
            if (pkgSelect) {
                pkgSelect.innerHTML = data.games.map(g => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join('');
            }
        }
    } catch (err) {
        console.error('Fetch admin games err:', err);
    }
}

function openAddGameModal() {
    document.getElementById('game-input-name').value = '';
    document.getElementById('game-input-slug').value = '';
    document.getElementById('game-input-currency').value = 'Diamonds';
    document.getElementById('game-input-server-req').value = '0';
    document.getElementById('game-modal').classList.add('active');
}

function closeGameModal() {
    document.getElementById('game-modal').classList.remove('active');
}

async function saveGame() {
    const name = document.getElementById('game-input-name').value.trim();
    const slug = document.getElementById('game-input-slug').value.trim();
    const currency = document.getElementById('game-input-currency').value.trim();
    const serverReq = document.getElementById('game-input-server-req').value;
    const playerLabel = document.getElementById('game-input-player-label').value.trim();

    if (!name || !slug) {
        alert('Game name and slug are required');
        return;
    }

    try {
        const res = await fetch('/api/admin/games', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name,
                slug,
                currency_name: currency,
                requires_server_id: parseInt(serverReq),
                player_id_label: playerLabel
            })
        });
        const data = await res.json();
        if (data.success) {
            closeGameModal();
            loadAdminGames();
            alert('Game added successfully!');
        } else {
            alert(data.error || 'Failed to add game');
        }
    } catch (err) {
        alert('Network error');
    }
}

async function deleteGame(id, name) {
    if (!confirm(`Are you sure you want to delete ${name} and all its packages?`)) return;

    try {
        const res = await fetch(`/api/admin/games/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            loadAdminGames();
            alert('Game deleted.');
        }
    } catch (err) {
        alert('Delete failed');
    }
}

// 6. Packages Management
async function loadAdminPackages() {
    try {
        const res = await fetch('/api/admin/games', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            const tbody = document.getElementById('admin-packages-tbody');
            const allPkgs = [];
            data.games.forEach(g => {
                if (g.packages) {
                    g.packages.forEach(p => allPkgs.push({ ...p, game_name: g.name }));
                }
            });

            tbody.innerHTML = allPkgs.map(p => `
                <tr>
                    <td><strong>${escapeHtml(p.game_name)}</strong></td>
                    <td>${escapeHtml(p.name)}</td>
                    <td style="color: var(--accent-gold); font-weight: 800;">Rs. ${p.price}</td>
                    <td>${p.original_price ? `<span style="text-decoration: line-through; color: var(--text-dim);">Rs. ${p.original_price}</span>` : '-'}</td>
                    <td>${p.badge ? `<span class="pkg-badge">${escapeHtml(p.badge)}</span>` : '-'}</td>
                    <td><code>${escapeHtml(p.supplier_sku || '-')}</code></td>
                    <td>
                        <button class="btn btn-outline btn-sm" onclick="deletePackage('${p.id}')">Delete</button>
                    </td>
                </tr>
            `).join('');
        }
    } catch (err) {
        console.error('Fetch admin packages err:', err);
    }
}

function openAddPackageModal() {
    document.getElementById('pkg-input-name').value = '';
    document.getElementById('pkg-input-price').value = '';
    document.getElementById('pkg-input-orig-price').value = '';
    document.getElementById('pkg-input-badge').value = '';
    document.getElementById('pkg-input-sku').value = '';
    document.getElementById('package-modal').classList.add('active');
}

function closePackageModal() {
    document.getElementById('package-modal').classList.remove('active');
}

async function savePackage() {
    const gameId = document.getElementById('pkg-input-game').value;
    const name = document.getElementById('pkg-input-name').value.trim();
    const price = document.getElementById('pkg-input-price').value;
    const origPrice = document.getElementById('pkg-input-orig-price').value;
    const badge = document.getElementById('pkg-input-badge').value.trim();
    const sku = document.getElementById('pkg-input-sku').value.trim();

    if (!gameId || !name || !price) {
        alert('Please fill Game, Package Name, and Price.');
        return;
    }

    try {
        const res = await fetch('/api/admin/packages', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                game_id: parseInt(gameId),
                name,
                price: parseFloat(price),
                original_price: origPrice ? parseFloat(origPrice) : null,
                badge,
                supplier_sku: sku
            })
        });
        const data = await res.json();
        if (data.success) {
            closePackageModal();
            loadAdminPackages();
            alert('Package added successfully!');
        } else {
            alert(data.error || 'Failed to add package');
        }
    } catch (err) {
        alert('Network error');
    }
}

async function deletePackage(id) {
    if (!confirm('Are you sure you want to delete this package?')) return;

    try {
        const res = await fetch(`/api/admin/packages/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            loadAdminPackages();
            alert('Package removed.');
        }
    } catch (err) {
        alert('Delete failed');
    }
}

// 7. Customers
async function loadAdminUsers() {
    try {
        const res = await fetch('/api/admin/users', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        const tbody = document.getElementById('admin-users-tbody');

        tbody.innerHTML = data.users.map(u => `
            <tr>
                <td>#${u.id}</td>
                <td><strong>${escapeHtml(u.name)}</strong> ${u.role === 'admin' ? '<span style="color: var(--primary-pink); font-size: 0.75rem;">(ADMIN)</span>' : ''}</td>
                <td>${escapeHtml(u.email)}</td>
                <td>${escapeHtml(u.phone || '-')}</td>
                <td style="color: var(--accent-gold); font-weight: 700;">Rs. ${u.wallet_balance || 0}</td>
                <td>${u.order_count || 0}</td>
                <td>${new Date(u.created_at).toLocaleDateString()}</td>
                <td>
                    <button class="btn btn-primary btn-sm" onclick="adjustWalletBalance('${u.id}', '${escapeHtml(u.name)}')">+ Add Balance</button>
                </td>
            </tr>
        `).join('');
    } catch (err) {
        console.error('Fetch users err:', err);
    }
}

async function adjustWalletBalance(userId, userName) {
    const amount = prompt(`Add wallet balance (NPR) for ${userName}:`, '500');
    if (!amount || isNaN(amount)) return;

    try {
        const res = await fetch(`/api/admin/users/${userId}/balance`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ amount: parseFloat(amount), action: 'add' })
        });
        const data = await res.json();
        if (data.success) {
            alert(`Balance updated for ${userName}!`);
            loadAdminUsers();
        }
    } catch (err) {
        alert('Failed to update balance');
    }
}

// 8. Payment Accounts
async function loadAdminPayments() {
    try {
        const res = await fetch('/api/admin/payment-accounts', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        const container = document.getElementById('admin-payments-container');

        container.innerHTML = data.accounts.map(acc => `
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 20px;">
                <h4 style="color: var(--primary-cyan); font-size: 1.1rem; margin-bottom: 12px;">${escapeHtml(acc.title)}</h4>
                <div class="form-group">
                    <label class="form-label">Account Number / Phone</label>
                    <input type="text" class="form-input" id="pay-acc-${acc.id}" value="${escapeHtml(acc.account_number || '')}">
                </div>
                <div class="form-group">
                    <label class="form-label">Instructions Text</label>
                    <textarea class="form-input" id="pay-inst-${acc.id}" rows="3">${escapeHtml(acc.instructions || '')}</textarea>
                </div>
                <button class="btn btn-primary btn-sm" style="margin-top: 10px;" onclick="savePaymentAccount('${acc.id}')">Update ${escapeHtml(acc.title)} 💾</button>
            </div>
        `).join('');
    } catch (err) {
        console.error('Fetch admin payments err:', err);
    }
}

async function savePaymentAccount(id) {
    const num = document.getElementById(`pay-acc-${id}`).value.trim();
    const inst = document.getElementById(`pay-inst-${id}`).value.trim();

    try {
        const res = await fetch(`/api/admin/payment-accounts/${id}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ account_number: num, instructions: inst })
        });
        const data = await res.json();
        if (data.success) {
            alert('Payment settings saved!');
        }
    } catch (err) {
        alert('Failed to save payment settings');
    }
}

// 9. Supplier API Settings
async function loadAdminSupplierSettings() {
    try {
        const res = await fetch('/api/admin/supplier-settings', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success && data.settings) {
            const s = data.settings;
            document.getElementById('supplier-provider-name').value = s.provider_name || '';
            document.getElementById('supplier-base-url').value = s.base_url || '';
            document.getElementById('supplier-merchant-id').value = s.merchant_id || '';
            document.getElementById('supplier-api-key').value = s.api_key || '';
            document.getElementById('supplier-auto-dispatch').value = s.auto_dispatch ? '1' : '0';
            document.getElementById('supplier-mock-mode').value = s.mock_mode ? '1' : '0';
        }
    } catch (err) {
        console.error('Load supplier settings err:', err);
    }
}

async function saveSupplierSettings() {
    const provider_name = document.getElementById('supplier-provider-name').value.trim();
    const base_url = document.getElementById('supplier-base-url').value.trim();
    const merchant_id = document.getElementById('supplier-merchant-id').value.trim();
    const api_key = document.getElementById('supplier-api-key').value.trim();
    const auto_dispatch = parseInt(document.getElementById('supplier-auto-dispatch').value);
    const mock_mode = parseInt(document.getElementById('supplier-mock-mode').value);

    try {
        const res = await fetch('/api/admin/supplier-settings', {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ provider_name, base_url, merchant_id, api_key, auto_dispatch, mock_mode })
        });
        const data = await res.json();
        if (data.success) {
            alert('Supplier API Settings saved successfully!');
        } else {
            alert('Failed to save settings');
        }
    } catch (err) {
        alert('Network error');
    }
}

async function checkSupplierBalance() {
    try {
        const res = await fetch('/api/admin/supplier-balance', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (data.success) {
            alert(`[${data.provider}] ${data.mode}\nAvailable Balance: Rs. ${data.balance.toLocaleString()} ${data.currency}\nStatus: ${data.message}`);
        } else {
            alert(`Error checking balance: ${data.error}`);
        }
    } catch (err) {
        alert('API balance check failed');
    }
}

// Helpers
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
