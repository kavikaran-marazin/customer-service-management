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
const fixedDate = new Date("2026-12-26T08:00:00.000Z");
let pool;
let controllerPools = [];
let api;
let customerId;
let locationId;
let staffIds = {};
let fixtureEmails = [];
let requestIds = [];
let tokens = {};

dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)),
  override: true,
  quiet: true,
});

process.env.JWT_SECRET ??= "lifecycle-integration-test-secret";

const createRequestFixture = async ({
  status = "NEW",
  assignedStaffId = null,
  resolutionNotes = null,
} = {}) => {
  const uniqueId = `${fixtureId}-${randomUUID()}`;
  const resolvedAt = ["RESOLVED", "CLOSED"].includes(status) ? fixedDate : null;
  const result = await pool.query(
    `INSERT INTO "Request"
       (request_ref, client_request_id, customer_id, location_id,
        created_by_staff_id, assigned_staff_id, category, title, description,
        priority, status, sla_hours, created_at, due_at,
        resolved_at, resolution_notes)
     VALUES ($1, $2, $3, $4, $5, $6, 'GENERAL', $7, 'Lifecycle test fixture',
             'NORMAL', $8, 24, $9, $9, $10, $11)
     RETURNING request_id`,
    [
      `LIFE-${uniqueId}`,
      `lifecycle-${uniqueId}`,
      customerId,
      locationId,
      staffIds.INTAKE,
      assignedStaffId,
      `Lifecycle fixture ${uniqueId}`,
      status,
      fixedDate,
      resolvedAt,
      resolutionNotes,
    ],
  );
  const requestId = result.rows[0].request_id;
  requestIds.push(requestId);
  return requestId;
};

const patchStatus = (requestId, role, status, body = {}) =>
  api
    .patch(`/api/requests/${requestId}/status`)
    .set("Authorization", `Bearer ${tokens[role]}`)
    .send({ status, ...body });

const assignTechnician = (requestId, role, technicianId) => {
  const request = api
    .patch(`/api/requests/${requestId}/assign`)
    .set("Authorization", `Bearer ${tokens[role]}`);
  return technicianId === undefined
    ? request.send({})
    : request.send({ technician_id: technicianId });
};

const getRequest = async (requestId) => {
  const result = await pool.query(
    `SELECT status, assigned_staff_id, priority, sla_hours, created_at,
            due_at, resolution_notes, resolved_at
     FROM "Request" WHERE request_id = $1`,
    [requestId],
  );
  return result.rows[0];
};

const getEvents = async (requestId) => {
  const result = await pool.query(
    `SELECT event_type, from_status, to_status, actor_staff_id, event_notes,
            work_minutes, created_at
     FROM "RequestEvent" WHERE request_id = $1
     ORDER BY created_at ASC, event_id ASC`,
    [requestId],
  );
  return result.rows;
};

const getRequestHistory = (requestId, role) =>
  api
    .get(`/api/requests/${requestId}/history`)
    .set("Authorization", `Bearer ${tokens[role]}`);

