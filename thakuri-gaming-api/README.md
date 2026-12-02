# 🎮 THAKURI TOPUP CENTER100 - Official Gaming Top-Up Platform

नेपालको सबैभन्दा भरपर्दो र व्यावसायिक गेमिङ टप-अप प्लेटफर्म **THAKURI TOPUP CENTER100** को पूर्ण Source Code र Backend Engine।

---

## 🌟 प्रमुख विशेषताहरू (Key Features)

### १. Homepage & Gaming UI
- **Cyberpunk / Neon Gaming Theme**: Dark gaming aesthetic with neon cyan (`#00f2fe`), electric pink (`#ff007f`), र gold accents।
- **Dynamic Header & Brand Logo**: SVG format मा `THAKURI TOPUP CENTER100` लोगो।
- **Live Announcement Ticker**: अफर तथा नयाँ सूचनाहरूको लाइभ स्ट्रिम।
- **Quick Track Bar**: ग्राहकले सिधै होमपेजबाट आफ्नो Order ID वा Transaction Code राखेर स्थिति जाँच्न सक्ने।
- **Mobile Responsive**: मोबाइल, ट्याब्लेट र कम्प्युटर सबै स्क्रिनमा तीव्र गतिको अनुकूलन।

### २. Games Section
- **Free Fire**: 115 Diamonds देखि 2530 Diamonds, Weekly Lite, Weekly, Monthly Membership र Complete Level Up Pass।
- **PUBG Mobile**: 60 UC देखि 8100 UC, Royale Pass, Elite Plus।
- **Mobile Legends**: 86 Diamonds देखि 2195 Diamonds, Weekly Diamond Pass, Twilight Pass (User ID + Zone/Server ID)।
- **Roblox**: 80 Robux देखि 4500 Robux प्याकेजहरू।
- **Clash of Clans**: 80 Gems देखि 2500 Gems र Season Gold Pass।
- **Genshin Impact**: Genesis Crystals र Blessing of the Welkin Moon।
- **Any Other Game**: Admin Dashboard बाट १-क्लिकमा नयाँ गेम र प्याकेज थप्न सकिने।

### ३. Top-Up Wizard & Order System
- **Dynamic Package Selector**: Price, Original Price, Discount, र Badges (STARTER, POPULAR, HOT DEAL, BEST VALUE)।
- **Smart ID Detection**: गेम अनुसार Player ID / Server ID को लेबल, गाइड टेक्स्ट र इनपुट स्वतः परिवर्तन हुने।
- **Real-Time Order Tracking**: `Pending` (पर्खाइमा), `Processing` (प्रक्रियामा), `Completed` (सम्पन्न), `Failed / Cancelled` (रद्द)।
- **Instant Order Confirmation**: अर्डर प्लेस हुनासाथ Order ID (उदा: `TK-100891`) सहितको रसिद मोडल।

### ४. Payment System
- **eSewa Nepal**: 9717877741, स्क्यान गर्न मिल्ने eSewa QR Code र स्पष्ट निर्देशन।
- **Khalti Digital Wallet**: 9717877741, स्क्यान गर्न मिल्ने Khalti QR Code।
- **Mobile Banking / Fonepay**: सबै नेपाली बैंकहरू (Nabil, Global IME, NIC Asia, आदि) बाट सिधै QR स्क्यान वा खाता ट्रान्सफर।
- **User Wallet Balance**: दर्ता भएका ग्राहकहरूका लागि १-क्लिक इन्स्ट्यान्ट टप-अप।
- **Payment Screenshot Upload**: भुक्तानीको प्रमाण (Receipt) अपलोड र Admin बाट जाँच।
- **Automatic Payment Verification**: दोहोरिएको ट्रान्ज्याक्सन कोड रोक्ने र स्वचालित भेरिफिकेसन इन्डपोइन्ट।

### ५. User Account (Customer Dashboard)
- **Customer Registration & Login**: सुरक्षित पासवर्ड ह्यास (Scrypt + Salt) र JWT Token।
- **Profile & Wallet View**: ग्राहकको व्यक्तिगत विवरण र वालेट ब्यालेन्स।
- **Order History**: विगतमा गरिएका सबै टप-अप अर्डरहरूको विवरण र स्थिति।

