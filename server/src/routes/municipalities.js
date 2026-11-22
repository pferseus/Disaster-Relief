'use strict';

const express = require('express');
const { query, getClient, mapPgError } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Read access for authenticated ADMIN and COORDINATOR (Coordinators need municipality list for dispatches)
router.get('/', requireAuth, async (req, res) => {
  const { active_only } = req.query;
  try {
    const params = [];
    let sql = `
      SELECT m.municipality_id, m.muni_code, m.municipality_name, m.province,
             m.min_relief_quota, m.priority_level, m.is_active,
             COALESCE(SUM(CASE WHEN d.status = 'POSTED' THEN di.qty_dispatched ELSE 0 END), 0)::INTEGER AS total_posted_units
      FROM municipalities m
      LEFT JOIN dispatches d ON d.municipality_id = m.municipality_id
      LEFT JOIN dispatch_items di ON di.dispatch_id = d.dispatch_id
    `;
    if (active_only === 'true') {
      sql += ' WHERE m.is_active = TRUE';
    }
    sql += ' GROUP BY m.municipality_id ORDER BY m.municipality_id ASC';

    const result = await query(sql, params);
    return res.status(200).json({ municipalities: result.rows });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

router.get('/:id', requireAuth, async (req, res) => {
  const municipalityId = Number(req.params.id);
  if (!Number.isInteger(municipalityId) || municipalityId <= 0) {
    return res.status(400).json({ error: 'Invalid municipality ID.' });
  }

  try {
    const result = await query(
      `SELECT municipality_id, muni_code, municipality_name, province,
              min_relief_quota, priority_level, is_active
       FROM municipalities
       WHERE municipality_id = $1`,
      [municipalityId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Municipality not found.' });
    }
    return res.status(200).json({ municipality: result.rows[0] });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

// Section 5 RBAC: Managing municipalities & relief quotas is strictly ADMIN-only (BR-01, SEC-02)
router.post('/', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const {
    muni_code,
    municipality_name,
    province,
    min_relief_quota,
    priority_level = 'NORMAL',
    is_active = true,
  } = req.body || {};

  if (!muni_code || !municipality_name || !province || min_relief_quota === undefined) {
    return res.status(400).json({
      error: 'muni_code, municipality_name, province, and min_relief_quota are required.',
    });
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      `INSERT INTO municipalities (muni_code, municipality_name, province, min_relief_quota, priority_level, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING municipality_id, muni_code, municipality_name, province, min_relief_quota, priority_level, is_active`,
      [
        String(muni_code).trim().toUpperCase(),
        String(municipality_name).trim(),
        String(province).trim(),
        Number(min_relief_quota),
        String(priority_level).trim().toUpperCase(),
        Boolean(is_active),
      ]
    );

    const created = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.user_id,
        'CREATE_MUNICIPALITY',
        'municipalities',
        created.municipality_id,
        `Registered municipality ${created.muni_code} (${created.municipality_name}, quota=${created.min_relief_quota})`,
      ]
    );

    await client.query('COMMIT');
    return res.status(201).json({ municipality: created });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message, detail: mapped.detail });
  } finally {
    client.release();
  }
});

router.put('/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const municipalityId = Number(req.params.id);
  if (!Number.isInteger(municipalityId) || municipalityId <= 0) {
    return res.status(400).json({ error: 'Invalid municipality ID.' });
  }

  const { municipality_name, province, min_relief_quota, priority_level, is_active } = req.body || {};
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const existing = await client.query(
      'SELECT * FROM municipalities WHERE municipality_id = $1 FOR UPDATE',
      [municipalityId]
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Municipality not found.' });
    }

    const cur = existing.rows[0];
    const result = await client.query(
      `UPDATE municipalities
       SET municipality_name = $1,
           province = $2,
           min_relief_quota = $3,
           priority_level = $4,
           is_active = $5
       WHERE municipality_id = $6
       RETURNING municipality_id, muni_code, municipality_name, province, min_relief_quota, priority_level, is_active`,
      [
        municipality_name !== undefined ? String(municipality_name).trim() : cur.municipality_name,
        province !== undefined ? String(province).trim() : cur.province,
        min_relief_quota !== undefined ? Number(min_relief_quota) : cur.min_relief_quota,
        priority_level !== undefined ? String(priority_level).trim().toUpperCase() : cur.priority_level,
        is_active !== undefined ? Boolean(is_active) : cur.is_active,
        municipalityId,
      ]
    );

    const updated = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.user_id,
        'UPDATE_MUNICIPALITY',
        'municipalities',
        municipalityId,
        `Updated municipality ${updated.muni_code}: quota=${updated.min_relief_quota}, priority=${updated.priority_level}, is_active=${updated.is_active}`,
      ]
    );

    await client.query('COMMIT');
    return res.status(200).json({ municipality: updated });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message, detail: mapped.detail });
  } finally {
    client.release();
  }
});

module.exports = router;
