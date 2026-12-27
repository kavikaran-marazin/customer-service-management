# REST API Documentation

**Base URL (local dev):** `http://localhost:5000`

All protected endpoints require the following header:

```text
Authorization: Bearer <jwt_token>
```

---

## 1. Health & Authentication

### `GET /api/health`

Public health check.

**Response (`200`):**

```json
{
  "success": true,
  "message": "Customer Service Management API is running"
}
```

### `POST /api/auth/login`

Public endpoint. Validates staff email/password and ensures both `User.is_active` and `Staff.is_active` are `true`.

**Request:**

```json
{
  "email": "intake@example.com",
  "password": "Intake@123"
}
```

**Response (`200`):**

```json
{
  "success": true,
  "message": "Login successful",
  "token": "<jwt>",
  "staff": {
    "staffId": 1,
    "staffRef": "STF001",
    "role": "INTAKE"
  }
}
```

**Errors:**
- `400` – Missing credentials.
- `401` – Invalid email/password or inactive user.
- `403` – Inactive staff profile.

### `GET /api/auth/profile`

Authenticated endpoint. Accessible by `INTAKE`, `COORDINATOR`, and `TECHNICIAN`.

Returns the decoded JWT user payload (`200`), or `401` if the token is missing, invalid, or expired.

---

## 2. Customers & Service Locations

**Allowed roles:** `INTAKE`, `COORDINATOR`

### `GET /api/customers`

Returns a paginated customer list.

**Query parameters (all optional):**
- `search`: Matches `reference`, `name`, or contact `contact_value` / `normalized_value`.
- `status`: `ACTIVE` or `INACTIVE`.
- `page`: Positive integer.
- `limit`: 1–100.

**Response (`200`):**

```json
{
  "success": true,
  "total": 1,
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 1,
    "totalPages": 1
  },
  "customers": [
    {
      "customer_id": 1,
      "reference": "CUST-1001",
      "name": "Ceylon Logistics",
      "status": "ACTIVE",
      "created_at": "2026-12-27T08:00:00.000Z",
      "contacts": [
        {
          "contact_id": 1,
          "contact_type": "EMAIL",
          "contact_value": "info@ceylon.lk",
          "normalized_value": "info@ceylon.lk",
          "is_primary": true
        }
      ],
      "location_count": 2,
      "request_count": 1
    }
  ]
}
```

### `POST /api/customers`

Creates a customer and normalized contacts inside a single transaction.

**Request:**

```json
{
  "reference": "CUST-1001",
  "name": "Ceylon Logistics",
  "contacts": [
    {
      "contact_type": "EMAIL",
      "contact_value": "Info@Ceylon.lk",
      "is_primary": true
    },
    {
      "contact_type": "PHONE",
      "contact_value": "0771234567",
      "is_primary": false
    }
  ]
}
```

**Response (`201`):**

```json
{
  "success": true,
  "message": "Customer created successfully",
  "customer": {
    "customer_id": 1,
    "reference": "CUST-1001",
    "name": "Ceylon Logistics",
    "status": "ACTIVE"
  }
}
```

### `GET /api/customers/:id`

Returns a customer record with:
- `contacts`
- `service_locations`
- `request_count`

**Errors:**
- `400` – Malformed customer ID.
- `404` – Customer not found.

### `PUT /api/customers/:id`

Updates the customer name and replaces contacts inside a transaction. Existing contacts belonging to the same customer are excluded from duplicate checks.

### `PATCH /api/customers/:id/status`

Updates customer status.

**Request body:**

```json
{
  "status": "INACTIVE"
}
```

Allowed values: `ACTIVE`, `INACTIVE`.

### `DELETE /api/customers/:id`

Deletes the customer, contacts, and service locations only if the customer has no rows in `"Request"`.

Returns `409` if request history exists.

### `POST /api/customers/:id/locations`

Adds a service location to an `ACTIVE` customer.

**Request body:**

```json
{
  "label": "Head Office",
  "address": "100 Galle Road, Colombo",
  "contact_name": "Nimal",
  "contact_phone": "0771234567"
}
```

### `PUT /api/customers/:id/locations/:locationId`

Updates:
- `label`
- `address`
- `contact_name`
- `contact_phone`
- Optional boolean `is_active`

Returns `404` if the location does not belong to customer `:id`.

---

## 3. Service Requests

### `POST /api/requests`

**Allowed role:** `INTAKE`

Creates a service request using an idempotent `client_request_id`.

Computes `sla_hours` and UTC `due_at` using `req.app.locals.clock()`.

**Request:**

