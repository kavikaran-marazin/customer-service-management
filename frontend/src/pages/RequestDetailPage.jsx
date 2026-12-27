import { useCallback, useEffect, useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { EmptyState, LoadingState } from "../components/EmptyState.jsx";
import { IconArrowLeft } from "../components/Icons.jsx";
import { Modal } from "../components/Modal.jsx";
import {
  OverdueBadge,
  PriorityBadge,
  StatusBadge,
} from "../components/StatusBadge.jsx";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/auth.jsx";
import {
  EVENT_LABELS,
  formatUtcDateTime,
  parseEventNotes,
  ROLE_LABELS,
} from "../lib/format.js";

function HistoryEntryNotes({ event }) {
  const parsed = parseEventNotes(event.event_notes);

  if (event.event_type === "REQUEST_UPDATED" && parsed && typeof parsed === "object") {
    return (
      <div className="diff-list">
        {Object.entries(parsed).map(([field, diff]) => (
          <div key={field} className="diff-row">
            <strong>{field}</strong>: {String(diff?.before ?? "—")} →{" "}
            {String(diff?.after ?? "—")}
          </div>
        ))}
      </div>
    );
  }

  if (
    event.event_type === "TECHNICIAN_REASSIGNED" &&
    parsed &&
    typeof parsed === "object"
  ) {
    return (
      <div className="timeline-notes">
        Reassigned from technician ID{" "}
        <span className="mono">{parsed.from_technician_id}</span> to technician ID{" "}
        <span className="mono">{parsed.to_technician_id}</span>
      </div>
    );
  }

  return (
    <>
      {parsed && <div className="timeline-notes">{String(parsed)}</div>}
      {event.work_minutes ? (
        <div className="timeline-notes">
          <strong>Work logged:</strong> {event.work_minutes} min
        </div>
      ) : null}
    </>
  );
}

export function RequestDetailPage({ requestId, navigate }) {
  const { staff } = useAuth();
  const isIntake = staff?.role === "INTAKE";
  const isCoordinator = staff?.role === "COORDINATOR";
  const isTechnician = staff?.role === "TECHNICIAN";

  const [request, setRequest] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState(null);

  // Coordinator technicians
  const [technicians, setTechnicians] = useState([]);
  const [selectedTechId, setSelectedTechId] = useState("");
  const [assigning, setAssigning] = useState(false);

  // Intake triage & editing
  const [triaging, setTriaging] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editCustomers, setEditCustomers] = useState([]);
  const [editLocations, setEditLocations] = useState([]);
  const [editForm, setEditForm] = useState({
    customer_id: "",
    location_id: "",
    category: "",
    title: "",
    description: "",
    priority: "NORMAL",
  });
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Technician progress & resolution
  const [progressNotes, setProgressNotes] = useState("");
  const [workMinutes, setWorkMinutes] = useState("");
  const [savingProgress, setSavingProgress] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resolving, setResolving] = useState(false);

  // Coordinator closure
  const [closing, setClosing] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [reqRes, histRes] = await Promise.all([
        api.getRequestById(requestId),
        api.getRequestHistory(requestId),
      ]);
      setRequest(reqRes.request);
      setHistory(histRes.history || []);
    } catch (err) {
      setLoadError(err.message || "Failed to load request details.");
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getRequestById(requestId),
      api.getRequestHistory(requestId),
    ])
      .then(([reqRes, histRes]) => {
        if (!active) return;
        setRequest(reqRes.request);
        setHistory(histRes.history || []);
        setLoadError("");
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || "Failed to load request details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestId]);

  useEffect(() => {
    if (!isCoordinator) return;
    api
      .getActiveTechnicians()
      .then((res) => setTechnicians(res.technicians || []))
      .catch(() => setTechnicians([]));
  }, [isCoordinator]);

  const openEditModal = async () => {
    if (!request) return;
    setEditError("");
    setEditForm({
      customer_id: String(request.customer_id),
      location_id: String(request.location_id),
      category: request.category,
      title: request.title,
      description: request.description,
      priority: request.priority,
    });
    setEditOpen(true);

    try {
      const [custRes, currentCustRes] = await Promise.all([
        api.getCustomers({ status: "ACTIVE", limit: 100 }),
        api.getCustomerById(request.customer_id),
      ]);
      setEditCustomers(custRes.customers || []);
      setEditLocations(
        (currentCustRes.customer?.service_locations || []).filter(
          (l) => l.is_active,
        ),
      );
    } catch (err) {
      setEditError(err.message || "Failed to load customer options.");
    }
  };

  const handleEditCustomerChange = async (newCustomerId) => {
    setEditForm((prev) => ({ ...prev, customer_id: newCustomerId, location_id: "" }));
    if (!newCustomerId) {
      setEditLocations([]);
      return;
    }
    try {
      const res = await api.getCustomerById(newCustomerId);
      setEditLocations(
        (res.customer?.service_locations || []).filter((l) => l.is_active),
      );
    } catch (err) {
      setEditError(err.message || "Failed to load locations.");
    }
  };

  const handleSaveEdit = async (event) => {
    event.preventDefault();
    setEditError("");

    if (
      !editForm.customer_id ||
      !editForm.location_id ||
      !editForm.category.trim() ||
      !editForm.title.trim() ||
      !editForm.description.trim()
    ) {
      setEditError("All editable fields are required.");
      return;
    }

    setSavingEdit(true);
    try {
      await api.updateRequest(requestId, {
        customer_id: Number(editForm.customer_id),
        location_id: Number(editForm.location_id),
        category: editForm.category.trim(),
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        priority: editForm.priority,
      });
      setEditOpen(false);
      setFeedback({ variant: "success", message: "Request updated successfully." });
      await loadAll();
    } catch (err) {
      setEditError(err.message || "Failed to update request.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTriage = async () => {
    setTriaging(true);
    setFeedback(null);
    try {
      await api.updateRequestStatus(requestId, "TRIAGED");
      setFeedback({ variant: "success", message: "Request moved to Triaged." });
      await loadAll();
    } catch (err) {
      setFeedback({ variant: "error", message: err.message || "Triage failed." });
    } finally {
      setTriaging(false);
    }
  };

  const handleAssign = async (event) => {
    event.preventDefault();
    if (!selectedTechId) {
      setFeedback({ variant: "error", message: "Select a technician first." });
      return;
    }
    setAssigning(true);
    setFeedback(null);
    try {
      const res = await api.assignTechnician(requestId, Number(selectedTechId));
      setFeedback({ variant: "success", message: res.message });
      setSelectedTechId("");
      await loadAll();
    } catch (err) {
      setFeedback({ variant: "error", message: err.message || "Assignment failed." });
    } finally {
      setAssigning(false);
    }
  };

  const handleAddProgress = async (event) => {
    event.preventDefault();
    setFeedback(null);

    const parsedMinutes = Number(workMinutes);
    if (!progressNotes.trim() || !Number.isInteger(parsedMinutes) || parsedMinutes <= 0) {
      setFeedback({
        variant: "error",
        message: "Provide progress notes and a positive whole number of work minutes.",
      });
      return;
    }

    setSavingProgress(true);
    try {
      await api.addProgress(requestId, progressNotes.trim(), parsedMinutes);
      setProgressNotes("");
      setWorkMinutes("");
      setFeedback({ variant: "success", message: "Work progress recorded." });
      await loadAll();
    } catch (err) {
      setFeedback({
        variant: "error",
        message: err.message || "Failed to record progress.",
      });
    } finally {
      setSavingProgress(false);
    }
  };

  const handleResolve = async (event) => {
    event.preventDefault();
    setFeedback(null);

    if (!resolutionNotes.trim()) {
      setFeedback({
        variant: "error",
        message: "Resolution notes are required before resolving a request.",
      });
      return;
    }

    setResolving(true);
    try {
      await api.updateRequestStatus(requestId, "RESOLVED", resolutionNotes.trim());
      setResolutionNotes("");
      setFeedback({ variant: "success", message: "Request marked as resolved." });
      await loadAll();
    } catch (err) {
      setFeedback({
        variant: "error",
        message: err.message || "Failed to resolve request.",
      });
    } finally {
      setResolving(false);
    }
  };

  const handleCloseRequest = async () => {
    setClosing(true);
    setFeedback(null);
    try {
      await api.updateRequestStatus(requestId, "CLOSED");
      setFeedback({ variant: "success", message: "Request closed successfully." });
      await loadAll();
    } catch (err) {
      setFeedback({
        variant: "error",
        message: err.message || "Failed to close request.",
      });
    } finally {
      setClosing(false);
    }
  };

  if (loading) {
    return (
      <div className="card">
        <LoadingState label="Loading request details..." />
      </div>
    );
  }

  if (loadError || !request) {
    return (
      <div className="card">
        <div className="card-body">
          <EmptyState
            title="Request unavailable"
            description={loadError || "The requested service request could not be found."}
            action={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/requests")}
              >
                Back to Requests
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const canIntakeEdit =
    isIntake &&
    request.assigned_staff_id === null &&
    ["NEW", "TRIAGED"].includes(request.status);
  const canIntakeTriage = isIntake && request.status === "NEW";
  const canCoordinatorAssign =
    isCoordinator && ["TRIAGED", "ASSIGNED"].includes(request.status);
  const canCoordinatorClose = isCoordinator && request.status === "RESOLVED";
  const canTechAct =
    isTechnician &&
    request.status === "ASSIGNED" &&
    request.assigned_staff_id === staff?.staffId;

  const availableTechs = technicians.filter(
    (tech) => tech.staff_id !== request.assigned_staff_id,
  );

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <button
            type="button"
            className="breadcrumb"
            onClick={() => navigate("/requests")}
          >
            <IconArrowLeft />
            Back to {isCoordinator ? "Service Queue" : "Requests"}
          </button>
          <div className="inline-list">
            <h1>{request.title}</h1>
            <StatusBadge status={request.status} />
            <PriorityBadge priority={request.priority} />
            {request.is_overdue && <OverdueBadge />}
          </div>
          <p className="mono">{request.request_ref}</p>
        </div>

        <div className="page-actions">
          {canIntakeEdit && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={openEditModal}
            >
              Edit Request
            </button>
          )}
          {canIntakeTriage && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleTriage}
              disabled={triaging}
            >
              {triaging ? "Triaging..." : "Mark as Triaged"}
            </button>
          )}
          {canCoordinatorClose && (
            <button
              type="button"
              className="btn btn-success"
              onClick={handleCloseRequest}
              disabled={closing}
            >
              {closing ? "Closing..." : "Close Request"}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <div className="detail-grid">
        <div className="stack-md">
          <div className="card">
            <div className="card-header">
              <h2>Request Details</h2>
              <span className="cell-secondary">{request.category}</span>
            </div>
            <div className="card-body stack-md">
              <div>
                <div className="meta-label">Description</div>
                <p style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>
                  {request.description}
                </p>
              </div>

              <div className="meta-grid">
                <div className="meta-item">
                  <span className="meta-label">Customer</span>
                  <span className="meta-value">
                    {isIntake || isCoordinator ? (
                      <button
                        type="button"
                        className="table-link"
                        onClick={() => navigate(`/customers/${request.customer_id}`)}
                      >
                        {request.customer_name} ({request.customer_reference})
                      </button>
                    ) : (
                      `${request.customer_name} (${request.customer_reference})`
                    )}
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">Service Location</span>
                  <span className="meta-value">{request.location_label}</span>
                  <span className="cell-secondary">{request.location_address}</span>
                  {(request.location_contact_name ||
                    request.location_contact_phone) && (
                    <span className="cell-secondary">
                      Site contact: {request.location_contact_name || "—"}
                      {request.location_contact_phone
                        ? ` (${request.location_contact_phone})`
                        : ""}
                    </span>
                  )}
                </div>
                <div className="meta-item">
                  <span className="meta-label">Created By</span>
                  <span className="meta-value mono">
                    {request.created_by_staff_ref}
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">Assigned Technician</span>
                  <span className="meta-value mono">
                    {request.assigned_technician || "Unassigned"}
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">Created At (UTC)</span>
                  <span className="meta-value mono">
                    {formatUtcDateTime(request.created_at)}
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">SLA Due At (UTC)</span>
                  <span className="meta-value mono">
                    {formatUtcDateTime(request.due_at)} ({request.sla_hours}h SLA)
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">Resolved At (UTC)</span>
                  <span className="meta-value mono">
                    {formatUtcDateTime(request.resolved_at)}
                  </span>
                </div>
                <div className="meta-item">
                  <span className="meta-label">Client Request ID</span>
                  <span className="meta-value mono" style={{ fontSize: 11.5 }}>
                    {request.client_request_id}
                  </span>
                </div>
              </div>

              {request.resolution_notes && (
                <div className="repeater-item">
                  <div className="meta-label">Resolution Notes</div>
                  <p style={{ whiteSpace: "pre-wrap" }}>{request.resolution_notes}</p>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2>Activity History</h2>
              <span className="cell-secondary">{history.length} events</span>
            </div>
            <div className="card-body">
              {history.length === 0 ? (
                <p className="cell-secondary">No history events recorded yet.</p>
              ) : (
                <div className="timeline">
                  {history.map((event) => (
                    <div key={event.event_id} className="timeline-item">
                      <div className="timeline-dot" aria-hidden="true" />
                      <div className="timeline-body">
                        <div className="timeline-top">
                          <span className="timeline-title">
                            {EVENT_LABELS[event.event_type] || event.event_type}
                            {event.from_status || event.to_status ? (
                              <>
                                {" "}
                                ({event.from_status || "—"} →{" "}
                                {event.to_status || "—"})
                              </>
                            ) : null}
                          </span>
                          <span className="mono cell-secondary">
                            {formatUtcDateTime(event.created_at)}
                          </span>
                        </div>
                        <div className="timeline-meta">
                          Actor: <span className="mono">{event.staff_ref}</span> (
                          {ROLE_LABELS[event.role] || event.role})
                        </div>
                        <HistoryEntryNotes event={event} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="stack-md">
          {canCoordinatorAssign && (
            <div className="card">
              <div className="card-header">
                <h2>
                  {request.status === "ASSIGNED"
                    ? "Reassign Technician"
                    : "Assign Technician"}
                </h2>
              </div>
              <form className="card-body form-stack" onSubmit={handleAssign}>
                <div className="form-field">
                  <label htmlFor="assign-tech">Eligible Active Technician</label>
                  <select
                    id="assign-tech"
                    className="select"
                    value={selectedTechId}
                    onChange={(e) => setSelectedTechId(e.target.value)}
                    disabled={assigning}
                    required
                  >
                    <option value="">
                      {availableTechs.length === 0
                        ? "No other active technicians available"
                        : "Select a technician"}
                    </option>
                    {availableTechs.map((tech) => (
                      <option key={tech.staff_id} value={tech.staff_id}>
                        {tech.staff_ref} ({tech.email})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={assigning || !selectedTechId}
                >
                  {assigning
                    ? "Saving..."
                    : request.status === "ASSIGNED"
                      ? "Reassign Technician"
                      : "Assign Technician"}
                </button>
              </form>
            </div>
          )}

          {canTechAct && (
            <>
              <div className="card">
                <div className="card-header">
                  <h2>Log Work Progress</h2>
                </div>
                <form className="card-body form-stack" onSubmit={handleAddProgress}>
                  <div className="form-field">
                    <label htmlFor="progress-notes">Progress Notes *</label>
                    <textarea
                      id="progress-notes"
                      className="textarea"
                      placeholder="Describe work completed or findings..."
                      value={progressNotes}
                      onChange={(e) => setProgressNotes(e.target.value)}
                      disabled={savingProgress}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="work-minutes">Work Minutes *</label>
                    <input
                      id="work-minutes"
                      className="input"
                      type="number"
                      min="1"
                      step="1"
                      placeholder="e.g. 30"
                      value={workMinutes}
                      onChange={(e) => setWorkMinutes(e.target.value)}
                      disabled={savingProgress}
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={savingProgress}
                  >
                    {savingProgress ? "Recording..." : "Record Progress"}
                  </button>
                </form>
              </div>

              <div className="card">
                <div className="card-header">
                  <h2>Resolve Request</h2>
                </div>
                <form className="card-body form-stack" onSubmit={handleResolve}>
                  <div className="form-field">
                    <label htmlFor="resolution-notes">Resolution Notes *</label>
                    <textarea
                      id="resolution-notes"
                      className="textarea"
                      placeholder="Explain how the issue was resolved..."
                      value={resolutionNotes}
                      onChange={(e) => setResolutionNotes(e.target.value)}
                      disabled={resolving}
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-success"
                    disabled={resolving}
                  >
                    {resolving ? "Resolving..." : "Submit Resolution"}
                  </button>
                </form>
              </div>
            </>
          )}

          {!canCoordinatorAssign && !canTechAct && (
            <div className="card">
              <div className="card-header">
                <h2>Workflow Status</h2>
              </div>
              <div className="card-body stack-sm">
                <p className="cell-secondary">
                  Current status: <strong>{request.status}</strong>.
                </p>
                {isIntake && request.assigned_staff_id !== null && (
                  <p className="cell-secondary">
                    This request is already assigned and can no longer be edited by
                    intake staff.
                  </p>
                )}
                {isCoordinator && request.status === "NEW" && (
                  <p className="cell-secondary">
                    Waiting for intake staff to triage this request before a
                    technician can be assigned.
                  </p>
                )}
                {isCoordinator && request.status === "CLOSED" && (
                  <p className="cell-secondary">
                    This request is closed and its audit trail is locked.
                  </p>
                )}
                {isTechnician && request.status !== "ASSIGNED" && (
                  <p className="cell-secondary">
                    No further technician actions are available for this status.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {editOpen && (
        <Modal
          title="Edit Unassigned Request"
          onClose={() => setEditOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditOpen(false)}
                disabled={savingEdit}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="edit-request-form"
                className="btn btn-primary"
                disabled={savingEdit}
              >
                {savingEdit ? "Saving..." : "Save Changes"}
              </button>
            </>
          }
        >
          <form
            id="edit-request-form"
            className="form-stack"
            onSubmit={handleSaveEdit}
            noValidate
          >
            {editError && <AlertBanner variant="error" message={editError} />}

            <div className="form-field">
              <label htmlFor="edit-req-customer">Customer *</label>
              <select
                id="edit-req-customer"
                className="select"
                value={editForm.customer_id}
                onChange={(e) => handleEditCustomerChange(e.target.value)}
                disabled={savingEdit}
                required
              >
                <option value="">Select customer</option>
                {editCustomers.map((c) => (
                  <option key={c.customer_id} value={c.customer_id}>
                    {c.name} ({c.reference})
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="edit-req-location">Service Location *</label>
              <select
                id="edit-req-location"
                className="select"
                value={editForm.location_id}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, location_id: e.target.value }))
                }
                disabled={savingEdit || !editForm.customer_id}
                required
              >
                <option value="">Select service location</option>
                {editLocations.map((l) => (
                  <option key={l.location_id} value={l.location_id}>
                    {l.label} — {l.address}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="edit-req-category">Category *</label>
                <input
                  id="edit-req-category"
                  className="input"
                  value={editForm.category}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, category: e.target.value }))
                  }
                  disabled={savingEdit}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="edit-req-priority">Priority *</label>
                <select
                  id="edit-req-priority"
                  className="select"
                  value={editForm.priority}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, priority: e.target.value }))
                  }
                  disabled={savingEdit}
                  required
                >
                  <option value="URGENT">Urgent (4h SLA)</option>
                  <option value="NORMAL">Normal (24h SLA)</option>
                  <option value="LOW">Low (72h SLA)</option>
                </select>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="edit-req-title">Title *</label>
              <input
                id="edit-req-title"
                className="input"
                value={editForm.title}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, title: e.target.value }))
                }
                disabled={savingEdit}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="edit-req-desc">Description *</label>
              <textarea
                id="edit-req-desc"
                className="textarea"
                value={editForm.description}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, description: e.target.value }))
                }
                disabled={savingEdit}
                required
              />
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