### ६. Admin Dashboard (`/admin`)
- **सुरक्षित लगइन**: केवल `admin` रोल भएका प्रयोगकर्ताहरूका लागि मात्र पहुँच।
- **Metrics & Stats**: कुल राजस्व (Total Revenue), कुल अर्डर, पेन्डिङ अर्डर र सप्लायर ब्यालेन्स।
- **Customer Orders Management**:
  - अर्डरहरू हेर्ने, खोज्ने (Search) र फिल्टर गर्ने।
  - ग्राहकले पठाएको Payment Screenshot हेर्ने।
  - अर्डरको स्थिति परिवर्तन (Accept, Complete, Cancel) र Admin Note लेख्ने।
  - १-क्लिकमा सप्लायर API मा पठाउने (`API Dispatch`).
- **Games & Packages CRUD**: नयाँ गेम थप्ने, नाम/स्लग फेर्ने, Server ID आवश्यक पर्ने/नपर्ने बनाउने, प्याकेज र मूल्य अपडेट गर्ने।
- **Customer Wallet Management**: ग्राहकको वालेट ब्यालेन्स थप्ने वा मिलाउने।
- **Payment Accounts Config**: eSewa, Khalti, Bank को नम्बर, नाम र निर्देशन Admin बाटै फेर्न मिल्ने।
- **1-Click Database Backup**: डाटाबेसको पूर्ण ब्याकअप `.db` फाइल तुरुन्तै डाउनलोड गर्ने सुविधा।

### ७. Gaming Supplier API System
- **Supplier Integration**: SmileOne, UniPin, Codashop, MoGold वा कुनै पनि Custom Gaming API जोड्न सकिने मोड्युलर आर्किटेक्चर (`services/supplier_service.js`)।
- **Live Balance Checker**: सप्लायर API मा रहेको मौज्दात ब्यालेन्स १-क्लिकमा जाँच्ने सुविधा।
- **Auto-Dispatch Switch**: अर्डर आउनासाथ सिधै अटोमेटिक टप-अप हुने वा पहिले Admin ले हेरेर पठाउने मोड छान्ने सुविधा।
- **Sandbox / Mock Simulator**: वास्तविक पैसा खर्च नगरी सुरक्षित रूपमा अर्डर परीक्षण गर्न सकिने Mock मोड।

### ८. Contact & Social Media
- **WhatsApp Support**: `9717877741` (Floating Button + Direct Link)
- **Facebook**: `THAKURITOPUPCENTER100`
- **TikTok**: `THAKURITOPUPCENTER100`
- **Phone**: `9717877741`

---

## 🚀 परियोजना कसरी चलाउने (How to Run)

### आवश्यकता (Requirements):
- **Node.js**: v20 वा v22+ (सिफारिस: Node.js 22 LTS)

### १. सर्भर सुरु गर्नुहोस् (Start Server):
कमान्ड प्रम्प्ट (Terminal/PowerShell) मा:
```bash
npm start
```
वा
```bash
node server.js
```

