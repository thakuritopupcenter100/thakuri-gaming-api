# THAKURI TOPUP CENTER100 — React Frontend

यो project को React.js frontend छ। Backend API `thakuri-gaming-api` folder मा छ।

## Project Structure

```
thakuri-gaming-frontend/   ← React Frontend (Vite)
├── src/
│   ├── App.jsx            ← Main router
│   ├── main.jsx           ← Entry point
│   ├── index.css          ← Global gaming CSS theme
│   ├── context/
│   │   ├── AuthContext.jsx     ← User auth state
│   │   └── ToastContext.jsx    ← Toast notifications
│   ├── components/
│   │   ├── Navbar.jsx          ← Header + announcement bar
│   │   ├── Footer.jsx          ← Site footer
│   │   ├── AuthModal.jsx       ← Login/Register modal
│   │   ├── TopupModal.jsx      ← Game top-up wizard
│   │   └── UserProfileModal.jsx← User profile + orders
│   └── pages/
│       ├── HomePage.jsx        ← Main page
│       └── admin/
│           ├── AdminDashboard.jsx ← Stats overview
│           ├── AdminOrders.jsx    ← Order management
│           ├── AdminGames.jsx     ← Game/package management
│           ├── AdminUsers.jsx     ← User management
│           └── AdminSettings.jsx  ← Platform settings
├── vite.config.js         ← Vite + API proxy config
└── index.html

thakuri-gaming-api/        ← Express.js Backend (port 5000)
```

## कसरी चलाउने (How to Run)

### 1. Backend Server (port 5000)
```bash
cd thakuri-gaming-api
npm start
```

### 2. React Frontend (port 3000)
```bash
cd thakuri-gaming-frontend
npm run dev
```

Frontend opens at: **http://localhost:3000**  
Admin panel: **http://localhost:3000/admin**
