'use strict';

const express = require('express');
const { query, mapPgError } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Section 5 RBAC: Operational Reports are strictly ADMIN-only (BR-01, SEC-02)
router.use(requireAuth, requireRole('ADMIN'));

/**
 * GET /api/reports/detailed (RPT-01, BR-06, TC-08)
 * Detailed Dispatch Report filtered by optional date range (start_date, end_date) and municipality_id.
 * Strictly includes POSTED dispatches only; excludes DRAFT and CANCELLED records.
 */
router.get('/detailed', async (req, res) => {
  const { start_date, end_date, municipality_id } = req.query;
  const conditions = [`d.status = 'POSTED'`];
  const params = [];

  if (start_date && String(start_date).trim() !== '') {
    params.push(String(start_date).trim());
    conditions.push(`d.dispatch_date >= $${params.length}::date`);
  }
  if (end_date && String(end_date).trim() !== '') {
    params.push(String(end_date).trim());
    conditions.push(`d.dispatch_date < ($${params.length}::date + INTERVAL '1 day')`);
  }
  if (municipality_id !== undefined && String(municipality_id).trim() !== '') {
    params.push(Number(municipality_id));
    conditions.push(`d.municipality_id = $${params.length}`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  try {
    const result = await query(
      `SELECT d.dispatch_id,
              d.waybill_code,
              d.dispatch_date,
              d.status,
              d.remarks,
              m.municipality_id,
              m.muni_code,
              m.municipality_name,
              m.province,
              u.user_id AS dispatched_by_id,
              u.username AS dispatched_by_username,
              u.full_name AS dispatched_by_name,
              di.dispatch_item_id,
              sb.batch_id,
              sb.batch_code,
              sb.expiry_date,
              rg.good_id,
              rg.item_code,
              rg.item_name,
              rg.unit_of_measure,
              c.category_id,
              c.category_name,
              di.qty_dispatched
       FROM dispatches d
       JOIN municipalities m ON m.municipality_id = d.municipality_id
       JOIN users u ON u.user_id = d.dispatched_by
       JOIN dispatch_items di ON di.dispatch_id = d.dispatch_id
       JOIN stock_batches sb ON sb.batch_id = di.batch_id
       JOIN relief_goods rg ON rg.good_id = sb.good_id
       JOIN categories c ON c.category_id = rg.category_id
       ${whereClause}
       ORDER BY d.dispatch_date DESC, d.dispatch_id DESC, di.dispatch_item_id ASC`,
      params
    );

    // Group line items per waybill while also providing flat rows for tabular rendering
    const waybillMap = new Map();
    let grandTotalUnits = 0;

    for (const row of result.rows) {
      grandTotalUnits += Number(row.qty_dispatched);
      if (!waybillMap.has(row.dispatch_id)) {
        waybillMap.set(row.dispatch_id, {
          dispatch_id: row.dispatch_id,
          waybill_code: row.waybill_code,
          dispatch_date: row.dispatch_date,
          status: row.status,
          remarks: row.remarks,
          municipality_id: row.municipality_id,
          muni_code: row.muni_code,
          municipality_name: row.municipality_name,
          province: row.province,
          dispatched_by_username: row.dispatched_by_username,
          dispatched_by_name: row.dispatched_by_name,
          total_units: 0,
          items: [],
        });
      }
      const wb = waybillMap.get(row.dispatch_id);
      wb.total_units += Number(row.qty_dispatched);
      wb.items.push({
        dispatch_item_id: row.dispatch_item_id,
        batch_id: row.batch_id,
        batch_code: row.batch_code,
        expiry_date: row.expiry_date,
        good_id: row.good_id,
        item_code: row.item_code,
        item_name: row.item_name,
        unit_of_measure: row.unit_of_measure,
        category_name: row.category_name,
        qty_dispatched: row.qty_dispatched,
      });
    }

    return res.status(200).json({
      filters: {
        start_date: start_date || null,
        end_date: end_date || null,
        municipality_id: municipality_id ? Number(municipality_id) : null,
      },
      summary: {
        waybill_count: waybillMap.size,
        line_item_count: result.rowCount,
        total_units_dispatched: grandTotalUnits,
      },
      waybills: Array.from(waybillMap.values()),
      rows: result.rows,
    });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * GET /api/reports/summary (RPT-02, BR-06, TC-09)
 * Aggregated totals (SUM, COUNT, GROUP BY) of POSTED relief units grouped by
 * item, category, municipality, and category-x-municipality. Excludes DRAFT & CANCELLED.
 */
router.get('/summary', async (req, res) => {
  const { start_date, end_date, category_id, municipality_id } = req.query;
  const conditions = [`d.status = 'POSTED'`];
  const params = [];

  if (start_date && String(start_date).trim() !== '') {
    params.push(String(start_date).trim());
    conditions.push(`d.dispatch_date >= $${params.length}::date`);
  }
  if (end_date && String(end_date).trim() !== '') {
    params.push(String(end_date).trim());
    conditions.push(`d.dispatch_date < ($${params.length}::date + INTERVAL '1 day')`);
  }
  if (category_id !== undefined && String(category_id).trim() !== '') {
    params.push(Number(category_id));
    conditions.push(`c.category_id = $${params.length}`);
  }
  if (municipality_id !== undefined && String(municipality_id).trim() !== '') {
    params.push(Number(municipality_id));
    conditions.push(`m.municipality_id = $${params.length}`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  try {
    const [byCategoryRes, byMunicipalityRes, byItemRes, byCategoryMuniRes] = await Promise.all([
      query(
        `SELECT c.category_id,
                c.category_name,
                COUNT(DISTINCT d.dispatch_id)::INTEGER AS dispatch_count,
                SUM(di.qty_dispatched)::INTEGER AS total_units
         FROM dispatch_items di
         JOIN dispatches d ON d.dispatch_id = di.dispatch_id
         JOIN municipalities m ON m.municipality_id = d.municipality_id
         JOIN stock_batches sb ON sb.batch_id = di.batch_id
         JOIN relief_goods rg ON rg.good_id = sb.good_id
         JOIN categories c ON c.category_id = rg.category_id
         ${whereClause}
         GROUP BY c.category_id, c.category_name
         ORDER BY total_units DESC, c.category_name ASC`,
        params
      ),
      query(
        `SELECT m.municipality_id,
                m.muni_code,
                m.municipality_name,
                m.province,
                m.min_relief_quota,
                COUNT(DISTINCT d.dispatch_id)::INTEGER AS dispatch_count,
                SUM(di.qty_dispatched)::INTEGER AS total_units
         FROM dispatch_items di
         JOIN dispatches d ON d.dispatch_id = di.dispatch_id
         JOIN municipalities m ON m.municipality_id = d.municipality_id
         JOIN stock_batches sb ON sb.batch_id = di.batch_id
         JOIN relief_goods rg ON rg.good_id = sb.good_id
         JOIN categories c ON c.category_id = rg.category_id
         ${whereClause}
         GROUP BY m.municipality_id, m.muni_code, m.municipality_name, m.province, m.min_relief_quota
         ORDER BY total_units DESC, m.municipality_name ASC`,
        params
      ),
      query(
        `SELECT rg.good_id,
                rg.item_code,
                rg.item_name,
                rg.unit_of_measure,
                c.category_name,
                COUNT(DISTINCT d.dispatch_id)::INTEGER AS dispatch_count,
                SUM(di.qty_dispatched)::INTEGER AS total_units
         FROM dispatch_items di
         JOIN dispatches d ON d.dispatch_id = di.dispatch_id
         JOIN municipalities m ON m.municipality_id = d.municipality_id
         JOIN stock_batches sb ON sb.batch_id = di.batch_id
         JOIN relief_goods rg ON rg.good_id = sb.good_id
         JOIN categories c ON c.category_id = rg.category_id
         ${whereClause}
         GROUP BY rg.good_id, rg.item_code, rg.item_name, rg.unit_of_measure, c.category_name
         ORDER BY total_units DESC, rg.item_code ASC`,
        params
      ),
      query(
        `SELECT c.category_name,
                m.muni_code,
                m.municipality_name,
                COUNT(DISTINCT d.dispatch_id)::INTEGER AS dispatch_count,
                SUM(di.qty_dispatched)::INTEGER AS total_units
         FROM dispatch_items di
         JOIN dispatches d ON d.dispatch_id = di.dispatch_id
         JOIN municipalities m ON m.municipality_id = d.municipality_id
         JOIN stock_batches sb ON sb.batch_id = di.batch_id
         JOIN relief_goods rg ON rg.good_id = sb.good_id
         JOIN categories c ON c.category_id = rg.category_id
         ${whereClause}
         GROUP BY c.category_name, m.muni_code, m.municipality_name
         ORDER BY m.municipality_name ASC, c.category_name ASC`,
        params
      ),
    ]);

    const grandTotalUnits = byCategoryRes.rows.reduce((sum, r) => sum + Number(r.total_units), 0);

    return res.status(200).json({
      filters: {
        start_date: start_date || null,
        end_date: end_date || null,
        category_id: category_id ? Number(category_id) : null,
        municipality_id: municipality_id ? Number(municipality_id) : null,
      },
      grand_total_units: grandTotalUnits,
      by_category: byCategoryRes.rows,
      by_municipality: byMunicipalityRes.rows,
      by_item: byItemRes.rows,
      by_category_municipality: byCategoryMuniRes.rows,
    });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * GET /api/reports/exceptions (RPT-03, BR-07, TC-10)
 * Exception Report flagging:
 *   (a) Active relief goods with total active non-expired stock <= min_reorder_threshold
 *   (b) Active stock batches with qty_available > 0 expiring within 14 days (configurable via ?expiry_days=)
 *   (c) Active municipalities whose total POSTED units received < min_relief_quota
 */
router.get('/exceptions', async (req, res) => {
  const expiryDays = req.query.expiry_days !== undefined ? Number(req.query.expiry_days) : 14;
  if (!Number.isInteger(expiryDays) || expiryDays < 0 || expiryDays > 365) {
    return res.status(400).json({ error: 'expiry_days must be an integer between 0 and 365.' });
  }

  try {
    const [lowStockRes, expiringBatchesRes, underQuotaRes] = await Promise.all([
      // (a) Low-stock active relief goods
      query(
        `SELECT rg.good_id,
                rg.item_code,
                rg.item_name,
                c.category_name,
                rg.unit_of_measure,
                rg.min_reorder_threshold,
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
                )::INTEGER AS total_active_stock,
                (
                  rg.min_reorder_threshold - COALESCE(
                    SUM(
                      CASE
                        WHEN sb.status = 'ACTIVE'
                         AND (sb.expiry_date IS NULL OR sb.expiry_date >= CURRENT_DATE)
                        THEN sb.qty_available
                        ELSE 0
                      END
                    ),
                    0
                  )
                )::INTEGER AS shortage_below_threshold
         FROM relief_goods rg
         JOIN categories c ON c.category_id = rg.category_id
         LEFT JOIN stock_batches sb ON sb.good_id = rg.good_id
         WHERE rg.status = 'ACTIVE'
         GROUP BY rg.good_id, c.category_name
         HAVING COALESCE(
                  SUM(
                    CASE
                      WHEN sb.status = 'ACTIVE'
                       AND (sb.expiry_date IS NULL OR sb.expiry_date >= CURRENT_DATE)
                      THEN sb.qty_available
                      ELSE 0
                    END
                  ),
                  0
                ) <= rg.min_reorder_threshold
         ORDER BY total_active_stock ASC, rg.item_code ASC`
      ),

      // (b) Active batches expiring within N days (default 14 days)
      query(
        `SELECT sb.batch_id,
                sb.batch_code,
                rg.good_id,
                rg.item_code,
                rg.item_name,
                c.category_name,
                sb.warehouse_hub,
                sb.qty_available,
                rg.unit_of_measure,
                sb.expiry_date,
                (sb.expiry_date - CURRENT_DATE)::INTEGER AS days_until_expiry
         FROM stock_batches sb
         JOIN relief_goods rg ON rg.good_id = sb.good_id
         JOIN categories c ON c.category_id = rg.category_id
         WHERE sb.status = 'ACTIVE'
           AND sb.qty_available > 0
           AND sb.expiry_date IS NOT NULL
           AND sb.expiry_date >= CURRENT_DATE
           AND sb.expiry_date <= CURRENT_DATE + $1::INTEGER
         ORDER BY sb.expiry_date ASC, sb.batch_id ASC`,
        [expiryDays]
      ),

      // (c) Active municipalities below minimum relief quota (POSTED dispatches only)
      query(
        `SELECT m.municipality_id,
                m.muni_code,
                m.municipality_name,
                m.province,
                m.priority_level,
                m.min_relief_quota,
                COALESCE(
                  SUM(CASE WHEN d.status = 'POSTED' THEN di.qty_dispatched ELSE 0 END),
                  0
                )::INTEGER AS total_posted_units,
                (
                  m.min_relief_quota - COALESCE(
                    SUM(CASE WHEN d.status = 'POSTED' THEN di.qty_dispatched ELSE 0 END),
                    0
                  )
                )::INTEGER AS quota_deficit
         FROM municipalities m
         LEFT JOIN dispatches d ON d.municipality_id = m.municipality_id
         LEFT JOIN dispatch_items di ON di.dispatch_id = d.dispatch_id
         WHERE m.is_active = TRUE
         GROUP BY m.municipality_id
         HAVING COALESCE(
                  SUM(CASE WHEN d.status = 'POSTED' THEN di.qty_dispatched ELSE 0 END),
                  0
                ) < m.min_relief_quota
         ORDER BY quota_deficit DESC, m.municipality_name ASC`
      ),
    ]);

    return res.status(200).json({
      expiry_window_days: expiryDays,
      counts: {
        low_stock_goods: lowStockRes.rowCount,
        expiring_batches: expiringBatchesRes.rowCount,
        under_quota_municipalities: underQuotaRes.rowCount,
      },
      low_stock_goods: lowStockRes.rows,
      expiring_batches: expiringBatchesRes.rows,
      under_quota_municipalities: underQuotaRes.rows,
    });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

module.exports = router;
