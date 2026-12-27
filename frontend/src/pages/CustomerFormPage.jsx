import { useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { IconArrowLeft, IconPlusCircle } from "../components/Icons.jsx";
import { api } from "../lib/api.js";

const emptyContact = (isPrimary = false) => ({
  contact_type: "EMAIL",
  contact_value: "",
  is_primary: isPrimary,
});

const emptyLocation = () => ({
  label: "",
  address: "",
  contact_name: "",
  contact_phone: "",
});

export function CustomerFormPage({ navigate }) {
  const [reference, setReference] = useState("");
  const [name, setName] = useState("");
  const [contacts, setContacts] = useState([emptyContact(true)]);
  const [locations, setLocations] = useState([emptyLocation()]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [duplicates, setDuplicates] = useState([]);

  const updateContact = (index, field, value) => {
    setContacts((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  };

  const addContact = () => setContacts((prev) => [...prev, emptyContact(false)]);

  const removeContact = (index) => {
    setContacts((prev) => prev.filter((_, i) => i !== index));
  };

  const updateLocation = (index, field, value) => {
    setLocations((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  };

  const addLocation = () => setLocations((prev) => [...prev, emptyLocation()]);

  const removeLocation = (index) => {
    setLocations((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setDuplicates([]);

    if (!reference.trim() || !name.trim()) {
      setError("Customer reference and name are required.");
      return;
    }

    const cleanedContacts = contacts.map((c) => ({
      contact_type: c.contact_type,
      contact_value: c.contact_value.trim(),
      is_primary: Boolean(c.is_primary),
    }));

    if (cleanedContacts.length === 0 || cleanedContacts.some((c) => !c.contact_value)) {
      setError("At least one valid contact with a non-empty value is required.");
      return;
    }

    const nonEmptyLocations = locations.filter(
      (l) => l.label.trim() || l.address.trim() || l.contact_name.trim() || l.contact_phone.trim(),
    );

    if (nonEmptyLocations.some((l) => !l.label.trim() || !l.address.trim())) {
      setError("Each service location must include both a label and an address.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createCustomer({
        reference: reference.trim(),
        name: name.trim(),
        contacts: cleanedContacts,
      });

      const customerId = created.customer.customer_id;
      const failedLocations = [];

      for (const loc of nonEmptyLocations) {
        try {
          await api.addServiceLocation(customerId, {
            label: loc.label.trim(),
            address: loc.address.trim(),
            contact_name: loc.contact_name.trim() || undefined,
            contact_phone: loc.contact_phone.trim() || undefined,
          });
        } catch (locErr) {
          failedLocations.push(`${loc.label}: ${locErr.message}`);
        }
      }

      if (failedLocations.length > 0) {
        navigate(`/customers/${customerId}`, {
          state: {
            flash: {
              variant: "warning",
              message: `Customer created, but some service locations failed to save: ${failedLocations.join("; ")}`,
            },
          },
        });
      } else {
        navigate(`/customers/${customerId}`, {
          state: {
            flash: {
              variant: "success",
              message: "Customer registered successfully.",
            },
          },
        });
      }
    } catch (err) {
      setError(err.message || "Failed to register customer.");
      setDuplicates(err.duplicates || []);
    } finally {
      setSubmitting(false);
    }
  };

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
          <h1>Register Customer</h1>
          <p>
            Create a customer profile with normalized contact details and one or more
            service locations.
          </p>
        </div>
      </div>

      {error && (
        <AlertBanner
          variant={duplicates.length > 0 ? "warning" : "error"}
          title={duplicates.length > 0 ? "Duplicate Contact Detected" : "Could not save customer"}
          message={error}
          duplicates={duplicates}
          onNavigateCustomer={(id) => navigate(`/customers/${id}`)}
          onDismiss={() => {
            setError("");
            setDuplicates([]);
          }}
        />
      )}

      <form className="stack-md" onSubmit={handleSubmit} noValidate>
        <div className="card">
          <div className="card-header">
            <h2>Customer Details</h2>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="cust-ref">Customer Reference *</label>
                <input
                  id="cust-ref"
                  className="input mono"
                  placeholder="e.g. CUST-1001"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="cust-name">Customer Name *</label>
                <input
                  id="cust-name"
                  className="input"
                  placeholder="e.g. Ceylon Logistics Pvt Ltd"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2>Contacts *</h2>
              <p className="cell-secondary">
                Emails are lowercased. Sri Lankan phones accept 07XXXXXXXX or +947XXXXXXXX.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={addContact}
              disabled={submitting}
            >
              <IconPlusCircle />
              Add Contact
            </button>
          </div>
          <div className="card-body stack-sm">
            {contacts.map((contact, idx) => (
              <div key={idx} className="repeater-item">
                <div className="repeater-header">
                  <span className="repeater-title">Contact #{idx + 1}</span>
                  {contacts.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => removeContact(idx)}
                      disabled={submitting}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="form-grid">
                  <div className="form-field">
                    <label htmlFor={`contact-type-${idx}`}>Type</label>
                    <select
                      id={`contact-type-${idx}`}
                      className="select"
                      value={contact.contact_type}
                      onChange={(e) => updateContact(idx, "contact_type", e.target.value)}
                      disabled={submitting}
                    >
                      <option value="EMAIL">Email</option>
                      <option value="PHONE">Phone (Sri Lanka)</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor={`contact-value-${idx}`}>Value *</label>
                    <input
                      id={`contact-value-${idx}`}
                      className="input"
                      type={contact.contact_type === "EMAIL" ? "email" : "tel"}
                      placeholder={
                        contact.contact_type === "EMAIL"
                          ? "name@example.com"
                          : "0771234567 or +94 77 123 4567"
                      }
                      value={contact.contact_value}
                      onChange={(e) => updateContact(idx, "contact_value", e.target.value)}
                      disabled={submitting}
                      required
                    />
                  </div>
                </div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={contact.is_primary}
                    onChange={(e) => updateContact(idx, "is_primary", e.target.checked)}
                    disabled={submitting}
                  />
                  Mark as primary contact
                </label>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h2>Service Locations</h2>
              <p className="cell-secondary">
                Add one or more service addresses where requests can be fulfilled.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={addLocation}
              disabled={submitting}
            >
              <IconPlusCircle />
              Add Location
            </button>
          </div>
          <div className="card-body stack-sm">
            {locations.map((loc, idx) => (
              <div key={idx} className="repeater-item">
                <div className="repeater-header">
                  <span className="repeater-title">Service Location #{idx + 1}</span>
                  {locations.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => removeLocation(idx)}
                      disabled={submitting}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="form-grid">
                  <div className="form-field">
                    <label htmlFor={`loc-label-${idx}`}>Location Label</label>
                    <input
                      id={`loc-label-${idx}`}
                      className="input"
                      placeholder="e.g. Head Office"
                      value={loc.label}
                      onChange={(e) => updateLocation(idx, "label", e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor={`loc-address-${idx}`}>Address</label>
                    <input
                      id={`loc-address-${idx}`}
                      className="input"
                      placeholder="Street address, city"
                      value={loc.address}
                      onChange={(e) => updateLocation(idx, "address", e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor={`loc-contact-${idx}`}>Site Contact Name</label>
                    <input
                      id={`loc-contact-${idx}`}
                      className="input"
                      placeholder="Optional"
                      value={loc.contact_name}
                      onChange={(e) => updateLocation(idx, "contact_name", e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor={`loc-phone-${idx}`}>Site Contact Phone</label>
                    <input
                      id={`loc-phone-${idx}`}
                      className="input"
                      placeholder="Optional"
                      value={loc.contact_phone}
                      onChange={(e) => updateLocation(idx, "contact_phone", e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="page-actions" style={{ justifyContent: "flex-end" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate("/customers")}
            disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Saving customer..." : "Register Customer"}
          </button>
        </div>
      </form>
    </div>
  );
}
