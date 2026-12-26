import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import pg from "pg";
import supertest from "supertest";

const { Pool } = pg;
const testDatabaseName = "customer_service_management_test";
const fixtureId = randomUUID();
const createdAt = new Date("2026-12-26T08:00:00.000Z");
const slaHoursByPriority = { URGENT: 4, NORMAL: 24, LOW: 72 };
let pool;
let controllerPools = [];
let updateRequestController;
let api;
let customerIds = {};
let locationIds = {};
let staffIds = {};
let tokens = {};
let fixtureEmails = [];
let requestIds = [];

dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)),
  override: true,
  quiet: true,
});

process.env.JWT_SECRET ??= "request-editing-integration-test-secret";

const createRequestFixture = async ({
  status = "NEW",
  assignedStaffId = null,
  customerId = customerIds.ACTIVE_A,
  locationId = locationIds.ACTIVE_A_1,
  requestCreatedAt = createdAt,
  priority = "NORMAL",
} = {}) => {
  const uniqueId = `${fixtureId}-${randomUUID()}`;
  const slaHours = slaHoursByPriority[priority];
  const dueAt = new Date(requestCreatedAt.getTime() + slaHours * 60 * 60 * 1000);
  const resolutionNotes = ["RESOLVED", "CLOSED"].includes(status)
    ? "Existing resolution note."
    : null;
  const resolvedAt = resolutionNotes ? requestCreatedAt : null;
  const result = await pool.query(
    `INSERT INTO "Request"
       (request_ref, client_request_id, customer_id, location_id,
        created_by_staff_id, assigned_staff_id, category, title, description,
        priority, status, sla_hours, created_at, due_at,
        resolved_at, resolution_notes)
     VALUES ($1, $2, $3, $4, $5, $6, 'GENERAL', 'Original title',
             'Original description', $7, $8, $9, $10, $11, $12, $13)
     RETURNING request_id`,
    [
      `EDIT-${uniqueId}`,
      `request-edit-${uniqueId}`,
      customerId,
      locationId,
      staffIds.INTAKE,
      assignedStaffId,
      priority,
      status,
      slaHours,
      requestCreatedAt,
      dueAt,
      resolvedAt,
      resolutionNotes,
    ],
  );
  const requestId = result.rows[0].request_id;
  requestIds.push(requestId);
  return requestId;
};

const patchRequest = (requestId, role, body) =>
  api
    .patch(`/api/requests/${requestId}`)
    .set("Authorization", `Bearer ${tokens[role]}`)
    .send(body);

const assignRequest = (requestId) =>
  api
    .patch(`/api/requests/${requestId}/assign`)
    .set("Authorization", `Bearer ${tokens.COORDINATOR}`)
    .send({ technician_id: staffIds.TECHNICIAN });

const getRequest = async (requestId) => {
  const result = await pool.query(
    `SELECT request_id, customer_id, location_id, category, title,
            description, priority, status, assigned_staff_id, sla_hours,
            created_at, due_at, resolved_at, resolution_notes
     FROM "Request" WHERE request_id = $1`,
    [requestId],
  );
  return result.rows[0];
};

const getEvents = async (requestId) => {
  const result = await pool.query(
    `SELECT event_type, event_notes, actor_staff_id, created_at
     FROM "RequestEvent" WHERE request_id = $1
     ORDER BY created_at ASC, event_id ASC`,
    [requestId],
  );
  return result.rows;
};

