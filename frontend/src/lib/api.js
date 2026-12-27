const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "csm_auth_token";
const STAFF_KEY = "csm_auth_staff";

let unauthorizedHandler = null;

export const setUnauthorizedHandler = (handler) => {
  unauthorizedHandler = handler;
};

export const getStoredToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

export const getStoredStaff = () => {
  try {
    const raw = localStorage.getItem(STAFF_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const saveSession = (token, staff) => {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(STAFF_KEY, JSON.stringify(staff));
  } catch {
    // Ignore storage quota errors
  }
};

export const clearSession = () => {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(STAFF_KEY);
  } catch {
    // Ignore storage errors
  }
};

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
    this.duplicates = data?.duplicates || [];
  }
}

export async function apiRequest(path, options = {}) {
  const {
    method = "GET",
    body,
    token = getStoredToken(),
    skipAuthRedirect = false,
  } = options;

  const headers = {
    Accept: "application/json",
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      "Unable to reach the server. Please check that the backend API is running.",
      0,
    );
  }

  let data = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError(
      data?.message || `Request failed with status ${response.status}`,
      response.status,
      data,
    );
  }

  return data;
}

export const api = {
  login: (email, password) =>
    apiRequest("/api/auth/login", {
      method: "POST",
      body: { email, password },
      token: null,
      skipAuthRedirect: true,
    }),

  getProfile: (token) =>
    apiRequest("/api/auth/profile", {
      token,
      skipAuthRedirect: true,
    }),

  getCustomers: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        query.set(key, String(value));
      }
    });
    const qs = query.toString();
    return apiRequest(`/api/customers${qs ? `?${qs}` : ""}`);
  },

  getCustomerById: (id) => apiRequest(`/api/customers/${id}`),

  createCustomer: (payload) =>
    apiRequest("/api/customers", { method: "POST", body: payload }),

  updateCustomer: (id, payload) =>
    apiRequest(`/api/customers/${id}`, { method: "PUT", body: payload }),

  updateCustomerStatus: (id, status) =>
    apiRequest(`/api/customers/${id}/status`, {
      method: "PATCH",
      body: { status },
    }),

  deleteCustomer: (id) =>
    apiRequest(`/api/customers/${id}`, { method: "DELETE" }),

  addServiceLocation: (customerId, payload) =>
    apiRequest(`/api/customers/${customerId}/locations`, {
      method: "POST",
      body: payload,
    }),

  updateServiceLocation: (customerId, locationId, payload) =>
    apiRequest(`/api/customers/${customerId}/locations/${locationId}`, {
      method: "PUT",
      body: payload,
    }),

  getRequests: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        query.set(key, String(value));
      }
    });
    const qs = query.toString();
    return apiRequest(`/api/requests${qs ? `?${qs}` : ""}`);
  },

  getRequestById: (id) => apiRequest(`/api/requests/${id}`),

  getRequestHistory: (id) => apiRequest(`/api/requests/${id}/history`),

  createRequest: (payload) =>
    apiRequest("/api/requests", { method: "POST", body: payload }),

  updateRequest: (id, payload) =>
    apiRequest(`/api/requests/${id}`, { method: "PATCH", body: payload }),

  updateRequestStatus: (id, status, resolution_notes) =>
    apiRequest(`/api/requests/${id}/status`, {
      method: "PATCH",
      body:
        resolution_notes !== undefined
          ? { status, resolution_notes }
          : { status },
    }),

  getActiveTechnicians: () => apiRequest("/api/requests/technicians"),

  assignTechnician: (id, technician_id) =>
    apiRequest(`/api/requests/${id}/assign`, {
      method: "PATCH",
      body: { technician_id },
    }),

  addProgress: (id, progress_notes, work_minutes) =>
    apiRequest(`/api/requests/${id}/progress`, {
      method: "POST",
      body: { progress_notes, work_minutes },
    }),
};
