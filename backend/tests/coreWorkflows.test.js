import { randomInt, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import pg from "pg";
import supertest from "supertest";

const { Pool } = pg;
const testDatabaseName = "customer_service_management_test";
const fixtureId = randomUUID();
const prefix = `CORE-${fixtureId}`;
const baseTime = new Date("2026-12-27T08:00:00.000Z");
const testClock = { now: new Date(baseTime) };

let pool;
let controllerPools = [];
let api;
let staffIds = {};
let tokens = {};
let fixtureEmails = [];
let createdCustomerIds = [];
let createdRequestIds = [];

dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)),
  override: true,
  quiet: true,
});

process.env.JWT_SECRET ??= "core-workflows-integration-test-secret";

const generateUniquePhones = async (count) => {
  const existing = await pool.query(
    `SELECT normalized_value FROM "Contact" WHERE contact_type = 'PHONE'`,
  );
  const used = new Set(existing.rows.map((row) => row.normalized_value));
  const phones = [];

  while (phones.length < count) {
    const suffix = String(randomInt(10000000, 99999999));
    const normalized = `947${suffix}`;
    if (!used.has(normalized)) {
      used.add(normalized);
      phones.push({ local: `07${suffix}`, normalized });
    }
  }

  return phones;
};

const auth = (req, role = "INTAKE") =>
  req.set("Authorization", `Bearer ${tokens[role]}`);

