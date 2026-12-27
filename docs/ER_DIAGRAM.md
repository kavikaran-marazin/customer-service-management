# Entity-Relationship Diagram

This ER diagram matches the actual Prisma 8 contract in [contract.prisma](../backend/src/prisma/contract.prisma) and PostgreSQL 18 schema.

```mermaid
erDiagram
    User ||--o| Staff : "has staff profile"
    Customer ||--o{ Contact : "has contacts"
    Customer ||--o{ ServiceLocation : "owns locations"
    Customer ||--o{ Request : "requests service"
    ServiceLocation ||--o{ Request : "fulfills at (composite FK)"
    Staff ||--o{ Request : "creates (created_by_staff_id)"
    Staff |o--o{ Request : "assigned to (assigned_staff_id)"
    Request ||--o{ RequestEvent : "records audit events"
    Staff ||--o{ RequestEvent : "performs (actor_staff_id)"

    User {
        int user_id PK
        string email UK
        string password_hash
        boolean is_active
        datetime created_at
        datetime updated_at
    }

    Staff {
        int staff_id PK
        int user_id FK, UK
        string staff_ref UK
        StaffRole role
        boolean is_active
        datetime created_at
        datetime updated_at
    }

    Customer {
        int customer_id PK
        string reference UK
        string name
        CustomerStatus status
        datetime created_at
        datetime updated_at
    }

    Contact {
        int contact_id PK
        int customer_id FK
        ContactType contact_type
        string contact_value
        string normalized_value
        boolean is_primary
        datetime created_at
    }

    ServiceLocation {
        int location_id PK
        int customer_id FK
        string label
        string address
        string contact_name "nullable"
        string contact_phone "nullable"
        boolean is_active
        datetime created_at
    }

    Request {
        int request_id PK
        string request_ref UK
        string client_request_id UK
        int customer_id FK
        int location_id FK
        int created_by_staff_id FK
        int assigned_staff_id FK "nullable"
        string category
        string title
        string description
        RequestPriority priority
        RequestStatus status
        int sla_hours
        datetime created_at
        datetime due_at
        datetime resolved_at "nullable"
        string resolution_notes "nullable"
    }

    RequestEvent {
        int event_id PK
        int request_id FK
        int actor_staff_id FK
        string event_type
        string from_status "nullable"
        string to_status "nullable"
        string event_notes "nullable"
        int work_minutes "nullable"
        datetime created_at
    }
```

## Enums

| Enum | Values |
|---|---|
| `StaffRole` | `INTAKE`, `COORDINATOR`, `TECHNICIAN` |
| `RequestPriority` | `URGENT`, `NORMAL`, `LOW` |
| `RequestStatus` | `NEW`, `TRIAGED`, `ASSIGNED`, `RESOLVED`, `CLOSED` |
| `CustomerStatus` | `ACTIVE`, `INACTIVE` |
| `ContactType` | `EMAIL`, `PHONE` |

## Key Constraints & Indexes

| Table | Constraint / Index | Purpose |
|---|---|---|
| `User` | `UNIQUE(email)` | Unique staff login email |
| `Staff` | `UNIQUE(user_id)`, `UNIQUE(staff_ref)` | 1:1 user-to-staff link and unique staff ref |
| `Customer` | `UNIQUE(reference)` | Unique customer reference |
| `Contact` | `UNIQUE(contact_type, normalized_value)` (`Contact_contact_type_normalized_value_key`) | Prevents duplicate normalized emails/phones across customers |
| `ServiceLocation` | `UNIQUE(location_id, customer_id)` | Supports composite ownership FK from `Request` |
| `Request` | `UNIQUE(request_ref)`, `UNIQUE(client_request_id)` | Unique request reference and idempotent intake creation |
| `Request` | `FOREIGN KEY(location_id, customer_id) REFERENCES ServiceLocation(location_id, customer_id)` | Enforces at DB level that request location belongs to the selected customer |
| `Request` | `CHECK request_priority_sla_check` | Enforces `URGENT=4`, `NORMAL=24`, `LOW=72` |
| `Request` | `CHECK request_resolution_notes_check` | Enforces non-blank `resolution_notes` when `status` is `RESOLVED` or `CLOSED` |
| `Request` | `INDEX Request_status_due_at_idx (status, due_at)` | Fast SLA overdue and queue filtering |
| `Request` | `INDEX Request_assigned_staff_status_idx (assigned_staff_id, status)` | Fast technician active-work queries |
