'use strict';

const crypto = require('crypto');
const express = require('express');
const { query, getClient, mapPgError } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Section 5 RBAC: Creating drafts & posting dispatches is strictly COORDINATOR-only (BR-02, SEC-02)
router.use(requireAuth, requireRole('COORDINATOR'));

function generateWaybillCode() {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `WB-${ymd}-${rand}`;
}

/**
 * Aggregate requested items by good_id and sort ascending to prevent cross-transaction deadlocks.
 */
function normalizeRequestedItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'At least one relief item with a positive integer quantity is required.' };
  }

  const totalsByGood = new Map();
  for (const entry of items) {
    const goodId = Number(entry && entry.good_id);
    const qty = Number(entry && entry.quantity);
    if (!Number.isInteger(goodId) || goodId <= 0) {
      return { error: 'Each item must include a valid positive integer good_id.' };
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      return { error: `Quantity for good_id=${goodId} must be a positive integer.` };
    }
    totalsByGood.set(goodId, (totalsByGood.get(goodId) || 0) + qty);
  }

  const normalized = Array.from(totalsByGood.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([good_id, quantity]) => ({ good_id, quantity }));

  return { items: normalized };
}

/**
 * GET /api/dispatches (FR-02)
 * List dispatches (DRAFT, POSTED, CANCELLED) with summary totals for Coordinator workflow.
 */
