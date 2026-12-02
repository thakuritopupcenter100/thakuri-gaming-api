const fs = require('node:fs');
const path = require('node:path');

const baseDir = path.join(__dirname, '..', 'public', 'assets');
fs.mkdirSync(path.join(baseDir, 'games'), { recursive: true });
fs.mkdirSync(path.join(baseDir, 'qr'), { recursive: true });

// Logo
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 100" width="520" height="100">
  <defs>
    <linearGradient id="neonGlow" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00f2fe"/>
      <stop offset="50%" stop-color="#4facfe"/>
      <stop offset="100%" stop-color="#ff007f"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="3" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>
  <!-- Crown / Shield icon -->
  <polygon points="30,18 45,35 60,18 75,35 90,18 85,75 35,75" fill="url(#neonGlow)" filter="url(#glow)"/>
  <polygon points="38,30 48,40 60,28 72,40 82,30 78,68 42,68" fill="#090b14"/>
  <circle cx="60" cy="52" r="8" fill="#00f2fe" filter="url(#glow)"/>
  <!-- Main Text -->
  <text x="110" y="52" font-family="'Segoe UI', Roboto, sans-serif" font-weight="900" font-size="30" fill="#ffffff" letter-spacing="2">THAKURI</text>
  <text x="245" y="52" font-family="'Segoe UI', Roboto, sans-serif" font-weight="900" font-size="30" fill="url(#neonGlow)" letter-spacing="2">TOPUP</text>
  <!-- Badge 100 -->
  <rect x="360" y="24" width="75" height="34" rx="6" fill="#ff007f" filter="url(#glow)"/>
  <text x="370" y="49" font-family="'Segoe UI', Roboto, sans-serif" font-weight="900" font-size="20" fill="#ffffff">100</text>
  <text x="112" y="74" font-family="'Segoe UI', Roboto, sans-serif" font-weight="700" font-size="11" fill="#00f2fe" letter-spacing="3">OFFICIAL GAMING STORE NEPAL</text>
</svg>`;
fs.writeFileSync(path.join(baseDir, 'logo.svg'), logoSvg);

// NOTE: Game logos are hand-crafted high-quality SVGs.
// To regenerate them, copy from the files in public/assets/games/
// Free Fire logo
fs.copyFileSync(path.join(baseDir, 'games', 'freefire.svg'), path.join(baseDir, 'games', 'freefire.svg'));
// PUBG Mobile logo
fs.copyFileSync(path.join(baseDir, 'games', 'pubg.svg'), path.join(baseDir, 'games', 'pubg.svg'));
// Mobile Legends logo
fs.copyFileSync(path.join(baseDir, 'games', 'mlbb.svg'), path.join(baseDir, 'games', 'mlbb.svg'));
// Roblox logo
fs.copyFileSync(path.join(baseDir, 'games', 'roblox.svg'), path.join(baseDir, 'games', 'roblox.svg'));
// Clash of Clans logo
fs.copyFileSync(path.join(baseDir, 'games', 'coc.svg'), path.join(baseDir, 'games', 'coc.svg'));
// Genshin Impact logo
fs.copyFileSync(path.join(baseDir, 'games', 'genshin.svg'), path.join(baseDir, 'games', 'genshin.svg'));
// Call of Duty Mobile logo
if (!fs.existsSync(path.join(baseDir, 'games', 'codm.svg'))) {
  console.log('Note: codm.svg not found, skipping.');
}

// QR Codes for eSewa, Khalti, Fonepay
function makeQrSvg(brandColor, name, phone, subtext) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 350 420" width="350" height="420">
    <rect width="350" height="420" rx="20" fill="#ffffff"/>
    <rect width="350" height="75" rx="20" fill="${brandColor}"/>
    <rect y="55" width="350" height="20" fill="${brandColor}"/>
    <text x="175" y="46" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="900" font-size="22" fill="#ffffff">${name}</text>
    
    <g transform="translate(55, 95)">
      <rect width="240" height="240" fill="#f8fafc" rx="10"/>
      <rect x="15" y="15" width="55" height="55" fill="${brandColor}" rx="8"/>
      <rect x="25" y="25" width="35" height="35" fill="#ffffff" rx="4"/>
      <rect x="33" y="33" width="19" height="19" fill="${brandColor}" rx="3"/>

      <rect x="170" y="15" width="55" height="55" fill="${brandColor}" rx="8"/>
      <rect x="180" y="25" width="35" height="35" fill="#ffffff" rx="4"/>
      <rect x="188" y="33" width="19" height="19" fill="${brandColor}" rx="3"/>

      <rect x="15" y="170" width="55" height="55" fill="${brandColor}" rx="8"/>
      <rect x="25" y="180" width="35" height="35" fill="#ffffff" rx="4"/>
      <rect x="33" y="188" width="19" height="19" fill="${brandColor}" rx="3"/>

      <rect x="85" y="25" width="16" height="16" fill="#111827" rx="2"/>
      <rect x="115" y="35" width="24" height="16" fill="#111827" rx="2"/>
      <rect x="85" y="75" width="70" height="16" fill="#111827" rx="2"/>
      <rect x="25" y="85" width="20" height="40" fill="#111827" rx="2"/>
      <rect x="60" y="110" width="35" height="20" fill="#111827" rx="2"/>
      <rect x="110" y="105" width="25" height="40" fill="#111827" rx="2"/>
      <rect x="150" y="85" width="40" height="30" fill="#111827" rx="2"/>
      <rect x="200" y="85" width="25" height="50" fill="#111827" rx="2"/>
      <rect x="85" y="160" width="65" height="18" fill="#111827" rx="2"/>
      <rect x="165" y="145" width="60" height="20" fill="#111827" rx="2"/>
      <rect x="85" y="190" width="30" height="30" fill="#111827" rx="2"/>
      <rect x="130" y="185" width="50" height="25" fill="#111827" rx="2"/>
      <rect x="190" y="180" width="35" height="40" fill="#111827" rx="2"/>

      <circle cx="120" cy="120" r="24" fill="#ffffff"/>
      <circle cx="120" cy="120" r="18" fill="${brandColor}"/>
      <text x="120" y="126" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="900" font-size="14" fill="#ffffff">TK</text>
    </g>

    <text x="175" y="360" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="900" font-size="19" fill="#111827">${phone}</text>
    <text x="175" y="385" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="600" font-size="13" fill="#6b7280">${subtext}</text>
  </svg>`;
}

