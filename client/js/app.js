import { api, getToken, setToken, setUnauthorizedHandler } from './api.js';
import {
  clearGlobalAlert,
  showGlobalAlert,
  showApiError,
  closeModal,
} from './ui.js';
import {
  renderGoodsView,
  renderBatchesView,
  renderDispatchesView,
} from './views/coordinator.js';
import {
  renderDetailedReportView,
  renderSummaryReportView,
  renderExceptionsReportView,
  renderMunicipalitiesView,
  renderUsersView,
  renderAuditLogsView,
} from './views/admin.js';

const state = {
  user: null,
  currentRoute: null,
};

// Role-aware navigation definitions strictly matching Section 5 Role-Permission Matrix
const NAV_CONFIG = {
  COORDINATOR: [
    { section: 'Operations (Coordinator)' },
    {
      id: 'dispatches',
      label: 'Dispatch Waybills (FEFO)',
      title: 'Relief Dispatch Waybills',
      subtitle: 'Create Drafts or Post Multi-Item Dispatches using Atomic FEFO Allocation',
      render: (root, user) => renderDispatchesView(root, user),
    },
    {
      id: 'goods',
      label: 'Relief Goods Catalog',
      title: 'Relief Goods Catalog',
      subtitle: 'Register, search, update, and deactivate physical disaster relief items (FR-01)',
      render: (root, user) => renderGoodsView(root, user),
    },
    {
      id: 'batches',
      label: 'Stock Batches & Intake',
      title: 'Stock Batch Intake & Balances',
      subtitle: 'Record incoming lots with expiration dates and inspect FEFO eligibility',
      render: (root, user) => renderBatchesView(root, user),
    },
  ],
  ADMIN: [
    { section: 'Operational Reports (Admin)' },
    {
      id: 'report-exceptions',
      label: 'Exception Alerts',
      title: 'Operational Exception Report (RPT-03)',
      subtitle: 'Low-stock relief goods, batches expiring within 14 days, and under-quota municipalities',
      render: (root) => renderExceptionsReportView(root),
    },
    {
      id: 'report-detailed',
      label: 'Detailed Dispatch Report',
      title: 'Detailed Dispatch Report (RPT-01)',
      subtitle: 'Posted waybills filtered by date range and municipality (excludes Draft & Cancelled)',
      render: (root) => renderDetailedReportView(root),
    },
    {
      id: 'report-summary',
      label: 'Summary Distribution',
      title: 'Summary Distribution Report (RPT-02)',
      subtitle: 'Aggregated SQL SUM / COUNT totals grouped by item, category, and municipality',
      render: (root) => renderSummaryReportView(root),
    },
    { section: 'Administration & Audit' },
    {
      id: 'municipalities',
      label: 'Municipalities & Quotas',
      title: 'Municipalities & Relief Quotas',
      subtitle: 'Manage recipient municipalities, priority levels, and minimum relief quotas (BR-01)',
      render: (root) => renderMunicipalitiesView(root),
    },
    {
      id: 'users',
      label: 'User Accounts',
      title: 'User Account Management',
      subtitle: 'Create, update, and deactivate Administrator and Logistics Coordinator profiles',
      render: (root, user) => renderUsersView(root, user),
    },
    {
      id: 'audit-logs',
      label: 'Audit Logs',
      title: 'Immutable Audit Trail (SEC-03)',
      subtitle: 'Chronological append-only record of dispatch postings and account changes',
      render: (root) => renderAuditLogsView(root),
    },
    { section: 'Inventory Read-Only' },
    {
      id: 'goods',
      label: 'Relief Catalog (View)',
      title: 'Relief Goods Catalog (Read-Only)',
      subtitle: 'Administrators may inspect catalog balances; mutations are restricted to Coordinators',
      render: (root, user) => renderGoodsView(root, user),
    },
    {
      id: 'batches',
      label: 'Stock Batches (View)',
      title: 'Stock Batch Balances (Read-Only)',
      subtitle: 'Live lot-level balances and expiration dates',
      render: (root, user) => renderBatchesView(root, user),
    },
  ],
};

function showLoginScreen(alertMessage = '') {
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  clearGlobalAlert();

  const loginAlert = document.getElementById('login-alert');
  if (alertMessage) {
    loginAlert.className = 'alert alert-error';
    loginAlert.textContent = alertMessage;
  } else {
    loginAlert.className = 'alert hidden';
    loginAlert.textContent = '';
  }
}

function showAppShell(user) {
  state.user = user;
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');

  document.getElementById('sidebar-user-name').textContent = user.full_name;
  document.getElementById('sidebar-username').textContent = `@${user.username}`;
  const roleBadge = document.getElementById('sidebar-role-badge');
  roleBadge.textContent = user.role;
  roleBadge.className = `pill ${user.role === 'ADMIN' ? 'pill-info' : 'pill-warning'}`;

  buildSidebarNav(user.role);

  const items = (NAV_CONFIG[user.role] || []).filter((x) => x.id);
  if (items.length > 0) {
    navigateTo(items[0].id);
  }
}