router.get('/', async (req, res) => {
  const { status, municipality_id } = req.query;
  const conditions = [];
  const params = [];

  if (status && String(status).trim() !== '') {
    params.push(String(status).trim().toUpperCase());
    conditions.push(`d.status = $${params.length}`);
  }
  if (municipality_id !== undefined && String(municipality_id).trim() !== '') {
    params.push(Number(municipality_id));
    conditions.push(`d.municipality_id = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const result = await query(
      `SELECT d.dispatch_id,
              d.waybill_code,
              d.municipality_id,
              m.muni_code,
              m.municipality_name,
              m.province,
              d.dispatched_by,
              u.username AS dispatched_by_username,
              u.full_name AS dispatched_by_name,
              d.dispatch_date,
              d.status,
              d.remarks,
              COUNT(di.dispatch_item_id)::INTEGER AS line_count,
              COALESCE(SUM(di.qty_dispatched), 0)::INTEGER AS total_units
       FROM dispatches d
       JOIN municipalities m ON m.municipality_id = d.municipality_id
       JOIN users u ON u.user_id = d.dispatched_by
       LEFT JOIN dispatch_items di ON di.dispatch_id = d.dispatch_id
       ${whereClause}
       GROUP BY d.dispatch_id, m.muni_code, m.municipality_name, m.province, u.username, u.full_name
       ORDER BY d.dispatch_date DESC, d.dispatch_id DESC`,
      params
    );

    return res.status(200).json({ dispatches: result.rows });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * GET /api/dispatches/:id (FR-02)
 * Retrieve a single waybill header and its batch-level line items.
 */
router.get('/:id', async (req, res) => {
  const dispatchId = Number(req.params.id);
  if (!Number.isInteger(dispatchId) || dispatchId <= 0) {
    return res.status(400).json({ error: 'Invalid dispatch ID.' });
  }

  try {
    const headerRes = await query(
      `SELECT d.dispatch_id, d.waybill_code, d.municipality_id, m.muni_code, m.municipality_name,
              m.province, d.dispatched_by, u.username AS dispatched_by_username,
              u.full_name AS dispatched_by_name, d.dispatch_date, d.status, d.remarks
       FROM dispatches d
       JOIN municipalities m ON m.municipality_id = d.municipality_id
       JOIN users u ON u.user_id = d.dispatched_by
       WHERE d.dispatch_id = $1`,
      [dispatchId]
    );

    if (headerRes.rowCount === 0) {
      return res.status(404).json({ error: 'Dispatch waybill not found.' });
    }

    const itemsRes = await query(
      `SELECT di.dispatch_item_id, di.batch_id, sb.batch_code, sb.expiry_date, sb.warehouse_hub,
              rg.good_id, rg.item_code, rg.item_name, rg.unit_of_measure,
              c.category_name, di.qty_dispatched
       FROM dispatch_items di
       JOIN stock_batches sb ON sb.batch_id = di.batch_id
       JOIN relief_goods rg ON rg.good_id = sb.good_id
       JOIN categories c ON c.category_id = rg.category_id
       WHERE di.dispatch_id = $1
       ORDER BY di.dispatch_item_id ASC`,
      [dispatchId]
    );

    return res.status(200).json({
      dispatch: headerRes.rows[0],
      items: itemsRes.rows,
    });
  } catch (err) {
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/**
 * POST /api/dispatches/draft (FR-02, BR-06)
 * Save a DRAFT dispatch without deducting stock_batches.qty_available.
 * Accepts items as either [{ batch_id, quantity }] or [{ good_id, quantity }] (auto-picks preview batch).
 */
router.post('/draft', async (req, res) => {
  const { municipality_id, waybill_code, remarks = null, items = [] } = req.body || {};
  const muniId = Number(municipality_id);
  if (!Number.isInteger(muniId) || muniId <= 0) {
    return res.status(400).json({ error: 'Valid municipality_id is required.' });
  }

  const finalWaybillCode =
    waybill_code && String(waybill_code).trim() !== ''
      ? String(waybill_code).trim().toUpperCase()
      : generateWaybillCode();

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const muniRes = await client.query(
      'SELECT municipality_id, is_active FROM municipalities WHERE municipality_id = $1',
      [muniId]
    );
    if (muniRes.rowCount === 0 || !muniRes.rows[0].is_active) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Target municipality does not exist or is inactive.' });
    }

    const headerRes = await client.query(
      `INSERT INTO dispatches (waybill_code, municipality_id, dispatched_by, status, remarks)
       VALUES ($1, $2, $3, 'DRAFT', $4)
       RETURNING dispatch_id, waybill_code, municipality_id, dispatched_by, dispatch_date, status, remarks`,
      [finalWaybillCode, muniId, req.user.user_id, remarks]
    );

    const dispatch = headerRes.rows[0];
    const insertedItems = [];

    if (Array.isArray(items) && items.length > 0) {
      for (const entry of items) {
        const qty = Number(entry.quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'All draft item quantities must be positive integers.' });
        }

        let targetBatchId = entry.batch_id ? Number(entry.batch_id) : null;
        if (!targetBatchId && entry.good_id) {
          // Select earliest eligible batch as placeholder without locking or deducting stock (BR-06)
          const candRes = await client.query(
            `SELECT batch_id
             FROM stock_batches
             WHERE good_id = $1
               AND status = 'ACTIVE'
               AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
               AND qty_available > 0
             ORDER BY expiry_date ASC NULLS LAST, batch_id ASC
             LIMIT 1`,
            [Number(entry.good_id)]
          );
          if (candRes.rowCount === 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({
              error: `No active non-expired batch found for good_id=${entry.good_id}.`,
            });
          }
          targetBatchId = candRes.rows[0].batch_id;
        }

        if (!Number.isInteger(targetBatchId) || targetBatchId <= 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Each draft item requires a valid good_id or batch_id.' });
        }

        const itemRes = await client.query(
          `INSERT INTO dispatch_items (dispatch_id, batch_id, qty_dispatched)
           VALUES ($1, $2, $3)
           RETURNING dispatch_item_id, dispatch_id, batch_id, qty_dispatched`,
          [dispatch.dispatch_id, targetBatchId, qty]
        );
        insertedItems.push(itemRes.rows[0]);
      }
    }

    await client.query('COMMIT');
    return res.status(201).json({
      message: 'Draft dispatch saved. Stock balances were not modified.',
      dispatch,
      items: insertedItems,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message, detail: mapped.detail });
  } finally {
    client.release();
  }
});

/**
 * PATCH /api/dispatches/:id/cancel (FR-02, BR-06)
 * Cancel a DRAFT dispatch without modifying stock balances and record audit trail.
 */
router.patch('/:id/cancel', async (req, res) => {
  const dispatchId = Number(req.params.id);
  if (!Number.isInteger(dispatchId) || dispatchId <= 0) {
    return res.status(400).json({ error: 'Invalid dispatch ID.' });
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const existing = await client.query(
      'SELECT dispatch_id, waybill_code, status FROM dispatches WHERE dispatch_id = $1 FOR UPDATE',
      [dispatchId]
    );
    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Dispatch not found.' });
    }
    if (existing.rows[0].status !== 'DRAFT') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Only DRAFT dispatches can be cancelled (current status: ${existing.rows[0].status}).`,
      });
    }

    const updated = await client.query(
      `UPDATE dispatches
       SET status = 'CANCELLED'
       WHERE dispatch_id = $1
       RETURNING dispatch_id, waybill_code, municipality_id, dispatched_by, dispatch_date, status, remarks`,
      [dispatchId]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        req.user.user_id,
        'CANCEL_DISPATCH',
        'dispatches',
        dispatchId,
        `Cancelled draft waybill ${existing.rows[0].waybill_code}; no stock deducted.`,
      ]
    );

    await client.query('COMMIT');
    return res.status(200).json({ dispatch: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const mapped = mapPgError(err);
    return res.status(mapped.status).json({ error: mapped.message });
  } finally {
    client.release();
  }
});

