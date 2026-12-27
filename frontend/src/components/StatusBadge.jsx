import { PRIORITY_LABELS, STATUS_LABELS } from "../lib/format.js";
import { IconClock } from "./Icons.jsx";

export function StatusBadge({ status }) {
  const cls = `badge badge-${String(status || "").toLowerCase()}`;
  return <span className={cls}>{STATUS_LABELS[status] || status}</span>;
}

export function PriorityBadge({ priority }) {
  const cls = `badge badge-${String(priority || "").toLowerCase()}`;
  return <span className={cls}>{PRIORITY_LABELS[priority] || priority}</span>;
}

export function CustomerStatusBadge({ status }) {
  const cls = status === "ACTIVE" ? "badge badge-active" : "badge badge-inactive";
  return <span className={cls}>{status === "ACTIVE" ? "Active" : "Inactive"}</span>;
}

export function OverdueBadge() {
  return (
    <span className="badge badge-overdue">
      <IconClock />
      Overdue
    </span>
  );
}
