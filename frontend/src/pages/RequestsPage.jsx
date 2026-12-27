import { useEffect, useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { EmptyState, LoadingState } from "../components/EmptyState.jsx";
import { IconPlusCircle } from "../components/Icons.jsx";
import { Pagination } from "../components/Pagination.jsx";
import {
  OverdueBadge,
  PriorityBadge,
  StatusBadge,
} from "../components/StatusBadge.jsx";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/auth.jsx";
import { formatUtcDateTime, STATUS_LABELS } from "../lib/format.js";

const STATUS_KEYS = ["NEW", "TRIAGED", "ASSIGNED", "RESOLVED", "CLOSED"];

export function RequestsPage({ navigate }) {
  const { staff } = useAuth();
  const isIntake = staff?.role === "INTAKE";
  const isCoordinator = staff?.role === "COORDINATOR";
  const isTechnician = staff?.role === "TECHNICIAN";

  const [requests, setRequests] = useState([]);
  const [statusCounts, setStatusCounts] = useState({
    NEW: 0,
    TRIAGED: 0,
    ASSIGNED: 0,
    RESOLVED: 0,
    CLOSED: 0,
  });
  const [pagination, setPagination] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("");
  const [status, setStatus] = useState("");
  const [overdue, setOverdue] = useState("");
  const [techTab, setTechTab] = useState("active");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const effectiveStatus = isTechnician
      ? techTab === "resolved"
        ? "RESOLVED"
        : techTab === "closed"
          ? "CLOSED"
          : ""
      : status;

    api
      .getRequests({
        search,
        priority,
        status: effectiveStatus,
        overdue,
        page,
        limit: 10,
      })
      .then((res) => {
        if (!active) return;
        setRequests(res.requests || []);
        setPagination(res.pagination || null);
        setStatusCounts(
          res.statusCounts || {
            NEW: 0,
            TRIAGED: 0,
            ASSIGNED: 0,
            RESOLVED: 0,
            CLOSED: 0,
          },
        );
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Failed to load service requests.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isTechnician, techTab, search, priority, status, overdue, page]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setLoading(true);
    setError("");
    setSearchInput("");
    setSearch("");
    setPriority("");
    setStatus("");
    setOverdue("");
    setPage(1);
  };

  const hasFilters = Boolean(search || priority || status || overdue);

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>
            {isCoordinator
              ? "Service Queue"
              : isTechnician
                ? "My Assigned Work"
                : "Service Requests"}
          </h1>
          <p>
            {isCoordinator
              ? "Monitor SLA deadlines, triage flow, technician assignments, and request closures."
              : isTechnician
                ? "View requests assigned to you, log progress notes, and submit resolutions."
                : "Track submitted requests, edit unassigned cases, and triage new requests."}
          </p>
        </div>
        {isIntake && (
          <div className="page-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate("/requests/new")}
            >
              <IconPlusCircle />
              <span>New Request</span>
            </button>
          </div>
        )}
      </div>

      {!isTechnician && (
        <div className="stats-grid" aria-label="Request status counts">
          {STATUS_KEYS.map((key) => {
            const active = status === key;
            return (
              <button
                key={key}
                type="button"
                className={`stat-card ${active ? "active" : ""}`}
                onClick={() => {
                  setStatus((prev) => (prev === key ? "" : key));
                  setPage(1);
                }}
                aria-pressed={active}
              >
                <div className="stat-label">{STATUS_LABELS[key]}</div>
                <div className="stat-value">{statusCounts[key] ?? 0}</div>
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <AlertBanner
          variant="error"
          message={error}
          onDismiss={() => setError("")}
        />
      )}

      <div className="card">
        {isTechnician && (
          <div className="tabs" role="tablist" aria-label="Technician work views">
            <button
              type="button"
              role="tab"
              aria-selected={techTab === "active"}
              className={`tab-btn ${techTab === "active" ? "active" : ""}`}
              onClick={() => {
                setTechTab("active");
                setPage(1);
              }}
            >
              Active Assigned
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={techTab === "resolved"}
              className={`tab-btn ${techTab === "resolved" ? "active" : ""}`}
              onClick={() => {
                setTechTab("resolved");
                setPage(1);
              }}
            >
              Resolved
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={techTab === "closed"}
              className={`tab-btn ${techTab === "closed" ? "active" : ""}`}
              onClick={() => {
                setTechTab("closed");
                setPage(1);
              }}
            >
              Closed
            </button>
          </div>
        )}

        <form className="filters-bar" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            className="input input-search"
            placeholder="Search by ref, title, customer, location, or category..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search requests"
          />

          <select
            className="select"
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by priority"
          >
            <option value="">All priorities</option>
            <option value="URGENT">Urgent (4h SLA)</option>
            <option value="NORMAL">Normal (24h SLA)</option>
            <option value="LOW">Low (72h SLA)</option>
          </select>

          {!isTechnician && (
            <select
              className="select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              {STATUS_KEYS.map((key) => (
                <option key={key} value={key}>
                  {STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          )}

          <select
            className="select"
            value={overdue}
            onChange={(e) => {
              setOverdue(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by SLA status"
          >
            <option value="">All SLA states</option>
            <option value="true">Overdue only</option>
            <option value="false">Not overdue</option>
          </select>

          <button type="submit" className="btn btn-secondary">
            Search
          </button>

          {hasFilters && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleClearFilters}
            >
              Clear
            </button>
          )}
        </form>

        {loading ? (
          <LoadingState label="Loading service requests..." />
        ) : requests.length === 0 ? (
          <EmptyState
            title="No service requests found"
            description={
              hasFilters
                ? "Try clearing or adjusting your active filters."
                : isTechnician
                  ? "No requests are currently assigned to you in this view."
                  : "Create a new service request to populate the queue."
            }
            action={
              isIntake && !hasFilters ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate("/requests/new")}
                >
                  New Request
                </button>
              ) : null
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Reference &amp; Title</th>
                    <th>Customer &amp; Location</th>
                    <th>Category</th>
                    <th>Priority</th>
                    <th>Assigned Tech</th>
                    <th>Due Time (UTC)</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((req) => (
                    <tr key={req.request_id}>
                      <td>
                        <button
                          type="button"
                          className="table-link mono"
                          onClick={() => navigate(`/requests/${req.request_id}`)}
                        >
                          {req.request_ref.length > 16
                            ? `${req.request_ref.slice(0, 16)}…`
                            : req.request_ref}
                        </button>
                        <div className="cell-secondary">{req.title}</div>
                      </td>
                      <td>
                        <div className="cell-primary">{req.customer_name}</div>
                        <div className="cell-secondary">{req.location_label}</div>
                      </td>
                      <td>{req.category}</td>
                      <td>
                        <PriorityBadge priority={req.priority} />
                      </td>
                      <td>
                        {req.assigned_technician ? (
                          <span className="mono">{req.assigned_technician}</span>
                        ) : (
                          <span className="cell-secondary">Unassigned</span>
                        )}
                      </td>
                      <td>
                        <div className="mono">{formatUtcDateTime(req.due_at)}</div>
                        {req.is_overdue && (
                          <div style={{ marginTop: 4 }}>
                            <OverdueBadge />
                          </div>
                        )}
                      </td>
                      <td>
                        <StatusBadge status={req.status} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => navigate(`/requests/${req.request_id}`)}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-footer">
              <Pagination pagination={pagination} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