describe("INTAKE request editing API", () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is missing from backend/.env.test");
    }

    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const connectionCheck = await pool.query(
      "SELECT current_database() AS database_name",
    );
    if (connectionCheck.rows[0].database_name !== testDatabaseName) {
      throw new Error("Refusing to modify a database other than the test database");
    }

    jest.unstable_mockModule("../src/controllers/authController.js", () => ({
      login: (_req, res) => res.status(501).end(),
    }));
    const appModule = await import("../src/app.js");
    const [requestController, customerController] = await Promise.all([
      import("../src/controllers/requestController.js"),
      import("../src/controllers/customerController.js"),
    ]);
    controllerPools = [requestController.pool, customerController.pool];
    updateRequestController = requestController.updateRequest;
    api = supertest(appModule.default);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const role of ["INTAKE", "COORDINATOR", "TECHNICIAN"]) {
        const email = `${role.toLowerCase()}-${fixtureId}@example.test`;
        fixtureEmails.push(email);
        const userResult = await client.query(
          `INSERT INTO "User" (email, password_hash, created_at, updated_at)
           VALUES ($1, 'not-used-by-test', $2, $2) RETURNING user_id`,
          [email, createdAt],
        );
        const staffResult = await client.query(
          `INSERT INTO "Staff" (user_id, staff_ref, role, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $4) RETURNING staff_id`,
          [userResult.rows[0].user_id, `EDIT-${role}-${fixtureId}`, role, createdAt],
        );
        staffIds[role] = staffResult.rows[0].staff_id;
        tokens[role] = jwt.sign(
          { staffId: staffIds[role], role },
          process.env.JWT_SECRET,
          { expiresIn: "10m" },
        );
      }

      for (const [key, status] of [
        ["ACTIVE_A", "ACTIVE"],
        ["ACTIVE_B", "ACTIVE"],
        ["INACTIVE", "INACTIVE"],
      ]) {
        const customerResult = await client.query(
          `INSERT INTO "Customer" (reference, name, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $4) RETURNING customer_id`,
          [`EDIT-${key}-${fixtureId}`, `Edit fixture ${key}`, status, createdAt],
        );
        customerIds[key] = customerResult.rows[0].customer_id;
      }

      const locations = [
        ["ACTIVE_A_1", "ACTIVE_A", true],
        ["ACTIVE_A_2", "ACTIVE_A", true],
        ["INACTIVE_A", "ACTIVE_A", false],
        ["ACTIVE_B_1", "ACTIVE_B", true],
        ["INACTIVE_CUSTOMER_1", "INACTIVE", true],
      ];
      for (const [locationKey, customerKey, isActive] of locations) {
        const locationResult = await client.query(
          `INSERT INTO "ServiceLocation"
             (customer_id, label, address, is_active, created_at)
           VALUES ($1, $2, 'Test only', $3, $4) RETURNING location_id`,
          [customerIds[customerKey], `Edit fixture ${locationKey}`, isActive, createdAt],
        );
        locationIds[locationKey] = locationResult.rows[0].location_id;
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    try {
      if (pool && Object.keys(customerIds).length > 0) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(
            `DELETE FROM "RequestEvent" WHERE request_id = ANY($1::integer[])`,
            [requestIds],
          );
          await client.query(
            `DELETE FROM "Request" WHERE request_id = ANY($1::integer[])`,
            [requestIds],
          );
          await client.query(
            `DELETE FROM "ServiceLocation" WHERE location_id = ANY($1::integer[])`,
            [Object.values(locationIds)],
          );
          await client.query(
            `DELETE FROM "Customer" WHERE customer_id = ANY($1::integer[])`,
            [Object.values(customerIds)],
          );
          await client.query(
            `DELETE FROM "Staff" WHERE staff_id = ANY($1::integer[])`,
            [Object.values(staffIds)],
          );
          await client.query(
            `DELETE FROM "User" WHERE email = ANY($1::text[])`,
            [fixtureEmails],
          );
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      }
    } finally {
      await Promise.all([
        ...controllerPools.map((controllerPool) => controllerPool.end()),
        pool?.end(),
      ].filter(Boolean));
    }
  });

  test.each([
    ["customer and matching location", (id) => ({ customer_id: customerIds.ACTIVE_B, location_id: locationIds.ACTIVE_B_1 }), { customer_id: "ACTIVE_B", location_id: "ACTIVE_B_1" }],
    ["location", () => ({ location_id: locationIds.ACTIVE_A_2 }), { location_id: "ACTIVE_A_2" }],
    ["category", () => ({ category: "Electrical" }), { category: "Electrical" }],
    ["title", () => ({ title: "Corrected title" }), { title: "Corrected title" }],
    ["description", () => ({ description: "Corrected description" }), { description: "Corrected description" }],
    ["priority", () => ({ priority: "URGENT" }), { priority: "URGENT", sla_hours: 4 }],
  ])("INTAKE can edit %s on an unassigned NEW request", async (_label, buildBody, expected) => {
    const requestId = await createRequestFixture();
    const body = buildBody(requestId);
    const response = await patchRequest(requestId, "INTAKE", body);
    expect(response.status).toBe(200);
    const saved = await getRequest(requestId);
    for (const [field, value] of Object.entries(expected)) {
      const expectedValue =
        field === "customer_id"
          ? customerIds[value]
          : field === "location_id"
            ? locationIds[value]
            : value;
      expect(saved[field]).toBe(expectedValue);
    }
    expect(saved.status).toBe("NEW");
    expect(saved.assigned_staff_id).toBeNull();
    expect((await getEvents(requestId)).map(({ event_type }) => event_type)).toEqual([
      "REQUEST_UPDATED",
    ]);
  });

  test.each(["NEW", "TRIAGED"])(
    "INTAKE can edit an unassigned %s request",
    async (status) => {
      const requestId = await createRequestFixture({ status });
      const response = await patchRequest(requestId, "INTAKE", {
        title: `Edited ${status.toLowerCase()} request`,
      });
      expect(response.status).toBe(200);
      expect(await getRequest(requestId)).toMatchObject({
        status,
        title: `Edited ${status.toLowerCase()} request`,
        assigned_staff_id: null,
      });
    },
  );

  test.each(["COORDINATOR", "TECHNICIAN"])(
    "%s is denied by the route without changing the request or history",
    async (role) => {
      const requestId = await createRequestFixture();
      const before = await getRequest(requestId);
      const response = await patchRequest(requestId, role, { title: "Denied" });
      expect(response.status).toBe(403);
      expect(await getRequest(requestId)).toEqual(before);
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test.each(["COORDINATOR", "TECHNICIAN"])(
    "the controller independently denies %s",
    async (role) => {
      const response = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
      };
      await updateRequestController(
        { user: { role }, params: { id: "not-used" }, body: { title: "Denied" } },
        response,
      );
      expect(response.status).toHaveBeenCalledWith(403);
      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: false }),
      );
    },
  );

  test.each(["ASSIGNED", "RESOLVED", "CLOSED"])(
    "an assigned or completed %s request cannot be edited",
    async (status) => {
      const requestId = await createRequestFixture({
        status,
        assignedStaffId: staffIds.TECHNICIAN,
      });
      const before = await getRequest(requestId);
      const response = await patchRequest(requestId, "INTAKE", {
        title: "Must remain unchanged",
      });
      expect(response.status).toBe(409);
      expect(await getRequest(requestId)).toEqual(before);
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test.each([
    ["empty body", {}],
    ["unknown status field", { status: "ASSIGNED" }],
    ["system-managed request reference", { request_ref: "CHANGED" }],
    ["string customer id", { customer_id: "12" }],
    ["non-integer location id", { location_id: 1.5 }],
    ["blank category", { category: "  " }],
    ["non-string title", { title: 12 }],
    ["blank description", { description: "" }],
    ["invalid priority", { priority: "CRITICAL" }],
  ])("rejects %s without changing request or history", async (_label, body) => {
    const requestId = await createRequestFixture();
    const before = await getRequest(requestId);
    const response = await patchRequest(requestId, "INTAKE", body);
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each(["not-a-number", "0", "-1", "1.5"])(
    "rejects malformed request ID %s before changing request data or history",
    async (malformedId) => {
      const requestId = await createRequestFixture();
      const before = await getRequest(requestId);
      const response = await patchRequest(malformedId, "INTAKE", {
        title: "Must not be applied",
      });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Request ID must be a positive integer");
      expect(await getRequest(requestId)).toEqual(before);
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test("keeps 404 behavior for a valid positive nonexistent request ID", async () => {
    const response = await patchRequest("2147483647", "INTAKE", {
      title: "Must not be applied",
    });

    expect(response.status).toBe(404);
    expect(response.body.message).toBe("Request not found");
  });

  test.each([
    ["customer without its matching location", { customer_id: "ACTIVE_B" }],
    ["location belonging to another customer", { location_id: "ACTIVE_B_1" }],
    ["inactive customer", { customer_id: "INACTIVE", location_id: "INACTIVE_CUSTOMER_1" }],
    ["inactive location", { location_id: "INACTIVE_A" }],
  ])("rejects %s without changing request or history", async (_label, identifiers) => {
    const requestId = await createRequestFixture();
    const body = Object.fromEntries(
      Object.entries(identifiers).map(([field, key]) => [field, customerIds[key] ?? locationIds[key]]),
    );
    const before = await getRequest(requestId);
    const response = await patchRequest(requestId, "INTAKE", body);
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test("priority edits recalculate the deadline from original created_at", async () => {
    const requestId = await createRequestFixture({
      requestCreatedAt: new Date("2026-12-26T08:15:00.000Z"),
      priority: "NORMAL",
    });
    const response = await patchRequest(requestId, "INTAKE", {
      priority: "LOW",
    });
    expect(response.status).toBe(200);
    const saved = await getRequest(requestId);
    expect(saved.priority).toBe("LOW");
    expect(saved.sla_hours).toBe(72);
    expect(saved.due_at.toISOString()).toBe("2026-12-29T08:15:00.000Z");
  });

  test("editing appends actor and before/after changes without replacing history", async () => {
    const requestId = await createRequestFixture();
    await pool.query(
      `INSERT INTO "RequestEvent"
         (request_id, actor_staff_id, event_type, to_status, event_notes, created_at)
       VALUES ($1, $2, 'REQUEST_CREATED', 'NEW', 'Request created', $3)`,
      [requestId, staffIds.INTAKE, createdAt],
    );
    const response = await patchRequest(requestId, "INTAKE", {
      title: "Audited title correction",
    });
    expect(response.status).toBe(200);

    const historyResponse = await api
      .get(`/api/requests/${requestId}/history`)
      .set("Authorization", `Bearer ${tokens.INTAKE}`);
    expect(historyResponse.status).toBe(200);
    const history = historyResponse.body.history;
    expect(history.map(({ event_type }) => event_type)).toEqual([
      "REQUEST_CREATED",
      "REQUEST_UPDATED",
    ]);
    expect(history[1].staff_ref).toBe(`EDIT-INTAKE-${fixtureId}`);
    expect(JSON.parse(history[1].event_notes)).toEqual({
      title: { before: "Original title", after: "Audited title correction" },
    });
  });

  test("edit and assignment serialize without editing an already assigned request", async () => {
    const requestId = await createRequestFixture({ status: "TRIAGED" });
    const [editResponse, assignmentResponse] = await Promise.all([
      patchRequest(requestId, "INTAKE", { title: "Concurrent edit" }),
      assignRequest(requestId),
    ]);

    expect(assignmentResponse.status).toBe(200);
    expect([200, 409]).toContain(editResponse.status);
    const saved = await getRequest(requestId);
    expect(saved.status).toBe("ASSIGNED");
    expect(saved.assigned_staff_id).toBe(staffIds.TECHNICIAN);
    expect(saved.title).toBe(
      editResponse.status === 200 ? "Concurrent edit" : "Original title",
    );
    const events = await getEvents(requestId);
    expect(events.some(({ event_type }) => event_type === "TECHNICIAN_ASSIGNED")).toBe(true);
    expect(events.some(({ event_type }) => event_type === "REQUEST_UPDATED")).toBe(
      editResponse.status === 200,
    );
  });
});
