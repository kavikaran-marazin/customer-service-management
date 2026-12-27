import { useEffect, useState } from "react";
import { AlertBanner } from "../components/AlertBanner.jsx";
import { EmptyState, LoadingState } from "../components/EmptyState.jsx";
import { IconPlusCircle } from "../components/Icons.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { CustomerStatusBadge } from "../components/StatusBadge.jsx";
import { api } from "../lib/api.js";

export function CustomersPage({ navigate }) {
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .getCustomers({ search, status, page, limit: 10 })
      .then((res) => {
        if (!active) return;
        setCustomers(res.customers || []);
        setPagination(res.pagination || null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Failed to load customers.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, status, page]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleReset = () => {
    setLoading(true);
    setError("");
    setSearchInput("");
    setSearch("");
    setStatus("");
    setPage(1);
  };

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>Customers</h1>
          <p>Manage registered customers, contact details, and service locations.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/customers/new")}
          >
            <IconPlusCircle />
            <span>New Customer</span>
          </button>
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
        <form className="filters-bar" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            className="input input-search"
            placeholder="Search by reference, name, email, or phone..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search customers"
          />
          <select
            className="select"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by customer status"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <button type="submit" className="btn btn-secondary">
            Search
          </button>
          {(search || status) && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReset}
            >
              Clear
            </button>
          )}
        </form>

        {loading ? (
          <LoadingState label="Loading customers..." />
        ) : customers.length === 0 ? (
          <EmptyState
            title="No customers found"
            description={
              search || status
                ? "Try adjusting your search query or status filter."
                : "Register your first customer to start logging service requests."
            }
            action={
              !(search || status) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate("/customers/new")}
                >
                  New Customer
                </button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Customer Name</th>
                    <th>Contacts</th>
                    <th>Locations</th>
                    <th>Requests</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.customer_id}>
                      <td className="mono">{customer.reference}</td>
                      <td>
                        <button
                          type="button"
                          className="table-link"
                          onClick={() =>
                            navigate(`/customers/${customer.customer_id}`)
                          }
                        >
                          {customer.name}
                        </button>
                      </td>
                      <td>
                        {customer.contacts?.length > 0 ? (
                          <div className="stack-sm">
                            {customer.contacts.map((ct) => (
                              <div key={ct.contact_id} className="cell-secondary">
                                <span className="mono">{ct.contact_value}</span>{" "}
                                ({ct.contact_type.toLowerCase()}
                                {ct.is_primary ? ", primary" : ""})
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="cell-secondary">None</span>
                        )}
                      </td>
                      <td>{customer.location_count ?? 0}</td>
                      <td>{customer.request_count ?? 0}</td>
                      <td>
                        <CustomerStatusBadge status={customer.status} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            navigate(`/customers/${customer.customer_id}`)
                          }
                        >
                          View / Edit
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