function buildSidebarNav(role) {
  const nav = document.getElementById('sidebar-nav');
  const entries = NAV_CONFIG[role] || [];
  nav.innerHTML = entries
    .map((entry) => {
      if (entry.section) {
        return `<div class="nav-section-label">${entry.section}</div>`;
      }
      return `<button type="button" class="nav-btn" data-route="${entry.id}">${entry.label}</button>`;
    })
    .join('');

  nav.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelector('.sidebar')?.classList.remove('open');
      navigateTo(btn.dataset.route);
    });
  });
}

async function navigateTo(routeId) {
  if (!state.user) return;
  const entries = (NAV_CONFIG[state.user.role] || []).filter((x) => x.id);
  const target = entries.find((x) => x.id === routeId) || entries[0];
  if (!target) return;

  state.currentRoute = target.id;
  clearGlobalAlert();

  document.querySelectorAll('#sidebar-nav .nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === target.id);
  });

  document.getElementById('page-title').textContent = target.title;
  document.getElementById('page-subtitle').textContent = target.subtitle;

  const root = document.getElementById('view-root');
  root.innerHTML = `<div class="card"><div class="card-body empty-state">Loading view...</div></div>`;

  try {
    await target.render(root, state.user);
  } catch (err) {
    showApiError(err, 'View Load Error');
  }
}

async function checkHealthPill() {
  const pill = document.getElementById('db-status-pill');
  if (!pill) return;
  try {
    await api.health();
    pill.textContent = 'PostgreSQL Connected';
    pill.className = 'pill pill-success';
  } catch (_err) {
    pill.textContent = 'Database Unreachable';
    pill.className = 'pill pill-danger';
  }
}

// Wire global 401 session-expiration handler
setUnauthorizedHandler((err) => {
  setToken(null);
  state.user = null;
  showLoginScreen(`HTTP 401 Unauthorized: ${err.message}`);
});

// Demo credentials quick-fill buttons on Login screen
document.querySelectorAll('.cred-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('login-username').value = btn.dataset.user;
    document.getElementById('login-password').value = btn.dataset.pass;
  });
});

// Login form submit
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = document.getElementById('login-submit');
  const loginAlert = document.getElementById('login-alert');
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  submitBtn.disabled = true;
  loginAlert.className = 'alert hidden';

  try {
    const res = await api.login(username, password);
    setToken(res.token);
    document.getElementById('login-password').value = '';
    showAppShell(res.user);
    checkHealthPill();
  } catch (err) {
    loginAlert.className = 'alert alert-error';
    loginAlert.textContent = `HTTP ${err.status || 'ERR'}: ${err.message}`;
  } finally {
    submitBtn.disabled = false;
  }
});

// Logout button
document.getElementById('logout-btn').addEventListener('click', async () => {
  try {
    await api.logout();
  } catch (_err) {
    // Ignore logout network error and clear local state anyway
  }
  setToken(null);
  state.user = null;
  showLoginScreen('');
});

// Live RBAC 403 Demo Probe (TC-04 & Section 8 Live Demo Checklist #2)
document.getElementById('rbac-probe-btn').addEventListener('click', async () => {
  if (!state.user) return;
  try {
    if (state.user.role === 'COORDINATOR') {
      // Coordinator attempting Admin-only POST /api/users (TC-04)
      await api.createUser({
        username: 'unauthorized_probe',
        password: 'Password123',
        full_name: 'RBAC Probe',
        role: 'ADMIN',
      });
    } else {
      // Admin attempting Coordinator-only POST /api/goods
      await api.createGood({
        item_code: 'RBAC-403-TEST',
        item_name: 'Admin Forbidden Probe',
        category_id: 1,
        unit_of_measure: 'pack',
      });
    }
    showGlobalAlert({
      type: 'error',
      title: 'Unexpected RBAC Result',
      message: 'The server unexpectedly permitted a forbidden role action.',
    });
  } catch (err) {
    showApiError(err, 'RBAC Enforcement Verified');
  }
});

// Mobile menu toggle & modal close controls
document.getElementById('mobile-nav-toggle').addEventListener('click', () => {
  document.querySelector('.sidebar')?.classList.toggle('open');
});
document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target.id === 'modal-overlay') closeModal();
});

// Bootstrap existing session on page load
async function bootstrap() {
  if (!getToken()) {
    showLoginScreen();
    return;
  }
  try {
    const res = await api.me();
    showAppShell(res.user);
    checkHealthPill();
  } catch (_err) {
    setToken(null);
    showLoginScreen();
  }
}

bootstrap();
