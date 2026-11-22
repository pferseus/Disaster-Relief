'use strict';

const express = require('express');
const { query, mapPgError } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Section 5 RBAC: Viewing immutable audit logs is strictly ADMIN-only (BR-01, SEC-03, TC-12)
router.use(requireAuth, requireRole('ADMIN'));

/**
 * GET /api/audit-logs (SEC-03, TC-12)
 * Read-only viewer of append-only audit_logs with optional filtering.
 */
router.get('/', async (req, res) => {
  const { action_type, target_table, user_id, limit = 100, offset = 0 } = req.query;
  const conditions = [];
  const params = [];

  if (action_type && String(action_type).trim() !== '') {
    params.push(String(action_type).trim().toUpperCase());
    conditions.push(`al.action_type = $${params.length}`);
  }
  if (target_table && String(target_table).trim() !== '') {
    params.push(String(target_table).trim().toLowerCase());
    conditions.push(`al.target_table = $${params.length}`);
  }
  if (user_id !== undefined && String(user_id).trim() !== '') {
    params.push(Number(user_id));
    conditions.push(`al.user_id = $${params.length}`);
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const safeOffset = Math.max(Number(offset) || 0, 0);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(safeLimit, safeOffset);

  try {
    const result = await query(
      `SELECT al.log_id,
              al.user_id,
              u.username,
              u.full_name,
              u.role,
              al.action_type,
              al.target_table,
              al.target_id,
              al.details,
              al.created_at
       FROM audit_logs al
       JOIN users u ON u.user_id = al.user_id
       ${whereClause}
       ORDER BY al.created_at DESC, al.log_id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return res.status(200).json({
      count: result.rowCount,
      audit_logs: result.rows,
    });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

module.exports = router;
