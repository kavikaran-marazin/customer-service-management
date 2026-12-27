import { useEffect, useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { LoadingState } from "../components/EmptyState.jsx";
import { IconArrowLeft } from "../components/Icons.jsx";
import { PriorityBadge } from "../components/StatusBadge.jsx";
import { api } from "../lib/api.js";
import {
  formatUtcDateTime,
  generateClientRequestId,
  SLA_HOURS,
} from "../lib/format.js";

export function RequestCreatePage({ navigate }) {
  const [customers, setCustomers] = useState([]);
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [locations, setLocations] = useState([]);
  const [loadingLocations, setLoadingLocations] = useState(false);

  const [customerId, setCustomerId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("NORMAL");
  const [clientRequestId, setClientRequestId] = useState(() =>
    generateClientRequestId(),
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState(null);

  useEffect(() => {
    let active = true;
    api
      .getCustomers({ status: "ACTIVE", limit: 100 })
      .then((res) => {
        if (!active) return;
        setCustomers(res.customers || []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Failed to load active customers.");
      })
      .finally(() => {
        if (active) setLoadingCustomers(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleCustomerChange = (nextCustomerId) => {
    setCustomerId(nextCustomerId);
    setLocationId("");
    setLocations([]);
    setError("");
    if (!nextCustomerId) {
      setLoadingLocations(false);
      return;
    }

    setLoadingLocations(true);
    api
      .getCustomerById(nextCustomerId)
      .then((res) => {
        const activeLocs = (res.customer?.service_locations || []).filter(
          (loc) => loc.is_active,
        );
        setLocations(activeLocs);
        if (activeLocs.length === 1) {
          setLocationId(String(activeLocs[0].location_id));
        }
      })
      .catch((err) => {
        setError(err.message || "Failed to load service locations.");
      })
      .finally(() => {
        setLoadingLocations(false);
      });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (
      !customerId ||
      !locationId ||
      !category.trim() ||
      !title.trim() ||
      !description.trim()
    ) {
      setError("All required fields must be completed before submitting.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createRequest({
        customer_id: Number(customerId),
        location_id: Number(locationId),
        category: category.trim(),
        title: title.trim(),
        description: description.trim(),
        priority,
        client_request_id: clientRequestId,
      });

      setConfirmation({
        request: res.request,
        duplicateRetry: res.message === "Request already exists",
      });
    } catch (err) {
      setError(err.message || "Failed to submit service request.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setCustomerId("");
    setLocationId("");
    setLocations([]);
    setCategory("");
    setTitle("");
    setDescription("");
    setPriority("NORMAL");
    setClientRequestId(generateClientRequestId());
    setConfirmation(null);
    setError("");
  };

  if (confirmation) {
    const req = confirmation.request;
    return (
      <div className="stack-md">
        <div className="page-header">
          <div>
            <h1>
              {confirmation.duplicateRetry
                ? "Existing Request Returned"
                : "Service Request Created"}
            </h1>
            <p>
              {confirmation.duplicateRetry
                ? "A request with this submission token already existed, so no duplicate was created."
                : "Your request has been saved and its SLA deadline has started."}
            </p>
          </div>
        </div>

        <div className="card confirmation-card">
          <div className="card-body stack-md">
            <div className="meta-grid">
              <div className="meta-item">
                <span className="meta-label">Request Reference</span>
                <span className="meta-value mono">{req.request_ref}</span>
              </div>
              <div className="meta-item">
                <span className="meta-label">Priority &amp; SLA</span>
                <div className="inline-list">
                  <PriorityBadge priority={req.priority} />
                  <span>{req.sla_hours} hours</span>
                </div>
              </div>
              <div className="meta-item">
                <span className="meta-label">Created At (UTC)</span>
                <span className="meta-value mono">
                  {formatUtcDateTime(req.created_at)}
                </span>
              </div>
              <div className="meta-item">
                <span className="meta-label">SLA Due At (UTC)</span>
                <span className="meta-value mono">
                  {formatUtcDateTime(req.due_at)}
                </span>
              </div>
              <div className="meta-item">
                <span className="meta-label">Title</span>
                <span className="meta-value">{req.title}</span>
              </div>
              <div className="meta-item">
                <span className="meta-label">Category</span>
                <span className="meta-value">{req.category}</span>
              </div>
            </div>

            <div className="page-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/requests/${req.request_id}`)}
              >
                Open Request Details
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={resetForm}
              >
                Create Another Request
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate("/requests")}
              >
                Back to Requests
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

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
            Back to Service Requests
          </button>
          <h1>New Service Request</h1>
          <p>
            Log a new customer request. SLA timers begin in UTC when the request is
            persisted.
          </p>
        </div>
      </div>

      {error && (
        <AlertBanner
          variant="error"
          message={error}
          onDismiss={() => setError("")}
        />
      )}

      <div className="card">
        <div className="card-header">
          <h2>Request Intake Form</h2>
          <span className="cell-secondary mono">
            Token: {clientRequestId.slice(0, 8)}…
          </span>
        </div>

        {loadingCustomers ? (
          <LoadingState label="Loading active customers..." />
        ) : (
          <form className="card-body form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="req-customer">Customer *</label>
                <select
                  id="req-customer"
                  className="select"
                  value={customerId}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  disabled={submitting}
                  required
                >
                  <option value="">Select an active customer</option>
                  {customers.map((c) => (
                    <option key={c.customer_id} value={c.customer_id}>
                      {c.name} ({c.reference})
                    </option>
                  ))}
                </select>
                {customers.length === 0 && (
                  <span className="hint">
                    No active customers found. Register one in Customers first.
                  </span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="req-location">Service Location *</label>
                <select
                  id="req-location"
                  className="select"
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  disabled={submitting || !customerId || loadingLocations}
                  required
                >
                  <option value="">
                    {!customerId
                      ? "Select a customer first"
                      : loadingLocations
                        ? "Loading locations..."
                        : locations.length === 0
                          ? "No active locations for this customer"
                          : "Select a service location"}
                  </option>
                  {locations.map((loc) => (
                    <option key={loc.location_id} value={loc.location_id}>
                      {loc.label} — {loc.address}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="req-category">Category / Service Type *</label>
                <input
                  id="req-category"
                  className="input"
                  placeholder="e.g. Electrical, HVAC, Plumbing, Network"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="req-priority">Priority *</label>
                <select
                  id="req-priority"
                  className="select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  disabled={submitting}
                  required
                >
                  <option value="URGENT">Urgent — 4 hour SLA</option>
                  <option value="NORMAL">Normal — 24 hour SLA</option>
                  <option value="LOW">Low — 72 hour SLA</option>
                </select>
              </div>

              <div className="form-field full">
                <label htmlFor="req-title">Title *</label>
                <input
                  id="req-title"
                  className="input"
                  placeholder="Brief summary of the service issue"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="form-field full">
                <label htmlFor="req-description">Description *</label>
                <textarea
                  id="req-description"
                  className="textarea"
                  placeholder="Provide detailed symptoms, access notes, and impact..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>
            </div>

            <div className="sla-preview">
              <strong>SLA Target:</strong> {priority} priority starts a{" "}
              <strong>{SLA_HOURS[priority]}-hour</strong> SLA clock in UTC upon
              confirmation. Retrying with the same form safely returns the existing
              request without creating a duplicate.
            </div>

            <div className="page-actions" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate("/requests")}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || !customerId || !locationId}
              >
                {submitting ? "Submitting..." : "Submit Request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