/**
 * POST /api/dispatches/post (TRX-01, TRX-02, BR-03, BR-04, BR-05, TC-05, TC-06, TC-07, TC-12)
 *
 * Atomic FEFO Dispatch Posting Transaction:
 *   1. BEGIN explicit PostgreSQL transaction.
 *   2. Verify active target municipality (and optional draft_dispatch_id).
 *   3. Lock candidate active non-expired batches per item via:
 *        SELECT ... FROM stock_batches
 *        WHERE good_id = $1 AND status = 'ACTIVE'
 *          AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
 *          AND qty_available > 0
 *        ORDER BY expiry_date ASC NULLS LAST, batch_id ASC
 *        FOR UPDATE
 *   4. Verify stock sufficiency across locked rows; ROLLBACK + HTTP 400 if insufficient.
 *   5. Insert POSTED waybill header in dispatches (or transition locked DRAFT to POSTED).
 *   6. Split requested quantities across locked batches in FEFO order, inserting dispatch_items
 *      and deducting stock_batches.qty_available.
 *   7. Write 'POST_DISPATCH' audit record into audit_logs.
 *   8. If ?simulate_error=true (TC-06), throw synthetic exception BEFORE COMMIT to trigger ROLLBACK.
 *   9. COMMIT and return complete allocation receipt.
 */