describe("request lifecycle and role permissions", () => {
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
    api = supertest(appModule.default);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const role of [
        "INTAKE",
        "COORDINATOR",
        "TECHNICIAN",
        "OTHER_TECH",
        "INACTIVE_TECH",
        "INACTIVE_USER_TECH",
      ]) {
        const email = `${role.toLowerCase()}-${fixtureId}@example.test`;
        fixtureEmails.push(email);
        const userResult = await client.query(
          `INSERT INTO "User" (email, password_hash, is_active, created_at, updated_at)
           VALUES ($1, 'not-used-by-test', $2, $3, $3) RETURNING user_id`,
          [email, role !== "INACTIVE_USER_TECH", fixedDate],
        );
        const staffRole = role.includes("TECH") ? "TECHNICIAN" : role;
        const isActive = role !== "INACTIVE_TECH";
        const staffResult = await client.query(
          `INSERT INTO "Staff" (user_id, staff_ref, role, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $5) RETURNING staff_id`,
          [userResult.rows[0].user_id, `LIFE-${role}-${fixtureId}`, staffRole, isActive, fixedDate],
        );
        staffIds[role] = staffResult.rows[0].staff_id;
        tokens[role] = jwt.sign(
          { staffId: staffIds[role], role: staffRole },
          process.env.JWT_SECRET,
          { expiresIn: "10m" },
        );
      }

      const customerResult = await client.query(
        `INSERT INTO "Customer" (reference, name, created_at, updated_at)
         VALUES ($1, $2, $3, $3) RETURNING customer_id`,
        [`LIFE-${fixtureId}`, `Lifecycle fixture ${fixtureId}`, fixedDate],
      );
      customerId = customerResult.rows[0].customer_id;

      const locationResult = await client.query(
        `INSERT INTO "ServiceLocation" (customer_id, label, address, created_at)
         VALUES ($1, 'Lifecycle test location', 'Test only', $2)
         RETURNING location_id`,
        [customerId, fixedDate],
      );
      locationId = locationResult.rows[0].location_id;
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
      if (pool && customerId) {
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
          await client.query(`DELETE FROM "ServiceLocation" WHERE location_id = $1`, [locationId]);
          await client.query(`DELETE FROM "Customer" WHERE customer_id = $1`, [customerId]);
          await client.query(
            `DELETE FROM "Staff" WHERE staff_id = ANY($1::integer[])`,
            [Object.values(staffIds)],
          );
          await client.query(`DELETE FROM "User" WHERE email = ANY($1::text[])`, [fixtureEmails]);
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

  test("the full lifecycle follows the approved transitions and preserves event order", async () => {
    const requestId = await createRequestFixture();

    const triage = await patchStatus(requestId, "INTAKE", "TRIAGED");
    expect(triage.status).toBe(200);

    const assignment = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.TECHNICIAN,
    );
    expect(assignment.status).toBe(200);

    const resolution = await patchStatus(requestId, "TECHNICIAN", "RESOLVED", {
      resolution_notes: "Replaced the failed component.",
    });
    expect(resolution.status).toBe(200);

    const close = await patchStatus(requestId, "COORDINATOR", "CLOSED");
    expect(close.status).toBe(200);

    const saved = await getRequest(requestId);
    expect(saved).toMatchObject({
      status: "CLOSED",
      assigned_staff_id: staffIds.TECHNICIAN,
      resolution_notes: "Replaced the failed component.",
    });
    expect(saved.resolved_at).toBeTruthy();

    const historyResponse = await getRequestHistory(requestId, "COORDINATOR");
    expect(historyResponse.status).toBe(200);
    const history = historyResponse.body.history;
    expect(history.map(({ from_status, to_status }) => [from_status, to_status])).toEqual([
      ["NEW", "TRIAGED"],
      ["TRIAGED", "ASSIGNED"],
      ["ASSIGNED", "RESOLVED"],
      ["RESOLVED", "CLOSED"],
    ]);
    expect(history.map(({ role }) => role)).toEqual([
      "INTAKE",
      "COORDINATOR",
      "TECHNICIAN",
      "COORDINATOR",
    ]);
  });

  test.each(["COORDINATOR", "TECHNICIAN"])(
    "%s cannot perform INTAKE triage",
    async (role) => {
      const requestId = await createRequestFixture();
      const response = await patchStatus(requestId, role, "TRIAGED");
      expect(response.status).toBe(403);
      expect(await getRequest(requestId)).toMatchObject({
        status: "NEW",
        assigned_staff_id: null,
        resolved_at: null,
        resolution_notes: null,
      });
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test.each(["INTAKE", "COORDINATOR", "TECHNICIAN"])(
    "%s cannot set ASSIGNED through the status endpoint",
    async (role) => {
      const requestId = await createRequestFixture({ status: "TRIAGED" });
      const response = await patchStatus(requestId, role, "ASSIGNED");
      expect(response.status).toBe(400);
      expect(await getRequest(requestId)).toMatchObject({
        status: "TRIAGED",
        assigned_staff_id: null,
      });
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test("a coordinator cannot assign a request before it is triaged", async () => {
    const requestId = await createRequestFixture();
    const response = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.TECHNICIAN,
    );
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toMatchObject({
      status: "NEW",
      assigned_staff_id: null,
    });
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each(["INTAKE", "TECHNICIAN"])(
    "%s cannot use the coordinator assignment endpoint",
    async (role) => {
      const requestId = await createRequestFixture({ status: "TRIAGED" });
      const response = await assignTechnician(
        requestId,
        role,
        staffIds.TECHNICIAN,
      );
      expect(response.status).toBe(403);
      expect(await getRequest(requestId)).toMatchObject({
        status: "TRIAGED",
        assigned_staff_id: null,
      });
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test.each([
    ["missing technician", undefined],
    ["unknown technician", 2147483647],
    ["inactive technician", "INACTIVE_TECH"],
    ["technician with inactive user account", "INACTIVE_USER_TECH"],
    ["non-technician staff member", "COORDINATOR"],
  ])("assignment rejects an ineligible target: %s", async (_label, target) => {
    const requestId = await createRequestFixture({ status: "TRIAGED" });
    const targetId = typeof target === "string" ? staffIds[target] : target;
    const response = await assignTechnician(requestId, "COORDINATOR", targetId);
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toMatchObject({
      status: "TRIAGED",
      assigned_staff_id: null,
    });
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test("a coordinator can reassign an ASSIGNED request with SLA data unchanged", async () => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const before = await getRequest(requestId);

    const response = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.OTHER_TECH,
    );

    expect(response.status).toBe(200);
    const after = await getRequest(requestId);
    expect(after).toMatchObject({
      status: "ASSIGNED",
      assigned_staff_id: staffIds.OTHER_TECH,
      priority: before.priority,
      sla_hours: before.sla_hours,
      created_at: before.created_at,
      due_at: before.due_at,
      resolved_at: before.resolved_at,
    });
    const events = await getEvents(requestId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event_type: "TECHNICIAN_REASSIGNED",
      actor_staff_id: staffIds.COORDINATOR,
      from_status: null,
      to_status: null,
    });
    expect(JSON.parse(events[0].event_notes)).toEqual({
      from_technician_id: staffIds.TECHNICIAN,
      to_technician_id: staffIds.OTHER_TECH,
    });
  });

  test.each(["INTAKE", "TECHNICIAN"])(
    "%s cannot reassign an assigned request",
    async (role) => {
      const requestId = await createRequestFixture({
        status: "ASSIGNED",
        assignedStaffId: staffIds.TECHNICIAN,
      });
      const before = await getRequest(requestId);
      const response = await assignTechnician(
        requestId,
        role,
        staffIds.OTHER_TECH,
      );

      expect(response.status).toBe(403);
      expect(await getRequest(requestId)).toEqual(before);
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test("reassignment rejects the current technician without changing request or history", async () => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const before = await getRequest(requestId);
    const response = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.TECHNICIAN,
    );

    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each([
    ["missing technician", undefined],
    ["unknown technician", 2147483647],
    ["inactive technician", "INACTIVE_TECH"],
    ["technician with inactive user account", "INACTIVE_USER_TECH"],
    ["non-technician staff member", "COORDINATOR"],
  ])("reassignment rejects an ineligible target: %s", async (_label, target) => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const targetId = typeof target === "string" ? staffIds[target] : target;
    const before = await getRequest(requestId);
    const response = await assignTechnician(requestId, "COORDINATOR", targetId);

    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each([
    ["NEW", null],
    ["TRIAGED", "TECHNICIAN"],
    ["RESOLVED", "TECHNICIAN"],
    ["CLOSED", "TECHNICIAN"],
  ])("reassignment is rejected for a %s request", async (status, assignee) => {
    const requestId = await createRequestFixture({
      status,
      assignedStaffId: assignee ? staffIds[assignee] : null,
      resolutionNotes: ["RESOLVED", "CLOSED"].includes(status)
        ? "Existing resolution notes."
        : null,
    });
    const before = await getRequest(requestId);
    const response = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.OTHER_TECH,
    );

    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test("history records initial assignment, reassignment IDs, actor, and chronological order", async () => {
    const requestId = await createRequestFixture({ status: "TRIAGED" });
    const initialAssignment = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.TECHNICIAN,
    );
    expect(initialAssignment.status).toBe(200);

    const reassignment = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.OTHER_TECH,
    );
    expect(reassignment.status).toBe(200);

    const response = await getRequestHistory(requestId, "COORDINATOR");
    expect(response.status).toBe(200);
    const history = response.body.history;
    expect(history.map(({ event_type }) => event_type)).toEqual([
      "TECHNICIAN_ASSIGNED",
      "TECHNICIAN_REASSIGNED",
    ]);
    expect(history[0].to_status).toBe("ASSIGNED");
    expect(history[1].staff_ref).toBe(`LIFE-COORDINATOR-${fixtureId}`);
    expect(JSON.parse(history[1].event_notes)).toEqual({
      from_technician_id: staffIds.TECHNICIAN,
      to_technician_id: staffIds.OTHER_TECH,
    });
    expect(new Date(history[0].created_at).getTime()).toBeLessThanOrEqual(
      new Date(history[1].created_at).getTime(),
    );
  });

  test("only the new technician can resolve after reassignment", async () => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const reassign = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.OTHER_TECH,
    );
    expect(reassign.status).toBe(200);

    const formerTechnicianResponse = await patchStatus(
      requestId,
      "TECHNICIAN",
      "RESOLVED",
      { resolution_notes: "Former assignee cannot resolve." },
    );
    expect(formerTechnicianResponse.status).toBe(403);
    expect(await getRequest(requestId)).toMatchObject({
      status: "ASSIGNED",
      assigned_staff_id: staffIds.OTHER_TECH,
      resolved_at: null,
      resolution_notes: null,
    });
    expect((await getEvents(requestId)).map(({ event_type }) => event_type)).toEqual([
      "TECHNICIAN_REASSIGNED",
    ]);

    const newTechnicianResponse = await patchStatus(
      requestId,
      "OTHER_TECH",
      "RESOLVED",
      { resolution_notes: "New assignee resolved the request." },
    );
    expect(newTechnicianResponse.status).toBe(200);
    expect(await getRequest(requestId)).toMatchObject({
      status: "RESOLVED",
      assigned_staff_id: staffIds.OTHER_TECH,
      resolution_notes: "New assignee resolved the request.",
    });
    expect((await getEvents(requestId)).map(({ event_type }) => event_type)).toEqual([
      "TECHNICIAN_REASSIGNED",
      "STATUS_CHANGED",
    ]);
  });

  test("concurrent reassignment attempts serialize and retain a valid audit chain", async () => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const [firstResponse, secondResponse] = await Promise.all([
      assignTechnician(requestId, "COORDINATOR", staffIds.OTHER_TECH),
      assignTechnician(requestId, "COORDINATOR", staffIds.TECHNICIAN),
    ]);

    expect([200, 400]).toContain(firstResponse.status);
    expect([200, 400]).toContain(secondResponse.status);
    expect([firstResponse, secondResponse].some(({ status }) => status === 200)).toBe(
      true,
    );

    const events = await getEvents(requestId);
    const reassignmentEvents = events.filter(
      ({ event_type }) => event_type === "TECHNICIAN_REASSIGNED",
    );
    expect(reassignmentEvents).toHaveLength(
      [firstResponse, secondResponse].filter(({ status }) => status === 200).length,
    );
    let expectedPreviousTechnician = staffIds.TECHNICIAN;
    for (const event of reassignmentEvents) {
      const notes = JSON.parse(event.event_notes);
      expect(notes.from_technician_id).toBe(expectedPreviousTechnician);
      expectedPreviousTechnician = notes.to_technician_id;
      expect(event.actor_staff_id).toBe(staffIds.COORDINATOR);
    }
    expect((await getRequest(requestId)).assigned_staff_id).toBe(
      expectedPreviousTechnician,
    );
  });

  test("concurrent reassignment and resolution events remain chronologically ordered", async () => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const [reassignmentResponse, resolutionResponse] = await Promise.all([
      assignTechnician(requestId, "COORDINATOR", staffIds.OTHER_TECH),
      patchStatus(requestId, "OTHER_TECH", "RESOLVED", {
        resolution_notes: "Resolved after reassignment.",
      }),
    ]);

    expect(reassignmentResponse.status).toBe(200);
    expect([200, 403]).toContain(resolutionResponse.status);

    const historyResponse = await getRequestHistory(requestId, "COORDINATOR");
    expect(historyResponse.status).toBe(200);
    const history = historyResponse.body.history;
    const expectedEventTypes =
      resolutionResponse.status === 200
        ? ["TECHNICIAN_REASSIGNED", "STATUS_CHANGED"]
        : ["TECHNICIAN_REASSIGNED"];
    expect(history.map(({ event_type }) => event_type)).toEqual(expectedEventTypes);
    for (let index = 1; index < history.length; index += 1) {
      expect(new Date(history[index - 1].created_at).getTime()).toBeLessThanOrEqual(
        new Date(history[index].created_at).getTime(),
      );
    }
  });

  test("a NEW request cannot transition directly to RESOLVED", async () => {
    const requestId = await createRequestFixture();
    const response = await patchStatus(requestId, "TECHNICIAN", "RESOLVED", {
      resolution_notes: "Attempted to skip required states.",
    });
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toMatchObject({
      status: "NEW",
      assigned_staff_id: null,
      resolved_at: null,
      resolution_notes: null,
    });
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test("a RESOLVED request cannot transition back to TRIAGED", async () => {
    const requestId = await createRequestFixture({
      status: "RESOLVED",
      assignedStaffId: staffIds.TECHNICIAN,
      resolutionNotes: "Resolution remains recorded.",
    });
    const before = await getRequest(requestId);
    const response = await patchStatus(requestId, "INTAKE", "TRIAGED");
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each([
    ["TRIAGED", "INTAKE"],
    ["ASSIGNED", "COORDINATOR"],
    ["RESOLVED", "TECHNICIAN"],
    ["CLOSED", "COORDINATOR"],
  ])("a CLOSED request cannot transition to %s", async (status, role) => {
    const requestId = await createRequestFixture({
      status: "CLOSED",
      assignedStaffId: staffIds.TECHNICIAN,
      resolutionNotes: "Closed fixture.",
    });
    const before = await getRequest(requestId);
    const response = await patchStatus(requestId, role, status, {
      resolution_notes: "Must not be written.",
    });
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test("a CLOSED request cannot be assigned", async () => {
    const requestId = await createRequestFixture({
      status: "CLOSED",
      assignedStaffId: staffIds.TECHNICIAN,
      resolutionNotes: "Closed fixture.",
    });
    const before = await getRequest(requestId);
    const response = await assignTechnician(
      requestId,
      "COORDINATOR",
      staffIds.OTHER_TECH,
    );
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toEqual(before);
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each(["INTAKE", "COORDINATOR", "OTHER_TECH"])(
    "%s cannot resolve a request assigned to another technician",
    async (role) => {
      const requestId = await createRequestFixture({
        status: "ASSIGNED",
        assignedStaffId: staffIds.TECHNICIAN,
      });
      const response = await patchStatus(requestId, role, "RESOLVED", {
        resolution_notes: "Attempted resolution.",
      });
      expect(response.status).toBe(403);
      expect(await getRequest(requestId)).toMatchObject({
        status: "ASSIGNED",
        assigned_staff_id: staffIds.TECHNICIAN,
        resolved_at: null,
        resolution_notes: null,
      });
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test.each([
    ["missing", undefined],
    ["blank", "   "],
    ["non-string", 123],
  ])("resolution rejects %s notes without changing the request", async (_label, notes) => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const response = await patchStatus(requestId, "TECHNICIAN", "RESOLVED", {
      resolution_notes: notes,
    });
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toMatchObject({
      status: "ASSIGNED",
      assigned_staff_id: staffIds.TECHNICIAN,
      resolved_at: null,
      resolution_notes: null,
    });
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test.each(["INTAKE", "TECHNICIAN"])(
    "%s cannot close a resolved request",
    async (role) => {
      const requestId = await createRequestFixture({
        status: "RESOLVED",
        assignedStaffId: staffIds.TECHNICIAN,
        resolutionNotes: "Already resolved.",
      });
      const response = await patchStatus(requestId, role, "CLOSED");
      expect(response.status).toBe(403);
      expect(await getRequest(requestId)).toMatchObject({
        status: "RESOLVED",
        assigned_staff_id: staffIds.TECHNICIAN,
        resolution_notes: "Already resolved.",
      });
      expect(await getEvents(requestId)).toHaveLength(0);
    },
  );

  test("a coordinator cannot close a request before resolution", async () => {
    const requestId = await createRequestFixture({ status: "TRIAGED" });
    const response = await patchStatus(requestId, "COORDINATOR", "CLOSED");
    expect(response.status).toBe(400);
    expect(await getRequest(requestId)).toMatchObject({
      status: "TRIAGED",
      assigned_staff_id: null,
      resolved_at: null,
      resolution_notes: null,
    });
    expect(await getEvents(requestId)).toHaveLength(0);
  });

  test("only the assigned technician can add work progress", async () => {
    const requestId = await createRequestFixture({
      status: "ASSIGNED",
      assignedStaffId: staffIds.TECHNICIAN,
    });
    const otherTechnicianResponse = await api
      .post(`/api/requests/${requestId}/progress`)
      .set("Authorization", `Bearer ${tokens.OTHER_TECH}`)
      .send({ progress_notes: "Not assigned work", work_minutes: 10 });
    expect(otherTechnicianResponse.status).toBe(403);
    expect(await getEvents(requestId)).toHaveLength(0);

    const assignedTechnicianResponse = await api
      .post(`/api/requests/${requestId}/progress`)
      .set("Authorization", `Bearer ${tokens.TECHNICIAN}`)
      .send({ progress_notes: "Inspected the equipment", work_minutes: 15 });
    expect(assignedTechnicianResponse.status).toBe(201);
    expect((await getEvents(requestId)).map(({ event_type }) => event_type)).toEqual([
      "WORK_PROGRESS",
    ]);
  });
});