### २. वेबसाइट खोल्नुहोस् (Open in Browser):
- **Customer Website**: [http://localhost:3000](http://localhost:3000)
- **Admin Dashboard**: [http://localhost:3000/admin](http://localhost:3000/admin)

### ३. डिफल्ट एडमिन लगइन (Default Admin Credentials):
- **Email**: `admin@thakuri.com`
- **Password**: `Admin@12345`

### ४. डिफल्ट डेमो ग्राहक लगइन (Demo Customer Credentials):
- **Email**: `gamer@thakuri.com`
- **Password**: `Gamer@123`

---

## 📁 प्रोजेक्ट संरचना (Project Directory Structure)

```text
thakuri-gaming-api/
├── database/
│   ├── db.js                 # SQLite Database initialization, schemas & auto-seeding
│   └── thakuri_gaming.db     # SQLite Database file (WAL mode enabled)
├── public/
│   ├── assets/
│   │   ├── games/            # Game SVG icons (freefire, pubg, mlbb, roblox, coc, genshin)
│   │   ├── qr/               # Payment QR codes (eSewa, Khalti, Fonepay)
│   │   ├── logo.svg          # Official THAKURI TOPUP CENTER100 Logo
│   │   └── demo-receipt.png  # Demo screenshot proof
│   ├── css/
│   │   └── style.css         # Complete Gaming Theme Stylesheet
│   ├── js/
│   │   ├── app.js            # Customer Frontend Application Logic
│   │   └── admin.js          # Admin Dashboard Application Logic
│   ├── index.html            # Customer Front-Facing Website
│   └── admin.html            # Admin Control Portal
├── routes/
│   ├── admin.js              # Admin API routes (Stats, Orders, Games, Packages, Users, Backup)
│   ├── auth.js               # User & Admin Registration/Login routes
│   ├── games.js              # Games and Packages public routes
│   ├── orders.js             # Order placement, tracking & history routes
│   └── payment.js            # Payment gateways and auto-verify routes
├── services/
│   ├── auth_service.js       # JWT creation, verification & RBAC middlewares
│   └── supplier_service.js   # Gaming Supplier API engine & balance checking
├── uploads/                  # Customer Payment Screenshot uploads directory
├── package.json              # Project dependencies and startup scripts
├── server.js                 # Express HTTP Server entry point
├── test_system.js            # 27/27 End-to-End Automated Verification Suite
└── README.md                 # Complete Documentation & Guide
```

---

## 🌐 डोमेन र होस्टिङ सेटअप गाइड (Domain & Hosting Setup Guide)

तपाईंको वेबसाइटलाई इन्टरनेटमा लाइभ बनाउन (Live Deployment) का लागि तलका विकल्पहरू प्रयोग गर्न सक्नुहुन्छ:

### विकल्प १: Cloud VPS (DigitalOcean / Linode / Hostinger VPS) - सिफारिस गरिएको
1. **Ubuntu 22.04 / 24.04 सर्भर बनाउनुहोस्।**
2. **Node.js 22 LTS र PM2 इन्स्टल गर्नुहोस्:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   sudo npm install -g pm2
   ```
3. **यो प्रोजेक्ट सर्भरमा अपलोड गर्नुहोस् (`/var/www/thakuri-topup`) र सुरु गर्नुहोस्:**
   ```bash
   cd /var/www/thakuri-topup
   npm install
   pm2 start server.js --name "thakuri-topup"
   pm2 startup
   pm2 save
   ```
4. **Nginx Reverse Proxy र Cloudflare SSL जोड्नुहोस्:**
   ```nginx
   server {
       server_name yourdomain.com www.yourdomain.com;

       location / {
           proxy_pass http://localhost:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
       }
   }
   ```
5. **Certbot बाट Free SSL सक्रिय गर्नुहोस्:**
   ```bash
   sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
   ```

### विकल्प २: cPanel Node.js Selector
- धेरै नेपाली होस्टिङ कम्पनीहरूले cPanel मा "Setup Node.js App" को सुविधा दिन्छन्।
- Node.js Version: `20.x` वा `22.x` छान्नुहोस्।
- Application root: `public_html` वा `thakuri-gaming-api`
- Application startup file: `server.js`
- NPM Install थिच्नुहोस् र "Run JS Script" बाट सुरु गर्नुहोस्।

---

## 🔒 सुरक्षा र ब्याकअप (Security & Backup)
- **Scrypt Cryptographic Hashing**: पासवर्डहरू कहिल्यै पनि Plain Text मा बस्दैनन्।
- **JWT (JSON Web Token)**: सुरक्षित सत्र र प्रमाणीकरण।
- **1-Click Database Backup**: Admin Dashboard को Sidebar मा रहेको `💾 1-Click Backup DB` थिचेर कुनै पनि समय डाटाबेस सुरक्षित राख्न सक्नुहुन्छ।

---

## 📞 प्राविधिक सहयोग (Support & Contact)
- **WhatsApp**: 9717877741
- **Facebook**: THAKURITOPUPCENTER100
- **TikTok**: THAKURITOPUPCENTER100
- **Owner & Administrator**: NIRAJ THAKURI
