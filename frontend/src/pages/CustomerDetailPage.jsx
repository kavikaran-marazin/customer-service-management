import { useCallback, useEffect, useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { EmptyState, LoadingState } from "../components/EmptyState.jsx";
import { IconArrowLeft, IconPlusCircle } from "../components/Icons.jsx";
import { Modal } from "../components/Modal.jsx";
import { CustomerStatusBadge } from "../components/StatusBadge.jsx";
import { api } from "../lib/api.js";

const emptyLocationForm = () => ({
  label: "",
  address: "",
  contact_name: "",
  contact_phone: "",
  is_active: true,
});

export function CustomerDetailPage({ customerId, navigate }) {
  const [customer, setCustomer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [name, setName] = useState("");
  const [contacts, setContacts] = useState([]);
  const [savingCustomer, setSavingCustomer] = useState(false);

  const [feedback, setFeedback] = useState(() => {
    const flash = window.history.state?.flash;
    return flash || null;
  });
  const [duplicates, setDuplicates] = useState([]);

  const [locationModal, setLocationModal] = useState(null);
  const [locationForm, setLocationForm] = useState(emptyLocationForm());
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationError, setLocationError] = useState("");

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const applyCustomer = (data) => {
    setCustomer(data);
    setName(data.name);
    setContacts(
      data.contacts.map((ct) => ({
        contact_type: ct.contact_type,
        contact_value: ct.contact_value,
        is_primary: Boolean(ct.is_primary),
      })),
    );
  };

  const loadCustomer = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await api.getCustomerById(customerId);
      applyCustomer(res.customer);
    } catch (err) {
      setLoadError(err.message || "Failed to load customer.");
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    let active = true;
    api
      .getCustomerById(customerId)
      .then((res) => {
        if (!active) return;
        applyCustomer(res.customer);
        setLoadError("");
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || "Failed to load customer.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customerId]);

  const handleSaveCustomer = async (event) => {
    event.preventDefault();
    setFeedback(null);
    setDuplicates([]);

    if (!name.trim()) {
      setFeedback({ variant: "error", message: "Customer name is required." });
      return;
    }

    const cleanedContacts = contacts.map((ct) => ({
      contact_type: ct.contact_type,
      contact_value: ct.contact_value.trim(),
      is_primary: Boolean(ct.is_primary),
    }));

    if (cleanedContacts.length === 0 || cleanedContacts.some((c) => !c.contact_value)) {
      setFeedback({
        variant: "error",
        message: "At least one valid contact with a non-empty value is required.",
      });
      return;
    }

    setSavingCustomer(true);
    try {
      await api.updateCustomer(customerId, {
        name: name.trim(),
        contacts: cleanedContacts,
      });
      setFeedback({ variant: "success", message: "Customer details updated successfully." });
      await loadCustomer();
    } catch (err) {
      setFeedback({
        variant: err.duplicates?.length > 0 ? "warning" : "error",
        title: err.duplicates?.length > 0 ? "Duplicate Contact Detected" : undefined,
        message: err.message || "Failed to update customer.",
      });
      setDuplicates(err.duplicates || []);
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!customer) return;
    const nextStatus = customer.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setUpdatingStatus(true);
    setFeedback(null);
    try {
      await api.updateCustomerStatus(customerId, nextStatus);
      setFeedback({
        variant: "success",
        message: `Customer marked as ${nextStatus.toLowerCase()}.`,
      });
      await loadCustomer();
    } catch (err) {
      setFeedback({ variant: "error", message: err.message || "Failed to update status." });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteCustomer = async () => {
    setDeleting(true);
    setFeedback(null);
    try {
      await api.deleteCustomer(customerId);
      setConfirmDelete(false);
      navigate("/customers");
    } catch (err) {
      setConfirmDelete(false);
      setFeedback({
        variant: "warning",
        title: err.status === 409 ? "Deletion Blocked" : "Delete Failed",
        message: err.message || "Could not delete customer.",
      });
    } finally {
      setDeleting(false);
    }
  };

  const openAddLocation = () => {
    setLocationError("");
    setLocationForm(emptyLocationForm());
    setLocationModal({ mode: "create" });
  };

  const openEditLocation = (loc) => {
    setLocationError("");
    setLocationForm({
      label: loc.label || "",
      address: loc.address || "",
      contact_name: loc.contact_name || "",
      contact_phone: loc.contact_phone || "",
      is_active: Boolean(loc.is_active),
    });
    setLocationModal({ mode: "edit", locationId: loc.location_id });
  };

  const handleSaveLocation = async (event) => {
    event.preventDefault();
    setLocationError("");

    if (!locationForm.label.trim() || !locationForm.address.trim()) {
      setLocationError("Location label and address are required.");
      return;
    }

    setSavingLocation(true);
    try {
      if (locationModal.mode === "create") {
        await api.addServiceLocation(customerId, {
          label: locationForm.label.trim(),
          address: locationForm.address.trim(),
          contact_name: locationForm.contact_name.trim() || undefined,
          contact_phone: locationForm.contact_phone.trim() || undefined,
        });
        setFeedback({ variant: "success", message: "Service location added." });
      } else {
        await api.updateServiceLocation(customerId, locationModal.locationId, {
          label: locationForm.label.trim(),
          address: locationForm.address.trim(),
          contact_name: locationForm.contact_name.trim() || null,
          contact_phone: locationForm.contact_phone.trim() || null,
          is_active: Boolean(locationForm.is_active),
        });
        setFeedback({ variant: "success", message: "Service location updated." });
      }
      setLocationModal(null);
      await loadCustomer();
    } catch (err) {
      setLocationError(err.message || "Failed to save service location.");
    } finally {
      setSavingLocation(false);
    }
  };

  if (loading) {
    return (
      <div className="card">
        <LoadingState label="Loading customer..." />
      </div>
    );
  }

  if (loadError || !customer) {
    return (
      <div className="card">
        <div className="card-body">
          <EmptyState
            title="Customer unavailable"
            description={loadError || "The requested customer could not be found."}
            action={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/customers")}
              >
                Back to Customers
              </button>
            }
          />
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
            onClick={() => navigate("/customers")}
          >
            <IconArrowLeft />
            Back to Customers
          </button>
          <div className="inline-list">
            <h1>{customer.name}</h1>
            <CustomerStatusBadge status={customer.status} />
          </div>
          <p className="mono">{customer.reference}</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleToggleStatus}
            disabled={updatingStatus}
          >
            {updatingStatus
              ? "Updating..."
              : customer.status === "ACTIVE"
                ? "Deactivate"
                : "Activate"}
          </button>
          <button
            type="button"
            className="btn btn-danger-outline"
            onClick={() => setConfirmDelete(true)}
          >
            Delete Customer
          </button>
        </div>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.variant}
          title={feedback.title}
          message={feedback.message}
          duplicates={duplicates}
          onNavigateCustomer={(id) => navigate(`/customers/${id}`)}
          onDismiss={() => {
            setFeedback(null);
            setDuplicates([]);
          }}
        />
      )}

      <div className="detail-grid">
        <form className="card" onSubmit={handleSaveCustomer} noValidate>
          <div className="card-header">
            <h2>Customer Information &amp; Contacts</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setContacts((prev) => [
                  ...prev,
                  { contact_type: "EMAIL", contact_value: "", is_primary: false },
                ])
              }
              disabled={savingCustomer}
            >
              <IconPlusCircle />
              Add Contact
            </button>
          </div>
          <div className="card-body form-stack">
            <div className="meta-grid">
              <div className="meta-item">
                <span className="meta-label">Reference</span>
                <span className="meta-value mono">{customer.reference}</span>
              </div>
              <div className="meta-item">
                <span className="meta-label">Service Requests</span>
                <span className="meta-value">{customer.request_count ?? 0}</span>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="edit-cust-name">Customer Name *</label>
              <input
                id="edit-cust-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={savingCustomer}
                required
              />
            </div>

            <div className="stack-sm">
              {contacts.map((contact, idx) => (
                <div key={idx} className="repeater-item">
                  <div className="repeater-header">
                    <span className="repeater-title">Contact #{idx + 1}</span>
                    {contacts.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() =>
                          setContacts((prev) => prev.filter((_, i) => i !== idx))
                        }
                        disabled={savingCustomer}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="form-grid">
                    <div className="form-field">
                      <label htmlFor={`edit-ct-type-${idx}`}>Type</label>
                      <select
                        id={`edit-ct-type-${idx}`}
                        className="select"
                        value={contact.contact_type}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, contact_type: e.target.value }
                                : item,
                            ),
                          )
                        }
                        disabled={savingCustomer}
                      >
                        <option value="EMAIL">Email</option>
                        <option value="PHONE">Phone (Sri Lanka)</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor={`edit-ct-val-${idx}`}>Value *</label>
                      <input
                        id={`edit-ct-val-${idx}`}
                        className="input"
                        value={contact.contact_value}
                        onChange={(e) =>
                          setContacts((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, contact_value: e.target.value }
                                : item,
                            ),
                          )
                        }
                        disabled={savingCustomer}
                        required
                      />
                    </div>
                  </div>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={contact.is_primary}
                      onChange={(e) =>
                        setContacts((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, is_primary: e.target.checked }
                              : item,
                          ),
                        )
                      }
                      disabled={savingCustomer}
                    />
                    Primary contact
                  </label>
                </div>
              ))}
            </div>
          </div>
          <div className="card-footer" style={{ justifyContent: "flex-end" }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={savingCustomer}
            >
              {savingCustomer ? "Saving changes..." : "Save Customer"}
            </button>
          </div>
        </form>

        <div className="card">
          <div className="card-header">
            <h2>Service Locations</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={openAddLocation}
              disabled={customer.status !== "ACTIVE"}
              title={
                customer.status !== "ACTIVE"
                  ? "Activate the customer to add a service location"
                  : undefined
              }
            >
              <IconPlusCircle />
              Add Location
            </button>
          </div>
          <div className="card-body stack-sm">
            {customer.service_locations?.length === 0 ? (
              <p className="cell-secondary">No service locations registered yet.</p>
            ) : (
              customer.service_locations.map((loc) => (
                <div key={loc.location_id} className="repeater-item">
                  <div className="repeater-header">
                    <div className="inline-list">
                      <span className="cell-primary">{loc.label}</span>
                      <span
                        className={`badge ${
                          loc.is_active ? "badge-active" : "badge-inactive"
                        }`}
                      >
                        {loc.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEditLocation(loc)}
                    >
                      Edit
                    </button>
                  </div>
                  <div className="cell-secondary">{loc.address}</div>
                  {(loc.contact_name || loc.contact_phone) && (
                    <div className="cell-secondary">
                      Site contact: {loc.contact_name || "—"}
                      {loc.contact_phone ? ` (${loc.contact_phone})` : ""}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {locationModal && (
        <Modal
          title={
            locationModal.mode === "create"
              ? "Add Service Location"
              : "Edit Service Location"
          }
          onClose={() => setLocationModal(null)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setLocationModal(null)}
                disabled={savingLocation}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="location-modal-form"
                className="btn btn-primary"
                disabled={savingLocation}
              >
                {savingLocation ? "Saving..." : "Save Location"}
              </button>
            </>
          }
        >
          <form
            id="location-modal-form"
            className="form-stack"
            onSubmit={handleSaveLocation}
            noValidate
          >
            {locationError && (
              <AlertBanner variant="error" message={locationError} />
            )}
            <div className="form-field">
              <label htmlFor="modal-loc-label">Label *</label>
              <input
                id="modal-loc-label"
                className="input"
                value={locationForm.label}
                onChange={(e) =>
                  setLocationForm((prev) => ({ ...prev, label: e.target.value }))
                }
                disabled={savingLocation}
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="modal-loc-address">Address *</label>
              <textarea
                id="modal-loc-address"
                className="textarea"
                value={locationForm.address}
                onChange={(e) =>
                  setLocationForm((prev) => ({ ...prev, address: e.target.value }))
                }
                disabled={savingLocation}
                required
              />
            </div>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="modal-loc-contact">Contact Name</label>
                <input
                  id="modal-loc-contact"
                  className="input"
                  value={locationForm.contact_name}
                  onChange={(e) =>
                    setLocationForm((prev) => ({
                      ...prev,
                      contact_name: e.target.value,
                    }))
                  }
                  disabled={savingLocation}
                />
              </div>
              <div className="form-field">
                <label htmlFor="modal-loc-phone">Contact Phone</label>
                <input
                  id="modal-loc-phone"
                  className="input"
                  value={locationForm.contact_phone}
                  onChange={(e) =>
                    setLocationForm((prev) => ({
                      ...prev,
                      contact_phone: e.target.value,
                    }))
                  }
                  disabled={savingLocation}
                />
              </div>
            </div>
            {locationModal.mode === "edit" && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={locationForm.is_active}
                  onChange={(e) =>
                    setLocationForm((prev) => ({
                      ...prev,
                      is_active: e.target.checked,
                    }))
                  }
                  disabled={savingLocation}
                />
                Location is active for new requests
              </label>
            )}
          </form>
        </Modal>
      )}

      {confirmDelete && (
        <Modal
          title="Delete Customer"
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDeleteCustomer}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </>
          }
        >
          <p>
            Are you sure you want to delete <strong>{customer.name}</strong>?{" "}
            {customer.request_count > 0
              ? "This customer has existing service request history; deletion will be rejected by the server and you should deactivate instead."
              : "This action removes the customer, its contacts, and its service locations permanently."}
          </p>
        </Modal>
      )}
    </div>
  );
}
