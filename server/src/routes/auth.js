'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../db');
const {
  COOKIE_NAME,
  createSessionToken,
  revokeSessionByJti,
  extractToken,
  requireAuth,
} = require('../middleware/auth');

const router = express.Router();

/**
 * POST /api/auth/login (SEC-01, TC-03)
 * Verifies username, active status, and bcrypt password hash.
 */
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};

  if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  try {
    const result = await query(
      `SELECT user_id, username, password_hash, full_name, role, is_active, created_at
       FROM users
       WHERE username = $1`,
      [username.trim()]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const user = result.rows[0];
    if (!user.is_active) {
      return res.status(401).json({ error: 'Account is deactivated. Contact an Administrator.' });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const { token } = createSessionToken(user);

    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 8 * 60 * 60 * 1000,
    });

    return res.status(200).json({
      message: 'Login successful.',
      token,
      user: {
        user_id: user.user_id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        is_active: user.is_active,
      },
    });
  } catch (err) {
    console.error('[POST /api/auth/login]', err.message);
    return res.status(500).json({ error: 'Authentication failed due to a server error.' });
  }
});

/**
 * POST /api/auth/logout (SEC-01, TC-03)
 * Revokes the server-side session token and clears the auth cookie.
 */
router.post('/logout', (req, res) => {
  const token = extractToken(req);
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'dev_fallback_change_me');
      revokeSessionByJti(decoded.jti);
    } catch (_err) {
      const decoded = jwt.decode(token);
      if (decoded && decoded.jti) {
        revokeSessionByJti(decoded.jti);
      }
    }
  }

  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });

  return res.status(200).json({ message: 'Logged out successfully.' });
});

/**
 * GET /api/auth/me (SEC-01)
 * Returns currently authenticated user profile.
 */
router.get('/me', requireAuth, (req, res) => {
  return res.status(200).json({ user: req.user });
});

module.exports = router;
