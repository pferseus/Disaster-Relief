'use strict';

const express = require('express');
const { query, mapPgError } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

/**
 * GET /api/batches (FR-01, Section 5: ADMIN & COORDINATOR)
 * List stock batches with relief good metadata ordered by FEFO.
 */
router.get('/', requireAuth, async (req, res) => {
  const { good_id, status, warehouse_hub, eligible_only } = req.query;
  const conditions = [];
  const params = [];

  if (good_id !== undefined && String(good_id).trim() !== '') {
    params.push(Number(good_id));
    conditions.push(`sb.good_id = $${params.length}`);
  }
  if (status && String(status).trim() !== '') {
    params.push(String(status).trim().toUpperCase());
    conditions.push(`sb.status = $${params.length}`);
  }
  if (warehouse_hub && String(warehouse_hub).trim() !== '') {
    params.push(`%${String(warehouse_hub).trim()}%`);
    conditions.push(`sb.warehouse_hub ILIKE $${params.length}`);
  }
  if (eligible_only === 'true') {
    conditions.push(
      `sb.status = 'ACTIVE' AND (sb.expiry_date IS NULL OR sb.expiry_date >= CURRENT_DATE) AND sb.qty_available > 0`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const result = await query(
      `SELECT sb.batch_id,
              sb.batch_code,
              sb.good_id,
              rg.item_code,
              rg.item_name,
              rg.unit_of_measure,
              rg.is_perishable,
              c.category_name,
              sb.warehouse_hub,
              sb.qty_received,
              sb.qty_available,
              sb.expiry_date,
              sb.received_at,
              sb.status,
              (sb.expiry_date IS NOT NULL AND sb.expiry_date < CURRENT_DATE) AS is_past_expiry
       FROM stock_batches sb
       JOIN relief_goods rg ON rg.good_id = sb.good_id
       JOIN categories c ON c.category_id = rg.category_id
       ${whereClause}
       ORDER BY sb.expiry_date ASC NULLS LAST, sb.batch_id ASC`,
      params
    );

    return res.status(200).json({ batches: result.rows });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * GET /api/batches/:id (Section 5: ADMIN & COORDINATOR)
 */
router.get('/:id', requireAuth, async (req, res) => {
  const batchId = Number(req.params.id);
  if (!Number.isInteger(batchId) || batchId <= 0) {
    return res.status(400).json({ error: 'Invalid batch ID.' });
  }

  try {
    const result = await query(
      `SELECT sb.batch_id, sb.batch_code, sb.good_id, rg.item_code, rg.item_name,
              rg.unit_of_measure, sb.warehouse_hub, sb.qty_received, sb.qty_available,
              sb.expiry_date, sb.received_at, sb.status
       FROM stock_batches sb
       JOIN relief_goods rg ON rg.good_id = sb.good_id
       WHERE sb.batch_id = $1`,
      [batchId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Stock batch not found.' });
    }
    return res.status(200).json({ batch: result.rows[0] });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * POST /api/batches (FR-01, BR-02)
 * Record an incoming inventory batch — COORDINATOR only.
 * Enforces unique batch_code, qty_received > 0, and qty_available bounds via PostgreSQL constraints.
 */
router.post('/', requireAuth, requireRole('COORDINATOR'), async (req, res) => {
  const {
    batch_code,
    good_id,
    warehouse_hub,
    qty_received,
    expiry_date = null,
    status = 'ACTIVE',
  } = req.body || {};

  if (!batch_code || good_id === undefined || !warehouse_hub || qty_received === undefined) {
    return res.status(400).json({
      error: 'batch_code, good_id, warehouse_hub, and qty_received are required.',
    });
  }

  const normalizedQty = Number(qty_received);
  const normalizedExpiry = expiry_date && String(expiry_date).trim() !== '' ? String(expiry_date).trim() : null;

  try {
    // Check item perishability rule (non-perishables allow NULL expiry_date)
    const goodRes = await query(
      'SELECT good_id, item_code, is_perishable, status FROM relief_goods WHERE good_id = $1',
      [Number(good_id)]
    );
    if (goodRes.rowCount === 0) {
      return res.status(404).json({ error: 'Referenced relief good does not exist.' });
    }
    if (goodRes.rows[0].status !== 'ACTIVE') {
      return res.status(400).json({ error: 'Cannot record incoming batch for an INACTIVE relief good.' });
    }
    if (goodRes.rows[0].is_perishable && !normalizedExpiry) {
      return res.status(400).json({ error: 'Perishable relief goods require an expiry_date.' });
    }

    const result = await query(
      `INSERT INTO stock_batches (
         batch_code, good_id, warehouse_hub, qty_received, qty_available, expiry_date, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING batch_id, batch_code, good_id, warehouse_hub, qty_received, qty_available,
                 expiry_date, received_at, status`,
      [
        String(batch_code).trim().toUpperCase(),
        Number(good_id),
        String(warehouse_hub).trim(),
        normalizedQty,
        normalizedQty,
        normalizedExpiry,
        String(status).trim().toUpperCase(),
      ]
    );

    return res.status(201).json({ batch: result.rows[0] });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({
      error: mapped.message,
      code: mapped.code,
      constraint: mapped.constraint,
      detail: mapped.detail,
    });
  }
});

/**
 * PUT /api/batches/:id (FR-01, BR-02)
 * Update batch warehouse location, expiration date, or status — COORDINATOR only.
 * Direct editing of qty_available is intentionally disallowed here to preserve dispatch auditability.
 */
router.put('/:id', requireAuth, requireRole('COORDINATOR'), async (req, res) => {
  const batchId = Number(req.params.id);
  if (!Number.isInteger(batchId) || batchId <= 0) {
    return res.status(400).json({ error: 'Invalid batch ID.' });
  }

  const { warehouse_hub, expiry_date, status } = req.body || {};

  try {
    const existing = await query('SELECT * FROM stock_batches WHERE batch_id = $1', [batchId]);
    if (existing.rowCount === 0) {
      return res.status(404).json({ error: 'Stock batch not found.' });
    }

    const cur = existing.rows[0];
    const nextExpiry =
      expiry_date === undefined
        ? cur.expiry_date
        : expiry_date && String(expiry_date).trim() !== ''
          ? String(expiry_date).trim()
          : null;

    const result = await query(
      `UPDATE stock_batches
       SET warehouse_hub = $1,
           expiry_date = $2,
           status = $3
       WHERE batch_id = $4
       RETURNING batch_id, batch_code, good_id, warehouse_hub, qty_received, qty_available,
                 expiry_date, received_at, status`,
      [
        warehouse_hub !== undefined ? String(warehouse_hub).trim() : cur.warehouse_hub,
        nextExpiry,
        status !== undefined ? String(status).trim().toUpperCase() : cur.status,
        batchId,
      ]
    );

    return res.status(200).json({ batch: result.rows[0] });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({
      error: mapped.message,
      code: mapped.code,
      constraint: mapped.constraint,
      detail: mapped.detail,
    });
  }
});

module.exports = router;