```json
{
  "customer_id": 1,
  "location_id": 1,
  "category": "HVAC",
  "title": "AC unit failure",
  "description": "Server room unit stopped cooling.",
  "priority": "URGENT",
  "client_request_id": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Responses:**
- `201` – Request created successfully and persisted.
- `200` – Request already exists; the existing request is returned for a repeated `client_request_id`.
- `400` – Missing or invalid fields, invalid priority, inactive customer/location, or cross-customer location ownership.

### `GET /api/requests`

**Allowed roles:** `INTAKE`, `COORDINATOR`, `TECHNICIAN`

Returns a paginated service request queue.

**Query parameters (all optional):**
- `search`: Matches `request_ref`, customer name, location label, `title`, or `category`.
- `priority`: `URGENT`, `NORMAL`, `LOW`.
- `status`: `NEW`, `TRIAGED`, `ASSIGNED`, `RESOLVED`, `CLOSED`.
- `overdue`: `true` or `false`.
- `page`: Positive integer (default `1`).
- `limit`: 1–100 (default `10`).

Overdue filtering is evaluated strictly against the server clock:

```text
due_at < asOf AND status NOT IN ('RESOLVED', 'CLOSED')
```

Technicians are always scoped to:

```text
assigned_staff_id = req.user.staffId
```

Technicians see active requests by default unless `status` is explicitly passed.

The response includes:
- `pagination`
- `statusCounts` reflecting active filters
- `requests[]`, including `category`, `sla_hours`, `created_at`, `due_at`, `resolved_at`, and `is_overdue`.

### `GET /api/requests/technicians`

**Allowed role:** `COORDINATOR`

Returns active technicians whose linked `User` accounts are also active.

Returned fields include `staff_id`, `staff_ref`, and `email`.

### `GET /api/requests/:id`

**Allowed roles:** `INTAKE`, `COORDINATOR`, `TECHNICIAN`

Returns full request details, location address/site contacts, SLA information, `is_overdue`, and resolution notes.

Returns `403` if a technician is not assigned to the request.

### `PATCH /api/requests/:id`

**Allowed role:** `INTAKE`

Edits permitted fields on an unassigned `NEW` or `TRIAGED` request.

Editable fields:
- `customer_id`
- `location_id`
- `category`
- `title`
- `description`
- `priority`

Rejects unknown/system fields (`400`) and assigned/completed requests (`409`).

If priority changes, recalculates `sla_hours` and `due_at` from the original `created_at`.

### `PATCH /api/requests/:id/status`

**Allowed roles:** `INTAKE`, `COORDINATOR`, `TECHNICIAN`

Allowed request bodies:

**INTAKE – Triage a request (`NEW` → `TRIAGED`):**

```json
{
  "status": "TRIAGED"
}
```

**Assigned TECHNICIAN – Resolve a request (`ASSIGNED` → `RESOLVED`):**

```json
{
  "status": "RESOLVED",
  "resolution_notes": "Replaced the faulty component and tested the system."
}
```

**COORDINATOR – Close a request (`RESOLVED` → `CLOSED`):**

```json
{
  "status": "CLOSED"
}
```

### `PATCH /api/requests/:id/assign`

**Allowed role:** `COORDINATOR`

Assigns a technician to a `TRIAGED` request or reassigns a technician while the request is `ASSIGNED`.

The new technician must be different from the current assignee and must be active and eligible.

**Request body:**

```json
{
  "technician_id": 3
}
```

### `POST /api/requests/:id/progress`

**Allowed role:** `TECHNICIAN`

Records work progress. Only the currently assigned technician can record progress while the request is `ASSIGNED`.

**Request body:**

```json
{
  "progress_notes": "Replaced fuse",
  "work_minutes": 30
}
```

### `GET /api/requests/:id/history`

**Allowed roles:** `INTAKE`, `COORDINATOR`, `TECHNICIAN`

Returns chronological `RequestEvent` rows:

```text
ORDER BY created_at ASC, event_id ASC
```

Returns `403` for technicians not assigned to the request.

---

## 4. API Error Examples

The following examples illustrate expected error response formats. Exact messages and response structures should be checked against the backend implementation.

### Duplicate Contact Across Customers (`409`)

```json
{
  "success": false,
  "message": "Possible duplicate contacts found",
  "duplicates": [
    {
      "contact_type": "PHONE",
      "contact_value": "+94 77 123 4567",
      "matches": [
        {
          "customer_id": 1,
          "name": "Normalized Customer",
          "reference": "CUST-1001"
        }
      ]
    }
  ]
}
```

### Duplicate Contacts Within Submitted Payload (`409`)

```json
{
  "success": false,
  "message": "Duplicate contacts were submitted",
  "duplicates": [
    {
      "contact_type": "EMAIL",
      "contact_value": "self@example.com",
      "first_index": 0,
      "duplicate_index": 1
    }
  ]
}
```

### Invalid Phone Number (`400`)

```json
{
  "success": false,
  "message": "Invalid Sri Lankan phone number. Use 07XXXXXXXX or +947XXXXXXXX"
}
```

### Editing an Assigned Request (`409`)

```json
{
  "success": false,
  "message": "Only unassigned NEW or TRIAGED requests can be edited"
}
```

### Deleting a Customer With Request History (`409`)

```json
{
  "success": false,
  "message": "Cannot delete a customer with service request history. Deactivate the customer instead."
}
```

### Unauthorized Role (`403`)

```json
{
  "success": false,
  "message": "You do not have permission to perform this action"
}
```

### Missing Resolution Notes (`400`)

```json
{
  "success": false,
  "message": "Resolution notes are required"
}
```

### Invalid Login Credentials (`401`)

Illustrative response; verify the exact message against the authentication controller.

```json
{
  "success": false,
  "message": "Invalid email or password"
}
```

### Missing or Invalid Authentication Token (`401`)

Illustrative response; verify the exact message against the authentication middleware.

```json
{
  "success": false,
  "message": "Authentication required"
}
```

### Request Not Found (`404`)

Illustrative response; verify the exact message against the request controller.

```json
{
  "success": false,
  "message": "Request not found"
}
```

### Invalid Status Transition (`409`)

Illustrative response; verify the exact message against the request lifecycle implementation.

```json
{
  "success": false,
  "message": "Invalid status transition"
}
```

### Invalid Pagination Parameters (`400`)

Illustrative response; verify the exact message against the pagination validation implementation.

```json
{
  "success": false,
  "message": "Page and limit must be positive integers"
}
```
