# Customer and Service Request Management

Full-stack **Customer and Service Request Management** application built with React, Vite, Node.js, Express, PostgreSQL 18, and Prisma 8 Contract.

The system manages customer records, service locations, service requests, SLA deadlines, request assignments, technician progress, and request lifecycle tracking through role-based access control.

## Technology Stack

- **Frontend:** React 19, Vite 8, CSS Design System (no extra UI/routing dependencies)
- **Backend:** Node.js, Express 5, REST API, JWT authentication, bcrypt, `pg`
- **Database & Schema:** PostgreSQL 18, Prisma 8 Contract
- **Testing:** Jest 30 + Supertest (backend), Node.js built-in test runner (`node --test`, frontend utilities)

## Project Structure

```text
customer-service-management/
├── backend/
│   ├── migrations/
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── prisma/
│   │   ├── routes/
│   │   └── utils/
│   └── tests/
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── lib/
│   │   └── pages/
│   ├── tests/
│   └── vite.config.js
│
├── docs/
│   ├── ER_DIAGRAM.md
│   ├── Customer_Service_Management_Professional_ERD.pdf
│   ├── LIFECYCLE_AND_PERMISSIONS.md
│   ├── API_DOCUMENTATION.md
│   └── DATABASE_AND_TESTING.md
│
└── README.md
```

## Prerequisites

- Node.js 22+ (tested on Node 24)
- PostgreSQL 18 (or PostgreSQL 15+)
- npm

## Environment Setup

### Backend (`backend/.env` and `backend/.env.test`)

Configure the following variables. Never commit real secrets.

**`backend/.env`:**

```env
DATABASE_URL="postgresql://<user>:<password>@localhost:5432/customer_service_management"
JWT_SECRET="<strong-random-secret>"
PORT=5000
```

**`backend/.env.test`:**

For automated integration tests, configure an isolated test database.

```env
DATABASE_URL="postgresql://<user>:<password>@localhost:5432/customer_service_management_test"
JWT_SECRET="<test-secret>"
```

The test database must be separate from the development database.

### Frontend (Optional)

In local development, `frontend/vite.config.js` proxies `/api` requests to `http://localhost:5000`.

For deployed environments targeting a separate API origin, configure:

```env
VITE_API_BASE_URL="https://api.example.com"
```

## Running the Application

### 1. Database Contract, Migrations & Seed

Create the development and test databases before configuring their respective connection strings.

Run the following commands from `backend/`:

```bash
npm install
npm run contract:emit
npx prisma migration status
npx prisma db verify
npx prisma db migrate --dry-run
npm run seed
```

Review the migration plan and verify the target database before applying any migration to an existing database.

See [Database Commands & Testing Documentation](docs/DATABASE_AND_TESTING.md) for migration safety instructions.

### 2. Start Backend API

From `backend/`:

```bash
npm install
npm run dev
```

For production:

```bash
npm start
```

Health check:

`GET http://localhost:5000/api/health`

### 3. Start Frontend Application

From `frontend/`:

```bash
npm install
npm run dev
```

Development URL:

`http://localhost:5173`

### Production Build

From `frontend/`:

```bash
npm run build
npm run preview
```

## Staff Roles & Seeded Accounts

The following development accounts are seeded by `npm run seed` using `backend/src/prisma/seed.js`.

| Role | Staff Ref | Email | Default Seed Password |
|---|---|---|---|
| `INTAKE` | `STF001` | `intake@example.com` | `Intake@123` |
| `COORDINATOR` | `STF002` | `coordinator@example.com` | `Coordinator@123` |
| `TECHNICIAN` | `STF003` | `technician@example.com` | `Technician@123` |

These are development/demo credentials only. Change default passwords and use secure secrets in production.

## Main Application Workflows

1. **Staff Login:** JWT-based login with validation, protected routes, role-based navigation, and automatic expiry handling.

2. **Customer Management (`INTAKE`, `COORDINATOR`):** Search, filter and paginate customers; register customers with normalized emails and Sri Lankan phone numbers (`07XXXXXXXX` / `+947XXXXXXXX`); display HTTP `409` duplicate contact warnings; manage multiple service locations; toggle active/inactive status; and block deletion when service history exists.

