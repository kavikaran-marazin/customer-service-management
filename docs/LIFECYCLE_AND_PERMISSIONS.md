# Request Lifecycle & Permission Matrix

## Status Definitions

| Status | Meaning |
|---|---|
| `NEW` | Newly created by intake staff; unassigned; SLA timer started in UTC. |
| `TRIAGED` | Verified by intake staff and ready for coordinator assignment. |
| `ASSIGNED` | Assigned to an eligible active technician (whose `User` account is also active). |
| `RESOLVED` | Work completed by the assigned technician with mandatory `resolution_notes` and `resolved_at` recorded. |
| `CLOSED` | Reviewed and closed by a coordinator. Terminal state — no further transitions allowed. |

## Allowed Lifecycle Transitions

```mermaid
stateDiagram-v2
    [*] --> NEW : INTAKE creates request
    NEW --> TRIAGED : INTAKE triages
    TRIAGED --> ASSIGNED : COORDINATOR assigns active technician
    ASSIGNED --> ASSIGNED : COORDINATOR reassigns technician
    ASSIGNED --> RESOLVED : Assigned TECHNICIAN resolves (notes required)
    RESOLVED --> CLOSED : COORDINATOR closes
    CLOSED --> [*]
```

## Transition & Validation Rules

| Transition | Endpoint | Allowed Role | Key Validation Rules |
|---|---|---|---|
| `[*] → NEW` | `POST /api/requests` | `INTAKE` | Requires active customer + active owned location, non-empty category/title/description, valid priority, unique `client_request_id` (retry returns `200` with existing request). |
| Edit (`NEW`/`TRIAGED`) | `PATCH /api/requests/:id` | `INTAKE` | Only unassigned `NEW` or `TRIAGED` requests. Editable fields: `customer_id`, `location_id`, `category`, `title`, `description`, `priority`. Priority changes recalculate `sla_hours` and `due_at` from original `created_at`. Logs `REQUEST_UPDATED` JSON diff. |
| `NEW → TRIAGED` | `PATCH /api/requests/:id/status` | `INTAKE` | Must currently be `NEW`. Logs `STATUS_CHANGED`. |
| `TRIAGED → ASSIGNED` | `PATCH /api/requests/:id/assign` | `COORDINATOR` | Cannot use `/status` endpoint to set `ASSIGNED`. Target must be active `TECHNICIAN` with active `User`. Logs `TECHNICIAN_ASSIGNED`. |
| Reassign (`ASSIGNED`) | `PATCH /api/requests/:id/assign` | `COORDINATOR` | Must be `ASSIGNED`, target must differ from current assignee and be an eligible active technician. SLA fields remain unchanged. Logs `TECHNICIAN_REASSIGNED` JSON `{ from_technician_id, to_technician_id }`. |
| Log Progress (`ASSIGNED`) | `POST /api/requests/:id/progress` | Assigned `TECHNICIAN` | Non-empty `progress_notes` and positive integer `work_minutes`. Logs `WORK_PROGRESS`. |
| `ASSIGNED → RESOLVED` | `PATCH /api/requests/:id/status` | Assigned `TECHNICIAN` | Only the currently assigned technician may resolve. `resolution_notes` must be a non-empty string. Sets `resolved_at = NOW()`. Logs `STATUS_CHANGED`. |
| `RESOLVED → CLOSED` | `PATCH /api/requests/:id/status` | `COORDINATOR` | Must currently be `RESOLVED`. Logs `STATUS_CHANGED`. |

## Role Permission Matrix

| Action | `INTAKE` | `COORDINATOR` | `TECHNICIAN` |
|---|:---:|:---:|:---:|
| Login / View own profile | Yes | Yes | Yes |
| List / search / view customers | Yes | Yes | No (`403`) |
| Register / edit / activate / deactivate customers | Yes | Yes | No (`403`) |
| Add / edit / toggle customer service locations | Yes | Yes | No (`403`) |
| Delete customer (only without request history) | Yes | Yes | No (`403`) |
| Create service request | Yes | No (`403`) | No (`403`) |
| Edit unassigned `NEW`/`TRIAGED` request | Yes | No (`403`) | No (`403`) |
| Triage request (`NEW → TRIAGED`) | Yes | No (`403`) | No (`403`) |
| List active eligible technicians | No (`403`) | Yes | No (`403`) |
| Assign / reassign technician | No (`403`) | Yes | No (`403`) |
| View service queue (`GET /api/requests`) | All requests | All requests | Assigned only |
| View request details (`GET /api/requests/:id`) | All requests | All requests | Assigned only (`403` otherwise) |
| View request history (`GET /api/requests/:id/history`) | All requests | All requests | Assigned only (`403` otherwise) |
| Record work progress | No (`403`) | No (`403`) | Assigned only (`403` otherwise) |
| Resolve request (`ASSIGNED → RESOLVED`) | No (`403`) | No (`403`) | Assigned only (`403` otherwise) |
| Close request (`RESOLVED → CLOSED`) | No (`403`) | Yes | No (`403`) |
