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

// =============================================================================
// 1. RELIEF GOODS CATALOG VIEW (FR-01 — Coordinator CRUD, Admin Read-Only)
// =============================================================================
export async function renderGoodsView(root, user) {
  const isCoordinator = user.role === 'COORDINATOR';

  root.innerHTML = `
    <div id="goods-kpis" class="kpi-grid"></div>

    <div class="card">
      <div class="card-header">
        <h3>All Relief Goods</h3>
        <div class="btn-row">
          ${
            isCoordinator
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-good">+ Add Relief Good</button>`
              : `<span class="pill pill-info">View Only</span>`
          }
        </div>
      </div>
      <div class="card-body">
        <form id="goods-filter-form" class="toolbar toolbar-spaced">
          <div class="field field-grow">
            <label for="goods-search">Search Code or Name</label>
            <input id="goods-search" type="search" placeholder="e.g., FFP-101, Rice, Water..." />
          </div>
          <div class="field">
            <label for="goods-cat-filter">Category</label>
            <select id="goods-cat-filter"><option value="">All Categories</option></select>
          </div>
          <div class="field">
            <label for="goods-status-filter">Status</label>
            <select id="goods-status-filter">
              <option value="">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </div>
          <div class="btn-row">
            <button type="submit" class="btn btn-primary">Filter</button>
            <button type="button" id="goods-reset-btn" class="btn btn-secondary">Reset</button>
          </div>
        </form>

        <div id="goods-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="Relief goods catalog">
          ${skeletonRows(5)}
        </div>
      </div>
    </div>
  `;

  let categories = [];
  let goods = [];

  async function loadCategories() {
    const res = await api.getCategories();
    categories = res.categories || [];
    const sel = document.getElementById('goods-cat-filter');
    if (sel) {
      sel.innerHTML =
        `<option value="">All Categories</option>` +
        categories.map((c) => `<option value="${c.category_id}">${esc(c.category_name)}</option>`).join('');
    }
  }

  function renderKpis() {
    const kpiEl = document.getElementById('goods-kpis');
    if (!kpiEl) return;
    const activeItems = goods.filter((g) => g.status === 'ACTIVE');
    const totalUnits = activeItems.reduce((acc, g) => acc + Number(g.total_active_stock || 0), 0);
    const lowStock = activeItems.filter((g) => Number(g.total_active_stock) <= Number(g.min_reorder_threshold)).length;
    const perishableCount = activeItems.filter((g) => g.is_perishable).length;

    kpiEl.innerHTML = `
      <div class="kpi-card kpi-info">
        <div class="kpi-label">Catalog Items Shown</div>
        <div class="kpi-value">${fmtInt(goods.length)}</div>
        <div class="kpi-note">${fmtInt(activeItems.length)} active in catalog</div>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Active Units on Hand</div>
        <div class="kpi-value">${fmtInt(totalUnits)}</div>
        <div class="kpi-note">Across active non-expired lots</div>
      </div>
      <div class="kpi-card ${lowStock > 0 ? 'kpi-danger' : ''}">
        <div class="kpi-label">Low-Stock Items</div>
        <div class="kpi-value">${fmtInt(lowStock)}</div>
        <div class="kpi-note">At or below reorder threshold</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Perishable SKUs</div>
        <div class="kpi-value">${fmtInt(perishableCount)}</div>
        <div class="kpi-note">Enforced FEFO expiry tracking</div>
      </div>
    `;
  }

  async function loadGoods() {
    const search = document.getElementById('goods-search')?.value.trim() || '';
    const category_id = document.getElementById('goods-cat-filter')?.value || '';
    const status = document.getElementById('goods-status-filter')?.value || '';

    try {
      const res = await api.getGoods({ search, category_id, status });
      goods = res.goods || [];
      renderKpis();
      renderTable();
    } catch (err) {
      showApiError(err, 'Failed to Load Catalog');
    }
  }

  function renderTable() {
    const wrap = document.getElementById('goods-table-wrap');
    if (!wrap) return;
    if (goods.length === 0) {
      wrap.innerHTML = emptyStateHtml(
        'No relief goods match the current filter',
        'Adjust your search keywords or reset the category and status filters.'
      );
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th scope="col">Item Code</th>
            <th scope="col">Relief Item</th>
            <th scope="col">Category</th>
            <th scope="col">Shelf Type</th>
            <th scope="col" class="num">Active Stock</th>
            <th scope="col" class="num">Threshold</th>
            <th scope="col">Status</th>
            ${isCoordinator ? '<th scope="col" class="cell-actions">Actions</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${goods
            .map((g) => {
              const isLow = g.status === 'ACTIVE' && Number(g.total_active_stock) <= Number(g.min_reorder_threshold);
              return `
                <tr>
                  <td class="mono cell-nowrap"><strong>${esc(g.item_code)}</strong></td>
                  <td class="cell-wrap">
                    <strong>${esc(g.item_name)}</strong>
                    <div class="muted">Unit: ${esc(g.unit_of_measure)}</div>
                  </td>
                  <td>${esc(g.category_name)}</td>
                  <td>${g.is_perishable ? '<span class="pill pill-warning">Perishable</span>' : '<span class="pill pill-muted">Non-Perishable</span>'}</td>
                  <td class="num">
                    <strong>${fmtInt(g.total_active_stock)}</strong> <span class="muted">${esc(g.unit_of_measure)}</span>
                    ${isLow ? ' <span class="pill pill-danger">LOW</span>' : ''}
                  </td>
                  <td class="num">${fmtInt(g.min_reorder_threshold)}</td>
                  <td>${statusPill(g.status)}</td>
                  ${
                    isCoordinator
                      ? `<td class="cell-actions">
                          <div class="btn-row-nowrap">
                            <button type="button" class="btn btn-secondary btn-sm btn-edit-good" data-id="${g.good_id}" aria-label="Edit ${esc(g.item_code)}">Edit</button>
                            ${
                              g.status === 'ACTIVE'
                                ? `<button type="button" class="btn btn-danger-outline btn-sm btn-deact-good" data-id="${g.good_id}" aria-label="Deactivate ${esc(g.item_code)}">Deactivate</button>`
                                : ''
                            }
                          </div>
                        </td>`
                      : ''
                  }
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    `;

    if (isCoordinator) {
      wrap.querySelectorAll('.btn-edit-good').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = goods.find((x) => x.good_id === Number(btn.dataset.id));
          if (item) openGoodModal(item);
        });
      });

      wrap.querySelectorAll('.btn-deact-good').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.dataset.id);
          const item = goods.find((x) => x.good_id === id);
          if (!window.confirm(`Deactivate relief good ${item ? item.item_code : id}?`)) return;
          await withPendingButton(btn, 'Deactivating...', async () => {
            try {
              await api.deactivateGood(id);
              showGlobalAlert({
                type: 'success',
                title: 'Relief Good Deactivated',
                message: `${item ? item.item_code : 'Item'} is now marked INACTIVE.`,
              });
              await loadGoods();
            } catch (err) {
              showApiError(err, 'Deactivation Failed');
            }
          });
        });
      });
    }
  }

  function openGoodModal(existing = null) {
    const isEdit = Boolean(existing);
    openModal(
      isEdit ? `Edit Relief Good — ${existing.item_code}` : 'Register New Relief Good',
      `
      <form id="good-modal-form" class="form-stack">
        <div class="form-grid">
          <div class="field">
            <label for="m-item-code">Item Code (Unique)</label>
            <input id="m-item-code" type="text" value="${esc(existing ? existing.item_code : '')}"
                   placeholder="e.g., FFP-001" required />
          </div>
          <div class="field">
            <label for="m-cat">Category</label>
            <select id="m-cat" required>
              ${categories
                .map(
                  (c) =>
                    `<option value="${c.category_id}" ${existing && existing.category_id === c.category_id ? 'selected' : ''}>${esc(c.category_name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label for="m-item-name">Item Name / Description</label>
          <input id="m-item-name" type="text" value="${esc(existing ? existing.item_name : '')}"
                 placeholder="e.g., Family Food Pack (Emergency Wave)" required />
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="m-uom">Unit of Measure</label>
            <input id="m-uom" type="text" value="${esc(existing ? existing.unit_of_measure : 'pack')}"
                   placeholder="pack, case, sack, kit, piece" required />
          </div>
          <div class="field">
            <label for="m-threshold">Min Reorder Threshold</label>
            <input id="m-threshold" type="number" min="0" value="${existing ? existing.min_reorder_threshold : 10}" required />
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="m-perishable">Perishable?</label>
            <select id="m-perishable">
              <option value="true" ${!existing || existing.is_perishable ? 'selected' : ''}>Yes — Requires Expiry Date</option>
              <option value="false" ${existing && !existing.is_perishable ? 'selected' : ''}>No — Non-Perishable (NULL Expiry)</option>
            </select>
          </div>
          ${
            isEdit
              ? `<div class="field">
                  <label for="m-status">Status</label>
                  <select id="m-status">
                    <option value="ACTIVE" ${existing.status === 'ACTIVE' ? 'selected' : ''}>ACTIVE</option>
                    <option value="INACTIVE" ${existing.status === 'INACTIVE' ? 'selected' : ''}>INACTIVE</option>
                  </select>
                </div>`
              : ''
          }
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="m-submit">${isEdit ? 'Save Changes' : 'Create Item'}</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        bodyEl.querySelector('#m-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#good-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = bodyEl.querySelector('#m-submit');
          const payload = {
            item_code: bodyEl.querySelector('#m-item-code').value.trim(),
            item_name: bodyEl.querySelector('#m-item-name').value.trim(),
            category_id: Number(bodyEl.querySelector('#m-cat').value),
            unit_of_measure: bodyEl.querySelector('#m-uom').value.trim(),
            min_reorder_threshold: Number(bodyEl.querySelector('#m-threshold').value),
            is_perishable: bodyEl.querySelector('#m-perishable').value === 'true',
          };
          if (isEdit) {
            payload.status = bodyEl.querySelector('#m-status').value;
          }

          await withPendingButton(submitBtn, isEdit ? 'Saving...' : 'Creating...', async () => {
            try {
              if (isEdit) {
                const res = await api.updateGood(existing.good_id, payload);
                closeModal();
                showGlobalAlert({
                  type: 'success',
                  title: 'Relief Good Updated',
                  message: `Saved changes to ${res.good.item_code} (${res.good.item_name}).`,
                });
              } else {
                const res = await api.createGood(payload);
                closeModal();
                showGlobalAlert({
                  type: 'success',
                  title: 'Relief Good Registered',
                  message: `Created ${res.good.item_code} (${res.good.item_name}).`,
                });
              }
              await loadGoods();
            } catch (err) {
              showModalApiError(err, isEdit ? 'Update Failed' : 'Create Relief Good Failed');
            }
          });
        });
      }
    );
  }

  document.getElementById('goods-filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadGoods();
  });

  document.getElementById('goods-reset-btn').addEventListener('click', () => {
    document.getElementById('goods-search').value = '';
    document.getElementById('goods-cat-filter').value = '';
    document.getElementById('goods-status-filter').value = '';
    loadGoods();
  });

  if (isCoordinator) {
    document.getElementById('btn-add-good').addEventListener('click', () => openGoodModal(null));
  }

  await loadCategories();
  await loadGoods();
}

// =============================================================================
// 2. STOCK BATCH INTAKE & BALANCES VIEW (FR-01 — Coordinator CRUD, Admin Read-Only)
// =============================================================================
export async function renderBatchesView(root, user) {
  const isCoordinator = user.role === 'COORDINATOR';

  root.innerHTML = `
    <div id="batches-kpis" class="kpi-grid"></div>

    <div class="card">
      <div class="card-header">
        <h3>Stock Batches (Oldest Expiry First)</h3>
        <div class="btn-row">
          ${
            isCoordinator
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-batch">+ Record Batch</button>`
              : '<span class="pill pill-info">View Only</span>'
          }
        </div>
      </div>
      <div class="card-body">
        <form id="batch-filter-form" class="toolbar toolbar-spaced">
          <div class="field">
            <label for="bf-good">Relief Good</label>
            <select id="bf-good"><option value="">All Goods</option></select>
          </div>
          <div class="field">
            <label for="bf-status">Status</label>
            <select id="bf-status">
              <option value="">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="DEPLETED">DEPLETED</option>
            </select>
          </div>
          <div class="field">
            <label for="bf-hub">Warehouse Hub</label>
            <input id="bf-hub" type="search" placeholder="Filter by hub..." />
          </div>
          <label class="checkbox-row" for="bf-eligible">
            <input id="bf-eligible" type="checkbox" />
            <span>Dispatch-Eligible Only</span>
          </label>
          <div class="btn-row">
            <button type="submit" class="btn btn-primary">Apply</button>
            <button type="button" id="bf-reset" class="btn btn-secondary">Reset</button>
          </div>
        </form>

        <div id="batches-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="Stock batches and expiration balances">
          ${skeletonRows(5)}
        </div>
      </div>
    </div>
  `;

  let goods = [];
  let batches = [];

  async function loadGoodsOptions() {
    const res = await api.getGoods();
    goods = res.goods || [];

    const filterSel = document.getElementById('bf-good');
    if (filterSel) {
      filterSel.innerHTML =
        `<option value="">All Goods</option>` +
        goods.map((g) => `<option value="${g.good_id}">${esc(g.item_code)} — ${esc(g.item_name)}</option>`).join('');
    }
  }

  function renderBatchKpis() {
    const kpiEl = document.getElementById('batches-kpis');
    if (!kpiEl) return;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const eligibleLots = batches.filter((b) => b.status === 'ACTIVE' && Number(b.qty_available) > 0 && !b.is_past_expiry);
    const eligibleUnits = eligibleLots.reduce((acc, b) => acc + Number(b.qty_available || 0), 0);
    const imminentCount = eligibleLots.filter((b) => {
      if (!b.expiry_date) return false;
      const exp = new Date(String(b.expiry_date).slice(0, 10) + 'T00:00:00');
      const diff = Math.round((exp - today) / 86400000);
      return diff >= 0 && diff <= 14;
    }).length;
    const ineligibleCount = batches.filter((b) => b.is_past_expiry || b.status === 'EXPIRED').length;

    kpiEl.innerHTML = `
      <div class="kpi-card kpi-info">
        <div class="kpi-label">Total Lots</div>
        <div class="kpi-value">${fmtInt(batches.length)}</div>
        <div class="kpi-note">${fmtInt(eligibleLots.length)} ready to dispatch</div>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Available Units</div>
        <div class="kpi-value">${fmtInt(eligibleUnits)}</div>
        <div class="kpi-note">Active &amp; unexpired stock</div>
      </div>
      <div class="kpi-card ${imminentCount > 0 ? 'kpi-warning' : ''}">
        <div class="kpi-label">Expiring &le; 14 Days</div>
        <div class="kpi-value">${fmtInt(imminentCount)}</div>
        <div class="kpi-note">Dispatched first automatically</div>
      </div>
      <div class="kpi-card ${ineligibleCount > 0 ? 'kpi-danger' : ''}">
        <div class="kpi-label">Expired Lots</div>
        <div class="kpi-value">${fmtInt(ineligibleCount)}</div>
        <div class="kpi-note">Blocked from dispatch</div>
      </div>
    `;
  }

  async function loadBatches() {
    const good_id = document.getElementById('bf-good')?.value || '';
    const status = document.getElementById('bf-status')?.value || '';
    const warehouse_hub = document.getElementById('bf-hub')?.value.trim() || '';
    const eligible_only = document.getElementById('bf-eligible')?.checked ? 'true' : '';

    try {
      const res = await api.getBatches({ good_id, status, warehouse_hub, eligible_only });
      batches = res.batches || [];
      renderBatchKpis();
      renderTable();
    } catch (err) {
      showApiError(err, 'Failed to Load Batches');
    }
  }

  function expiryBadge(batch) {
    if (!batch.expiry_date) return `<span class="pill pill-muted">Non-Perishable</span>`;
    if (batch.is_past_expiry) {
      return `<span class="pill pill-danger">Expired</span>`;
    }
    const exp = new Date(String(batch.expiry_date).slice(0, 10) + 'T00:00:00');
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((exp - today) / 86400000);
    if (batch.status === 'ACTIVE' && batch.qty_available > 0 && diffDays <= 14) {
      return `<span class="pill pill-warning">Expiring in ${diffDays}d</span>`;
    }
    return `<span class="pill pill-success">${diffDays}d remaining</span>`;
  }

  function renderTable() {
    const wrap = document.getElementById('batches-table-wrap');
    if (!wrap) return;
    if (batches.length === 0) {
      wrap.innerHTML = emptyStateHtml(
        'No stock batches found',
        isCoordinator ? 'Click "+ Record Batch" to log incoming supplies or reset your filters.' : 'Try adjusting your filter selection.'
      );
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th scope="col">Batch Code</th>
            <th scope="col">Relief Good</th>
            <th scope="col">Warehouse Hub</th>
            <th scope="col" class="num">Available / Rcvd</th>
            <th scope="col">Shelf Life</th>
            <th scope="col">Status</th>
            ${isCoordinator ? '<th scope="col" class="cell-actions">Actions</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${batches
            .map(
              (b) => `
            <tr>
              <td class="mono cell-nowrap"><strong>${esc(b.batch_code)}</strong></td>
              <td class="cell-wrap">
                <span class="mono">${esc(b.item_code)}</span> &mdash; <strong>${esc(b.item_name)}</strong>
              </td>
              <td class="cell-wrap">${esc(b.warehouse_hub)}</td>
              <td class="num">
                <strong>${fmtInt(b.qty_available)}</strong> <span class="muted">/ ${fmtInt(b.qty_received)} ${esc(b.unit_of_measure)}</span>
              </td>
              <td>
                <div class="mono">${esc(fmtDate(b.expiry_date))}</div>
                <div>${expiryBadge(b)}</div>
              </td>
              <td>${statusPill(b.status)}</td>
              ${
                isCoordinator
                  ? `<td class="cell-actions"><button type="button" class="btn btn-secondary btn-sm btn-edit-batch" data-id="${b.batch_id}" aria-label="Edit batch ${esc(b.batch_code)}">Edit</button></td>`
                  : ''
              }
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    if (isCoordinator) {
      wrap.querySelectorAll('.btn-edit-batch').forEach((btn) => {
        btn.addEventListener('click', () => {
          const batch = batches.find((x) => x.batch_id === Number(btn.dataset.id));
          if (batch) openEditBatchModal(batch);
        });
      });
    }
  }

  function openAddBatchModal() {
    const activeGoods = goods.filter((g) => g.status === 'ACTIVE');
    openModal(
      'Record Incoming Stock Batch',
      `
      <form id="batch-intake-form" class="form-stack">
        <div class="field">
          <label for="b-good">Relief Good (Active)</label>
          <select id="b-good" required>
            ${activeGoods
              .map(
                (g) =>
                  `<option value="${g.good_id}" data-perishable="${g.is_perishable}">${esc(g.item_code)} — ${esc(g.item_name)} (${g.is_perishable ? 'Perishable' : 'Non-Perishable'})</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="b-code">Batch Code (Unique)</label>
            <input id="b-code" type="text" placeholder="e.g., BATCH-FFP-2026-01" required />
          </div>
          <div class="field">
            <label for="b-qty">Quantity Received</label>
            <input id="b-qty" type="number" min="1" value="50" required />
          </div>
        </div>
        <div class="field">
          <label for="b-hub">Warehouse Hub</label>
          <input id="b-hub" type="text" value="Central Hub - Tacloban Warehouse A" required />
        </div>
        <div class="field">
          <label for="b-expiry">Expiration Date <span id="b-expiry-hint" class="muted"></span></label>
          <input id="b-expiry" type="date" />
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="b-cancel">Cancel</button>
          <button type="submit" id="batch-intake-submit" class="btn btn-primary">Record Batch</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        const sel = bodyEl.querySelector('#b-good');
        const expInput = bodyEl.querySelector('#b-expiry');
        const hint = bodyEl.querySelector('#b-expiry-hint');

        const syncExpiry = () => {
          const opt = sel.options[sel.selectedIndex];
          const isPerishable = opt && opt.dataset.perishable === 'true';
          expInput.required = Boolean(isPerishable);
          if (hint) hint.textContent = isPerishable ? '(Required)' : '(Leave blank — Non-Perishable)';
          if (!isPerishable) expInput.value = '';
        };
        syncExpiry();
        sel.addEventListener('change', syncExpiry);

        bodyEl.querySelector('#b-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#batch-intake-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = bodyEl.querySelector('#batch-intake-submit');
          const payload = {
            good_id: Number(sel.value),
            batch_code: bodyEl.querySelector('#b-code').value.trim(),
            warehouse_hub: bodyEl.querySelector('#b-hub').value.trim(),
            qty_received: Number(bodyEl.querySelector('#b-qty').value),
            expiry_date: expInput.value || null,
          };
          await withPendingButton(submitBtn, 'Recording...', async () => {
            try {
              const res = await api.createBatch(payload);
              closeModal();
              showGlobalAlert({
                type: 'success',
                title: 'Incoming Batch Recorded',
                message: `Batch ${res.batch.batch_code} (${res.batch.qty_received} units) added to inventory.`,
              });
              await loadBatches();
            } catch (err) {
              showModalApiError(err, 'Batch Intake Failed');
            }
          });
        });
      }
    );
  }

  function openEditBatchModal(batch) {
    openModal(
      `Edit Batch — ${batch.batch_code}`,
      `
      <form id="edit-batch-form" class="form-stack">
        <div class="field">
          <label for="eb-hub">Warehouse Hub</label>
          <input id="eb-hub" type="text" value="${esc(batch.warehouse_hub)}" required />
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="eb-expiry">Expiry Date (blank = Non-Perishable)</label>
            <input id="eb-expiry" type="date" value="${batch.expiry_date ? esc(String(batch.expiry_date).slice(0, 10)) : ''}" />
          </div>
          <div class="field">
            <label for="eb-status">Status</label>
            <select id="eb-status">
              <option value="ACTIVE" ${batch.status === 'ACTIVE' ? 'selected' : ''}>ACTIVE</option>
              <option value="EXPIRED" ${batch.status === 'EXPIRED' ? 'selected' : ''}>EXPIRED</option>
              <option value="DEPLETED" ${batch.status === 'DEPLETED' ? 'selected' : ''}>DEPLETED</option>
            </select>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="eb-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="eb-submit">Save Batch</button>
        </div>
      </form>
      `,
      (bodyEl) => {
        bodyEl.querySelector('#eb-cancel').addEventListener('click', closeModal);
        bodyEl.querySelector('#edit-batch-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const submitBtn = bodyEl.querySelector('#eb-submit');
          await withPendingButton(submitBtn, 'Saving...', async () => {
            try {
              await api.updateBatch(batch.batch_id, {
                warehouse_hub: bodyEl.querySelector('#eb-hub').value.trim(),
                expiry_date: bodyEl.querySelector('#eb-expiry').value || null,
                status: bodyEl.querySelector('#eb-status').value,
              });
              closeModal();
              showGlobalAlert({
                type: 'success',
                title: 'Stock Batch Updated',
                message: `Updated ${batch.batch_code}.`,
              });
              await loadBatches();
            } catch (err) {
              showModalApiError(err, 'Batch Update Failed');
            }
          });
        });
      }
    );
  }

  document.getElementById('batch-filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    loadBatches();
  });

  document.getElementById('bf-reset').addEventListener('click', () => {
    document.getElementById('bf-good').value = '';
    document.getElementById('bf-status').value = '';
    document.getElementById('bf-hub').value = '';
    document.getElementById('bf-eligible').checked = false;
    loadBatches();
  });

  if (isCoordinator) {
    document.getElementById('btn-add-batch').addEventListener('click', openAddBatchModal);
  }

  await loadGoodsOptions();
  await loadBatches();
}

