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
const refPrefix = `DUP-${fixtureId}`;
const fixedDate = new Date("2026-12-26T08:00:00.000Z");

let pool;
let controllerPools = [];
let api;
let staffId;
let token;
let fixtureEmail;

dotenv.config({
  path: fileURLToPath(new URL("../.env.test", import.meta.url)),
  override: true,
  quiet: true,
});

process.env.JWT_SECRET ??= "customer-duplicate-integrity-test-secret";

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
      phones.push({
        local: `07${suffix}`,
        international: `+94 7${suffix[0]} ${suffix.slice(1, 4)} ${suffix.slice(4)}`,
        normalized,
      });
    }
  }

  return phones;
};

const createCustomerRequest = (body) =>
  api
    .post("/api/customers")
    .set("Authorization", `Bearer ${token}`)
    .send(body);

const updateCustomerRequest = (customerId, body) =>
  api
    .put(`/api/customers/${customerId}`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);

const getCustomerByReference = async (reference) => {
  const result = await pool.query(
    `SELECT customer_id, reference, name, status
     FROM "Customer"
     WHERE reference = $1`,
    [reference],
  );
  return result.rows[0] ?? null;
};

const getContactsForCustomer = async (customerId) => {
  const result = await pool.query(
    `SELECT contact_type, contact_value, normalized_value, is_primary
     FROM "Contact"
     WHERE customer_id = $1
     ORDER BY contact_type ASC, contact_id ASC`,
    [customerId],
  );
  return result.rows;
};

