import { api } from '../api.js';
import {
  esc,
  fmtDate,
  fmtDateTime,
  fmtInt,
  statusPill,
  showGlobalAlert,
  showApiError,
  openModal,
  closeModal,
} from '../ui.js';

function isoDateDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

function printReportHeader(title, subtitle) {
  return `
    <div class="print-only" style="margin-bottom: 14px; border-bottom: 2px solid #0f172a; padding-bottom: 8px;">
      <h2 style="margin: 0;">Disaster Relief Goods Allocation &amp; Dispatch System</h2>
      <div style="font-size: 13pt; font-weight: 700; margin-top: 4px;">${esc(title)}</div>
      <div style="font-size: 9.5pt; color: #334155;">${esc(subtitle)} • Printed ${esc(fmtDateTime(new Date().toISOString()))}</div>
    </div>
  `;
}

// =============================================================================
// 1. DETAILED DISPATCH REPORT (RPT-01, BR-06, TC-08 — Admin Only)
// =============================================================================
export async function renderDetailedReportView(root) {
  root.innerHTML = `
    ${printReportHeader('Detailed Dispatch Report (RPT-01)', 'Posted relief waybills only; DRAFT and CANCELLED records excluded')}
    <div class="card no-print">
      <div class="card-header">
        <h3>Report Filters (Posted Dispatches Only)</h3>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="rd-quick-14">Last 14 Days (TC-08)</button>
          <button type="button" class="btn btn-secondary btn-sm" id="rd-quick-30">Last 30 Days</button>
          <button type="button" class="btn btn-secondary btn-sm" id="rd-quick-all">All Dates</button>
          <button type="button" class="btn btn-primary btn-sm" id="rd-print">Print Report</button>
        </div>
      </div>
      <div class="card-body">
        <form id="rd-form" class="toolbar">
          <div class="field">
            <label for="rd-start">Start Date</label>
            <input id="rd-start" type="date" value="${isoDateDaysAgo(14)}" />
          </div>
          <div class="field">
            <label for="rd-end">End Date</label>
            <input id="rd-end" type="date" value="${isoDateDaysAgo(0)}" />
          </div>
          <div class="field">
            <label for="rd-muni">Municipality</label>
            <select id="rd-muni"><option value="">All Municipalities</option></select>
          </div>
          <button type="submit" class="btn btn-primary">Generate Report</button>
        </form>
      </div>
    </div>

    <div id="rd-kpis" class="kpi-grid"></div>

    <div class="card">
      <div class="card-header">
        <h3>Posted Dispatch Line Items</h3>
        <span class="pill pill-success">Status = POSTED Only (BR-06)</span>
      </div>
      <div class="card-body">
        <div id="rd-table-wrap" class="table-wrap">
          <div class="empty-state">Generating detailed dispatch report...</div>
        </div>
      </div>
    </div>
  `;

  async function loadMunicipalities() {
    const res = await api.getMunicipalities();
    const sel = document.getElementById('rd-muni');
    sel.innerHTML =
      `<option value="">All Municipalities</option>` +
      (res.municipalities || [])
        .map((m) => `<option value="${m.municipality_id}">${esc(m.muni_code)} — ${esc(m.municipality_name)}</option>`)
        .join('');
  }

  async function runReport() {
    const start_date = document.getElementById('rd-start').value;
    const end_date = document.getElementById('rd-end').value;
    const municipality_id = document.getElementById('rd-muni').value;

    try {
      const data = await api.getDetailedReport({ start_date, end_date, municipality_id });
      const s = data.summary || { waybill_count: 0, line_item_count: 0, total_units_dispatched: 0 };

      document.getElementById('rd-kpis').innerHTML = `
        <div class="kpi-card kpi-info">
          <div class="kpi-label">Posted Waybills</div>
          <div class="kpi-value">${fmtInt(s.waybill_count)}</div>
          <div class="kpi-note">DRAFT &amp; CANCELLED excluded</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Batch Line Allocations</div>
          <div class="kpi-value">${fmtInt(s.line_item_count)}</div>
          <div class="kpi-note">FEFO batch-level rows</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Units Dispatched</div>
          <div class="kpi-value">${fmtInt(s.total_units_dispatched)}</div>
          <div class="kpi-note">${start_date || 'Beginning'} to ${end_date || 'Present'}</div>
        </div>
      `;

      const wrap = document.getElementById('rd-table-wrap');
      const rows = data.rows || [];
      if (rows.length === 0) {
        wrap.innerHTML = `<div class="empty-state">No POSTED dispatches match the selected filter criteria.</div>`;
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Waybill</th>
              <th>Dispatch Date</th>
              <th>Municipality</th>
              <th>Item</th>
              <th>Category</th>
              <th>Batch &amp; Expiry</th>
              <th>Coordinator</th>
              <th class="num">Qty Dispatched</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr>
                <td class="mono"><strong>${esc(r.waybill_code)}</strong></td>
                <td>${esc(fmtDateTime(r.dispatch_date))}</td>
                <td><span class="mono">${esc(r.muni_code)}</span> ${esc(r.municipality_name)}</td>
                <td><span class="mono">${esc(r.item_code)}</span> — ${esc(r.item_name)}</td>
                <td>${esc(r.category_name)}</td>
                <td class="mono">${esc(r.batch_code)}<br/><span class="muted">${esc(fmtDate(r.expiry_date))}</span></td>
                <td>${esc(r.dispatched_by_name)}</td>
                <td class="num"><strong>${fmtInt(r.qty_dispatched)}</strong> ${esc(r.unit_of_measure)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      showApiError(err, 'Detailed Report Failed');
    }
  }

  document.getElementById('rd-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runReport();
  });
  document.getElementById('rd-quick-14').addEventListener('click', () => {
    document.getElementById('rd-start').value = isoDateDaysAgo(14);
    document.getElementById('rd-end').value = isoDateDaysAgo(0);
    runReport();
  });
  document.getElementById('rd-quick-30').addEventListener('click', () => {
    document.getElementById('rd-start').value = isoDateDaysAgo(30);
    document.getElementById('rd-end').value = isoDateDaysAgo(0);
    runReport();
  });
  document.getElementById('rd-quick-all').addEventListener('click', () => {
    document.getElementById('rd-start').value = '';
    document.getElementById('rd-end').value = '';
    runReport();
  });
  document.getElementById('rd-print').addEventListener('click', () => window.print());

  await loadMunicipalities();
  await runReport();
}

// =============================================================================
// 2. SUMMARY DISTRIBUTION REPORT (RPT-02, BR-06, TC-09 — Admin Only)
// =============================================================================
export async function renderSummaryReportView(root) {
  root.innerHTML = `
    ${printReportHeader('Summary Relief Distribution Report (RPT-02)', 'Aggregated SUM/COUNT totals of POSTED dispatches grouped by item, category, and municipality')}
    <div class="card no-print">
      <div class="card-header">
        <h3>Summary Report Filters</h3>
        <button type="button" class="btn btn-primary btn-sm" id="rs-print">Print Report</button>
      </div>
      <div class="card-body">
        <form id="rs-form" class="toolbar">
          <div class="field">
            <label for="rs-start">Start Date</label>
            <input id="rs-start" type="date" />
          </div>
          <div class="field">
            <label for="rs-end">End Date</label>
            <input id="rs-end" type="date" />
          </div>
          <div class="field">
            <label for="rs-cat">Category</label>
            <select id="rs-cat"><option value="">All Categories</option></select>
          </div>
          <div class="field">
            <label for="rs-muni">Municipality</label>
            <select id="rs-muni"><option value="">All Municipalities</option></select>
          </div>
          <button type="submit" class="btn btn-primary">Refresh Summary</button>
        </form>
      </div>
    </div>

    <div id="rs-kpis" class="kpi-grid"></div>

    <div class="two-col">
      <div class="card">
        <div class="card-header"><h3>Totals by Category</h3></div>
        <div class="card-body"><div id="rs-by-cat" class="table-wrap"></div></div>
      </div>
      <div class="card">
        <div class="card-header"><h3>Totals by Municipality</h3></div>
        <div class="card-body"><div id="rs-by-muni" class="table-wrap"></div></div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Totals by Relief Item (TC-09 Verification)</h3>
        <span class="pill pill-success">POSTED Only — Draft/Cancelled Excluded</span>
      </div>
      <div class="card-body"><div id="rs-by-item" class="table-wrap"></div></div>
    </div>
  `;

  async function loadFilters() {
    const [catRes, muniRes] = await Promise.all([api.getCategories(), api.getMunicipalities()]);
    document.getElementById('rs-cat').innerHTML =
      `<option value="">All Categories</option>` +
      (catRes.categories || []).map((c) => `<option value="${c.category_id}">${esc(c.category_name)}</option>`).join('');
    document.getElementById('rs-muni').innerHTML =
      `<option value="">All Municipalities</option>` +
      (muniRes.municipalities || [])
        .map((m) => `<option value="${m.municipality_id}">${esc(m.muni_code)} — ${esc(m.municipality_name)}</option>`)
        .join('');
  }

  async function runSummary() {
    const params = {
      start_date: document.getElementById('rs-start').value,
      end_date: document.getElementById('rs-end').value,
      category_id: document.getElementById('rs-cat').value,
      municipality_id: document.getElementById('rs-muni').value,
    };

    try {
      const data = await api.getSummaryReport(params);
      const grand = Number(data.grand_total_units || 0);

      document.getElementById('rs-kpis').innerHTML = `
        <div class="kpi-card kpi-info">
          <div class="kpi-label">Grand Total Posted Units</div>
          <div class="kpi-value">${fmtInt(grand)}</div>
          <div class="kpi-note">SQL SUM(qty_dispatched) where status = 'POSTED'</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Categories Distributed</div>
          <div class="kpi-value">${fmtInt((data.by_category || []).length)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Municipalities Served</div>
          <div class="kpi-value">${fmtInt((data.by_municipality || []).length)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Distinct Items Dispatched</div>
          <div class="kpi-value">${fmtInt((data.by_item || []).length)}</div>
        </div>
      `;

      const byCat = data.by_category || [];
      document.getElementById('rs-by-cat').innerHTML = byCat.length
        ? `<table>
            <thead><tr><th>Category</th><th class="num">Dispatches</th><th class="num">Total Units</th><th>Share</th></tr></thead>
            <tbody>
              ${byCat
                .map((r) => {
                  const pct = grand > 0 ? Math.round((Number(r.total_units) / grand) * 100) : 0;
                  return `<tr>
                    <td><strong>${esc(r.category_name)}</strong></td>
                    <td class="num">${fmtInt(r.dispatch_count)}</td>
                    <td class="num"><strong>${fmtInt(r.total_units)}</strong></td>
                    <td><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div></td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`
        : `<div class="empty-state">No posted distributions found.</div>`;

      const byMuni = data.by_municipality || [];
      document.getElementById('rs-by-muni').innerHTML = byMuni.length
        ? `<table>
            <thead><tr><th>Municipality</th><th class="num">Dispatches</th><th class="num">Posted Units</th><th class="num">Min Quota</th></tr></thead>
            <tbody>
              ${byMuni
                .map(
                  (r) => `<tr>
                    <td><span class="mono">${esc(r.muni_code)}</span> ${esc(r.municipality_name)}</td>
                    <td class="num">${fmtInt(r.dispatch_count)}</td>
                    <td class="num"><strong>${fmtInt(r.total_units)}</strong></td>
                    <td class="num">${fmtInt(r.min_relief_quota)}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : `<div class="empty-state">No municipalities served in selected period.</div>`;

      const byItem = data.by_item || [];
      document.getElementById('rs-by-item').innerHTML = byItem.length
        ? `<table>
            <thead><tr><th>Item Code</th><th>Item Name</th><th>Category</th><th class="num">Posted Dispatches</th><th class="num">Total Units</th></tr></thead>
            <tbody>
              ${byItem
                .map(
                  (r) => `<tr>
                    <td class="mono"><strong>${esc(r.item_code)}</strong></td>
                    <td>${esc(r.item_name)}</td>
                    <td>${esc(r.category_name)}</td>
                    <td class="num">${fmtInt(r.dispatch_count)}</td>
                    <td class="num"><strong>${fmtInt(r.total_units)}</strong> ${esc(r.unit_of_measure)}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : `<div class="empty-state">No items dispatched in selected period.</div>`;
    } catch (err) {
      showApiError(err, 'Summary Report Failed');
    }
  }

  document.getElementById('rs-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runSummary();
  });
  document.getElementById('rs-print').addEventListener('click', () => window.print());

  await loadFilters();
  await runSummary();
}

// =============================================================================
// 3. EXCEPTION ALERTS REPORT (RPT-03, BR-07, TC-10 — Admin Only)
// =============================================================================
export async function renderExceptionsReportView(root) {
  root.innerHTML = `
    ${printReportHeader('Operational Exception Alerts Report (RPT-03)', 'Low-stock goods, batches expiring within threshold window, and active under-quota municipalities')}
    <div class="card no-print">
      <div class="card-header">
        <h3>Exception Threshold Configuration (BR-07)</h3>
        <button type="button" class="btn btn-primary btn-sm" id="re-print">Print Report</button>
      </div>
      <div class="card-body">
        <form id="re-form" class="toolbar">
          <div class="field">
            <label for="re-days">Imminent Expiry Window (Days)</label>
            <input id="re-days" type="number" min="1" max="365" value="14" />
          </div>
          <button type="submit" class="btn btn-primary">Refresh Exceptions</button>
        </form>
      </div>
    </div>

    <div id="re-kpis" class="kpi-grid"></div>

    <div class="card">
      <div class="card-header">
        <h3>(a) Low-Stock Relief Goods (Active Stock &le; Reorder Threshold)</h3>
        <span class="pill pill-danger">Replenishment Required</span>
      </div>
      <div class="card-body"><div id="re-low-stock" class="table-wrap"></div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>(b) Imminent Batch Expirations (<span id="re-window-label">14</span> Days)</h3>
        <span class="pill pill-warning">FEFO Priority Dispatch</span>
      </div>
      <div class="card-body"><div id="re-expiring" class="table-wrap"></div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>(c) Under-Quota Active Municipalities (Posted Units &lt; Min Relief Quota)</h3>
        <span class="pill pill-danger">Allocation Deficit</span>
      </div>
      <div class="card-body"><div id="re-under-quota" class="table-wrap"></div></div>
    </div>
  `;

  async function runExceptions() {
    const expiry_days = Number(document.getElementById('re-days').value || 14);
    try {
      const data = await api.getExceptionsReport({ expiry_days });
      document.getElementById('re-window-label').textContent = data.expiry_window_days;

      document.getElementById('re-kpis').innerHTML = `
        <div class="kpi-card kpi-danger">
          <div class="kpi-label">Low-Stock Goods</div>
          <div class="kpi-value">${fmtInt(data.counts.low_stock_goods)}</div>
          <div class="kpi-note">Active stock &le; reorder threshold</div>
        </div>
        <div class="kpi-card kpi-warning">
          <div class="kpi-label">Expiring Batches (&le; ${data.expiry_window_days}d)</div>
          <div class="kpi-value">${fmtInt(data.counts.expiring_batches)}</div>
          <div class="kpi-note">Active batches requiring urgent FEFO</div>
        </div>
        <div class="kpi-card kpi-danger">
          <div class="kpi-label">Under-Quota Municipalities</div>
          <div class="kpi-value">${fmtInt(data.counts.under_quota_municipalities)}</div>
          <div class="kpi-note">Active municipalities below minimum quota</div>
        </div>
      `;

      const low = data.low_stock_goods || [];
      document.getElementById('re-low-stock').innerHTML = low.length
        ? `<table>
            <thead><tr><th>Item Code</th><th>Item Name</th><th>Category</th><th class="num">Active Stock</th><th class="num">Min Threshold</th><th class="num">Shortage</th></tr></thead>
            <tbody>
              ${low
                .map(
                  (g) => `<tr>
                    <td class="mono"><strong>${esc(g.item_code)}</strong></td>
                    <td>${esc(g.item_name)}</td>
                    <td>${esc(g.category_name)}</td>
                    <td class="num"><strong>${fmtInt(g.total_active_stock)}</strong> ${esc(g.unit_of_measure)}</td>
                    <td class="num">${fmtInt(g.min_reorder_threshold)}</td>
                    <td class="num"><span class="pill pill-danger">${g.shortage_below_threshold === 0 ? 'AT THRESHOLD' : `-${fmtInt(g.shortage_below_threshold)}`}</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : `<div class="empty-state">All active relief goods are above their reorder thresholds.</div>`;

      const exp = data.expiring_batches || [];
      document.getElementById('re-expiring').innerHTML = exp.length
        ? `<table>
            <thead><tr><th>Batch Code</th><th>Item</th><th>Warehouse Hub</th><th class="num">Available Qty</th><th>Expiry Date</th><th>Urgency</th></tr></thead>
            <tbody>
              ${exp
                .map(
                  (b) => `<tr>
                    <td class="mono"><strong>${esc(b.batch_code)}</strong></td>
                    <td><span class="mono">${esc(b.item_code)}</span> — ${esc(b.item_name)}</td>
                    <td>${esc(b.warehouse_hub)}</td>
                    <td class="num"><strong>${fmtInt(b.qty_available)}</strong> ${esc(b.unit_of_measure)}</td>
                    <td class="mono">${esc(fmtDate(b.expiry_date))}</td>
                    <td><span class="pill ${b.days_until_expiry <= 7 ? 'pill-danger' : 'pill-warning'}">${b.days_until_expiry} day(s) left</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : `<div class="empty-state">No active batches expiring within ${data.expiry_window_days} days.</div>`;

      const under = data.under_quota_municipalities || [];
      document.getElementById('re-under-quota').innerHTML = under.length
        ? `<table>
            <thead><tr><th>Code</th><th>Municipality</th><th>Province</th><th>Priority</th><th class="num">Posted Units</th><th class="num">Min Quota</th><th class="num">Deficit</th></tr></thead>
            <tbody>
              ${under
                .map(
                  (m) => `<tr>
                    <td class="mono"><strong>${esc(m.muni_code)}</strong></td>
                    <td>${esc(m.municipality_name)}</td>
                    <td>${esc(m.province)}</td>
                    <td>${statusPill(m.priority_level)}</td>
                    <td class="num">${fmtInt(m.total_posted_units)}</td>
                    <td class="num">${fmtInt(m.min_relief_quota)}</td>
                    <td class="num"><span class="pill pill-danger">-${fmtInt(m.quota_deficit)}</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : `<div class="empty-state">All active municipalities have met their minimum relief quotas.</div>`;
    } catch (err) {
      showApiError(err, 'Exception Report Failed');
    }
  }

  document.getElementById('re-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runExceptions();
  });
  document.getElementById('re-print').addEventListener('click', () => window.print());

  await runExceptions();
}

// =============================================================================
// 4. MUNICIPALITIES & RELIEF QUOTA MANAGER (BR-01 — Admin Only)
// =============================================================================
export async function renderMunicipalitiesView(root) {
  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Municipalities &amp; Minimum Relief Quotas</h3>
        <button type="button" id="btn-add-muni" class="btn btn-primary btn-sm">+ Register Municipality</button>
      </div>
      <div class="card-body">
        <div id="muni-table-wrap" class="table-wrap">
          <div class="empty-state">Loading municipalities...</div>
        </div>
      </div>
    </div>
  `;

  let municipalities = [];

  async function loadMunicipalities() {
    try {
      const res = await api.getMunicipalities();
      municipalities = res.municipalities || [];
      renderTable();
    } catch (err) {
      showApiError(err, 'Failed to Load Municipalities');
    }
  }

  function renderTable() {
    const wrap = document.getElementById('muni-table-wrap');
    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Code</th>
            <th>Municipality</th>
            <th>Province</th>
            <th>Priority</th>
            <th class="num">Posted Units</th>
            <th class="num">Min Quota</th>
            <th>Quota Progress</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${municipalities
            .map((m) => {
              const quota = Number(m.min_relief_quota);
              const posted = Number(m.total_posted_units);
              const pct = quota > 0 ? Math.min(100, Math.round((posted / quota) * 100)) : 100;
              const met = posted >= quota;
              return `
                <tr>
                  <td class="mono"><strong>${esc(m.muni_code)}</strong></td>
                  <td>${esc(m.municipality_name)}</td>
                  <td>${esc(m.province)}</td>
                  <td>${statusPill(m.priority_level)}</td>
                  <td class="num"><strong>${fmtInt(posted)}</strong></td>
                  <td class="num">${fmtInt(quota)}</td>
                  <td>
                    <div class="bar-track"><div class="bar-fill ${met ? 'success' : 'danger'}" style="width:${pct}%"></div></div>
                    <div style="font-size:0.74rem;" class="muted">${pct}%</div>
                  </td>
                  <td>${m.is_active ? statusPill('ACTIVE') : statusPill('INACTIVE')}</td>
                  <td><button type="button" class="btn btn-secondary btn-sm btn-edit-muni" data-id="${m.municipality_id}">Edit</button></td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.btn-edit-muni').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = municipalities.find((x) => x.municipality_id === Number(btn.dataset.id));
        if (m) openMuniModal(m);
      });
    });
  }

  function openMuniModal(existing = null) {
    const isEdit = Boolean(existing);
    openModal(
      isEdit ? `Edit Municipality — ${existing.muni_code}` : 'Register Recipient Municipality',
      `
      <form id="muni-modal-form" class="form-stack">
        <div class="form-grid">
          <div class="field">
            <label for="mm-code">Municipality Code</label>
            <input id="mm-code" type="text" value="${esc(existing ? existing.muni_code : '')}"
                   ${isEdit ? 'disabled' : 'required'} placeholder="e.g., MUN-006" />
          </div>
          <div class="field">
            <label for="mm-priority">Priority Level</label>
            <select id="mm-priority">
              ${['LOW', 'NORMAL', 'HIGH', 'CRITICAL']
                .map((p) => `<option value="${p}" ${existing && existing.priority_level === p ? 'selected' : ''}>${p}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="mm-name">Municipality Name</label>
            <input id="mm-name" type="text" value="${esc(existing ? existing.municipality_name : '')}" required />
          </div>
          <div class="field">
            <label for="mm-prov">Province</label>
            <input id="mm-prov" type="text" value="${esc(existing ? existing.province : '')}" required />
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="mm-quota">Minimum Relief Quota (Units)</label>
            <input id="mm-quota" type="number" min="0" value="${existing ? existing.min_relief_quota : 100}" required />
          </div>
          <div class="field">
            <label for="mm-active">Active Status</label>
            <select id="mm-active">
              <option value="true" ${!existing || existing.is_active ? 'selected' : ''}>Active</option>
              <option value="false" ${existing && !existing.is_active ? 'selected' : ''}>Inactive</option>
            </select>
          </div>
        </div>
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-secondary" id="mm-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Register'}</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        bodyEl.querySelector('#mm-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#muni-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            municipality_name: bodyEl.querySelector('#mm-name').value.trim(),
            province: bodyEl.querySelector('#mm-prov').value.trim(),
            min_relief_quota: Number(bodyEl.querySelector('#mm-quota').value),
            priority_level: bodyEl.querySelector('#mm-priority').value,
            is_active: bodyEl.querySelector('#mm-active').value === 'true',
          };
          if (!isEdit) payload.muni_code = bodyEl.querySelector('#mm-code').value.trim();

          try {
            if (isEdit) {
              await api.updateMunicipality(existing.municipality_id, payload);
              showGlobalAlert({ type: 'success', title: 'Municipality Updated', message: `Saved quota settings for ${existing.muni_code}.` });
            } else {
              const res = await api.createMunicipality(payload);
              showGlobalAlert({ type: 'success', title: 'Municipality Registered', message: `Added ${res.municipality.muni_code} (${res.municipality.municipality_name}).` });
            }
            closeModal();
            await loadMunicipalities();
          } catch (err) {
            closeModal();
            showApiError(err, 'Municipality Operation Failed');
          }
        });
      }
    );
  }

  document.getElementById('btn-add-muni').addEventListener('click', () => openMuniModal(null));
  await loadMunicipalities();
}

// =============================================================================
// 5. USER ACCOUNT MANAGER (BR-01, SEC-03 — Admin Only)
// =============================================================================
export async function renderUsersView(root, currentUser) {
  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>User Accounts &amp; Role Assignment</h3>
        <button type="button" id="btn-add-user" class="btn btn-primary btn-sm">+ Create Account</button>
      </div>
      <div class="card-body">
        <div id="users-table-wrap" class="table-wrap">
          <div class="empty-state">Loading user accounts...</div>
        </div>
      </div>
    </div>
  `;

  let users = [];

  async function loadUsers() {
    try {
      const res = await api.getUsers();
      users = res.users || [];
      renderTable();
    } catch (err) {
      showApiError(err, 'Failed to Load Users');
    }
  }

  function renderTable() {
    const wrap = document.getElementById('users-table-wrap');
    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Username</th>
            <th>Full Name</th>
            <th>Role</th>
            <th>Status</th>
            <th>Created</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${users
            .map(
              (u) => `
            <tr>
              <td class="mono">#${u.user_id}</td>
              <td class="mono"><strong>${esc(u.username)}</strong></td>
              <td>${esc(u.full_name)}</td>
              <td>${statusPill(u.role)}</td>
              <td>${u.is_active ? statusPill('ACTIVE') : statusPill('INACTIVE')}</td>
              <td>${esc(fmtDateTime(u.created_at))}</td>
              <td>
                <div class="btn-row">
                  <button type="button" class="btn btn-secondary btn-sm btn-edit-user" data-id="${u.user_id}">Edit</button>
                  ${
                    u.is_active && u.user_id !== currentUser.user_id
                      ? `<button type="button" class="btn btn-danger btn-sm btn-deact-user" data-id="${u.user_id}">Deactivate</button>`
                      : ''
                  }
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.btn-edit-user').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.user_id === Number(btn.dataset.id));
        if (u) openUserModal(u);
      });
    });

    wrap.querySelectorAll('.btn-deact-user').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id);
        const u = users.find((x) => x.user_id === id);
        if (!window.confirm(`Deactivate user '${u ? u.username : id}'? Active sessions will be revoked immediately.`)) return;
        try {
          await api.deactivateUser(id);
          showGlobalAlert({
            type: 'success',
            title: 'User Deactivated & Audited',
            message: `Account '${u.username}' is deactivated and logged to audit_logs.`,
          });
          await loadUsers();
        } catch (err) {
          showApiError(err, 'Deactivation Failed');
        }
      });
    });
  }

  function openUserModal(existing = null) {
    const isEdit = Boolean(existing);
    openModal(
      isEdit ? `Edit User — ${existing.username}` : 'Create User Account',
      `
      <form id="user-modal-form" class="form-stack">
        <div class="form-grid">
          <div class="field">
            <label for="um-user">Username</label>
            <input id="um-user" type="text" value="${esc(existing ? existing.username : '')}" ${isEdit ? 'disabled' : 'required'} />
          </div>
          <div class="field">
            <label for="um-role">Role</label>
            <select id="um-role">
              <option value="COORDINATOR" ${!existing || existing.role === 'COORDINATOR' ? 'selected' : ''}>COORDINATOR</option>
              <option value="ADMIN" ${existing && existing.role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="um-name">Full Name</label>
          <input id="um-name" type="text" value="${esc(existing ? existing.full_name : '')}" required />
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="um-pass">${isEdit ? 'New Password (optional)' : 'Password (min 6 chars)'}</label>
            <input id="um-pass" type="password" ${isEdit ? '' : 'required'} minlength="6" placeholder="••••••••" />
          </div>
          <div class="field">
            <label for="um-active">Account Status</label>
            <select id="um-active">
              <option value="true" ${!existing || existing.is_active ? 'selected' : ''}>Active</option>
              <option value="false" ${existing && !existing.is_active ? 'selected' : ''}>Inactive</option>
            </select>
          </div>
        </div>
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-secondary" id="um-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Update Account' : 'Create Account'}</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        bodyEl.querySelector('#um-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#user-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            full_name: bodyEl.querySelector('#um-name').value.trim(),
            role: bodyEl.querySelector('#um-role').value,
            is_active: bodyEl.querySelector('#um-active').value === 'true',
          };
          const pw = bodyEl.querySelector('#um-pass').value;
          if (pw) payload.password = pw;
          if (!isEdit) payload.username = bodyEl.querySelector('#um-user').value.trim();

          try {
            if (isEdit) {
              await api.updateUser(existing.user_id, payload);
              showGlobalAlert({ type: 'success', title: 'Account Updated', message: `Updated account '${existing.username}' (logged to audit_logs).` });
            } else {
              const res = await api.createUser(payload);
              showGlobalAlert({ type: 'success', title: 'Account Created', message: `Created ${res.user.role} account '${res.user.username}' (logged to audit_logs).` });
            }
            closeModal();
            await loadUsers();
          } catch (err) {
            closeModal();
            showApiError(err, 'User Account Action Failed');
          }
        });
      }
    );
  }

  document.getElementById('btn-add-user').addEventListener('click', () => openUserModal(null));
  await loadUsers();
}

// =============================================================================
// 6. IMMUTABLE AUDIT LOG VIEWER (SEC-03, TC-12 — Admin Only)
// =============================================================================
export async function renderAuditLogsView(root) {
  root.innerHTML = `
    ${printReportHeader('System Audit Log Trail (SEC-03)', 'Append-only record of state-changing administrative and dispatch operations')}
    <div class="card no-print">
      <div class="card-header">
        <h3>Audit Log Filters</h3>
        <button type="button" id="al-print" class="btn btn-primary btn-sm">Print Audit Trail</button>
      </div>
      <div class="card-body">
        <form id="al-form" class="toolbar">
          <div class="field">
            <label for="al-action">Action Type</label>
            <select id="al-action">
              <option value="">All Actions</option>
              <option value="POST_DISPATCH">POST_DISPATCH</option>
              <option value="CANCEL_DISPATCH">CANCEL_DISPATCH</option>
              <option value="CREATE_USER">CREATE_USER</option>
              <option value="UPDATE_USER">UPDATE_USER</option>
              <option value="DEACTIVATE_USER">DEACTIVATE_USER</option>
              <option value="CREATE_MUNICIPALITY">CREATE_MUNICIPALITY</option>
              <option value="UPDATE_MUNICIPALITY">UPDATE_MUNICIPALITY</option>
            </select>
          </div>
          <div class="field">
            <label for="al-table">Target Table</label>
            <select id="al-table">
              <option value="">All Tables</option>
              <option value="dispatches">dispatches</option>
              <option value="users">users</option>
              <option value="municipalities">municipalities</option>
            </select>
          </div>
          <div class="field">
            <label for="al-limit">Max Rows</label>
            <select id="al-limit">
              <option value="50">50</option>
              <option value="100" selected>100</option>
              <option value="250">250</option>
            </select>
          </div>
          <button type="submit" class="btn btn-primary">Filter Logs</button>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Append-Only Audit Trail (<span id="al-count">0</span> entries)</h3>
        <span class="pill pill-info">Read-Only Immutable Log</span>
      </div>
      <div class="card-body">
        <div id="al-table-wrap" class="table-wrap">
          <div class="empty-state">Loading audit logs...</div>
        </div>
      </div>
    </div>
  `;

  async function loadLogs() {
    const params = {
      action_type: document.getElementById('al-action').value,
      target_table: document.getElementById('al-table').value,
      limit: document.getElementById('al-limit').value,
    };

    try {
      const res = await api.getAuditLogs(params);
      const logs = res.audit_logs || [];
      document.getElementById('al-count').textContent = logs.length;

      const wrap = document.getElementById('al-table-wrap');
      if (logs.length === 0) {
        wrap.innerHTML = `<div class="empty-state">No audit log records match the filter.</div>`;
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Log ID</th>
              <th>Timestamp</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Target</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            ${logs
              .map(
                (l) => `
              <tr>
                <td class="mono">#${l.log_id}</td>
                <td>${esc(fmtDateTime(l.created_at))}</td>
                <td>
                  <strong>${esc(l.full_name)}</strong><br/>
                  <span class="mono muted">@${esc(l.username)}</span> ${statusPill(l.role)}
                </td>
                <td><span class="pill ${l.action_type === 'POST_DISPATCH' ? 'pill-success' : l.action_type.includes('DEACTIVATE') || l.action_type.includes('CANCEL') ? 'pill-danger' : 'pill-info'}">${esc(l.action_type)}</span></td>
                <td class="mono">${esc(l.target_table)} #${l.target_id}</td>
                <td>${esc(l.details || '—')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      showApiError(err, 'Failed to Load Audit Logs');
    }
  }

  document.getElementById('al-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadLogs();
  });
  document.getElementById('al-print').addEventListener('click', () => window.print());

  await loadLogs();
}
