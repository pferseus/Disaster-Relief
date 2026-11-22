'use strict';

/**
 * CS 213 — SA 3: Disaster Relief Goods Allocation & Dispatch System
 * Standalone Live Concurrency Demo Script (TC-07 / TRX-02)
 *
 * Demonstrates PostgreSQL pessimistic row-level locking (SELECT ... FOR UPDATE)
 * by firing two simultaneous POST /api/dispatches/post requests of 4 units each
 * against stock batch BATCH-RCE-CONC (RCE-101, qty_available = 5).
 *
 * Expected Result:
 *   - Exactly ONE transaction acquires the row lock first, commits (HTTP 201),
 *     and reduces BATCH-RCE-CONC.qty_available from 5 -> 1.
 *   - The SECOND concurrent transaction waits on the row lock, sees qty_available = 1 (< 4),
 *     rolls back, and is rejected with HTTP 400 (Insufficient available stock).
 *
 * Usage:
 *   node scripts/test_concurrency.js             (auto-detects http://localhost:4000 or starts local server)
 *   node scripts/test_concurrency.js --reset     (resets BATCH-RCE-CONC to qty_available = 5 before running)
 *   node scripts/test_concurrency.js --url http://localhost:4000
 */

const path = require('path');
const { pool, query } = require(path.resolve(__dirname, '../server/src/db.js'));
const app = require(path.resolve(__dirname, '../server/src/app.js'));

const args = process.argv.slice(2);
const shouldReset = args.includes('--reset');
const urlArgIdx = args.indexOf('--url');
const configuredUrl =
  (urlArgIdx !== -1 && args[urlArgIdx + 1]) ||
  process.env.API_BASE_URL ||
  'http://localhost:4000';

async function httpJson(baseUrl, method, endpoint, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const startedAt = Date.now();
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const elapsedMs = Date.now() - startedAt;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, elapsedMs };
}

async function resolveBaseUrl() {
  try {
    const res = await fetch(`${configuredUrl}/api/health`);
    if (res.ok) {
      return { baseUrl: configuredUrl, ephemeralServer: null };
    }
  } catch (_err) {
    // Fallback to ephemeral in-process Express instance if server is not already running
  }

  const ephemeralServer = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = ephemeralServer.address().port;
  return { baseUrl: `http://127.0.0.1:${port}`, ephemeralServer };
}

