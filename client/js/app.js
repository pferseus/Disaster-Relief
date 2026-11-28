import { api, getToken, setToken, setUnauthorizedHandler } from './api.js';
import {
  clearGlobalAlert,
  showGlobalAlert,
  showApiError,
  initModalDialog,
  skeletonRows,
  withPendingButton,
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
  drawerOpen: false,
};

const NAV_ICONS = {
  dispatches: `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13" rx="2"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>`,
  goods: `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
  batches: `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>`,
  'report-exceptions': `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  'report-detailed': `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
  'report-summary': `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  municipalities: `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
  users: `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  'audit-logs': `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
};

// Role-aware navigation definitions strictly matching Section 5 Role-Permission Matrix
const NAV_CONFIG = {
  COORDINATOR: [
    { section: 'Operations' },
    {
      id: 'dispatches',
      label: 'Dispatches',
      title: 'Relief Dispatches',
      subtitle: 'Create, save, and post supply dispatches (oldest expiring stock allocated first)',
      render: (root, user) => renderDispatchesView(root, user),
    },
    {
      id: 'goods',
      label: 'Relief Goods',
      title: 'Relief Goods Catalog',
      subtitle: 'Manage physical relief items, units, and low-stock reorder thresholds',
      render: (root, user) => renderGoodsView(root, user),
    },
    {
      id: 'batches',
      label: 'Stock Batches',
      title: 'Stock Batches & Expiration',
      subtitle: 'Track incoming inventory lots, warehouse hubs, and expiration dates',
      render: (root, user) => renderBatchesView(root, user),
    },
  ],
  ADMIN: [
    { section: 'Reports & Alerts' },
    {
      id: 'report-exceptions',
      label: 'Alerts & Exceptions',
      title: 'Alerts & Exceptions',
      subtitle: 'Items low on stock, batches expiring within 14 days, and under-quota municipalities',
      render: (root) => renderExceptionsReportView(root),
    },
    {
      id: 'report-detailed',
      label: 'Dispatch History',
      title: 'Dispatch History',
      subtitle: 'Completed relief dispatches filtered by date range and municipality',
      render: (root) => renderDetailedReportView(root),
    },
    {
      id: 'report-summary',
      label: 'Distribution Summary',
      title: 'Distribution Summary',
      subtitle: 'Total supplies distributed grouped by category, municipality, and item',
      render: (root) => renderSummaryReportView(root),
    },
    { section: 'Administration' },
    {
      id: 'municipalities',
      label: 'Municipalities',
      title: 'Municipalities & Quotas',
      subtitle: 'Manage recipient municipalities, priority levels, and minimum relief quotas',
      render: (root) => renderMunicipalitiesView(root),
    },
    {
      id: 'users',
      label: 'Users',
      title: 'User Accounts',
      subtitle: 'Create, update, and deactivate Administrator and Coordinator accounts',
      render: (root, user) => renderUsersView(root, user),
    },
    {
      id: 'audit-logs',
      label: 'Audit Trail',
      title: 'System Audit Trail',
      subtitle: 'Chronological record of dispatches and administrative changes',
      render: (root) => renderAuditLogsView(root),
    },
    { section: 'Inventory (View Only)' },
    {
      id: 'goods',
      label: 'Relief Goods',
      title: 'Relief Goods Catalog (View Only)',
      subtitle: 'Inspect catalog stock levels (Coordinators manage edits)',
      render: (root, user) => renderGoodsView(root, user),
    },
    {
      id: 'batches',
      label: 'Stock Batches',
      title: 'Stock Batches (View Only)',
      subtitle: 'Inspect lot balances and expiration dates',
      render: (root, user) => renderBatchesView(root, user),
    },
  ],
};

// ==================== COLOR SCHEME TOGGLE (SYSTEM-AWARE) ====================
const darkMql = window.matchMedia('(prefers-color-scheme: dark)');

function getRenderedScheme() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = meta ? meta.content : 'light dark';
  if (content === 'dark' || content === 'light') return content;
  return darkMql.matches ? 'dark' : 'light';
}

function syncThemeToggleAria() {
  const rendered = getRenderedScheme();
  const nextLabel = rendered === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-label', nextLabel);
  });
}

function toggleColorScheme() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (!meta) return;

  const rendered = getRenderedScheme();
  const target = rendered === 'dark' ? 'light' : 'dark';
  const systemScheme = darkMql.matches ? 'dark' : 'light';

  if (target === systemScheme) {
    try {
      localStorage.removeItem('color-scheme');
    } catch {}
    meta.content = 'light dark';
  } else {
    try {
      localStorage.setItem('color-scheme', target);
    } catch {}
    meta.content = target;
  }
  syncThemeToggleAria();
}

function initThemeControls() {
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', toggleColorScheme);
  });

  // Update accessible button label if OS theme changes (never delete stored pin)
  darkMql.addEventListener('change', syncThemeToggleAria);

  // Sync across tabs if localStorage changes elsewhere
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) {
        meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
      }
      syncThemeToggleAria();
    }
  });

  syncThemeToggleAria();
}

// ==================== MOBILE NAVIGATION DRAWER ====================
const mobileDrawerMql = window.matchMedia('(max-width: 960px)');

function openMobileDrawer() {
  if (!mobileDrawerMql.matches) return;
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const mainCol = document.getElementById('app-main-column');
  const toggleBtn = document.getElementById('mobile-nav-toggle');
  const closeBtn = document.getElementById('sidebar-close-btn');
  if (!sidebar) return;

  state.drawerOpen = true;
  sidebar.classList.add('open');
  sidebar.setAttribute('role', 'dialog');
  sidebar.setAttribute('aria-modal', 'true');
  if (backdrop) backdrop.classList.remove('hidden');
  if (mainCol) mainCol.inert = true;
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
  if (closeBtn) closeBtn.focus({ preventScroll: true });
}

function closeMobileDrawer({ restoreFocus = false } = {}) {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const mainCol = document.getElementById('app-main-column');
  const toggleBtn = document.getElementById('mobile-nav-toggle');

  state.drawerOpen = false;
  if (sidebar) {
    sidebar.classList.remove('open');
    sidebar.removeAttribute('role');
    sidebar.removeAttribute('aria-modal');
  }
  if (backdrop) backdrop.classList.add('hidden');
  if (mainCol) mainCol.inert = false;
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggleBtn.focus();
  }
}

function initMobileDrawer() {
  const toggleBtn = document.getElementById('mobile-nav-toggle');
  const closeBtn = document.getElementById('sidebar-close-btn');
  const backdrop = document.getElementById('sidebar-backdrop');

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      if (state.drawerOpen) {
        closeMobileDrawer({ restoreFocus: true });
      } else {
        openMobileDrawer();
      }
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeMobileDrawer({ restoreFocus: true }));
  }

  if (backdrop) {
    backdrop.addEventListener('click', () => closeMobileDrawer({ restoreFocus: true }));
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.drawerOpen) {
      e.preventDefault();
      closeMobileDrawer({ restoreFocus: true });
    }
  });

  mobileDrawerMql.addEventListener('change', (e) => {
    if (!e.matches && state.drawerOpen) {
      closeMobileDrawer({ restoreFocus: false });
    }
  });
}

// ==================== AUTH & SHELL NAVIGATION ====================
function showLoginScreen(alertMessage = '') {
  closeMobileDrawer({ restoreFocus: false });
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  document.querySelector('.skip-link')?.classList.add('hidden');
  document.title = 'Sign In | Disaster Relief Goods Allocation & Dispatch';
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
  document.querySelector('.skip-link')?.classList.remove('hidden');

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
      const icon = NAV_ICONS[entry.id] || '';
      return `<button type="button" class="nav-btn" data-route="${entry.id}">${icon}<span>${entry.label}</span></button>`;
    })
    .join('');

  nav.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeMobileDrawer({ restoreFocus: false });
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
    const isActive = btn.dataset.route === target.id;
    btn.classList.toggle('active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });

  document.getElementById('page-title').textContent = target.title;
  document.getElementById('page-subtitle').textContent = target.subtitle;
  document.title = `${target.title} | Relief Dispatch`;

  const root = document.getElementById('view-root');
  root.innerHTML = `<div class="card"><div class="card-body">${skeletonRows(5)}</div></div>`;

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
    pill.textContent = 'System Online';
    pill.title = 'PostgreSQL database connected';
    pill.className = 'pill pill-success status-live';
  } catch (_err) {
    pill.textContent = 'Database Offline';
    pill.title = 'Unable to reach PostgreSQL database';
    pill.className = 'pill pill-danger status-live';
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
    document.getElementById('login-submit').focus();
  });
});

// Login form submit
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = document.getElementById('login-submit');
  const loginAlert = document.getElementById('login-alert');
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  loginAlert.className = 'alert hidden';

  await withPendingButton(submitBtn, 'Signing In...', async () => {
    try {
      const res = await api.login(username, password);
      setToken(res.token);
      document.getElementById('login-password').value = '';
      showAppShell(res.user);
      checkHealthPill();
    } catch (err) {
      loginAlert.className = 'alert alert-error';
      loginAlert.textContent = `HTTP ${err.status || 'ERR'}: ${err.message}`;
    }
  });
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
  document.getElementById('login-username').value = '';
  document.getElementById('login-password').value = '';
  showLoginScreen('');
});

// Live RBAC 403 Demo Probe (TC-04 & Section 8 Live Demo Checklist #2)
document.getElementById('rbac-probe-btn').addEventListener('click', async (e) => {
  if (!state.user) return;
  closeMobileDrawer({ restoreFocus: false });
  await withPendingButton(e.currentTarget, 'Probing RBAC...', async () => {
    try {
      if (state.user.role === 'COORDINATOR') {
        await api.createUser({
          username: 'unauthorized_probe',
          password: 'Password123',
          full_name: 'RBAC Probe',
          role: 'ADMIN',
        });
      } else {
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
});

// Initialize interactive shell systems
initThemeControls();
initMobileDrawer();
initModalDialog();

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
