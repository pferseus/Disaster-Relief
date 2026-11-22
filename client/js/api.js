const TOKEN_STORAGE_KEY = 'dr_auth_token';

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setToken(token) {
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  constructor(status, payload) {
    super((payload && payload.error) || `Request failed with HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload && payload.code;
    this.constraint = payload && payload.constraint;
    this.detail = payload && payload.detail;
    this.rolled_back = Boolean(payload && payload.rolled_back);
    this.requiredRoles = payload && payload.requiredRoles;
    this.payload = payload || {};
  }
}

export async function apiRequest(path, { method = 'GET', body, skipAuthRedirect = false } = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (_networkErr) {
    throw new ApiError(0, { error: 'Network error: unable to reach application server.' });
  }

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new ApiError(response.status, payload);
    if (response.status === 401 && !skipAuthRedirect && typeof unauthorizedHandler === 'function') {
      unauthorizedHandler(err);
    }
    throw err;
  }

  return payload;
}

export const api = {
  health: () => apiRequest('/api/health', { skipAuthRedirect: true }),
  login: (username, password) =>
    apiRequest('/api/auth/login', { method: 'POST', body: { username, password }, skipAuthRedirect: true }),
  logout: () => apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),
  me: () => apiRequest('/api/auth/me', { skipAuthRedirect: true }),

  // Categories & Relief Goods
  getCategories: () => apiRequest('/api/goods/categories'),
  getGoods: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/goods${qs ? `?${qs}` : ''}`);
  },
  getGood: (id) => apiRequest(`/api/goods/${id}`),
  createGood: (body) => apiRequest('/api/goods', { method: 'POST', body }),
  updateGood: (id, body) => apiRequest(`/api/goods/${id}`, { method: 'PUT', body }),
  deactivateGood: (id) => apiRequest(`/api/goods/${id}/deactivate`, { method: 'PATCH' }),

  // Stock Batches
  getBatches: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/batches${qs ? `?${qs}` : ''}`);
  },
  createBatch: (body) => apiRequest('/api/batches', { method: 'POST', body }),
  updateBatch: (id, body) => apiRequest(`/api/batches/${id}`, { method: 'PUT', body }),

  // Dispatches
  getDispatches: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/dispatches${qs ? `?${qs}` : ''}`);
  },
  getDispatch: (id) => apiRequest(`/api/dispatches/${id}`),
  createDraftDispatch: (body) => apiRequest('/api/dispatches/draft', { method: 'POST', body }),
  cancelDispatch: (id) => apiRequest(`/api/dispatches/${id}/cancel`, { method: 'PATCH' }),
  postDispatch: (body, simulateError = false) =>
    apiRequest(`/api/dispatches/post${simulateError ? '?simulate_error=true' : ''}`, { method: 'POST', body }),

  // Municipalities
  getMunicipalities: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/municipalities${qs ? `?${qs}` : ''}`);
  },
  createMunicipality: (body) => apiRequest('/api/municipalities', { method: 'POST', body }),
  updateMunicipality: (id, body) => apiRequest(`/api/municipalities/${id}`, { method: 'PUT', body }),

  // Users (Admin)
  getUsers: () => apiRequest('/api/users'),
  createUser: (body) => apiRequest('/api/users', { method: 'POST', body }),
  updateUser: (id, body) => apiRequest(`/api/users/${id}`, { method: 'PUT', body }),
  deactivateUser: (id) => apiRequest(`/api/users/${id}/deactivate`, { method: 'PATCH' }),

  // Reports & Audit Logs (Admin)
  getDetailedReport: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/reports/detailed${qs ? `?${qs}` : ''}`);
  },
  getSummaryReport: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/reports/summary${qs ? `?${qs}` : ''}`);
  },
  getExceptionsReport: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/reports/exceptions${qs ? `?${qs}` : ''}`);
  },
  getAuditLogs: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return apiRequest(`/api/audit-logs${qs ? `?${qs}` : ''}`);
  },
};