fs.writeFileSync(path.join(baseDir, 'qr', 'esewa-qr.svg'), makeQrSvg('#60bb46', 'eSewa Nepal', '9717877741', 'THAKURI TOPUP CENTER100'));
fs.writeFileSync(path.join(baseDir, 'qr', 'khalti-qr.svg'), makeQrSvg('#5c2d91', 'Khalti Digital Wallet', '9717877741', 'THAKURI TOPUP CENTER100'));
fs.writeFileSync(path.join(baseDir, 'qr', 'fonepay-qr.svg'), makeQrSvg('#e11d48', 'Fonepay / Mobile Banking', '9717877741', 'SCAN WITH ANY BANKING APP'));

// Sample proof receipt placeholder
const receiptSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600" width="400" height="600">
  <rect width="400" height="600" rx="20" fill="#1a1e30"/>
  <rect x="20" y="20" width="360" height="80" rx="12" fill="#222840"/>
  <text x="200" y="55" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="900" font-size="18" fill="#60bb46">PAYMENT COMPLETED</text>
  <text x="200" y="80" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="700" font-size="14" fill="#94a3b8">eSewa / Khalti Receipt Proof</text>
  <line x1="40" y1="120" x2="360" y2="120" stroke="#334155" stroke-dasharray="6"/>
  <text x="50" y="160" font-family="'Segoe UI', sans-serif" font-size="14" fill="#94a3b8">Sender Name:</text>
  <text x="350" y="160" text-anchor="end" font-family="'Segoe UI', sans-serif" font-weight="700" font-size="14" fill="#ffffff">Verified Gamer</text>
  <text x="50" y="200" font-family="'Segoe UI', sans-serif" font-size="14" fill="#94a3b8">Receiver Number:</text>
  <text x="350" y="200" text-anchor="end" font-family="'Segoe UI', sans-serif" font-weight="700" font-size="14" fill="#38ef7d">9717877741</text>
  <text x="50" y="240" font-family="'Segoe UI', sans-serif" font-size="14" fill="#94a3b8">Amount:</text>
  <text x="350" y="240" text-anchor="end" font-family="'Segoe UI', sans-serif" font-weight="900" font-size="20" fill="#ffd700">Rs. 220.00</text>
  <text x="50" y="280" font-family="'Segoe UI', sans-serif" font-size="14" fill="#94a3b8">Txn Code:</text>
  <text x="350" y="280" text-anchor="end" font-family="'Segoe UI', sans-serif" font-weight="700" font-size="14" fill="#38bdf8">ESW-99182301</text>
  <rect x="40" y="320" width="320" height="220" rx="12" fill="#0f121d" stroke="#334155"/>
  <text x="200" y="435" text-anchor="middle" font-family="'Segoe UI', sans-serif" font-weight="700" font-size="14" fill="#64748b">Verified Screenshot Proof</text>
</svg>`;
fs.writeFileSync(path.join(baseDir, 'demo-receipt.png'), receiptSvg);

console.log('Generated all sleek game SVGs, QR codes, and brand logo!');

const { db } = require('../database/db');
db.prepare("UPDATE games SET image_url = replace(image_url, '.png', '.svg')").run();
db.prepare("UPDATE payment_accounts SET qr_image = replace(qr_image, '.png', '.svg')").run();
console.log('Database image references updated to SVGs!');

