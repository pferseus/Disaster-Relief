import { api } from '../api.js';
import {
  esc,
  fmtDate,
  fmtDateTime,
  fmtInt,
  statusPill,
  skeletonRows,
  emptyStateHtml,
  showGlobalAlert,
  showApiError,
  showModalApiError,
  withPendingButton,
  openModal,
  closeModal,
} from '../ui.js';

function isoDateDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

function printReportHeader(title, subtitle) {
  return `
    <div class="print-only print-report-header">
      <h2>Disaster Relief Goods Allocation &amp; Dispatch System</h2>
      <div class="print-report-title">${esc(title)}</div>
      <div class="print-report-meta">${esc(subtitle)} &bull; Printed ${esc(fmtDateTime(new Date().toISOString()))}</div>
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
        <h3>Filter Dispatches</h3>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" id="rd-quick-14">Last 14 Days</button>
          <button type="button" class="btn btn-secondary btn-sm" id="rd-quick-30">Last 30 Days</button>
          <button type="button" class="btn btn-secondary btn-sm" id="rd-quick-all">All Dates</button>
          <button type="button" class="btn btn-primary btn-sm" id="rd-print">Print</button>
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
          <div class="field field-grow">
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
        <h3>Completed Dispatches</h3>
        <span class="pill pill-success">Posted Only</span>
      </div>
      <div class="card-body">
        <div id="rd-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="Posted dispatch line items">
          ${skeletonRows(5)}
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
        <div class="kpi-card kpi-success">
          <div class="kpi-label">Total Units Dispatched</div>
          <div class="kpi-value">${fmtInt(s.total_units_dispatched)}</div>
          <div class="kpi-note">${start_date || 'Beginning'} to ${end_date || 'Present'}</div>
        </div>
      `;

      const wrap = document.getElementById('rd-table-wrap');
      const rows = data.rows || [];
      if (rows.length === 0) {
        wrap.innerHTML = emptyStateHtml(
          'No POSTED dispatches match the selected filter criteria',
          'Try widening the date range or selecting All Municipalities.'
        );
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th scope="col">Waybill</th>
              <th scope="col">Dispatch Date</th>
              <th scope="col">Municipality</th>
              <th scope="col">Item</th>
              <th scope="col">Category</th>
              <th scope="col">Batch &amp; Expiry</th>
              <th scope="col">Coordinator</th>
              <th scope="col" class="num">Qty Dispatched</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr>
                <td class="mono cell-nowrap"><strong>${esc(r.waybill_code)}</strong></td>
                <td class="cell-nowrap">${esc(fmtDateTime(r.dispatch_date))}</td>
                <td class="cell-wrap"><span class="mono">${esc(r.muni_code)}</span> ${esc(r.municipality_name)}</td>
                <td class="cell-wrap"><span class="mono">${esc(r.item_code)}</span> &mdash; ${esc(r.item_name)}</td>
                <td>${esc(r.category_name)}</td>
                <td class="mono cell-nowrap">${esc(r.batch_code)}<br/><span class="muted">${esc(fmtDate(r.expiry_date))}</span></td>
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
          <div class="field field-grow">
            <label for="rs-muni">Municipality</label>
            <select id="rs-muni"><option value="">All Municipalities</option></select>
          </div>
          <div class="btn-row">
            <button type="submit" class="btn btn-primary">Refresh Summary</button>
            <button type="button" id="rs-reset" class="btn btn-secondary">Reset</button>
          </div>
        </form>
      </div>
    </div>

    <div id="rs-kpis" class="kpi-grid"></div>

    <div class="two-col">
      <div class="card">
        <div class="card-header"><h3>Totals by Category</h3></div>
        <div class="card-body"><div id="rs-by-cat" class="table-wrap" tabindex="0" role="region" aria-label="Distribution totals by category">${skeletonRows(3)}</div></div>
      </div>
      <div class="card">
        <div class="card-header"><h3>Totals by Municipality</h3></div>
        <div class="card-body"><div id="rs-by-muni" class="table-wrap" tabindex="0" role="region" aria-label="Distribution totals by municipality">${skeletonRows(3)}</div></div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Totals by Relief Item</h3>
        <span class="pill pill-success">Posted Only</span>
      </div>
      <div class="card-body"><div id="rs-by-item" class="table-wrap" tabindex="0" role="region" aria-label="Distribution totals by relief item">${skeletonRows(4)}</div></div>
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
          <div class="kpi-label">Total Units Dispatched</div>
          <div class="kpi-value">${fmtInt(grand)}</div>
          <div class="kpi-note">Across all posted dispatches</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Categories Distributed</div>
          <div class="kpi-value">${fmtInt((data.by_category || []).length)}</div>
          <div class="kpi-note">Supply categories</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Municipalities Served</div>
          <div class="kpi-value">${fmtInt((data.by_municipality || []).length)}</div>
          <div class="kpi-note">Active recipients</div>
        </div>
        <div class="kpi-card kpi-success">
          <div class="kpi-label">Distinct Items</div>
          <div class="kpi-value">${fmtInt((data.by_item || []).length)}</div>
          <div class="kpi-note">Unique items allocated</div>
        </div>
      `;

      const byCat = data.by_category || [];
      document.getElementById('rs-by-cat').innerHTML = byCat.length
        ? `<table>
            <thead><tr><th scope="col">Category</th><th scope="col" class="num">Dispatches</th><th scope="col" class="num">Total Units</th><th scope="col">Share</th></tr></thead>
            <tbody>
              ${byCat
                .map((r) => {
                  const pct = grand > 0 ? Math.round((Number(r.total_units) / grand) * 100) : 0;
                  return `<tr>
                    <td><strong>${esc(r.category_name)}</strong></td>
                    <td class="num">${fmtInt(r.dispatch_count)}</td>
                    <td class="num"><strong>${fmtInt(r.total_units)}</strong></td>
                    <td>
                      <div class="meter-cell">
                        <div class="bar-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(r.category_name)} share">
                          <div class="bar-fill" style="width:${pct}%"></div>
                        </div>
                        <span class="meter-label">${pct}%</span>
                      </div>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`
        : emptyStateHtml('No posted distributions found');

      const byMuni = data.by_municipality || [];
      document.getElementById('rs-by-muni').innerHTML = byMuni.length
        ? `<table>
            <thead><tr><th scope="col">Municipality</th><th scope="col" class="num">Dispatches</th><th scope="col" class="num">Posted Units</th><th scope="col" class="num">Min Quota</th></tr></thead>
            <tbody>
              ${byMuni
                .map(
                  (r) => `<tr>
                    <td class="cell-wrap"><span class="mono">${esc(r.muni_code)}</span> ${esc(r.municipality_name)}</td>
                    <td class="num">${fmtInt(r.dispatch_count)}</td>
                    <td class="num"><strong>${fmtInt(r.total_units)}</strong></td>
                    <td class="num">${fmtInt(r.min_relief_quota)}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : emptyStateHtml('No municipalities served in selected period');

      const byItem = data.by_item || [];
      document.getElementById('rs-by-item').innerHTML = byItem.length
        ? `<table>
            <thead><tr><th scope="col">Item Code</th><th scope="col">Item Name</th><th scope="col">Category</th><th scope="col" class="num">Posted Dispatches</th><th scope="col" class="num">Total Units</th></tr></thead>
            <tbody>
              ${byItem
                .map(
                  (r) => `<tr>
                    <td class="mono cell-nowrap"><strong>${esc(r.item_code)}</strong></td>
                    <td class="cell-wrap">${esc(r.item_name)}</td>
                    <td>${esc(r.category_name)}</td>
                    <td class="num">${fmtInt(r.dispatch_count)}</td>
                    <td class="num"><strong>${fmtInt(r.total_units)}</strong> ${esc(r.unit_of_measure)}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : emptyStateHtml('No items dispatched in selected period');
    } catch (err) {
      showApiError(err, 'Summary Report Failed');
    }
  }

  document.getElementById('rs-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runSummary();
  });
  document.getElementById('rs-reset').addEventListener('click', () => {
    document.getElementById('rs-start').value = '';
    document.getElementById('rs-end').value = '';
    document.getElementById('rs-cat').value = '';
    document.getElementById('rs-muni').value = '';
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
        <h3>Expiry Alert Window</h3>
        <button type="button" class="btn btn-primary btn-sm" id="re-print">Print</button>
      </div>
      <div class="card-body">
        <form id="re-form" class="toolbar">
          <div class="field">
            <label for="re-days">Expiring Within (Days)</label>
            <input id="re-days" type="number" min="1" max="365" value="14" />
          </div>
          <button type="submit" class="btn btn-primary">Update</button>
        </form>
      </div>
    </div>

    <div id="re-kpis" class="kpi-grid"></div>

    <div class="card">
      <div class="card-header">
        <h3>Low-Stock Relief Goods</h3>
        <span class="pill pill-danger">Replenishment Needed</span>
      </div>
      <div class="card-body"><div id="re-low-stock" class="table-wrap" tabindex="0" role="region" aria-label="Low-stock relief goods">${skeletonRows(3)}</div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Batches Expiring Soon (&le; <span id="re-window-label">14</span> Days)</h3>
        <span class="pill pill-warning">Dispatch First</span>
      </div>
      <div class="card-body"><div id="re-expiring" class="table-wrap" tabindex="0" role="region" aria-label="Imminent batch expirations">${skeletonRows(3)}</div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Under-Quota Municipalities</h3>
        <span class="pill pill-danger">Below Minimum Quota</span>
      </div>
      <div class="card-body"><div id="re-under-quota" class="table-wrap" tabindex="0" role="region" aria-label="Under-quota active municipalities">${skeletonRows(3)}</div></div>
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
            <thead><tr><th scope="col">Item Code</th><th scope="col">Item Name</th><th scope="col">Category</th><th scope="col" class="num">Active Stock</th><th scope="col" class="num">Min Threshold</th><th scope="col" class="num">Shortage</th></tr></thead>
            <tbody>
              ${low
                .map(
                  (g) => `<tr>
                    <td class="mono cell-nowrap"><strong>${esc(g.item_code)}</strong></td>
                    <td class="cell-wrap">${esc(g.item_name)}</td>
                    <td>${esc(g.category_name)}</td>
                    <td class="num"><strong>${fmtInt(g.total_active_stock)}</strong> ${esc(g.unit_of_measure)}</td>
                    <td class="num">${fmtInt(g.min_reorder_threshold)}</td>
                    <td class="num"><span class="pill pill-danger">${g.shortage_below_threshold === 0 ? 'AT THRESHOLD' : `-${fmtInt(g.shortage_below_threshold)}`}</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : emptyStateHtml('All active relief goods are above their reorder thresholds');

      const exp = data.expiring_batches || [];
      document.getElementById('re-expiring').innerHTML = exp.length
        ? `<table>
            <thead><tr><th scope="col">Batch Code</th><th scope="col">Item</th><th scope="col">Warehouse Hub</th><th scope="col" class="num">Available Qty</th><th scope="col">Expiry Date</th><th scope="col">Urgency</th></tr></thead>
            <tbody>
              ${exp
                .map(
                  (b) => `<tr>
                    <td class="mono cell-nowrap"><strong>${esc(b.batch_code)}</strong></td>
                    <td class="cell-wrap"><span class="mono">${esc(b.item_code)}</span> &mdash; ${esc(b.item_name)}</td>
                    <td class="cell-wrap">${esc(b.warehouse_hub)}</td>
                    <td class="num"><strong>${fmtInt(b.qty_available)}</strong> ${esc(b.unit_of_measure)}</td>
                    <td class="mono cell-nowrap">${esc(fmtDate(b.expiry_date))}</td>
                    <td><span class="pill ${b.days_until_expiry <= 7 ? 'pill-danger' : 'pill-warning'}">${b.days_until_expiry} day(s) left</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
        : emptyStateHtml(`No active batches expiring within ${data.expiry_window_days} days`);

      const under = data.under_quota_municipalities || [];
      document.getElementById('re-under-quota').innerHTML = under.length
        ? `<table>
            <thead><tr><th scope="col">Code</th><th scope="col">Municipality</th><th scope="col">Province</th><th scope="col">Priority</th><th scope="col" class="num">Posted Units</th><th scope="col" class="num">Min Quota</th><th scope="col" class="num">Deficit</th></tr></thead>
            <tbody>
              ${under
                .map(
                  (m) => `<tr>
                    <td class="mono cell-nowrap"><strong>${esc(m.muni_code)}</strong></td>
                    <td class="cell-wrap">${esc(m.municipality_name)}</td>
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
        : emptyStateHtml('All active municipalities have met their minimum relief quotas');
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
    <div id="muni-kpis" class="kpi-grid"></div>

    <div class="card">
      <div class="card-header">
        <h3>Municipalities &amp; Minimum Relief Quotas</h3>
        <button type="button" id="btn-add-muni" class="btn btn-primary btn-sm">+ Register Municipality</button>
      </div>
      <div class="card-body">
        <div id="muni-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="Municipalities and relief quotas">
          ${skeletonRows(5)}
        </div>
      </div>
    </div>
  `;

  let municipalities = [];

  function renderMuniKpis() {
    const kpiEl = document.getElementById('muni-kpis');
    if (!kpiEl) return;
    const active = municipalities.filter((m) => m.is_active);
    const metCount = active.filter((m) => Number(m.total_posted_units) >= Number(m.min_relief_quota)).length;
    const deficitCount = active.length - metCount;

    kpiEl.innerHTML = `
      <div class="kpi-card kpi-info">
        <div class="kpi-label">Registered Municipalities</div>
        <div class="kpi-value">${fmtInt(municipalities.length)}</div>
        <div class="kpi-note">${fmtInt(active.length)} active recipients</div>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Quota Met (Active)</div>
        <div class="kpi-value">${fmtInt(metCount)}</div>
        <div class="kpi-note">Posted units &ge; minimum quota</div>
      </div>
      <div class="kpi-card ${deficitCount > 0 ? 'kpi-danger' : ''}">
        <div class="kpi-label">Under-Quota Active</div>
        <div class="kpi-value">${fmtInt(deficitCount)}</div>
        <div class="kpi-note">Flagged in Exception Report</div>
      </div>
    `;
  }

  async function loadMunicipalities() {
    try {
      const res = await api.getMunicipalities();
      municipalities = res.municipalities || [];
      renderMuniKpis();
      renderTable();
    } catch (err) {
      showApiError(err, 'Failed to Load Municipalities');
    }
  }

  function renderTable() {
    const wrap = document.getElementById('muni-table-wrap');
    if (municipalities.length === 0) {
      wrap.innerHTML = emptyStateHtml('No municipalities registered yet');
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th scope="col">Code</th>
            <th scope="col">Municipality &amp; Province</th>
            <th scope="col">Priority</th>
            <th scope="col" class="num">Posted / Quota</th>
            <th scope="col">Quota Progress</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-actions">Actions</th>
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
                  <td class="mono cell-nowrap"><strong>${esc(m.muni_code)}</strong></td>
                  <td class="cell-wrap">
                    <strong>${esc(m.municipality_name)}</strong>
                    <div class="muted">${esc(m.province)}</div>
                  </td>
                  <td>${statusPill(m.priority_level)}</td>
                  <td class="num"><strong>${fmtInt(posted)}</strong> <span class="muted">/ ${fmtInt(quota)}</span></td>
                  <td>
                    <div class="meter-cell">
                      <div class="bar-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(m.municipality_name)} quota fulfillment">
                        <div class="bar-fill ${met ? 'success' : 'danger'}" style="width:${pct}%"></div>
                      </div>
                      <span class="meter-label">${pct}%</span>
                    </div>
                  </td>
                  <td>${m.is_active ? statusPill('ACTIVE') : statusPill('INACTIVE')}</td>
                  <td class="cell-actions"><button type="button" class="btn btn-secondary btn-sm btn-edit-muni" data-id="${m.municipality_id}" aria-label="Edit ${esc(m.muni_code)}">Edit</button></td>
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
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="mm-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="mm-submit">${isEdit ? 'Save Changes' : 'Register'}</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        bodyEl.querySelector('#mm-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#muni-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = bodyEl.querySelector('#mm-submit');
          const payload = {
            municipality_name: bodyEl.querySelector('#mm-name').value.trim(),
            province: bodyEl.querySelector('#mm-prov').value.trim(),
            min_relief_quota: Number(bodyEl.querySelector('#mm-quota').value),
            priority_level: bodyEl.querySelector('#mm-priority').value,
            is_active: bodyEl.querySelector('#mm-active').value === 'true',
          };
          if (!isEdit) payload.muni_code = bodyEl.querySelector('#mm-code').value.trim();

          await withPendingButton(submitBtn, isEdit ? 'Saving...' : 'Registering...', async () => {
            try {
              if (isEdit) {
                await api.updateMunicipality(existing.municipality_id, payload);
                closeModal();
                showGlobalAlert({ type: 'success', title: 'Municipality Updated', message: `Saved quota settings for ${existing.muni_code}.` });
              } else {
                const res = await api.createMunicipality(payload);
                closeModal();
                showGlobalAlert({ type: 'success', title: 'Municipality Registered', message: `Added ${res.municipality.muni_code} (${res.municipality.municipality_name}).` });
              }
              await loadMunicipalities();
            } catch (err) {
              showModalApiError(err, 'Municipality Operation Failed');
            }
          });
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
        <div id="users-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="User accounts">
          ${skeletonRows(4)}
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
            <th scope="col">ID</th>
            <th scope="col">Username</th>
            <th scope="col">Full Name</th>
            <th scope="col">Role</th>
            <th scope="col">Status</th>
            <th scope="col">Created</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${users
            .map(
              (u) => `
            <tr>
              <td class="mono cell-nowrap">#${u.user_id}</td>
              <td class="mono cell-nowrap"><strong>${esc(u.username)}</strong></td>
              <td>${esc(u.full_name)}</td>
              <td>${statusPill(u.role)}</td>
              <td>${u.is_active ? statusPill('ACTIVE') : statusPill('INACTIVE')}</td>
              <td class="cell-nowrap">${esc(fmtDateTime(u.created_at))}</td>
              <td class="cell-actions">
                <div class="btn-row-nowrap">
                  <button type="button" class="btn btn-secondary btn-sm btn-edit-user" data-id="${u.user_id}" aria-label="Edit user ${esc(u.username)}">Edit</button>
                  ${
                    u.is_active && u.user_id !== currentUser.user_id
                      ? `<button type="button" class="btn btn-danger-outline btn-sm btn-deact-user" data-id="${u.user_id}" aria-label="Deactivate user ${esc(u.username)}">Deactivate</button>`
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
        await withPendingButton(btn, 'Deactivating...', async () => {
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
            <input id="um-user" type="text" value="${esc(existing ? existing.username : '')}" ${isEdit ? 'disabled' : 'required'} autocomplete="off" />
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
            <input id="um-pass" type="password" ${isEdit ? '' : 'required'} minlength="6" autocomplete="new-password" placeholder="••••••••" />
          </div>
          <div class="field">
            <label for="um-active">Account Status</label>
            <select id="um-active">
              <option value="true" ${!existing || existing.is_active ? 'selected' : ''}>Active</option>
              <option value="false" ${existing && !existing.is_active ? 'selected' : ''}>Inactive</option>
            </select>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="um-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="um-submit">${isEdit ? 'Update Account' : 'Create Account'}</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        bodyEl.querySelector('#um-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#user-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = bodyEl.querySelector('#um-submit');
          const payload = {
            full_name: bodyEl.querySelector('#um-name').value.trim(),
            role: bodyEl.querySelector('#um-role').value,
            is_active: bodyEl.querySelector('#um-active').value === 'true',
          };
          const pw = bodyEl.querySelector('#um-pass').value;
          if (pw) payload.password = pw;
          if (!isEdit) payload.username = bodyEl.querySelector('#um-user').value.trim();

          await withPendingButton(submitBtn, isEdit ? 'Updating...' : 'Creating...', async () => {
            try {
              if (isEdit) {
                await api.updateUser(existing.user_id, payload);
                closeModal();
                showGlobalAlert({ type: 'success', title: 'Account Updated', message: `Updated account '${existing.username}' (logged to audit_logs).` });
              } else {
                const res = await api.createUser(payload);
                closeModal();
                showGlobalAlert({ type: 'success', title: 'Account Created', message: `Created ${res.user.role} account '${res.user.username}' (logged to audit_logs).` });
              }
              await loadUsers();
            } catch (err) {
              showModalApiError(err, 'User Account Action Failed');
            }
          });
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
          <div class="btn-row">
            <button type="submit" class="btn btn-primary">Filter Logs</button>
            <button type="button" id="al-reset" class="btn btn-secondary">Reset</button>
          </div>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3>Append-Only Audit Trail (<span id="al-count">0</span> entries)</h3>
        <span class="pill pill-info">Read-Only Immutable Log</span>
      </div>
      <div class="card-body">
        <div id="al-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="Immutable audit trail">
          ${skeletonRows(5)}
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
        wrap.innerHTML = emptyStateHtml(
          'No audit log records match the filter',
          'Reset the action or target table filter to view all logged events.'
        );
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th scope="col">Log ID</th>
              <th scope="col">Timestamp</th>
              <th scope="col">Actor</th>
              <th scope="col">Action</th>
              <th scope="col">Target</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            ${logs
              .map(
                (l) => `
              <tr>
                <td class="mono cell-nowrap">#${l.log_id}</td>
                <td class="cell-nowrap">${esc(fmtDateTime(l.created_at))}</td>
                <td>
                  <strong>${esc(l.full_name)}</strong><br/>
                  <span class="mono muted">@${esc(l.username)}</span> ${statusPill(l.role)}
                </td>
                <td><span class="pill ${l.action_type === 'POST_DISPATCH' ? 'pill-success' : l.action_type.includes('DEACTIVATE') || l.action_type.includes('CANCEL') ? 'pill-danger' : 'pill-info'}">${esc(l.action_type)}</span></td>
                <td class="mono cell-nowrap">${esc(l.target_table)} #${l.target_id}</td>
                <td class="cell-wrap">${esc(l.details || '—')}</td>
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
  document.getElementById('al-reset').addEventListener('click', () => {
    document.getElementById('al-action').value = '';
    document.getElementById('al-table').value = '';
    document.getElementById('al-limit').value = '100';
    loadLogs();
  });
  document.getElementById('al-print').addEventListener('click', () => window.print());

  await loadLogs();
}