router.post('/post', async (req, res) => {
  const {
    municipality_id,
    waybill_code,
    remarks = null,
    draft_dispatch_id = null,
    items,
  } = req.body || {};

  const simulateError = String(req.query.simulate_error || '').toLowerCase() === 'true';

  const muniId = Number(municipality_id);
  if (!draft_dispatch_id && (!Number.isInteger(muniId) || muniId <= 0)) {
    return res.status(400).json({ error: 'Valid municipality_id is required.' });
  }

  let normalizedItems = null;
  if (items !== undefined) {
    const parsed = normalizeRequestedItems(items);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    normalizedItems = parsed.items;
  } else if (!draft_dispatch_id) {
    return res.status(400).json({ error: 'items array is required when posting a new dispatch.' });
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');

    let targetMunicipalityId = muniId;
    let draftRow = null;

    // Optional path: posting an existing DRAFT dispatch
    if (draft_dispatch_id !== null && draft_dispatch_id !== undefined) {
      const draftId = Number(draft_dispatch_id);
      if (!Number.isInteger(draftId) || draftId <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Invalid draft_dispatch_id.' });
      }

      const draftRes = await client.query(
        'SELECT * FROM dispatches WHERE dispatch_id = $1 FOR UPDATE',
        [draftId]
      );
      if (draftRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Draft dispatch not found.' });
      }
      if (draftRes.rows[0].status !== 'DRAFT') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Dispatch ${draftRes.rows[0].waybill_code} is already ${draftRes.rows[0].status}.`,
        });
      }

      draftRow = draftRes.rows[0];
      targetMunicipalityId = draftRow.municipality_id;

      // If caller did not pass explicit items, derive good_id totals from the draft's line items
      if (!normalizedItems) {
        const draftItemsRes = await client.query(
          `SELECT sb.good_id, SUM(di.qty_dispatched)::INTEGER AS quantity
           FROM dispatch_items di
           JOIN stock_batches sb ON sb.batch_id = di.batch_id
           WHERE di.dispatch_id = $1
           GROUP BY sb.good_id
           ORDER BY sb.good_id ASC`,
          [draftId]
        );
        if (draftItemsRes.rowCount === 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Draft dispatch has no line items to post.' });
        }
        normalizedItems = draftItemsRes.rows;
      }
    }

    // Verify target municipality exists and is active
    const muniRes = await client.query(
      'SELECT municipality_id, muni_code, municipality_name, is_active FROM municipalities WHERE municipality_id = $1',
      [targetMunicipalityId]
    );
    if (muniRes.rowCount === 0 || !muniRes.rows[0].is_active) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Target municipality does not exist or is inactive.' });
    }
    const municipality = muniRes.rows[0];

    // Step 4 & 5: Lock candidate FEFO batches per requested item and verify total sufficiency
    const plannedAllocations = [];
    for (const reqItem of normalizedItems) {
      const goodRes = await client.query(
        'SELECT good_id, item_code, item_name, unit_of_measure, status FROM relief_goods WHERE good_id = $1',
        [reqItem.good_id]
      );
      if (goodRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: `Relief good (good_id=${reqItem.good_id}) not found.` });
      }
      if (goodRes.rows[0].status !== 'ACTIVE') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Relief good '${goodRes.rows[0].item_code}' is INACTIVE and cannot be dispatched.`,
        });
      }

      // Section 4 Exact FEFO Row-Locking Query (BR-03, TRX-02, TC-05, TC-07)
      const batchLockRes = await client.query(
        `SELECT batch_id, batch_code, qty_available, expiry_date
         FROM stock_batches
         WHERE good_id = $1
           AND status = 'ACTIVE'
           AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
           AND qty_available > 0
         ORDER BY expiry_date ASC NULLS LAST, batch_id ASC
         FOR UPDATE`,
        [reqItem.good_id]
      );

      const lockedBatches = batchLockRes.rows;
      const totalAvailable = lockedBatches.reduce((sum, b) => sum + Number(b.qty_available), 0);

      // BR-04: Reject if available non-expired stock is insufficient
      if (totalAvailable < reqItem.quantity) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Insufficient available stock for ${goodRes.rows[0].item_code} (${goodRes.rows[0].item_name}): requested ${reqItem.quantity}, available ${totalAvailable}.`,
          good_id: reqItem.good_id,
          item_code: goodRes.rows[0].item_code,
          requested: reqItem.quantity,
          available: totalAvailable,
        });
      }

      // Split requested quantity across locked batches in strict FEFO order
      let remaining = reqItem.quantity;
      for (const batch of lockedBatches) {
        if (remaining <= 0) break;
        const allocateQty = Math.min(remaining, Number(batch.qty_available));
        plannedAllocations.push({
          good_id: reqItem.good_id,
          item_code: goodRes.rows[0].item_code,
          item_name: goodRes.rows[0].item_name,
          unit_of_measure: goodRes.rows[0].unit_of_measure,
          batch_id: batch.batch_id,
          batch_code: batch.batch_code,
          expiry_date: batch.expiry_date,
          qty_dispatched: allocateQty,
        });
        remaining -= allocateQty;
      }
    }

    // Step 6: Insert waybill header (or transition DRAFT to POSTED)
    let dispatchHeader;
    if (draftRow) {
      await client.query('DELETE FROM dispatch_items WHERE dispatch_id = $1', [draftRow.dispatch_id]);
      const updRes = await client.query(
        `UPDATE dispatches
         SET status = 'POSTED',
             dispatched_by = $1,
             dispatch_date = CURRENT_TIMESTAMP,
             remarks = COALESCE($2, remarks)
         WHERE dispatch_id = $3
         RETURNING dispatch_id, waybill_code, municipality_id, dispatched_by, dispatch_date, status, remarks`,
        [req.user.user_id, remarks, draftRow.dispatch_id]
      );
      dispatchHeader = updRes.rows[0];
    } else {
      const finalWaybillCode =
        waybill_code && String(waybill_code).trim() !== ''
          ? String(waybill_code).trim().toUpperCase()
          : generateWaybillCode();

      const headerRes = await client.query(
        `INSERT INTO dispatches (waybill_code, municipality_id, dispatched_by, status, remarks)
         VALUES ($1, $2, $3, 'POSTED', $4)
         RETURNING dispatch_id, waybill_code, municipality_id, dispatched_by, dispatch_date, status, remarks`,
        [finalWaybillCode, targetMunicipalityId, req.user.user_id, remarks]
      );
      dispatchHeader = headerRes.rows[0];
    }

    // Step 6b & 7: Insert FEFO dispatch_items and deduct stock_batches.qty_available
    const committedAllocations = [];
    for (const alloc of plannedAllocations) {
      const itemInsertRes = await client.query(
        `INSERT INTO dispatch_items (dispatch_id, batch_id, qty_dispatched)
         VALUES ($1, $2, $3)
         RETURNING dispatch_item_id`,
        [dispatchHeader.dispatch_id, alloc.batch_id, alloc.qty_dispatched]
      );

      const batchUpdateRes = await client.query(
        `UPDATE stock_batches
         SET qty_available = qty_available - $1,
             status = CASE WHEN qty_available - $1 = 0 THEN 'DEPLETED' ELSE status END
         WHERE batch_id = $2
         RETURNING batch_id, batch_code, qty_available, status`,
        [alloc.qty_dispatched, alloc.batch_id]
      );

      committedAllocations.push({
        dispatch_item_id: itemInsertRes.rows[0].dispatch_item_id,
        ...alloc,
        remaining_qty_available: batchUpdateRes.rows[0].qty_available,
        batch_status_after: batchUpdateRes.rows[0].status,
      });
    }

    const totalDispatchedUnits = committedAllocations.reduce((sum, a) => sum + a.qty_dispatched, 0);

    // Step 8: Append immutable audit log record (SEC-03, TC-12)
    const auditRes = await client.query(
      `INSERT INTO audit_logs (user_id, action_type, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING log_id, user_id, action_type, target_table, target_id, details, created_at`,
      [
        req.user.user_id,
        'POST_DISPATCH',
        'dispatches',
        dispatchHeader.dispatch_id,
        `Posted waybill ${dispatchHeader.waybill_code} to ${municipality.municipality_name} (${totalDispatchedUnits} units across ${committedAllocations.length} batch allocation(s))`,
      ]
    );

    // TC-06 Controlled Synthetic Failure Hook (right BEFORE COMMIT after all writes succeeded)
    if (simulateError) {
      const syntheticErr = new Error('Simulated transaction failure prior to COMMIT (TC-06).');
      syntheticErr.isSimulatedRollback = true;
      throw syntheticErr;
    }

    // Step 9: Atomic COMMIT
    await client.query('COMMIT');

    return res.status(201).json({
      message: 'Relief dispatch posted successfully using FEFO allocation.',
      dispatch: {
        ...dispatchHeader,
        muni_code: municipality.muni_code,
        municipality_name: municipality.municipality_name,
      },
      allocations: committedAllocations,
      total_units: totalDispatchedUnits,
      audit_log: auditRes.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});

    if (err && err.isSimulatedRollback) {
      return res.status(500).json({
        error: err.message,
        rolled_back: true,
        detail: 'Transaction rolled back atomically: waybill header, dispatch items, batch deductions, and audit log were reverted.',
      });
    }

    const mapped = mapPgError(err);
    return res.status(mapped.status).json({
      error: mapped.message,
      code: mapped.code,
      constraint: mapped.constraint,
      detail: mapped.detail,
      rolled_back: true,
    });
  } finally {
    client.release();
  }
});

module.exports = router;