// =============================================================================
// 3. MULTI-ITEM DISPATCH WAYBILL CREATOR & REGISTRY (FR-02, TRX-01, TRX-02, TC-05/06)
// =============================================================================
export async function renderDispatchesView(root) {
  let lineCounter = 0;

  root.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>New Supply Dispatch</h3>
        <span class="pill pill-info">Oldest Expiry Allocated First</span>
      </div>
      <div class="card-body">
        <form id="dispatch-form" class="form-stack">
          <div class="form-grid">
            <div class="field">
              <label for="d-muni">Destination Municipality</label>
              <select id="d-muni" required></select>
            </div>
            <div class="field">
              <label for="d-remarks">Notes / Remarks (Optional)</label>
              <input id="d-remarks" type="text" placeholder="e.g., Typhoon relief replenishment — Wave 2" />
            </div>
          </div>

          <div>
            <div class="section-bar">
              <span class="section-bar-title">Items to Dispatch</span>
              <button type="button" id="btn-add-line" class="btn btn-secondary btn-sm">+ Add Item</button>
            </div>
            <div id="dispatch-lines" class="form-stack"></div>
          </div>

          <details class="advanced-disclosure">
            <summary>Advanced &amp; Demo Options</summary>
            <div class="advanced-disclosure-body">
              <div class="field">
                <label for="d-waybill">Custom Waybill Code (Optional &mdash; auto-generated if blank)</label>
                <input id="d-waybill" type="text" placeholder="e.g., WB-2026-0100" />
              </div>
              <div class="rollback-box">
                <label class="checkbox-row" for="d-simulate-error">
                  <input type="checkbox" id="d-simulate-error" />
                  <span>
                    <strong>Simulate Transaction Failure Before Commit</strong>
                    (<span class="mono">?simulate_error=true</span>)
                  </span>
                </label>
                <div class="alert-detail">
                  Tests atomic rollback: executes allocations and deductions, then aborts before commit so stock remains untouched.
                </div>
              </div>
            </div>
          </details>

          <div class="form-actions">
            <button type="button" id="btn-save-draft" class="btn btn-secondary">
              Save Draft
            </button>
            <button type="submit" id="btn-post-dispatch" class="btn btn-success">
              Post Dispatch
            </button>
          </div>
        </form>
      </div>
    </div>

    <div id="fefo-receipt-container" class="hidden"></div>

    <div class="card">
      <div class="card-header">
        <h3>Dispatch History</h3>
        <div class="toolbar-inline">
          <label for="df-status" class="visually-hidden">Filter waybills by status</label>
          <select id="df-status" aria-label="Filter waybills by status">
            <option value="">All Statuses</option>
            <option value="POSTED">POSTED</option>
            <option value="DRAFT">DRAFT</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
          <button type="button" id="df-refresh" class="btn btn-secondary btn-sm">Refresh</button>
        </div>
      </div>
      <div class="card-body">
        <div id="dispatches-table-wrap" class="table-wrap" tabindex="0" role="region" aria-label="Dispatch waybill registry">
          ${skeletonRows(4)}
        </div>
      </div>
    </div>
  `;

  let activeGoods = [];
  let dispatches = [];

  async function loadFormOptions() {
    const [muniRes, goodsRes] = await Promise.all([
      api.getMunicipalities({ active_only: 'true' }),
      api.getGoods({ status: 'ACTIVE' }),
    ]);

    const munis = muniRes.municipalities || [];
    activeGoods = goodsRes.goods || [];

    const muniSel = document.getElementById('d-muni');
    muniSel.innerHTML = munis
      .map(
        (m) =>
          `<option value="${m.municipality_id}">${esc(m.muni_code)} — ${esc(m.municipality_name)}, ${esc(m.province)} (Quota: ${m.total_posted_units}/${m.min_relief_quota})</option>`
      )
      .join('');

    const linesContainer = document.getElementById('dispatch-lines');
    if (linesContainer.children.length === 0) {
      addLineRow();
    } else {
      const existingValues = Array.from(linesContainer.querySelectorAll('.line-good')).map((s) => s.value);
      linesContainer.querySelectorAll('.line-good').forEach((sel, idx) => {
        sel.innerHTML = buildGoodsOptionsHtml();
        if (existingValues[idx]) sel.value = existingValues[idx];
      });
    }
  }

  function buildGoodsOptionsHtml() {
    return activeGoods
      .map(
        (g) =>
          `<option value="${g.good_id}">${esc(g.item_code)} — ${esc(g.item_name)} [Available: ${fmtInt(g.total_active_stock)} ${esc(g.unit_of_measure)}]</option>`
      )
      .join('');
  }

  function syncLineRemoveButtons() {
    const container = document.getElementById('dispatch-lines');
    if (!container) return;
    const rows = Array.from(container.querySelectorAll('.line-item-row'));
    rows.forEach((row, index) => {
      const btn = row.querySelector('.btn-remove-line');
      if (btn) {
        btn.disabled = rows.length <= 1;
        btn.setAttribute('aria-label', `Remove item row ${index + 1}`);
      }
    });
  }

  function addLineRow() {
    lineCounter += 1;
    const goodSelectId = `line-good-${lineCounter}`;
    const qtyInputId = `line-qty-${lineCounter}`;
    const container = document.getElementById('dispatch-lines');
    const row = document.createElement('div');
    row.className = 'line-item-row';
    row.innerHTML = `
      <div class="field">
        <label for="${goodSelectId}">Relief Good</label>
        <select id="${goodSelectId}" class="line-good" required>${buildGoodsOptionsHtml()}</select>
      </div>
      <div class="field">
        <label for="${qtyInputId}">Quantity</label>
        <input id="${qtyInputId}" class="line-qty" type="number" min="1" value="1" required />
      </div>
      <button type="button" class="btn btn-danger-outline btn-sm btn-remove-line">Remove</button>
    `;
    row.querySelector('.btn-remove-line').addEventListener('click', () => {
      if (container.children.length > 1) {
        row.remove();
        syncLineRemoveButtons();
      }
    });
    container.appendChild(row);
    syncLineRemoveButtons();
  }

  function collectFormPayload() {
    const municipality_id = Number(document.getElementById('d-muni').value);
    const waybill_code = document.getElementById('d-waybill').value.trim() || undefined;
    const remarks = document.getElementById('d-remarks').value.trim() || null;
    const rows = Array.from(document.querySelectorAll('#dispatch-lines .line-item-row'));
    const items = rows.map((r) => ({
      good_id: Number(r.querySelector('.line-good').value),
      quantity: Number(r.querySelector('.line-qty').value),
    }));
    return { municipality_id, waybill_code, remarks, items };
  }

  function renderFefoReceipt(result) {
    const container = document.getElementById('fefo-receipt-container');
    container.classList.remove('hidden');
    container.innerHTML = `
      <div class="receipt-panel">
        <div class="receipt-header">
          <h4>Committed Waybill: <span class="mono">${esc(result.dispatch.waybill_code)}</span> &rarr; ${esc(result.dispatch.municipality_name)}</h4>
          <span class="pill pill-success">COMMITTED &bull; Audit Log #${result.audit_log.log_id} (${esc(result.audit_log.action_type)})</span>
        </div>
        <p class="receipt-summary">
          Total Dispatched: <strong>${fmtInt(result.total_units)} units</strong> across ${result.allocations.length} FEFO batch allocation(s).
        </p>
        <div class="table-wrap" tabindex="0" role="region" aria-label="Committed FEFO batch allocations">
          <table>
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Allocated Batch (FEFO)</th>
                <th scope="col">Batch Expiry</th>
                <th scope="col" class="num">Qty Deducted</th>
                <th scope="col" class="num">Remaining Balance</th>
                <th scope="col">Batch Status After</th>
              </tr>
            </thead>
            <tbody>
              ${result.allocations
                .map(
                  (a) => `
                <tr>
                  <td><span class="mono">${esc(a.item_code)}</span> &mdash; ${esc(a.item_name)}</td>
                  <td class="mono cell-nowrap"><strong>${esc(a.batch_code)}</strong></td>
                  <td class="mono cell-nowrap">${esc(fmtDate(a.expiry_date))}</td>
                  <td class="num"><strong>-${fmtInt(a.qty_dispatched)}</strong> ${esc(a.unit_of_measure)}</td>
                  <td class="num"><strong>${fmtInt(a.remaining_qty_available)}</strong></td>
                  <td>${statusPill(a.batch_status_after)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function loadDispatches() {
    const status = document.getElementById('df-status')?.value || '';
    try {
      const res = await api.getDispatches({ status });
      dispatches = res.dispatches || [];
      renderDispatchesTable();
    } catch (err) {
      showApiError(err, 'Failed to Load Dispatches');
    }
  }

  function renderDispatchesTable() {
    const wrap = document.getElementById('dispatches-table-wrap');
    if (!wrap) return;
    if (dispatches.length === 0) {
      wrap.innerHTML = emptyStateHtml(
        'No dispatches match the selected status',
        'Create a draft or post an atomic FEFO waybill using the form above.'
      );
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th scope="col">Waybill</th>
            <th scope="col">Date</th>
            <th scope="col">Municipality</th>
            <th scope="col">Coordinator</th>
            <th scope="col" class="num">Total Units</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${dispatches
            .map(
              (d) => `
            <tr>
              <td class="mono cell-nowrap"><strong>${esc(d.waybill_code)}</strong></td>
              <td class="cell-nowrap">${esc(fmtDateTime(d.dispatch_date))}</td>
              <td class="cell-wrap"><span class="mono">${esc(d.muni_code)}</span> ${esc(d.municipality_name)}</td>
              <td>${esc(d.dispatched_by_name)}</td>
              <td class="num"><strong>${fmtInt(d.total_units)}</strong> <span class="muted">(${d.line_count} ${Number(d.line_count) === 1 ? 'line' : 'lines'})</span></td>
              <td>${statusPill(d.status)}</td>
              <td class="cell-actions">
                <div class="btn-row-nowrap">
                  <button type="button" class="btn btn-secondary btn-sm btn-view-disp" data-id="${d.dispatch_id}" aria-label="Details for ${esc(d.waybill_code)}">Details</button>
                  ${
                    d.status === 'DRAFT'
                      ? `<button type="button" class="btn btn-success btn-sm btn-post-draft" data-id="${d.dispatch_id}" aria-label="Post FEFO for ${esc(d.waybill_code)}">Post FEFO</button>
                         <button type="button" class="btn btn-danger-outline btn-sm btn-cancel-draft" data-id="${d.dispatch_id}" aria-label="Cancel ${esc(d.waybill_code)}">Cancel</button>`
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

    wrap.querySelectorAll('.btn-view-disp').forEach((btn) => {
      btn.addEventListener('click', () => showDispatchDetailsModal(Number(btn.dataset.id)));
    });

    wrap.querySelectorAll('.btn-post-draft').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const draftId = Number(btn.dataset.id);
        const simulate = document.getElementById('d-simulate-error')?.checked || false;
        await withPendingButton(btn, 'Posting...', async () => {
          try {
            const res = await api.postDispatch({ draft_dispatch_id: draftId }, simulate);
            renderFefoReceipt(res);
            showGlobalAlert({
              type: 'success',
              title: 'Draft Dispatch Posted via FEFO',
              message: `Waybill ${res.dispatch.waybill_code} committed (${res.total_units} units deducted).`,
            });
            await Promise.all([loadFormOptions(), loadDispatches()]);
          } catch (err) {
            showApiError(err, 'Post Draft Failed');
          }
        });
      });
    });

    wrap.querySelectorAll('.btn-cancel-draft').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id);
        if (!window.confirm('Cancel this DRAFT dispatch? Stock balances will remain untouched.')) return;
        await withPendingButton(btn, 'Cancelling...', async () => {
          try {
            const res = await api.cancelDispatch(id);
            showGlobalAlert({
              type: 'info',
              title: 'Draft Cancelled',
              message: `Waybill ${res.dispatch.waybill_code} marked CANCELLED (no stock modified).`,
            });
            await loadDispatches();
          } catch (err) {
            showApiError(err, 'Cancel Draft Failed');
          }
        });
      });
    });
  }

  async function showDispatchDetailsModal(dispatchId) {
    try {
      const res = await api.getDispatch(dispatchId);
      const d = res.dispatch;
      const items = res.items || [];
      openModal(
        `Waybill ${d.waybill_code}`,
        `
        <div class="form-stack">
          <div class="section-bar">
            <div>
              <strong>${esc(d.municipality_name)}, ${esc(d.province)}</strong>
              <div class="muted">${esc(fmtDateTime(d.dispatch_date))} &bull; By ${esc(d.dispatched_by_name)}</div>
            </div>
            ${statusPill(d.status)}
          </div>
          ${d.remarks ? `<div class="muted"><strong>Remarks:</strong> ${esc(d.remarks)}</div>` : ''}
          <div class="table-wrap" tabindex="0" role="region" aria-label="Waybill line items">
            <table>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Batch</th>
                  <th scope="col">Expiry</th>
                  <th scope="col" class="num">Qty</th>
                </tr>
              </thead>
              <tbody>
                ${items
                  .map(
                    (it) => `
                  <tr>
                    <td><span class="mono">${esc(it.item_code)}</span> &mdash; ${esc(it.item_name)}</td>
                    <td class="mono cell-nowrap">${esc(it.batch_code)}</td>
                    <td class="mono cell-nowrap">${esc(fmtDate(it.expiry_date))}</td>
                    <td class="num"><strong>${fmtInt(it.qty_dispatched)}</strong> ${esc(it.unit_of_measure)}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
        `
      );
    } catch (err) {
      showApiError(err, 'Unable to Load Dispatch Details');
    }
  }

  document.getElementById('btn-add-line').addEventListener('click', addLineRow);
  document.getElementById('df-status').addEventListener('change', loadDispatches);
  document.getElementById('df-refresh').addEventListener('click', loadDispatches);

  document.getElementById('btn-save-draft').addEventListener('click', async (e) => {
    const saveBtn = e.currentTarget;
    const payload = collectFormPayload();
    await withPendingButton(saveBtn, 'Saving Draft...', async () => {
      try {
        const res = await api.createDraftDispatch(payload);
        showGlobalAlert({
          type: 'info',
          title: 'Draft Waybill Saved (BR-06 Isolated)',
          message: `Waybill ${res.dispatch.waybill_code} saved in DRAFT status. No inventory balances were deducted.`,
        });
        document.getElementById('d-waybill').value = '';
        document.getElementById('d-remarks').value = '';
        await loadDispatches();
      } catch (err) {
        showApiError(err, 'Save Draft Failed');
      }
    });
  });

  document.getElementById('dispatch-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const postBtn = document.getElementById('btn-post-dispatch');
    const payload = collectFormPayload();
    const simulateError = document.getElementById('d-simulate-error').checked;

    await withPendingButton(postBtn, 'Posting FEFO...', async () => {
      try {
        const res = await api.postDispatch(payload, simulateError);
        renderFefoReceipt(res);
        showGlobalAlert({
          type: 'success',
          title: 'Atomic FEFO Dispatch Committed',
          message: `Waybill ${res.dispatch.waybill_code} posted (${res.total_units} units) and logged to audit_logs.`,
        });
        document.getElementById('d-waybill').value = '';
        document.getElementById('d-remarks').value = '';
        await Promise.all([loadFormOptions(), loadDispatches()]);
      } catch (err) {
        showApiError(err, 'Post Dispatch Failed');
        await Promise.all([loadFormOptions(), loadDispatches()]);
      }
    });
  });

  await Promise.all([loadFormOptions(), loadDispatches()]);
}
