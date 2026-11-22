'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { query, getClient, mapPgError } = require('../db');
const { requireAuth, requireRole, revokeAllSessionsForUser } = require('../middleware/auth');

const router = express.Router();

// Section 5 RBAC: User Account Management is strictly ADMIN-only (BR-01, SEC-02, TC-04)
router.use(requireAuth, requireRole('ADMIN'));

/**
 * GET /api/users
 * List all user accounts (excluding password_hash).
 */
router.get('/', async (_req, res) => {
  try {
    const result = await query(
      `SELECT user_id, username, full_name, role, is_active, created_at
       FROM users
       ORDER BY user_id ASC`
    );
    return res.status(200).json({ users: result.rows });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * POST /api/users (BR-01, SEC-02, SEC-03, TC-04)
 * Create a new user account with bcrypt password hash and write audit_logs entry atomically.
 */
router.post('/', async (req, res) => {
  const { username, password, full_name, role, is_active = true } = req.body || {};

  if (!username || !password || !full_name || !role) {
    return res.status(400).json({ error: 'username, password, full_name, and role are required.' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const client = await getClient();
  try {
    const passwordHash = await bcrypt.hash(password, 10);

    await client.query('BEGIN');

    const insertResult = await client.query(
      `INSERT INTO users (username, password_hash, full_name, role, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING user_id, username, full_name, role, is_active, created_at`,
      [username.trim(), passwordHash, full_name.trim(), role.trim().toUpperCase(), Boolean(is_active)]
    );

    const createdUser = insertResult.rows[0];

    await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.user_id,
        'CREATE_USER',
        'users',
        createdUser.user_id,
        `Created ${createdUser.role} account: ${createdUser.username} (${createdUser.full_name})`,
      ]
    );

    await client.query('COMMIT');
    return res.status(201).json({ user: createdUser });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message, detail: mapped.detail });
  } finally {
    client.release();
  }
});

/**
 * PUT /api/users/:id (BR-01, SEC-03)
 * Update user profile, role, active state, or password with atomic audit log.
 */
router.put('/:id', async (req, res) => {
  const targetUserId = Number(req.params.id);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  const { full_name, role, is_active, password } = req.body || {};
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const existing = await client.query(
      'SELECT user_id, username, full_name, role, is_active FROM users WHERE user_id = $1 FOR UPDATE',
      [targetUserId]
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found.' });
    }

    const current = existing.rows[0];
    const nextFullName = full_name !== undefined ? String(full_name).trim() : current.full_name;
    const nextRole = role !== undefined ? String(role).trim().toUpperCase() : current.role;
    const nextActive = is_active !== undefined ? Boolean(is_active) : current.is_active;

    let updated;
    if (password !== undefined && password !== '') {
      if (typeof password !== 'string' || password.length < 6) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      const passwordHash = await bcrypt.hash(password, 10);
      const resUpdate = await client.query(
        `UPDATE users
         SET full_name = $1, role = $2, is_active = $3, password_hash = $4
         WHERE user_id = $5
         RETURNING user_id, username, full_name, role, is_active, created_at`,
        [nextFullName, nextRole, nextActive, passwordHash, targetUserId]
      );
      updated = resUpdate.rows[0];
    } else {
      const resUpdate = await client.query(
        `UPDATE users
         SET full_name = $1, role = $2, is_active = $3
         WHERE user_id = $4
         RETURNING user_id, username, full_name, role, is_active, created_at`,
        [nextFullName, nextRole, nextActive, targetUserId]
      );
      updated = resUpdate.rows[0];
    }

    const actionType = current.is_active && !nextActive ? 'DEACTIVATE_USER' : 'UPDATE_USER';
    await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.user_id,
        actionType,
        'users',
        targetUserId,
        `Updated account ${updated.username}: role=${updated.role}, is_active=${updated.is_active}`,
      ]
    );

    await client.query('COMMIT');

    if (!updated.is_active) {
      revokeAllSessionsForUser(targetUserId);
    }

    return res.status(200).json({ user: updated });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message, detail: mapped.detail });
  } finally {
    client.release();
  }
});

/**
 * PATCH /api/users/:id/deactivate (BR-01, SEC-03)
 * Deactivate a user account, revoke active sessions, and write audit_logs entry.
 */
router.patch('/:id/deactivate', async (req, res) => {
  const targetUserId = Number(req.params.id);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (targetUserId === req.user.user_id) {
    return res.status(400).json({ error: 'Administrators cannot deactivate their own active account.' });
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE users
       SET is_active = FALSE
       WHERE user_id = $1
       RETURNING user_id, username, full_name, role, is_active, created_at`,
      [targetUserId]
    );

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found.' });
    }

    const deactivated = result.rows[0];

    await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.user_id,
        'DEACTIVATE_USER',
        'users',
        targetUserId,
        `Deactivated account: ${deactivated.username} (${deactivated.full_name})`,
      ]
    );

    await client.query('COMMIT');
    revokeAllSessionsForUser(targetUserId);

    return res.status(200).json({ user: deactivated });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  } finally {
    client.release();
  }
});

module.exports = router;