describe("customer duplicate integrity API integration", () => {
  let phones = [];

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

    phones = await generateUniquePhones(5);

    fixtureEmail = `dup-intake-${fixtureId}@example.test`;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const userResult = await client.query(
        `INSERT INTO "User" (email, password_hash, created_at, updated_at)
         VALUES ($1, 'not-used-by-test', $2, $2)
         RETURNING user_id`,
        [fixtureEmail, fixedDate],
      );
      const staffResult = await client.query(
        `INSERT INTO "Staff" (user_id, staff_ref, role, created_at, updated_at)
         VALUES ($1, $2, 'INTAKE', $3, $3)
         RETURNING staff_id`,
        [userResult.rows[0].user_id, `${refPrefix}-STAFF`, fixedDate],
      );
      staffId = staffResult.rows[0].staff_id;
      token = jwt.sign(
        { staffId, role: "INTAKE" },
        process.env.JWT_SECRET,
        { expiresIn: "10m" },
      );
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
            `DELETE FROM "Contact"
             WHERE customer_id IN (
               SELECT customer_id FROM "Customer" WHERE reference LIKE $1
             )`,
            [`${refPrefix}%`],
          );
          await client.query(
            `DELETE FROM "Customer" WHERE reference LIKE $1`,
            [`${refPrefix}%`],
          );
          if (staffId) {
            await client.query(`DELETE FROM "Staff" WHERE staff_id = $1`, [
              staffId,
            ]);
          }
          if (fixtureEmail) {
            await client.query(`DELETE FROM "User" WHERE email = $1`, [
              fixtureEmail,
            ]);
          }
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

  test("normalizes email and phone contacts before persisting a new customer", async () => {
    const reference = `${refPrefix}-NORM`;
    const email = `  Alice.${fixtureId}@Example.COM  `;
    const response = await createCustomerRequest({
      reference,
      name: "Normalized Customer",
      contacts: [
        { contact_type: "EMAIL", contact_value: email, is_primary: true },
        { contact_type: "PHONE", contact_value: phones[0].local, is_primary: false },
      ],
    });

    expect(response.status).toBe(201);
    const contacts = await getContactsForCustomer(response.body.customer.customer_id);
    expect(contacts).toEqual([
      {
        contact_type: "EMAIL",
        contact_value: email.trim(),
        normalized_value: email.trim().toLowerCase(),
        is_primary: true,
      },
      {
        contact_type: "PHONE",
        contact_value: phones[0].local,
        normalized_value: phones[0].normalized,
        is_primary: false,
      },
    ]);
  });

  test("rejects duplicate normalized email across different customers with 409 and no partial changes", async () => {
    const existing = await getCustomerByReference(`${refPrefix}-NORM`);
    const dupReference = `${refPrefix}-DUP-EMAIL`;
    const response = await createCustomerRequest({
      reference: dupReference,
      name: "Duplicate Email Customer",
      contacts: [
        {
          contact_type: "EMAIL",
          contact_value: `alice.${fixtureId}@example.com`,
          is_primary: true,
        },
        {
          contact_type: "PHONE",
          contact_value: phones[1].local,
          is_primary: false,
        },
      ],
    });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      success: false,
      message: "Possible duplicate contacts found",
      duplicates: [
        {
          contact_type: "EMAIL",
          contact_value: `alice.${fixtureId}@example.com`,
          matches: [
            {
              customer_id: existing.customer_id,
              name: "Normalized Customer",
              reference: existing.reference,
            },
          ],
        },
      ],
    });
    expect(await getCustomerByReference(dupReference)).toBeNull();
    const orphanPhone = await pool.query(
      `SELECT 1 FROM "Contact" WHERE contact_type = 'PHONE' AND normalized_value = $1`,
      [phones[1].normalized],
    );
    expect(orphanPhone.rowCount).toBe(0);
  });

  test("rejects duplicate normalized phone across local and +94 formats with 409 and no partial changes", async () => {
    const existing = await getCustomerByReference(`${refPrefix}-NORM`);
    const dupReference = `${refPrefix}-DUP-PHONE`;
    const response = await createCustomerRequest({
      reference: dupReference,
      name: "Duplicate Phone Customer",
      contacts: [
        {
          contact_type: "EMAIL",
          contact_value: `unique-after-dup-phone-${fixtureId}@example.com`,
          is_primary: true,
        },
        {
          contact_type: "PHONE",
          contact_value: phones[0].international,
          is_primary: false,
        },
      ],
    });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      success: false,
      message: "Possible duplicate contacts found",
      duplicates: [
        {
          contact_type: "PHONE",
          contact_value: phones[0].international,
          matches: [
            {
              customer_id: existing.customer_id,
              name: "Normalized Customer",
              reference: existing.reference,
            },
          ],
        },
      ],
    });
    expect(await getCustomerByReference(dupReference)).toBeNull();
    const orphanEmail = await pool.query(
      `SELECT 1 FROM "Contact" WHERE contact_type = 'EMAIL' AND normalized_value = $1`,
      [`unique-after-dup-phone-${fixtureId}@example.com`],
    );
    expect(orphanEmail.rowCount).toBe(0);
  });

  test("rejects duplicate normalized contacts within the same create payload with 409", async () => {
    const dupReference = `${refPrefix}-PAYLOAD-DUP`;
    const response = await createCustomerRequest({
      reference: dupReference,
      name: "Self Duplicate Payload",
      contacts: [
        { contact_type: "EMAIL", contact_value: `Self.${fixtureId}@Example.com` },
        { contact_type: "EMAIL", contact_value: `self.${fixtureId}@example.com` },
      ],
    });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      success: false,
      message: "Duplicate contacts were submitted",
      duplicates: [
        {
          contact_type: "EMAIL",
          first_index: 0,
          duplicate_index: 1,
        },
      ],
    });
    expect(await getCustomerByReference(dupReference)).toBeNull();
  });

  test("updates a customer using its own contacts without false duplicate detection", async () => {
    const existing = await getCustomerByReference(`${refPrefix}-NORM`);
    const response = await updateCustomerRequest(existing.customer_id, {
      name: "Normalized Customer Updated",
      contacts: [
        {
          contact_type: "EMAIL",
          contact_value: `alice.${fixtureId}@example.com`,
          is_primary: true,
        },
        {
          contact_type: "PHONE",
          contact_value: phones[0].international,
          is_primary: false,
        },
      ],
    });

    expect(response.status).toBe(200);
    const updated = await getCustomerByReference(`${refPrefix}-NORM`);
    expect(updated.name).toBe("Normalized Customer Updated");
    expect(await getContactsForCustomer(existing.customer_id)).toEqual([
      {
        contact_type: "EMAIL",
        contact_value: `alice.${fixtureId}@example.com`,
        normalized_value: `alice.${fixtureId}@example.com`,
        is_primary: true,
      },
      {
        contact_type: "PHONE",
        contact_value: phones[0].international,
        normalized_value: phones[0].normalized,
        is_primary: false,
      },
    ]);
  });

  test("rejects updating a customer to another customer's contact or duplicate payload without partial changes", async () => {
    const customerA = await getCustomerByReference(`${refPrefix}-NORM`);
    const refB = `${refPrefix}-CUST-B`;
    const createB = await createCustomerRequest({
      reference: refB,
      name: "Customer B Original",
      contacts: [
        {
          contact_type: "EMAIL",
          contact_value: `customer-b-${fixtureId}@example.com`,
          is_primary: true,
        },
        {
          contact_type: "PHONE",
          contact_value: phones[2].local,
          is_primary: false,
        },
      ],
    });
    expect(createB.status).toBe(201);
    const customerBId = createB.body.customer.customer_id;
    const contactsBefore = await getContactsForCustomer(customerBId);

    const conflictResponse = await updateCustomerRequest(customerBId, {
      name: "Customer B Should Not Change",
      contacts: [
        {
          contact_type: "EMAIL",
          contact_value: `customer-b-${fixtureId}@example.com`,
          is_primary: true,
        },
        {
          contact_type: "PHONE",
          contact_value: phones[0].local,
          is_primary: false,
        },
      ],
    });

    expect(conflictResponse.status).toBe(409);
    expect(conflictResponse.body).toMatchObject({
      success: false,
      message: "Possible duplicate contacts found",
      duplicates: [
        {
          contact_type: "PHONE",
          matches: [{ customer_id: customerA.customer_id }],
        },
      ],
    });
    expect((await getCustomerByReference(refB)).name).toBe("Customer B Original");
    expect(await getContactsForCustomer(customerBId)).toEqual(contactsBefore);

    const payloadDupResponse = await updateCustomerRequest(customerBId, {
      name: "Customer B Still Unchanged",
      contacts: [
        { contact_type: "PHONE", contact_value: phones[2].local },
        { contact_type: "PHONE", contact_value: phones[2].international },
      ],
    });

    expect(payloadDupResponse.status).toBe(409);
    expect(payloadDupResponse.body.message).toBe("Duplicate contacts were submitted");
    expect((await getCustomerByReference(refB)).name).toBe("Customer B Original");
    expect(await getContactsForCustomer(customerBId)).toEqual(contactsBefore);
  });

  test("enforces unique constraint on concurrent customer creates and rolls back losing insert", async () => {
    const refOne = `${refPrefix}-RACE-1`;
    const refTwo = `${refPrefix}-RACE-2`;
    const [first, second] = await Promise.all([
      createCustomerRequest({
        reference: refOne,
        name: "Race Customer 1",
        contacts: [{ contact_type: "PHONE", contact_value: phones[3].local }],
      }),
      createCustomerRequest({
        reference: refTwo,
        name: "Race Customer 2",
        contacts: [{ contact_type: "PHONE", contact_value: phones[3].international }],
      }),
    ]);

    const statuses = [first.status, second.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const loser = first.status === 409 ? first : second;
    expect(loser.body).toMatchObject({
      success: false,
      message: "Possible duplicate contacts found",
    });

    const customers = await pool.query(
      `SELECT customer_id, reference FROM "Customer" WHERE reference = ANY($1::text[])`,
      [[refOne, refTwo]],
    );
    expect(customers.rowCount).toBe(1);

    const contacts = await pool.query(
      `SELECT contact_id FROM "Contact" WHERE contact_type = 'PHONE' AND normalized_value = $1`,
      [phones[3].normalized],
    );
    expect(contacts.rowCount).toBe(1);

    await expect(
      pool.query(
        `INSERT INTO "Contact" (customer_id, contact_type, contact_value, normalized_value, is_primary)
         VALUES ($1, 'PHONE', $2, $3, false)`,
        [customers.rows[0].customer_id, phones[3].international, phones[3].normalized],
      ),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "Contact_contact_type_normalized_value_key",
    });
  });
});
