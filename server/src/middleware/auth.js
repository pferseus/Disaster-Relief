'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { query } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_fallback_change_me';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';
const COOKIE_NAME = 'auth_token';

/**
 * Server-managed active session registry (jti -> { user_id, role, createdAt, exp }).
 * Ensures logged-out tokens and deactivated users are immediately rejected with HTTP 401
 * (SEC-01 & TC-03).
 */
const activeSessions = new Map();

function createSessionToken(user) {
  const jti = crypto.randomUUID();
  const payload = {
    sub: user.user_id,
    username: user.username,
    role: user.role,
    jti,
  };

  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
  const decoded = jwt.decode(token);

  activeSessions.set(jti, {
    user_id: user.user_id,
    role: user.role,
    exp: decoded && decoded.exp ? decoded.exp * 1000 : Date.now() + 8 * 3600 * 1000,
  });

  return { token, jti };
}

function revokeSessionByJti(jti) {
  if (jti) {
    activeSessions.delete(jti);
  }
}

function revokeAllSessionsForUser(userId) {
  for (const [jti, session] of activeSessions.entries()) {
    if (session.user_id === Number(userId)) {
      activeSessions.delete(jti);
    }
  }
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  return null;
}

/**
 * SEC-01 Authentication Middleware:
 * Validates JWT signature, expiry, server-side active session state, and active DB account.
 */
async function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (_err) {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }

  // Enforce server-side session revocation (TC-03 post-logout protection)
  const session = activeSessions.get(payload.jti);
  if (!session || session.exp < Date.now()) {
    activeSessions.delete(payload.jti);
    return res.status(401).json({ error: 'Session has been revoked or expired. Please log in again.' });
  }

  try {
    const result = await query(
      'SELECT user_id, username, full_name, role, is_active FROM users WHERE user_id = $1',
      [payload.sub]
    );

    if (result.rowCount === 0 || !result.rows[0].is_active) {
      revokeSessionByJti(payload.jti);
      return res.status(401).json({ error: 'User account is inactive or no longer exists.' });
    }

    req.user = result.rows[0];
    req.sessionJti = payload.jti;
    return next();
  } catch (err) {
    console.error('[Auth Middleware DB Error]', err.message);
    return res.status(500).json({ error: 'Failed to verify authentication state.' });
  }
}

/**
 * SEC-02 Server-Side RBAC Middleware:
 * Enforces the Section 5 Role-Permission Matrix regardless of client-side UI visibility.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: role '${req.user.role}' is not permitted to perform this action.`,
        requiredRoles: allowedRoles,
      });
    }
    return next();
  };
}

module.exports = {
  COOKIE_NAME,
  createSessionToken,
  revokeSessionByJti,
  revokeAllSessionsForUser,
  extractToken,
  requireAuth,
  requireRole,
};
