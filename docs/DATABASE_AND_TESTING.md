# Database Commands, SLA Boundary Matrix & Requirement-to-Test Mapping

## 1. Environment Variables

| File | Variable | Purpose |
|---|---|---|
| `backend/.env` | `DATABASE_URL` | Primary PostgreSQL 18 connection string (dev DB) |
| `backend/.env` | `JWT_SECRET` | Secret key for signing/verifying JWTs |
| `backend/.env` | `PORT` | Express HTTP port (default `5000`) |
| `backend/.env.test` | `DATABASE_URL` | Isolated test database (`customer_service_management_test`) |
| `backend/.env.test` | `JWT_SECRET` | JWT secret for automated integration tests |
| `frontend/.env` (optional) | `VITE_API_BASE_URL` | Backend base URL when not using Vite's `/api` dev proxy |

---

## 2. Database & Migration Commands (Prisma 8 Contract)

Run commands from the `backend/` directory.

```bash
# Re-emit contract.json and contract.d.ts after editing src/prisma/contract.prisma
npm run contract:emit

# Read-only inspection of live schema vs contract and migration history
npx prisma migration status
npx prisma db verify
npx prisma db migrate --dry-run

# Apply pending migrations safely (review dry-run output first!)
npx prisma db migrate --to <target-hash> --no-advance-ref

# Seed default staff accounts (idempotent — ON CONFLICT DO NOTHING)
npm run seed
```

### Safety Notes

- Always verify the target database name before running any migration command.
- Every backend integration test checks `current_database() === 'customer_service_management_test'` before modifying data and cleans up its own fixtures in `afterAll`.
- Current migration status:
  - `customer_service_management_test`: up to date at contract `bba29ead32d467d015705aee005c0ca5fb892d2bb2a27ff5f9a5cff2121d4d73` (includes `Contact_contact_type_normalized_value_key`).
  - `customer_service_management` (dev DB): intentionally not modified by automated runs. Inspect its `prisma.signatures` and check for duplicate contacts before migrating it manually.

**Important:** Do not run migration commands against the development database without first reviewing the target and migration plan.

---

## 3. SLA Rules & Boundary Test Cases

All SLA calculations run in **UTC** using `app.locals.clock()`.

| Priority | SLA Hours | Verified Creation Deadline (from `2026-12-27T08:00:00.000Z`) |
|---|---:|---|
| `URGENT` | `4` | `2026-12-27T12:00:00.000Z` |
| `NORMAL` | `24` | `2026-12-28T08:00:00.000Z` |
| `LOW` | `72` | `2026-12-30T08:00:00.000Z` |

### Overdue Boundary Definition

A request is overdue if and only if:

```sql
r.due_at < asOf AND r.status NOT IN ('RESOLVED', 'CLOSED')
```

| Case | Test Clock vs `due_at` | Status | Overdue? |
|---|---|---|---|
| Immediately before deadline | `09:59:59.999Z` vs `10:00:00.000Z` | `NEW` | No |
| Exactly at deadline | `10:00:00.000Z` vs `10:00:00.000Z` | `NEW` | No |
| Immediately after deadline | `10:00:00.001Z` vs `10:00:00.000Z` | `NEW` | Yes |
| Past deadline (open active) | `10:00:00.001Z` vs `09:00:00.000Z` | `TRIAGED` / `ASSIGNED` | Yes |
| Past deadline (completed) | `10:00:00.001Z` vs `09:00:00.000Z` | `RESOLVED` / `CLOSED` | No |

---

## 4. Requirement-to-Test Mapping

| Requirement | Backend / Frontend File | Automated Test File | Result |
|---|---|---|---|
| Staff JWT auth & role guards | `authMiddleware.js`, `roleMiddleware.js`, `authRoutes.js`, `LoginPage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| Contact normalization (email + SL phone) | `contactUtils.js` | `backend/tests/contactUtils.test.js` | PASS |
| Duplicate contacts & unique constraint | `customerController.js`, `contract.prisma`, `CustomerFormPage.jsx`, `CustomerDetailPage.jsx` | `backend/tests/customerDuplicateIntegrity.test.js` | PASS |
| Customer directory search/filter/pagination | `customerController.js`, `CustomersPage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| Service location CRUD & ownership | `customerController.js`, `CustomerDetailPage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| Block delete of customer with history | `customerController.js`, `CustomerDetailPage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| Idempotent request creation & `REQ-` reference | `requestController.js`, `RequestCreatePage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| Cross-customer & inactive location rejection | `requestController.js`, `RequestCreatePage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| UTC SLA deadlines (4h/24h/72h) & boundaries | `requestController.js`, `RequestsPage.jsx` | `backend/tests/sla.test.js`, `backend/tests/coreWorkflows.test.js` | PASS |
| Intake editing before assignment & audit diff | `requestController.js`, `RequestDetailPage.jsx` | `backend/tests/requestEditing.test.js` | PASS |
| Lifecycle, role restrictions & resolution notes | `requestController.js`, `RequestDetailPage.jsx` | `backend/tests/requestLifecycle.test.js` | PASS |
| Technician assignment & reassignment history | `requestController.js`, `RequestDetailPage.jsx` | `backend/tests/requestLifecycle.test.js`, `backend/tests/coreWorkflows.test.js` | PASS |
| Queue search/status/priority/overdue filters | `requestController.js`, `RequestsPage.jsx` | `backend/tests/sla.test.js`, `backend/tests/coreWorkflows.test.js` | PASS |
| Request details & technician history guard | `requestController.js`, `RequestDetailPage.jsx` | `backend/tests/coreWorkflows.test.js` | PASS |
| Frontend format, route & API error helpers | `format.js`, `router.js`, `api.js` | `frontend/tests/frontendUtils.test.mjs` | PASS |

---

## 5. Test Evidence

The backend automated test suite was executed using:

```bash
cd backend
npm test
```

**Latest verified result:**

- Test Suites: 6 passed, 6 total
- Tests: 113 passed, 113 total
- Snapshots: 0
- Result: PASS

### Acceptance Test Evidence

| Test ID | Preconditions | Action / Input | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| AT-01 | Customer has multiple service locations | Create requests for different locations | Each request uses the selected customer's location | Browser workflow verified that the selected customer's Head Office and Branch Office locations were available in the intake form. | PASS |
| AT-02 | Two different customers exist | Submit a request using another customer's location | Request rejected; no incorrect association | Automated integration test coverage reported for cross-customer location rejection. | PASS |
| AT-03 | Request is assigned to a technician | Attempt resolution without notes | Resolution rejected | Automated lifecycle test coverage reported for mandatory resolution notes. | PASS |
| AT-04 | Request has a due time | Check immediately before, at and after deadline | Overdue changes only after deadline | SLA boundary automated tests passed for before, at and after deadline conditions. | PASS |
| AT-05 | Request already exists | Retry using the same client request ID | Existing request returned; no duplicate created | Automated integration test coverage reported for idempotent request creation. | PASS |
| AT-06 | User has an unauthorized role | Attempt a restricted lifecycle operation | Operation rejected | Automated integration test coverage reported for role-based lifecycle restrictions. | PASS |

**Evidence note:**

- Browser verification records actual manually observed workflows.
- Automated test results record behaviour verified by the automated test suite.
- Automated test coverage should not be described as a manually observed browser result.
- Detailed API responses and persisted database-state evidence should be retained for the demonstration.