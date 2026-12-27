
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
const customerReference = `SLA-${fixtureId}`;
const userEmail = `sla-${fixtureId}@example.test`;

const requestIds = {
  boundary: `sla-${fixtureId}-boundary`,
  resolved: `sla-${fixtureId}-resolved`,
  closed: `sla-${fixtureId}-closed`,
  triaged: `sla-${fixtureId}-triaged`,
  assigned: `sla-${fixtureId}-assigned`,
  future: `sla-${fixtureId}-future`,
};

const deadline = new Date("2026-12-26T10:00:00.000Z");
const testClock = { now: new Date("2026-12-26T10:00:00.000Z") };

let pool;
let controllerPools = [];
let api;
let token;
let staffId;
let customerId;
let locationId;

dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)),
  override: true,
  quiet: true,
});

process.env.JWT_SECRET ??= "sla-integration-test-secret";

const insertRequest = async (
  client,
  { id, status, dueAt, createdAt }
) => {
  await client.query(
    `INSERT INTO "Request"
       (request_ref, client_request_id, customer_id, location_id,
        created_by_staff_id, category, title, description, priority, status,
        sla_hours, due_at, created_at, resolution_notes, resolved_at)
     VALUES ($1, $2, $3, $4, $5, 'GENERAL', $6, 'SLA integration fixture',
             'NORMAL', $7, 24, $8, $9, $10, $11)`,
    [
      `REF-${id}`,
      id,
      customerId,
      locationId,
      staffId,
      id,
      status,
      dueAt,
      createdAt,
      status === "RESOLVED" || status === "CLOSED"
        ? "Fixture resolved"
        : null,
      status === "RESOLVED" || status === "CLOSED"
        ? dueAt
        : null,
    ]
  );
};

const getRequestRefs = (response) =>
  response.body.requests.map((request) => request.request_ref);