async function resetConcurrencyBatch() {
  // Remove previous TC-07 demo dispatches referencing BATCH-RCE-CONC and restore qty_available = 5
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const prevDispatches = await client.query(
      `SELECT DISTINCT d.dispatch_id
       FROM dispatches d
       JOIN dispatch_items di ON di.dispatch_id = d.dispatch_id
       JOIN stock_batches sb ON sb.batch_id = di.batch_id
       WHERE sb.batch_code = 'BATCH-RCE-CONC'`
    );
    for (const row of prevDispatches.rows) {
      await client.query(`DELETE FROM audit_logs WHERE target_table = 'dispatches' AND target_id = $1`, [
        row.dispatch_id,
      ]);
      await client.query('DELETE FROM dispatches WHERE dispatch_id = $1', [row.dispatch_id]);
    }
    await client.query(
      `UPDATE stock_batches
       SET qty_available = 5, status = 'ACTIVE'
       WHERE batch_code = 'BATCH-RCE-CONC'`
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function main() {
  console.log('======================================================================');
  console.log(' TC-07 (TRX-02) Live Concurrency & Row-Locking Verification');
  console.log(' Mechanism: PostgreSQL BEGIN + SELECT ... FOR UPDATE + COMMIT/ROLLBACK');
  console.log('======================================================================\n');

  if (shouldReset) {
    console.log('[Prep] --reset flag detected: restoring BATCH-RCE-CONC to qty_available = 5...');
    await resetConcurrencyBatch();
  }

  // Inspect initial DB state
  const beforeRes = await query(
    `SELECT sb.batch_id, sb.batch_code, sb.good_id, rg.item_code, rg.item_name,
            sb.qty_received, sb.qty_available, sb.status
     FROM stock_batches sb
     JOIN relief_goods rg ON rg.good_id = sb.good_id
     WHERE sb.batch_code = 'BATCH-RCE-CONC'`
  );

  if (beforeRes.rowCount === 0) {
    throw new Error("Seed batch 'BATCH-RCE-CONC' not found. Please load database/seed.sql first.");
  }

  const batchBefore = beforeRes.rows[0];
  console.log('[DB State BEFORE]');
  console.log(
    `  Batch: ${batchBefore.batch_code} (${batchBefore.item_code} - ${batchBefore.item_name})`
  );
  console.log(
    `  qty_received = ${batchBefore.qty_received}, qty_available = ${batchBefore.qty_available}, status = ${batchBefore.status}\n`
  );

  if (Number(batchBefore.qty_available) !== 5 || batchBefore.status !== 'ACTIVE') {
    console.error(
      `[Warning] Expected BATCH-RCE-CONC to have qty_available=5 and status='ACTIVE' (currently ${batchBefore.qty_available}, ${batchBefore.status}).`
    );
    console.error('          Re-run with: node scripts/test_concurrency.js --reset');
    process.exitCode = 1;
    return;
  }

  const { baseUrl, ephemeralServer } = await resolveBaseUrl();
  console.log(`[Target API] ${baseUrl}${ephemeralServer ? ' (started ephemeral server)' : ' (connected to live server)'}\n`);

  try {
    // Authenticate two Logistics Coordinators (coord1 & coord2)
    const [login1, login2] = await Promise.all([
      httpJson(baseUrl, 'POST', '/api/auth/login', { body: { username: 'coord1', password: 'Coord@123' } }),
      httpJson(baseUrl, 'POST', '/api/auth/login', { body: { username: 'coord2', password: 'Coord@123' } }),
    ]);

    if (login1.status !== 200 || login2.status !== 200) {
      throw new Error('Failed to authenticate coord1/coord2. Verify database/seed.sql is loaded.');
    }

    const suffix = Date.now().toString().slice(-5);
    const payload1 = {
      municipality_id: 1,
      waybill_code: `WB-CONC-S1-${suffix}`,
      remarks: 'TC-07 Concurrent Session 1 (4 units RCE-101)',
      items: [{ good_id: batchBefore.good_id, quantity: 4 }],
    };
    const payload2 = {
      municipality_id: 2,
      waybill_code: `WB-CONC-S2-${suffix}`,
      remarks: 'TC-07 Concurrent Session 2 (4 units RCE-101)',
      items: [{ good_id: batchBefore.good_id, quantity: 4 }],
    };

    console.log('[Firing 2 Simultaneous POST /api/dispatches/post Requests — 4 units each against qty_available = 5]');
    const [res1, res2] = await Promise.all([
      httpJson(baseUrl, 'POST', '/api/dispatches/post', { token: login1.data.token, body: payload1 }),
      httpJson(baseUrl, 'POST', '/api/dispatches/post', { token: login2.data.token, body: payload2 }),
    ]);

    const printResult = (label, r) => {
      if (r.status === 201) {
        console.log(
          `  ${label}: HTTP 201 COMMITTED (${r.elapsedMs}ms) — Waybill ${r.data.dispatch.waybill_code}, Audit #${r.data.audit_log.log_id}, Remaining = ${r.data.allocations[0].remaining_qty_available}`
        );
      } else {
        console.log(
          `  ${label}: HTTP ${r.status} REJECTED/ROLLED BACK (${r.elapsedMs}ms) — ${r.data.error}`
        );
      }
    };

    printResult('Session 1 (coord1)', res1);
    printResult('Session 2 (coord2)', res2);

    // Inspect DB state after concurrent execution
    const afterRes = await query(
      `SELECT batch_code, qty_received, qty_available, status
       FROM stock_batches
       WHERE batch_code = 'BATCH-RCE-CONC'`
    );
    const batchAfter = afterRes.rows[0];
    console.log('\n[DB State AFTER]');
    console.log(
      `  Batch: ${batchAfter.batch_code} — qty_received = ${batchAfter.qty_received}, qty_available = ${batchAfter.qty_available}, status = ${batchAfter.status}`
    );

    const sortedStatuses = [res1.status, res2.status].sort((a, b) => a - b);
    const passed =
      sortedStatuses[0] === 201 &&
      sortedStatuses[1] === 400 &&
      Number(batchAfter.qty_available) === 1;

    console.log('\n======================================================================');
    if (passed) {
      console.log(' RESULT: PASS — Pessimistic row lock prevented concurrent over-allocation!');
      console.log('         Exactly 1 transaction committed (qty_available: 5 -> 1);');
      console.log('         conflicting transaction was rejected with HTTP 400.');
    } else {
      console.error(` RESULT: FAIL — Unexpected statuses ${JSON.stringify(sortedStatuses)} or qty_available=${batchAfter.qty_available}`);
      process.exitCode = 1;
    }
    console.log('======================================================================');

    // Cleanly logout demo sessions
    await Promise.all([
      httpJson(baseUrl, 'POST', '/api/auth/logout', { token: login1.data.token }),
      httpJson(baseUrl, 'POST', '/api/auth/logout', { token: login2.data.token }),
    ]);
  } finally {
    if (ephemeralServer) {
      await new Promise((resolve) => ephemeralServer.close(resolve));
    }
  }
}

main()
  .catch((err) => {
    console.error('[Concurrency Script Error]', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