describe("core API workflows, auth, customers, locations, and requests", () => {
  let phones = [];
  let customerAId;
  let customerBId;
  let deletableCustomerId;
  let locationA1Id;
  let locationA2Id;
  let locationB1Id;
  let inactiveCustomerId;
  let inactiveCustomerLocationId;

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
    const app = appModule.default;
    app.locals.clock = () => new Date(testClock.now);
    api = supertest(app);

    phones = await generateUniquePhones(4);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const spec of [
        { key: "INTAKE", role: "INTAKE", activeStaff: true, activeUser: true },
        { key: "COORDINATOR", role: "COORDINATOR", activeStaff: true, activeUser: true },
        { key: "TECH_1", role: "TECHNICIAN", activeStaff: true, activeUser: true },
        { key: "TECH_2", role: "TECHNICIAN", activeStaff: true, activeUser: true },
        { key: "TECH_INACTIVE", role: "TECHNICIAN", activeStaff: false, activeUser: true },
        { key: "TECH_INACTIVE_USER", role: "TECHNICIAN", activeStaff: true, activeUser: false },
      ]) {
        const email = `${spec.key.toLowerCase()}-${fixtureId}@example.test`;
        fixtureEmails.push(email);
        const userResult = await client.query(
          `INSERT INTO "User" (email, password_hash, is_active, created_at, updated_at)
           VALUES ($1, 'not-used-by-test', $2, $3, $3) RETURNING user_id`,
          [email, spec.activeUser, baseTime],
        );
        const staffResult = await client.query(
          `INSERT INTO "Staff" (user_id, staff_ref, role, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $5) RETURNING staff_id`,
          [
            userResult.rows[0].user_id,
            `${prefix}-${spec.key}`,
            spec.role,
            spec.activeStaff,
            baseTime,
          ],
        );
        staffIds[spec.key] = staffResult.rows[0].staff_id;
        tokens[spec.key] = jwt.sign(
          {
            userId: userResult.rows[0].user_id,
            staffId: staffIds[spec.key],
            role: spec.role,
          },
          process.env.JWT_SECRET,
          { expiresIn: "10m" },
        );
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
      if (pool) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(
            `DELETE FROM "RequestEvent" WHERE request_id = ANY($1::integer[])`,
            [createdRequestIds],
          );
          await client.query(
            `DELETE FROM "Request" WHERE request_id = ANY($1::integer[])`,
            [createdRequestIds],
          );
          await client.query(
            `DELETE FROM "RequestEvent" WHERE request_id IN (
               SELECT request_id FROM "Request" WHERE customer_id = ANY($1::integer[])
             )`,
            [createdCustomerIds],
          );
          await client.query(
            `DELETE FROM "Request" WHERE customer_id = ANY($1::integer[])`,
            [createdCustomerIds],
          );
          await client.query(
            `DELETE FROM "Contact" WHERE customer_id = ANY($1::integer[])`,
            [createdCustomerIds],
          );
          await client.query(
            `DELETE FROM "ServiceLocation" WHERE customer_id = ANY($1::integer[])`,
            [createdCustomerIds],
          );
          await client.query(
            `DELETE FROM "Customer" WHERE customer_id = ANY($1::integer[])`,
            [createdCustomerIds],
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
      await Promise.all(
        [
          ...controllerPools.map((controllerPool) => controllerPool.end()),
          pool?.end(),
        ].filter(Boolean),
      );
    }
  });

  test("authentication and role middleware reject missing, invalid, expired, and unauthorized tokens", async () => {
    const missing = await api.get("/api/auth/profile");
    expect(missing.status).toBe(401);

    const invalid = await api
      .get("/api/auth/profile")
      .set("Authorization", "Bearer invalid-token");
    expect(invalid.status).toBe(401);

    const expiredToken = jwt.sign(
      { userId: 1, staffId: staffIds.INTAKE, role: "INTAKE" },
      process.env.JWT_SECRET,
      { expiresIn: "-1s" },
    );
    const expired = await api
      .get("/api/auth/profile")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);

    const profile = await auth(api.get("/api/auth/profile"), "INTAKE");
    expect(profile.status).toBe(200);
    expect(profile.body.user.role).toBe("INTAKE");

    const forbiddenCoord = await auth(api.get("/api/auth/coordinator-test"), "INTAKE");
    expect(forbiddenCoord.status).toBe(403);

    const okCoord = await auth(api.get("/api/auth/coordinator-test"), "COORDINATOR");
    expect(okCoord.status).toBe(200);
  });

  test("customer directory supports search, status filter, pagination, and location management", async () => {
    const createA = await auth(api.post("/api/customers")).send({
      reference: `${prefix}-CUST-A`,
      name: `Alpha Corp ${fixtureId}`,
      contacts: [
        { contact_type: "EMAIL", contact_value: `alpha-${fixtureId}@example.test`, is_primary: true },
        { contact_type: "PHONE", contact_value: phones[0].local },
      ],
    });
    expect(createA.status).toBe(201);
    customerAId = createA.body.customer.customer_id;
    createdCustomerIds.push(customerAId);

    const createB = await auth(api.post("/api/customers")).send({
      reference: `${prefix}-CUST-B`,
      name: `Beta Ltd ${fixtureId}`,
      contacts: [{ contact_type: "PHONE", contact_value: phones[1].local }],
    });
    expect(createB.status).toBe(201);
    customerBId = createB.body.customer.customer_id;
    createdCustomerIds.push(customerBId);

    const createInactive = await auth(api.post("/api/customers")).send({
      reference: `${prefix}-CUST-INACT`,
      name: `Gamma Inactive ${fixtureId}`,
      contacts: [{ contact_type: "PHONE", contact_value: phones[2].local }],
    });
    expect(createInactive.status).toBe(201);
    inactiveCustomerId = createInactive.body.customer.customer_id;
    createdCustomerIds.push(inactiveCustomerId);

    const locA1 = await auth(api.post(`/api/customers/${customerAId}/locations`)).send({
      label: "Head Office",
      address: "100 Galle Road, Colombo",
      contact_name: "Nimal",
      contact_phone: phones[0].local,
    });
    expect(locA1.status).toBe(201);
    locationA1Id = locA1.body.location.location_id;

    const locA2 = await auth(api.post(`/api/customers/${customerAId}/locations`)).send({
      label: "Warehouse",
      address: "200 Kandy Road, Kelaniya",
    });
    expect(locA2.status).toBe(201);
    locationA2Id = locA2.body.location.location_id;

    const updateLocA2 = await auth(
      api.put(`/api/customers/${customerAId}/locations/${locationA2Id}`),
    ).send({
      label: "Warehouse North",
      address: "202 Kandy Road, Kelaniya",
      contact_name: "Kamal",
      is_active: false,
    });
    expect(updateLocA2.status).toBe(200);
    expect(updateLocA2.body.location).toMatchObject({
      label: "Warehouse North",
      is_active: false,
    });

    const crossLocUpdate = await auth(
      api.put(`/api/customers/${customerBId}/locations/${locationA1Id}`),
    ).send({ label: "Hijack", address: "Nowhere" });
    expect(crossLocUpdate.status).toBe(404);

    const locB1 = await auth(api.post(`/api/customers/${customerBId}/locations`)).send({
      label: "Beta Branch",
      address: "50 Main Street, Kandy",
    });
    expect(locB1.status).toBe(201);
    locationB1Id = locB1.body.location.location_id;

    const locInactive = await auth(
      api.post(`/api/customers/${inactiveCustomerId}/locations`),
    ).send({ label: "Closed Site", address: "1 Old Road, Galle" });
    expect(locInactive.status).toBe(201);
    inactiveCustomerLocationId = locInactive.body.location.location_id;

    const deactivate = await auth(
      api.patch(`/api/customers/${inactiveCustomerId}/status`),
    ).send({ status: "INACTIVE" });
    expect(deactivate.status).toBe(200);

    const searchByPhone = await auth(
      api.get(`/api/customers?search=${phones[0].normalized}`),
    );
    expect(searchByPhone.status).toBe(200);
    expect(searchByPhone.body.total).toBe(1);
    expect(searchByPhone.body.customers[0]).toMatchObject({
      customer_id: customerAId,
      location_count: 2,
    });

    const activePaged = await auth(
      api.get(`/api/customers?search=${fixtureId}&status=ACTIVE&page=1&limit=1`),
    );
    expect(activePaged.status).toBe(200);
    expect(activePaged.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(activePaged.body.customers).toHaveLength(1);

    const techDenied = await auth(api.get("/api/customers"), "TECH_1");
    expect(techDenied.status).toBe(403);
  });

  test("request creation computes UTC SLA deadlines, prevents duplicate submissions, and rejects invalid ownership", async () => {
    testClock.now = new Date("2026-12-27T08:00:00.000Z");

    const clientReqId = `${prefix}-IDEM-1`;
    const body = {
      customer_id: customerAId,
      location_id: locationA1Id,
      category: "HVAC",
      title: "AC unit failure",
      description: "Server room unit stopped cooling.",
      priority: "URGENT",
      client_request_id: clientReqId,
    };

    const coordDenied = await auth(api.post("/api/requests"), "COORDINATOR").send(body);
    expect(coordDenied.status).toBe(403);

    const crossCustomer = await auth(api.post("/api/requests")).send({
      ...body,
      client_request_id: `${prefix}-CROSS`,
      location_id: locationB1Id,
    });
    expect(crossCustomer.status).toBe(400);

    const inactiveLoc = await auth(api.post("/api/requests")).send({
      ...body,
      client_request_id: `${prefix}-INACT-LOC`,
      location_id: locationA2Id,
    });
    expect(inactiveLoc.status).toBe(400);

    const inactiveCust = await auth(api.post("/api/requests")).send({
      ...body,
      client_request_id: `${prefix}-INACT-CUST`,
      customer_id: inactiveCustomerId,
      location_id: inactiveCustomerLocationId,
    });
    expect(inactiveCust.status).toBe(400);

    const first = await auth(api.post("/api/requests")).send(body);
    expect(first.status).toBe(201);
    const createdReq = first.body.request;
    createdRequestIds.push(createdReq.request_id);
    expect(createdReq.request_ref).toMatch(/^REQ-/);
    expect(createdReq.sla_hours).toBe(4);
    expect(new Date(createdReq.created_at).toISOString()).toBe("2026-12-27T08:00:00.000Z");
    expect(new Date(createdReq.due_at).toISOString()).toBe("2026-12-27T12:00:00.000Z");

    const retry = await auth(api.post("/api/requests")).send(body);
    expect(retry.status).toBe(200);
    expect(retry.body.request.request_id).toBe(createdReq.request_id);
    expect(retry.body.request.request_ref).toBe(createdReq.request_ref);

    const concurrentClientId = `${prefix}-CONCURRENT`;
    const [race1, race2] = await Promise.all([
      auth(api.post("/api/requests")).send({ ...body, priority: "NORMAL", client_request_id: concurrentClientId }),
      auth(api.post("/api/requests")).send({ ...body, priority: "NORMAL", client_request_id: concurrentClientId }),
    ]);
    expect([race1.status, race2.status].sort((a, b) => a - b)).toEqual([200, 201]);
    expect(race1.body.request.request_id).toBe(race2.body.request.request_id);
    expect(race1.body.request.sla_hours).toBe(24);
    expect(new Date(race1.body.request.due_at).toISOString()).toBe("2026-12-28T08:00:00.000Z");
    createdRequestIds.push(race1.body.request.request_id);

    const lowReq = await auth(api.post("/api/requests")).send({
      ...body,
      priority: "LOW",
      category: "Electrical",
      title: "Light fixture replacement",
      client_request_id: `${prefix}-LOW`,
    });
    expect(lowReq.status).toBe(201);
    createdRequestIds.push(lowReq.body.request.request_id);
    expect(lowReq.body.request.sla_hours).toBe(72);
    expect(new Date(lowReq.body.request.due_at).toISOString()).toBe("2026-12-30T08:00:00.000Z");
  });

  test("customer with request history cannot be deleted, while customer without history can be deleted", async () => {
    const blockedDelete = await auth(
      api.delete(`/api/customers/${customerAId}`),
      "COORDINATOR",
    );
    expect(blockedDelete.status).toBe(409);

    const tempCustomer = await auth(api.post("/api/customers")).send({
      reference: `${prefix}-DELETABLE`,
      name: "Temporary Customer",
      contacts: [{ contact_type: "PHONE", contact_value: phones[3].local }],
    });
    expect(tempCustomer.status).toBe(201);
    deletableCustomerId = tempCustomer.body.customer.customer_id;
    createdCustomerIds.push(deletableCustomerId);

    const deleted = await auth(
      api.delete(`/api/customers/${deletableCustomerId}`),
      "COORDINATOR",
    );
    expect(deleted.status).toBe(200);

    const fetchAfter = await auth(api.get(`/api/customers/${deletableCustomerId}`));
    expect(fetchAfter.status).toBe(404);
  });

  test("coordinator technician listing, queue status filter, request details, and technician history restrictions", async () => {
    const intakeTechList = await auth(api.get("/api/requests/technicians"), "INTAKE");
    expect(intakeTechList.status).toBe(403);

    const coordTechList = await auth(
      api.get("/api/requests/technicians"),
      "COORDINATOR",
    );
    expect(coordTechList.status).toBe(200);
    const refs = coordTechList.body.technicians.map((t) => t.staff_ref);
    expect(refs).toContain(`${prefix}-TECH_1`);
    expect(refs).toContain(`${prefix}-TECH_2`);
    expect(refs).not.toContain(`${prefix}-TECH_INACTIVE`);
    expect(refs).not.toContain(`${prefix}-TECH_INACTIVE_USER`);

    const urgentRequestId = createdRequestIds[0];
    const triage = await auth(
      api.patch(`/api/requests/${urgentRequestId}/status`),
      "INTAKE",
    ).send({ status: "TRIAGED" });
    expect(triage.status).toBe(200);

    const assign = await auth(
      api.patch(`/api/requests/${urgentRequestId}/assign`),
      "COORDINATOR",
    ).send({ technician_id: staffIds.TECH_1 });
    expect(assign.status).toBe(200);

    testClock.now = new Date("2026-12-27T13:00:00.000Z");

    const filteredQueue = await auth(
      api.get(`/api/requests?status=ASSIGNED&search=${encodeURIComponent("AC unit")}`),
      "COORDINATOR",
    );
    expect(filteredQueue.status).toBe(200);
    expect(filteredQueue.body.requests).toHaveLength(1);
    expect(filteredQueue.body.requests[0]).toMatchObject({
      request_id: urgentRequestId,
      category: "HVAC",
      is_overdue: true,
    });
    expect(filteredQueue.body.statusCounts).toEqual({
      NEW: 0,
      TRIAGED: 0,
      ASSIGNED: 1,
      RESOLVED: 0,
      CLOSED: 0,
    });

    const malformed = await auth(api.get("/api/requests/not-an-id"), "COORDINATOR");
    expect(malformed.status).toBe(400);

    const otherTechDetails = await auth(
      api.get(`/api/requests/${urgentRequestId}`),
      "TECH_2",
    );
    expect(otherTechDetails.status).toBe(403);

    const otherTechHistory = await auth(
      api.get(`/api/requests/${urgentRequestId}/history`),
      "TECH_2",
    );
    expect(otherTechHistory.status).toBe(403);

    const assignedTechDetails = await auth(
      api.get(`/api/requests/${urgentRequestId}`),
      "TECH_1",
    );
    expect(assignedTechDetails.status).toBe(200);
    expect(assignedTechDetails.body.request).toMatchObject({
      request_id: urgentRequestId,
      location_address: "100 Galle Road, Colombo",
      category: "HVAC",
      description: "Server room unit stopped cooling.",
      is_overdue: true,
    });

    const assignedTechHistory = await auth(
      api.get(`/api/requests/${urgentRequestId}/history`),
      "TECH_1",
    );
    expect(assignedTechHistory.status).toBe(200);
    expect(assignedTechHistory.body.history.map((e) => e.event_type)).toEqual([
      "REQUEST_CREATED",
      "STATUS_CHANGED",
      "TECHNICIAN_ASSIGNED",
    ]);
  });
});