describe("SLA boundary API integration", () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is missing from backend/.env.test");
    }

    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const connectionCheck = await pool.query(
      "SELECT current_database() AS database_name"
    );

    if (connectionCheck.rows[0].database_name !== testDatabaseName) {
      throw new Error(
        "Refusing to modify a database other than the test database"
      );
    }

    // Mock login because authentication is not under test here.
    jest.unstable_mockModule(
      "../src/controllers/authController.js",
      () => ({
        login: (_req, res) => res.status(501).end(),
      })
    );

    const appModule = await import("../src/app.js");

    const [requestController, customerController] = await Promise.all([
      import("../src/controllers/requestController.js"),
      import("../src/controllers/customerController.js"),
    ]);

    controllerPools = [
      requestController.pool,
      customerController.pool,
    ];

    const app = appModule.default;

    app.locals.clock = () => new Date(testClock.now);
    api = supertest(app);

    token = jwt.sign(
      { staffId: 0, role: "COORDINATOR" },
      process.env.JWT_SECRET,
      { expiresIn: "10m" }
    );

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const userResult = await client.query(
        `INSERT INTO "User"
           (email, password_hash, created_at, updated_at)
         VALUES ($1, 'not-used-by-test', $2, $2)
         RETURNING user_id`,
        [
          userEmail,
          new Date("2026-12-26T08:00:00.000Z"),
        ]
      );

      const userId = userResult.rows[0].user_id;

      const staffResult = await client.query(
        `INSERT INTO "Staff"
           (user_id, staff_ref, role, created_at, updated_at)
         VALUES ($1, $2, 'COORDINATOR', $3, $3)
         RETURNING staff_id`,
        [
          userId,
          `SLA-${fixtureId}`,
          new Date("2026-12-26T08:00:00.000Z"),
        ]
      );

      staffId = staffResult.rows[0].staff_id;

      token = jwt.sign(
        { staffId, role: "COORDINATOR" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" }
      );

      const customerResult = await client.query(
        `INSERT INTO "Customer"
           (reference, name, created_at, updated_at)
         VALUES ($1, $2, $3, $3)
         RETURNING customer_id`,
        [
          customerReference,
          `SLA fixture ${fixtureId}`,
          new Date("2026-12-26T08:00:00.000Z"),
        ]
      );

      customerId = customerResult.rows[0].customer_id;

      const locationResult = await client.query(
        `INSERT INTO "ServiceLocation"
           (customer_id, label, address, created_at)
         VALUES ($1, 'SLA fixture location', 'Test only', $2)
         RETURNING location_id`,
        [
          customerId,
          new Date("2026-12-26T08:00:00.000Z"),
        ]
      );

      locationId = locationResult.rows[0].location_id;

      const fixtures = [
        {
          id: requestIds.boundary,
          status: "NEW",
          dueAt: deadline,
          createdAt: "2026-12-26T08:01:00.000Z",
        },
        {
          id: requestIds.resolved,
          status: "RESOLVED",
          dueAt: "2026-12-26T09:00:00.000Z",
          createdAt: "2026-12-26T08:02:00.000Z",
        },
        {
          id: requestIds.closed,
          status: "CLOSED",
          dueAt: "2026-12-26T09:00:00.000Z",
          createdAt: "2026-12-26T08:03:00.000Z",
        },
        {
          id: requestIds.triaged,
          status: "TRIAGED",
          dueAt: "2026-12-26T09:00:00.000Z",
          createdAt: "2026-12-26T08:04:00.000Z",
        },
        {
          id: requestIds.assigned,
          status: "ASSIGNED",
          dueAt: "2026-12-26T09:00:00.000Z",
          createdAt: "2026-12-26T08:05:00.000Z",
        },
        {
          id: requestIds.future,
          status: "NEW",
          dueAt: "2026-12-26T11:00:00.000Z",
          createdAt: "2026-12-26T08:06:00.000Z",
        },
      ];

      for (const fixture of fixtures) {
        await insertRequest(client, fixture);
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
      if (pool && customerId) {
        const client = await pool.connect();

        try {
          await client.query("BEGIN");

          await client.query(
            `DELETE FROM "Request"
             WHERE client_request_id = ANY($1::text[])`,
            [Object.values(requestIds)]
          );

          await client.query(
            `DELETE FROM "ServiceLocation" WHERE location_id = $1`,
            [locationId]
          );

          await client.query(
            `DELETE FROM "Customer" WHERE customer_id = $1`,
            [customerId]
          );

          await client.query(
            `DELETE FROM "Staff" WHERE staff_id = $1`,
            [staffId]
          );

          await client.query(
            `DELETE FROM "User" WHERE email = $1`,
            [userEmail]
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
        [...controllerPools.map((controllerPool) => controllerPool.end()), pool?.end()]
          .filter(Boolean)
      );
    }
  });

  const getRequests = (query = "") =>
    api
      .get(`/api/requests${query}`)
      .set("Authorization", `Bearer ${token}`);

  // SLA boundary tests.
  test("request is not overdue immediately before its deadline", async () => {
    testClock.now = new Date("2026-12-26T09:59:59.999Z");

    const response = await getRequests(
      `?overdue=true&search=${requestIds.boundary}`
    );

    expect(response.status).toBe(200);
    expect(getRequestRefs(response)).not.toContain(
      `REF-${requestIds.boundary}`
    );
  });

  test("request is not overdue exactly at its deadline", async () => {
    testClock.now = deadline;

    const response = await getRequests(
      `?overdue=true&search=${requestIds.boundary}`
    );

    expect(response.status).toBe(200);
    expect(getRequestRefs(response)).not.toContain(
      `REF-${requestIds.boundary}`
    );
  });

  test("request becomes overdue immediately after its deadline", async () => {
    testClock.now = new Date("2026-12-26T10:00:00.001Z");

    const response = await getRequests(
      `?overdue=true&search=${requestIds.boundary}`
    );

    expect(response.status).toBe(200);
    expect(getRequestRefs(response)).toContain(
      `REF-${requestIds.boundary}`
    );
  });

  test.each([
    ["RESOLVED", requestIds.resolved],
    ["CLOSED", requestIds.closed],
  ])("%s requests are never overdue", async (_status, id) => {
    testClock.now = new Date("2026-12-26T10:00:00.001Z");

    const response = await getRequests(`?overdue=true&search=${id}`);

    expect(response.status).toBe(200);
    expect(getRequestRefs(response)).not.toContain(`REF-${id}`);
  });

  test("overdue filter returns only overdue active requests", async () => {
    testClock.now = new Date("2026-12-26T10:00:00.001Z");

    const response = await getRequests(
      `?overdue=true&search=${fixtureId}&limit=10`
    );

    expect(response.status).toBe(200);

    expect(new Set(getRequestRefs(response))).toEqual(
      new Set(
        [
          requestIds.boundary,
          requestIds.triaged,
          requestIds.assigned,
        ].map((id) => `REF-${id}`)
      )
    );

    expect(response.body.statusCounts).toMatchObject({
      NEW: 1,
      TRIAGED: 1,
      ASSIGNED: 1,
      RESOLVED: 0,
      CLOSED: 0,
    });
  });

  test("non-overdue filter includes future and resolved or closed requests", async () => {
    testClock.now = new Date("2026-12-26T10:00:00.001Z");

    const response = await getRequests(
      `?overdue=false&search=${fixtureId}&limit=10`
    );

    expect(response.status).toBe(200);

    expect(new Set(getRequestRefs(response))).toEqual(
      new Set(
        [
          requestIds.future,
          requestIds.resolved,
          requestIds.closed,
        ].map((id) => `REF-${id}`)
      )
    );

    expect(response.body.statusCounts).toMatchObject({
      NEW: 1,
      TRIAGED: 0,
      ASSIGNED: 0,
      RESOLVED: 1,
      CLOSED: 1,
    });
  });

  // Valid pagination tests.
  test("overdue status counts and pagination reflect the filtered result", async () => {
    testClock.now = new Date("2026-12-26T10:00:00.001Z");

    const firstPage = await getRequests(
      `?overdue=true&search=${fixtureId}&limit=2&page=1`
    );

    expect(firstPage.status).toBe(200);
    expect(firstPage.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect(firstPage.body.requests).toHaveLength(2);

    expect(firstPage.body.statusCounts).toMatchObject({
      NEW: 1,
      TRIAGED: 1,
      ASSIGNED: 1,
      RESOLVED: 0,
      CLOSED: 0,
    });

    const secondPage = await getRequests(
      `?overdue=true&search=${fixtureId}&limit=2&page=2`
    );

    expect(secondPage.status).toBe(200);
    expect(secondPage.body.pagination).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect(secondPage.body.requests).toHaveLength(1);

    expect(
      new Set([
        ...getRequestRefs(firstPage),
        ...getRequestRefs(secondPage),
      ])
    ).toEqual(
      new Set(
        [
          requestIds.boundary,
          requestIds.triaged,
          requestIds.assigned,
        ].map((id) => `REF-${id}`)
      )
    );
  });

  test("pagination defaults to page 1 and limit 10", async () => {
    const response = await getRequests(`?search=${fixtureId}`);

    expect(response.status).toBe(200);
    expect(response.body.pagination.page).toBe(1);
    expect(response.body.pagination.limit).toBe(10);
  });

  test("accepts the maximum pagination limit of 100", async () => {
    const response = await getRequests(
      `?search=${fixtureId}&limit=100`
    );

    expect(response.status).toBe(200);
    expect(response.body.pagination.limit).toBe(100);
  });

  // Invalid pagination tests.
  test.each([
    ["non-numeric page", "?page=abc"],
    ["zero page", "?page=0"],
    ["negative page", "?page=-1"],
    ["decimal page", "?page=1.5"],
    ["unsafe page number", "?page=9007199254740992"],
    ["zero limit", "?limit=0"],
    ["negative limit", "?limit=-1"],
    ["decimal limit", "?limit=1.5"],
    ["non-numeric limit", "?limit=abc"],
    ["limit above 100", "?limit=101"],
    ["unsafe offset", "?page=9007199254740991&limit=100"],
  ])("rejects invalid pagination: %s", async (_description, query) => {
    const response = await getRequests(query);

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.message).toBe(
      "Invalid pagination parameters"
    );
  });
});
