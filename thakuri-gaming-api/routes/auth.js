const express = require('express');
const router = express.Router();
const { User, Order, getNextSequence, hashPassword, verifyPassword } = require('../database/db');
const { generateToken, authMiddleware } = require('../services/auth_service');
const { createRateLimiter } = require('../utils/rateLimiter');

const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many login attempts.'
});

const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many registration attempts.'
});

// Register
router.post('/register', registerLimiter, async (req, res) => {
    try {
        const { name, email, phone, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ success: false, error: 'Name, email, and password are required.' });
        }

        if (password.length < 6) {
            return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
        }

        const normalizedEmail = email.toLowerCase().trim();

        // Check duplicate
        const existing = await User.findOne({ email: normalizedEmail });
        if (existing) {
            return res.status(400).json({ success: false, error: 'Email is already registered. Please login.' });
        }

        const { hash, salt } = hashPassword(password);
        const userId = await getNextSequence('user_id');

        const newUser = await User.create({
            id: userId,
            name: name.trim(),
            email: normalizedEmail,
            phone: phone ? phone.trim() : '',
            password_hash: hash,
            salt: salt,
            role: 'user',
            wallet_balance: 0.0,
            status: 'active'
        });

        const userData = {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
            phone: newUser.phone,
            role: newUser.role,
            wallet_balance: newUser.wallet_balance
        };

        const token = generateToken(userData);

        res.json({
            success: true,
            message: 'User registered successfully!',
            token,
            user: userData
        });
    } catch (err) {
        console.error('Register error:', err);
        res.status(500).json({ success: false, error: 'Internal server error during registration.' });
    }
});

// Login
router.post('/login', loginLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ success: false, error: 'Email and password are required.' });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const user = await User.findOne({ email: normalizedEmail });

        if (!user) {
            return res.status(401).json({ success: false, error: 'Invalid email or password.' });
        }

        if (user.status !== 'active') {
            return res.status(403).json({ success: false, error: 'Your account has been deactivated. Please contact support.' });
        }

        const isMatch = verifyPassword(password, user.password_hash, user.salt);
        if (!isMatch) {
            return res.status(401).json({ success: false, error: 'Invalid email or password.' });
        }

        const userData = {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role,
            wallet_balance: user.wallet_balance
        };

        const token = generateToken(userData);

        res.json({
            success: true,
            message: 'Login successful!',
            token,
            user: userData
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ success: false, error: 'Internal server error during login.' });
    }
});

// Get Current User Profile
router.get('/profile', authMiddleware, async (req, res) => {
    try {
        const user = await User.findOne({ id: req.user.id });

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found.' });
        }

        const userOrders = await Order.find({ user_id: user.id });
        const totalOrders = userOrders.length;
        const totalSpent = userOrders
            .filter(o => o.status === 'completed')
            .reduce((sum, o) => sum + (o.price || 0), 0);
        const pendingOrders = userOrders.filter(o => o.status === 'pending').length;

        res.json({
            success: true,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                role: user.role,
                wallet_balance: user.wallet_balance,
                created_at: user.created_at
            },
            stats: {
                total_orders: totalOrders,
                total_spent: totalSpent,
                pending_orders: pendingOrders
            }
        });
    } catch (err) {
        console.error('Profile error:', err);
        res.status(500).json({ success: false, error: 'Internal server error.' });
    }
});

// Update Profile
router.put('/profile', authMiddleware, async (req, res) => {
    try {
        const { name, phone, password } = req.body;
        const userId = req.user.id;

        const updateData = {};
        if (name) updateData.name = name.trim();
        if (phone !== undefined) updateData.phone = phone.trim();

        if (password) {
            if (password.length < 6) {
                return res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
            }
            const { hash, salt } = hashPassword(password);
            updateData.password_hash = hash;
            updateData.salt = salt;
        }

        const updatedUser = await User.findOneAndUpdate(
            { id: userId },
            { $set: updateData },
            { returnDocument: 'after' }
        );

        res.json({
            success: true,
            message: 'Profile updated successfully!',
            user: {
                id: updatedUser.id,
                name: updatedUser.name,
                email: updatedUser.email,
                phone: updatedUser.phone,
                role: updatedUser.role,
                wallet_balance: updatedUser.wallet_balance
            }
        });
    } catch (err) {
        console.error('Update profile error:', err);
        res.status(500).json({ success: false, error: 'Failed to update profile.' });
    }
});

module.exports = router;
