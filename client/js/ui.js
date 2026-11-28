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

export function skeletonRows(count = 4) {
  return `<div class="skeleton-stack" aria-busy="true">${Array.from({ length: count })
    .map(() => `<div class="skeleton-line"></div>`)
    .join('')}</div>`;
}

export function emptyStateHtml(title, detail = '') {
  return `
    <div class="empty-state">
      <div class="empty-state-title">${esc(title)}</div>
      ${detail ? `<div>${esc(detail)}</div>` : ''}
    </div>
  `;
}

function alertIconSvg(type) {
  if (type === 'success') {
    return `<svg class="alert-icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`;
  }
  if (type === 'info') {
    return `<svg class="alert-icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
  }
  return `<svg class="alert-icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
}

function resolveAlertClass(type) {
  const classMap = {
    success: 'alert-success',
    error: 'alert-error',
    forbidden: 'alert-forbidden',
    rollback: 'alert-rollback',
    info: 'alert-info',
  };
  return classMap[type] || 'alert-info';
}

function mapApiErrorDescriptor(err, fallbackTitle = 'Request Failed') {
  if (!err) {
    return { type: 'error', title: fallbackTitle, message: 'An unexpected error occurred.', detail: '' };
  }
  if (err.status === 403) {
    return {
      type: 'forbidden',
      title: 'HTTP 403 Forbidden — Server-Side RBAC Rejection',
      message: err.message,
      detail: err.requiredRoles
        ? `Required role(s): ${err.requiredRoles.join(', ')}`
        : 'Access denied by server RBAC middleware.',
    };
  }
  if (err.status === 401) {
    return {
      type: 'error',
      title: 'HTTP 401 Unauthorized — Session Invalid',
      message: err.message,
      detail: '',
    };
  }
  if (err.rolled_back) {
    return {
      type: 'rollback',
      title: `HTTP ${err.status} — Database Transaction Rolled Back`,
      message: err.message,
      detail:
        err.detail ||
        'PostgreSQL executed ROLLBACK. No waybill, line item, stock balance, or audit log was committed.',
    };
  }
  if (err.status === 409) {
    return {
      type: 'error',
      title: 'HTTP 409 Conflict — PostgreSQL UNIQUE Constraint Violation',
      message: err.message,
      detail: err.detail || (err.constraint ? `Constraint: ${err.constraint}` : ''),
    };
  }
  return {
    type: 'error',
    title: `${fallbackTitle}${err.status ? ` (HTTP ${err.status})` : ''}`,
    message: err.message || 'Operation could not be completed.',
    detail: err.detail || '',
  };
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

  el.className = `alert-banner ${resolveAlertClass(type)} no-print`;
  el.innerHTML = `
    <div class="alert-content">
      ${alertIconSvg(type)}
      <div>
        ${title ? `<div class="alert-title">${esc(title)}</div>` : ''}
        <div>${esc(message)}</div>
        ${detail ? `<div class="alert-detail">${esc(detail)}</div>` : ''}
      </div>
    </div>
    <button type="button" class="btn btn-ghost btn-icon" id="dismiss-global-alert" aria-label="Dismiss alert">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
    </button>
  `;
  const dismiss = document.getElementById('dismiss-global-alert');
  if (dismiss) dismiss.addEventListener('click', clearGlobalAlert);

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
}

export function showApiError(err, fallbackTitle = 'Request Failed') {
  showGlobalAlert(mapApiErrorDescriptor(err, fallbackTitle));
}

export function clearModalAlert() {
  const slot = document.getElementById('modal-alert');
  if (!slot) return;
  slot.className = 'modal-alert-slot hidden';
  slot.innerHTML = '';
}

export function showModalApiError(err, fallbackTitle = 'Action Failed') {
  const slot = document.getElementById('modal-alert');
  const dialog = document.getElementById('modal-overlay');
  if (!slot || !dialog || !dialog.open) {
    showApiError(err, fallbackTitle);
    return;
  }

  const info = mapApiErrorDescriptor(err, fallbackTitle);
  slot.className = 'modal-alert-slot';
  slot.innerHTML = `
    <div class="alert ${resolveAlertClass(info.type)}">
      <div class="alert-content">
        ${alertIconSvg(info.type)}
        <div>
          ${info.title ? `<div class="alert-title">${esc(info.title)}</div>` : ''}
          <div>${esc(info.message)}</div>
          ${info.detail ? `<div class="alert-detail">${esc(info.detail)}</div>` : ''}
        </div>
      </div>
    </div>
  `;
}

export async function withPendingButton(btn, pendingLabel, fn) {
  if (!btn) return fn();
  if (btn.disabled) return undefined;
  const originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  if (pendingLabel) {
    btn.textContent = pendingLabel;
  }
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.innerHTML = originalHtml;
  }
}

export function openModal(title, htmlContent, onMount) {
  const dialog = document.getElementById('modal-overlay');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (!dialog || !titleEl || !bodyEl) return;

  clearModalAlert();
  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;

  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) {
      dialog.showModal();
    }
  } else {
    dialog.setAttribute('open', '');
  }

  if (typeof onMount === 'function') {
    onMount(bodyEl);
  }

  const firstField = bodyEl.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
  if (firstField) {
    firstField.focus();
  }
}

export function closeModal() {
  const dialog = document.getElementById('modal-overlay');
  if (!dialog) return;
  if (typeof dialog.close === 'function' && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
  clearModalAlert();
  const bodyEl = document.getElementById('modal-body');
  if (bodyEl) bodyEl.innerHTML = '';
}

export function initModalDialog() {
  const dialog = document.getElementById('modal-overlay');
  const closeBtn = document.getElementById('modal-close');
  if (!dialog) return;

  if (closeBtn) {
    closeBtn.addEventListener('click', closeModal);
  }

  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    clearModalAlert();
    const bodyEl = document.getElementById('modal-body');
    if (bodyEl) bodyEl.innerHTML = '';
  });

  // Fallback for browsers where <dialog closedby="any"> is not yet supported
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutsideDialogBox = (event) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (event) => {
      pressedOutside = event.target === dialog && isOutsideDialogBox(event);
    });
    dialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && event.target === dialog && isOutsideDialogBox(event)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  }
}
