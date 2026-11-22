export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtDate(value) {
  if (!value) return 'Non-Perishable';
  const s = String(value);
  return s.slice(0, 10);
}

export function fmtDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function fmtInt(n) {
  return Number(n || 0).toLocaleString();
}

export function statusPill(status) {
  const s = String(status || '').toUpperCase();
  const map = {
    ACTIVE: 'pill-success',
    POSTED: 'pill-success',
    ADMIN: 'pill-info',
    COORDINATOR: 'pill-warning',
    DRAFT: 'pill-warning',
    CRITICAL: 'pill-danger',
    HIGH: 'pill-warning',
    NORMAL: 'pill-info',
    LOW: 'pill-muted',
    EXPIRED: 'pill-danger',
    CANCELLED: 'pill-danger',
    INACTIVE: 'pill-muted',
    DEPLETED: 'pill-muted',
  };
  return `<span class="pill ${map[s] || 'pill-muted'}">${esc(s)}</span>`;
}

export function clearGlobalAlert() {
  const el = document.getElementById('global-alert');
  if (!el) return;
  el.className = 'alert-banner hidden no-print';
  el.innerHTML = '';
}

export function showGlobalAlert({ type = 'info', title, message, detail }) {
  const el = document.getElementById('global-alert');
  if (!el) return;

  const classMap = {
    success: 'alert-success',
    error: 'alert-error',
    forbidden: 'alert-forbidden',
    rollback: 'alert-rollback',
    info: 'alert-info',
  };

  el.className = `alert-banner ${classMap[type] || 'alert-info'} no-print`;
  el.innerHTML = `
    <div>
      ${title ? `<div class="alert-title">${esc(title)}</div>` : ''}
      <div>${esc(message)}</div>
      ${detail ? `<div class="alert-detail">${esc(detail)}</div>` : ''}
    </div>
    <button type="button" class="btn btn-ghost btn-sm" id="dismiss-global-alert" aria-label="Dismiss">&times;</button>
  `;
  const dismiss = document.getElementById('dismiss-global-alert');
  if (dismiss) dismiss.addEventListener('click', clearGlobalAlert);
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function showApiError(err, fallbackTitle = 'Request Failed') {
  if (!err) {
    showGlobalAlert({ type: 'error', title: fallbackTitle, message: 'An unexpected error occurred.' });
    return;
  }

  if (err.status === 403) {
    showGlobalAlert({
      type: 'forbidden',
      title: 'HTTP 403 Forbidden — Server-Side RBAC Rejection',
      message: err.message,
      detail: err.requiredRoles ? `Required role(s): ${err.requiredRoles.join(', ')}` : 'Access denied by server RBAC middleware.',
    });
    return;
  }

  if (err.status === 401) {
    showGlobalAlert({
      type: 'error',
      title: 'HTTP 401 Unauthorized — Session Invalid',
      message: err.message,
    });
    return;
  }

  if (err.rolled_back) {
    showGlobalAlert({
      type: 'rollback',
      title: `HTTP ${err.status} — Database Transaction Rolled Back`,
      message: err.message,
      detail: err.detail || 'PostgreSQL executed ROLLBACK. No waybill, line item, stock balance, or audit log was committed.',
    });
    return;
  }

  if (err.status === 409) {
    showGlobalAlert({
      type: 'error',
      title: 'HTTP 409 Conflict — PostgreSQL UNIQUE Constraint Violation',
      message: err.message,
      detail: err.detail || (err.constraint ? `Constraint: ${err.constraint}` : ''),
    });
    return;
  }

  showGlobalAlert({
    type: 'error',
    title: `${fallbackTitle}${err.status ? ` (HTTP ${err.status})` : ''}`,
    message: err.message || 'Operation could not be completed.',
    detail: err.detail || '',
  });
}

export function openModal(title, htmlContent, onMount) {
  const overlay = document.getElementById('modal-overlay');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');

  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;
  overlay.classList.remove('hidden');

  if (typeof onMount === 'function') {
    onMount(bodyEl);
  }
}

export function closeModal() {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
}
