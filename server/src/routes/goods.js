'use strict';

const express = require('express');
const { query, mapPgError } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

/**
 * GET /api/goods/categories (or mounted at /api/categories)
 * View categories — allowed for both ADMIN and COORDINATOR (Section 5).
 */
router.get('/categories', requireAuth, async (_req, res) => {
  try {
    const result = await query(
      `SELECT category_id, category_name, description
       FROM categories
       ORDER BY category_id ASC`
    );
    return res.status(200).json({ categories: result.rows });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * POST /api/goods/categories
 * Register a new relief category — COORDINATOR only (Section 5, BR-02).
 */
router.post('/categories', requireAuth, requireRole('COORDINATOR'), async (req, res) => {
  const { category_name, description = null } = req.body || {};
  if (!category_name || typeof category_name !== 'string') {
    return res.status(400).json({ error: 'category_name is required.' });
  }

  try {
    const result = await query(
      `INSERT INTO categories (category_name, description)
       VALUES ($1, $2)
       RETURNING category_id, category_name, description`,
      [category_name.trim(), description]
    );
    return res.status(201).json({ category: result.rows[0] });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message, detail: mapped.detail });
  }
});

/**
 * GET /api/goods (FR-01, Section 5: ADMIN & COORDINATOR)
 * Search and list relief goods with category info and live non-expired active stock totals.
 */
router.get('/', requireAuth, async (req, res) => {
  const { search, category_id, status } = req.query;
  const conditions = [];
  const params = [];

  if (search && String(search).trim() !== '') {
    params.push(`%${String(search).trim()}%`);
    conditions.push(`(rg.item_code ILIKE $${params.length} OR rg.item_name ILIKE $${params.length})`);
  }
  if (category_id !== undefined && String(category_id).trim() !== '') {
    params.push(Number(category_id));
    conditions.push(`rg.category_id = $${params.length}`);
  }
  if (status && String(status).trim() !== '') {
    params.push(String(status).trim().toUpperCase());
    conditions.push(`rg.status = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const result = await query(
      `SELECT rg.good_id,
              rg.item_code,
              rg.item_name,
              rg.category_id,
              c.category_name,
              rg.unit_of_measure,
              rg.is_perishable,
              rg.min_reorder_threshold,
              rg.status,
              COALESCE(
                SUM(
                  CASE
                    WHEN sb.status = 'ACTIVE'
                     AND (sb.expiry_date IS NULL OR sb.expiry_date >= CURRENT_DATE)
                    THEN sb.qty_available
                    ELSE 0
                  END
                ),
                0
              )::INTEGER AS total_active_stock
       FROM relief_goods rg
       JOIN categories c ON c.category_id = rg.category_id
       LEFT JOIN stock_batches sb ON sb.good_id = rg.good_id
       ${whereClause}
       GROUP BY rg.good_id, c.category_name
       ORDER BY rg.good_id ASC`,
      params
    );

    return res.status(200).json({ goods: result.rows });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * GET /api/goods/:id (FR-01, Section 5: ADMIN & COORDINATOR)
 * Retrieve a single relief good and all of its stock batches ordered by FEFO.
 */
router.get('/:id', requireAuth, async (req, res) => {
  const goodId = Number(req.params.id);
  if (!Number.isInteger(goodId) || goodId <= 0) {
    return res.status(400).json({ error: 'Invalid relief good ID.' });
  }

  try {
    const goodResult = await query(
      `SELECT rg.good_id, rg.item_code, rg.item_name, rg.category_id, c.category_name,
              rg.unit_of_measure, rg.is_perishable, rg.min_reorder_threshold, rg.status
       FROM relief_goods rg
       JOIN categories c ON c.category_id = rg.category_id
       WHERE rg.good_id = $1`,
      [goodId]
    );

    if (goodResult.rowCount === 0) {
      return res.status(404).json({ error: 'Relief good not found.' });
    }

    const batchesResult = await query(
      `SELECT batch_id, batch_code, good_id, warehouse_hub, qty_received, qty_available,
              expiry_date, received_at, status
       FROM stock_batches
       WHERE good_id = $1
       ORDER BY expiry_date ASC NULLS LAST, batch_id ASC`,
      [goodId]
    );

    return res.status(200).json({
      good: goodResult.rows[0],
      batches: batchesResult.rows,
    });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * POST /api/goods (FR-01, BR-02, TC-01, TC-02)
 * Register a new relief good — COORDINATOR only.
 * Relies on PostgreSQL UNIQUE constraint on item_code (returns HTTP 409 on duplicate).
 */
router.post('/', requireAuth, requireRole('COORDINATOR'), async (req, res) => {
  const {
    item_code,
    item_name,
    category_id,
    unit_of_measure,
    is_perishable = true,
    min_reorder_threshold = 10,
    status = 'ACTIVE',
  } = req.body || {};

  if (!item_code || !item_name || category_id === undefined || !unit_of_measure) {
    return res.status(400).json({
      error: 'item_code, item_name, category_id, and unit_of_measure are required.',
    });
  }

  try {
    const result = await query(
      `INSERT INTO relief_goods (
         item_code, item_name, category_id, unit_of_measure,
         is_perishable, min_reorder_threshold, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING good_id, item_code, item_name, category_id, unit_of_measure,
                 is_perishable, min_reorder_threshold, status`,
      [
        String(item_code).trim().toUpperCase(),
        String(item_name).trim(),
        Number(category_id),
        String(unit_of_measure).trim(),
        Boolean(is_perishable),
        Number(min_reorder_threshold),
        String(status).trim().toUpperCase(),
      ]
    );

    return res.status(201).json({ good: result.rows[0] });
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
 * PUT /api/goods/:id (FR-01, BR-02, TC-01)
 * Update an existing relief good — COORDINATOR only.
 */
router.put('/:id', requireAuth, requireRole('COORDINATOR'), async (req, res) => {
  const goodId = Number(req.params.id);
  if (!Number.isInteger(goodId) || goodId <= 0) {
    return res.status(400).json({ error: 'Invalid relief good ID.' });
  }

  const {
    item_code,
    item_name,
    category_id,
    unit_of_measure,
    is_perishable,
    min_reorder_threshold,
    status,
  } = req.body || {};

  try {
    const existing = await query('SELECT * FROM relief_goods WHERE good_id = $1', [goodId]);
    if (existing.rowCount === 0) {
      return res.status(404).json({ error: 'Relief good not found.' });
    }

    const cur = existing.rows[0];
    const result = await query(
      `UPDATE relief_goods
       SET item_code = $1,
           item_name = $2,
           category_id = $3,
           unit_of_measure = $4,
           is_perishable = $5,
           min_reorder_threshold = $6,
           status = $7
       WHERE good_id = $8
       RETURNING good_id, item_code, item_name, category_id, unit_of_measure,
                 is_perishable, min_reorder_threshold, status`,
      [
        item_code !== undefined ? String(item_code).trim().toUpperCase() : cur.item_code,
        item_name !== undefined ? String(item_name).trim() : cur.item_name,
        category_id !== undefined ? Number(category_id) : cur.category_id,
        unit_of_measure !== undefined ? String(unit_of_measure).trim() : cur.unit_of_measure,
        is_perishable !== undefined ? Boolean(is_perishable) : cur.is_perishable,
        min_reorder_threshold !== undefined ? Number(min_reorder_threshold) : cur.min_reorder_threshold,
        status !== undefined ? String(status).trim().toUpperCase() : cur.status,
        goodId,
      ]
    );

    return res.status(200).json({ good: result.rows[0] });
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
 * PATCH /api/goods/:id/deactivate (FR-01, BR-02)
 * Soft-deactivate a relief good — COORDINATOR only.
 */
router.patch('/:id/deactivate', requireAuth, requireRole('COORDINATOR'), async (req, res) => {
  const goodId = Number(req.params.id);
  if (!Number.isInteger(goodId) || goodId <= 0) {
    return res.status(400).json({ error: 'Invalid relief good ID.' });
  }

  try {
    const result = await query(
      `UPDATE relief_goods
       SET status = 'INACTIVE'
       WHERE good_id = $1
       RETURNING good_id, item_code, item_name, status`,
      [goodId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Relief good not found.' });
    }

    return res.status(200).json({ good: result.rows[0] });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

module.exports = router;
