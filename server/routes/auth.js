import express from 'express';
import crypto from 'node:crypto';
import { db } from '../db.js';
import {
  hashPassword,
  verifyPassword,
  hashPin,
  verifyPin,
  signToken,
  sanitizeUser,
  requireAuth,
  rateLimit,
  getPinLockoutRemainingSec,
  recordPinFailure,
  clearPinFailures,
  getSubscriptionStatus,
} from '../auth.js';
import { validatePinStrength } from '../validation.js';

const router = express.Router();
const authLimiter = rateLimit({ windowMs: 60000, max: 20, message: 'Too many sign-in attempts. Please wait a minute.' });

function slugify(text) {
  return String(text || 'restaurant')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'restaurant';
}

// POST /api/auth/login
router.post('/login', authLimiter, (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND active = 1').get(email.trim());
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(user.restaurant_id);
  const token = signToken({ userId: user.id, restaurantId: user.restaurant_id, role: user.role });
  res.json({ token, user: sanitizeUser(user), restaurant });
});

// POST /api/auth/demo — Instant demo access
router.post('/demo', authLimiter, (req, res) => {
  const role = req.body?.role || 'owner';
  const restaurant =
    db.prepare("SELECT * FROM restaurants WHERE slug = 'harbour-road-kitchen' OR slug = 'spice-ember' ORDER BY id ASC LIMIT 1").get() ||
    db.prepare('SELECT * FROM restaurants ORDER BY id ASC LIMIT 1').get();
  if (!restaurant) {
    return res.status(404).json({ error: 'No demo workspace found' });
  }
  const user =
    db.prepare('SELECT * FROM users WHERE restaurant_id = ? AND role = ? AND active = 1').get(restaurant.id, role) ||
    db.prepare('SELECT * FROM users WHERE restaurant_id = ? AND active = 1 ORDER BY id ASC LIMIT 1').get(restaurant.id);
  const token = signToken({ userId: user.id, restaurantId: restaurant.id, role: user.role });
  res.json({ token, user: sanitizeUser(user), restaurant });
});

// POST /api/auth/register — SaaS workspace signup
router.post('/register', authLimiter, (req, res) => {
  const { restaurantName, ownerName, email, password, cuisine, currencySymbol, upiId, phone, plan } = req.body || {};
  const validPlan = ['starter', 'growth', 'pro'].includes(plan) ? plan : 'starter';
  if (!restaurantName || !ownerName || !email || !password) {
    return res.status(400).json({ error: 'Restaurant name, your name, email, and password are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  const existingEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email.trim());
  if (existingEmail) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  let slug = slugify(restaurantName);
  const existingSlug = db.prepare('SELECT id FROM restaurants WHERE slug = ?').get(slug);
  if (existingSlug) slug = `${slug}-${Math.floor(100 + Math.random() * 899)}`;

  const restRes = db.prepare(`
    INSERT INTO restaurants (name, slug, cuisine, email, phone, currency, currency_symbol, upi_id, upi_name, plan)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    restaurantName.trim(),
    slug,
    cuisine?.trim() || 'Indian & Local',
    email.trim(),
    phone?.trim() || '',
    currencySymbol === '$' ? 'USD' : currencySymbol === '€' ? 'EUR' : 'INR',
    currencySymbol || '₹',
    upiId?.trim() || '',
    restaurantName.trim(),
    validPlan
  );
  const rid = Number(restRes.lastInsertRowid);

  // Starter tables & categories so new SaaS workspace is immediately usable
  const insertTable = db.prepare('INSERT INTO dining_tables (restaurant_id, code, name, zone, capacity) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 6; i++) {
    insertTable.run(rid, `T-0${i}`, `Table ${i}`, i <= 4 ? 'Main Hall' : 'Patio', i <= 2 ? 2 : 4);
  }
  const c1 = db.prepare('INSERT INTO menu_categories (restaurant_id, name, icon, sort_order) VALUES (?, ?, ?, 1)').run(rid, 'Starters', 'Flame').lastInsertRowid;
  const c2 = db.prepare('INSERT INTO menu_categories (restaurant_id, name, icon, sort_order) VALUES (?, ?, ?, 2)').run(rid, 'Mains', 'Utensils').lastInsertRowid;
  const c3 = db.prepare('INSERT INTO menu_categories (restaurant_id, name, icon, sort_order) VALUES (?, ?, ?, 3)').run(rid, 'Drinks', 'CupSoda').lastInsertRowid;

  const insertItem = db.prepare(`
    INSERT INTO menu_items (restaurant_id, category_id, name, description, price, cost_price, dietary, is_bestseller, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertItem.run(rid, Number(c1), 'Chilli Paneer', 'Edit or replace in Menu Manager', 240, 80, 'veg', 1, 1);
  insertItem.run(rid, Number(c2), 'Chicken Curry', 'Available for dine-in QR, POS & delivery', 390, 140, 'non_veg', 1, 2);
  insertItem.run(rid, Number(c3), 'Fresh Lime Soda', 'Sweet or salted', 140, 35, 'vegan', 0, 3);

  const userRes = db.prepare(`
    INSERT INTO users (restaurant_id, name, email, password_hash, role, pin)
    VALUES (?, ?, ?, ?, 'owner', ?)
  `).run(rid, ownerName.trim(), email.trim().toLowerCase(), hashPassword(password), '');

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userRes.lastInsertRowid));
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(rid);
  const token = signToken({ userId: user.id, restaurantId: rid, role: user.role });

  res.status(201).json({ token, user: sanitizeUser(user), restaurant });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user, restaurant: req.restaurant, subscription: getSubscriptionStatus(req.restaurant) });
});

// POST /api/auth/switch-role — Protected staff switch (PIN required when switching to another/higher role)
router.post('/switch-role', requireAuth, authLimiter, (req, res) => {
  const { role, pin } = req.body || {};
  const allowedRoles = ['owner', 'manager', 'kitchen', 'waiter', 'cashier'];
  if (!allowedRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  const target = db
    .prepare('SELECT * FROM users WHERE restaurant_id = ? AND role = ? AND active = 1')
    .get(req.restaurant.id, role);
  if (!target) {
    return res.status(404).json({ error: 'No active staff member with that role' });
  }
  // Never allow privilege escalation without verifying the target user's PIN
  if (req.user.role !== 'owner' && target.id !== req.user.id) {
    const lockKey = `switch:${req.restaurant.id}:${target.id}`;
    const waitSec = getPinLockoutRemainingSec(lockKey);
    if (waitSec > 0) {
      return res.status(429).json({
        error: `PIN locked after repeated failed attempts. Try again in ${Math.ceil(waitSec / 60)} min.`,
      });
    }
    if (!pin) {
      return res.status(403).json({
        error: 'Enter the target staff PIN to switch accounts.',
        requiresPin: true,
      });
    }
    if (!verifyPin(pin, target.pin)) {
      recordPinFailure(lockKey);
      return res.status(403).json({ error: 'Incorrect PIN.' });
    }
    clearPinFailures(lockKey);
  }
  const token = signToken({ userId: target.id, restaurantId: target.restaurant_id, role: target.role });
  res.json({ token, user: sanitizeUser(target), restaurant: req.restaurant });
});

export default router;
