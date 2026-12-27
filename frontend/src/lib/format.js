export const SLA_HOURS = {
  URGENT: 4,
  NORMAL: 24,
  LOW: 72,
};

export const STATUS_LABELS = {
  NEW: "New",
  TRIAGED: "Triaged",
  ASSIGNED: "Assigned",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

export const PRIORITY_LABELS = {
  URGENT: "Urgent",
  NORMAL: "Normal",
  LOW: "Low",
};

export const ROLE_LABELS = {
  INTAKE: "Intake Staff",
  COORDINATOR: "Coordinator",
  TECHNICIAN: "Technician",
};

export const EVENT_LABELS = {
  REQUEST_CREATED: "Request Created",
  REQUEST_UPDATED: "Request Updated",
  STATUS_CHANGED: "Status Changed",
  TECHNICIAN_ASSIGNED: "Technician Assigned",
  TECHNICIAN_REASSIGNED: "Technician Reassigned",
  WORK_PROGRESS: "Work Progress Logged",
};

export const formatUtcDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (num) => String(num).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
};

export const generateClientRequestId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const parseEventNotes = (notes) => {
  if (!notes) return null;
  if (typeof notes !== "string") return notes;
  const trimmed = notes.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return trimmed;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
};

export const getDefaultRouteForRole = () => "/requests";