3. **Request Intake (`INTAKE`):** Select an active customer to dynamically load its active service locations, generate an idempotent `client_request_id`, calculate UTC SLA deadlines (`URGENT`: 4h, `NORMAL`: 24h, `LOW`: 72h), and display confirmation with a generated `REQ-...` reference.

4. **Request Editing & Triage (`INTAKE`):** Edit permitted fields on unassigned `NEW`/`TRIAGED` requests, recalculate SLA when priority changes, record audit differences, and triage `NEW → TRIAGED`.

5. **Coordinator Queue & Assignment (`COORDINATOR`):** Filter by search, status, priority and SLA overdue state; view matching status counts; assign eligible active technicians (`TRIAGED → ASSIGNED`); reassign technicians; and close resolved requests (`RESOLVED → CLOSED`).

6. **Technician Workspace (`TECHNICIAN`):** View assigned requests only, record progress notes and work minutes, and resolve requests with mandatory resolution notes (`ASSIGNED → RESOLVED`).

7. **Chronological Request History:** View an audit timeline of creation, edits, triage, assignment, reassignment, progress logs, resolution and closure.

## Testing

### Backend (Jest + Supertest)

Requires `backend/.env.test` configured to use the isolated `customer_service_management_test` database.

Run from `backend/`:

```bash
npm test -- --runInBand
```

**Latest recorded backend test result:**

- Test Suites: 6 passed, 6 total
- Tests: 125 passed, 125 total
- Snapshots: 0

### Frontend (Lint, Build & Utility Tests)

Run from `frontend/`:

```bash
npm run lint
npm run build
node --test tests/frontendUtils.test.mjs
```

**Latest recorded frontend verification:**

- ESLint: Passed
- Production build: Passed
- Frontend utility tests: 6 passed, 6 total

**Overall automated test result: 131 tests passed (125 backend + 6 frontend).**

**Note:** A backend ESLint script is not currently configured. The frontend lint command has been executed successfully.

## Documentation & Submission Files

The `docs/` directory contains the technical documentation and assessment evidence.

| Document | Description |
|---|---|
| [Professional ER Diagram (PDF)](docs/Customer_Service_Management_Professional_ERD.pdf) | Visual database entity relationship diagram |
| [ER Diagram & Database Constraints (Markdown)](docs/ER_DIAGRAM.md) | ER diagram source, schema relationships, constraints and enums |
| [Request Lifecycle & Permission Matrix](docs/LIFECYCLE_AND_PERMISSIONS.md) | Request status transitions, validation rules and role permissions |
| [REST API Documentation](docs/API_DOCUMENTATION.md) | API endpoints, request/response examples and API errors |
| [Database Commands & Testing](docs/DATABASE_AND_TESTING.md) | Database setup, migration commands, SLA boundary tests and requirement-to-test mapping |

## Demonstration & Assessment Evidence

The project demonstration covers the main application workflow and failure scenarios.

Suggested demonstration sequence:

1. Log in as Intake Staff and create a customer service request.
2. Demonstrate request triage.
3. Log in as Coordinator and assign a technician.
4. Log in as Technician, record work progress and resolve the request.
5. Log in as Coordinator and close the resolved request.
6. Demonstrate a failure scenario, such as attempting to resolve a request without the required resolution notes.
7. Demonstrate SLA deadline behaviour, idempotent request retry, cross-customer location rejection and role-based authorization.

For the assessment recording and supporting evidence, include relevant API responses and persisted database-state evidence where required.

## Assumptions & Known Limitations

- Staff authentication is provided through seeded staff accounts and JWT-based authentication.
- Customer login is not part of the documented staff workflow.
- The system uses staff roles: Intake, Coordinator and Technician.
- The test database is isolated from the development database.
- Default seeded credentials are for development and demonstration purposes only.
- Production deployment configuration, production secrets and infrastructure must be configured separately.

### AI and Development Tool Assistance

AI-assisted tools, including ChatGPT and Antigravity, were used during the development process to support technical research, code explanations, debugging, code review, test case development, and technical documentation.

All AI-generated suggestions and outputs were reviewed, evaluated, and tested before being incorporated into the project. The final implementation and verification were carried out by the developer, who takes responsibility for the submitted work.

## Project Demonstration

[Watch the Customer and Service Request Management Demo](https://drive.google.com/file/d/1LscFMpe08WE1Vfu1AezfOZPPe6eujpR8/view?usp=sharing)