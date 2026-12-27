import "dotenv/config";
import pg from "pg";
import {
  ContactPayloadError,
  normalizeAndValidateContacts,
} from "../utils/contactUtils.js";

const { Pool } = pg;
const CONTACT_UNIQUE_CONSTRAINT = "Contact_contact_type_normalized_value_key";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const parsePositiveInt = (value) => {
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0 && value <= 2147483647
      ? value
      : null;
  }

  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return null;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 2147483647
    ? parsed
    : null;
};

const findDuplicateContacts = async (
  queryable,
  contacts,
  excludedCustomerId = null,
) => {
  const duplicates = [];

  for (const contact of contacts) {
    const result = await queryable.query(
      `SELECT DISTINCT c.customer_id, c.name, c.reference
       FROM "Contact" ct
       JOIN "Customer" c ON c.customer_id = ct.customer_id
       WHERE ct.contact_type = $1
         AND ct.normalized_value = $2
         AND ($3::integer IS NULL OR ct.customer_id <> $3)
       ORDER BY c.customer_id`,
      [contact.contact_type, contact.normalized_value, excludedCustomerId],
    );

    if (result.rowCount > 0) {
      duplicates.push({
        contact_type: contact.contact_type,
        contact_value: contact.contact_value,
        matches: result.rows,
      });
    }
  }

  return duplicates;
};

const normalizeContactPayload = (contacts, res) => {
  try {
    return normalizeAndValidateContacts(contacts);
  } catch (error) {
    if (!(error instanceof ContactPayloadError)) {
      throw error;
    }

    res.status(error.status).json({
      success: false,
      message: error.message,
      ...(error.duplicates.length > 0 ? { duplicates: error.duplicates } : {}),
    });
    return null;
  }
};

const duplicateContactResponse = (res, duplicates) =>
  res.status(409).json({
    success: false,
    message: "Possible duplicate contacts found",
    duplicates,
  });

export const createCustomer = async (req, res) => {
  const { reference, name, contacts = [] } = req.body;

  if (
    typeof reference !== "string" ||
    !reference.trim() ||
    typeof name !== "string" ||
    !name.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Reference and name are required",
    });
  }

  const normalizedContacts = normalizeContactPayload(contacts, res);
  if (!normalizedContacts) return;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const duplicateContacts = await findDuplicateContacts(
      client,
      normalizedContacts,
    );

    if (duplicateContacts.length > 0) {
      await client.query("ROLLBACK");
      return duplicateContactResponse(res, duplicateContacts);
    }

    const customerResult = await client.query(
      `INSERT INTO "Customer"
       (reference, name, updated_at)
       VALUES ($1, $2, NOW())
       RETURNING customer_id, reference, name, status`,
      [reference.trim(), name.trim()],
    );

    const customer = customerResult.rows[0];

    for (const contact of normalizedContacts) {
      await client.query(
        `INSERT INTO "Contact"
         (customer_id, contact_type, contact_value,
          normalized_value, is_primary)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          customer.customer_id,
          contact.contact_type,
          contact.contact_value,
          contact.normalized_value,
          contact.is_primary,
        ],
      );
    }

    await client.query("COMMIT");

    return res.status(201).json({
      success: true,
      message: "Customer created successfully",
      customer,
    });
  } catch (error) {
    await client.query("ROLLBACK");

    if (
      error.code === "23505" &&
      error.constraint === CONTACT_UNIQUE_CONSTRAINT
    ) {
      const duplicateContacts = await findDuplicateContacts(
        pool,
        normalizedContacts,
      );
      return duplicateContactResponse(res, duplicateContacts);
    }

    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Customer reference already exists",
      });
    }

    console.error("Create customer error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};

export const addServiceLocation = async (req, res) => {
  const customerId = parsePositiveInt(req.params.id);
  if (!customerId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID must be a positive integer",
    });
  }

  const { label, address, contact_name, contact_phone } = req.body;

  if (!label?.trim() || !address?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Location label and address are required",
    });
  }

  try {
    const customerResult = await pool.query(
      `SELECT customer_id
       FROM "Customer"
       WHERE customer_id = $1
       AND status = 'ACTIVE'`,
      [customerId],
    );

    if (customerResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Active customer not found",
      });
    }

    const result = await pool.query(
      `INSERT INTO "ServiceLocation"
       (customer_id, label, address, contact_name, contact_phone)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING location_id, customer_id, label,
                 address, contact_name, contact_phone, is_active`,
      [
        customerId,
        label.trim(),
        address.trim(),
        contact_name?.trim() || null,
        contact_phone?.trim() || null,
      ],
    );

    return res.status(201).json({
      success: true,
      message: "Service location added successfully",
      location: result.rows[0],
    });
  } catch (error) {
    console.error("Add service location error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const updateServiceLocation = async (req, res) => {
  const customerId = parsePositiveInt(req.params.id);
  const locationId = parsePositiveInt(req.params.locationId);

  if (!customerId || !locationId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID and location ID must be positive integers",
    });
  }

  const { label, address, contact_name, contact_phone, is_active } = req.body;

  if (
    typeof label !== "string" ||
    !label.trim() ||
    typeof address !== "string" ||
    !address.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Location label and address are required",
    });
  }

  if (is_active !== undefined && typeof is_active !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "is_active must be a boolean",
    });
  }

  try {
    const result = await pool.query(
      `UPDATE "ServiceLocation"
       SET label = $1,
           address = $2,
           contact_name = $3,
           contact_phone = $4,
           is_active = COALESCE($5, is_active)
       WHERE location_id = $6
         AND customer_id = $7
       RETURNING location_id, customer_id, label,
                 address, contact_name, contact_phone, is_active`,
      [
        label.trim(),
        address.trim(),
        typeof contact_name === "string" && contact_name.trim()
          ? contact_name.trim()
          : null,
        typeof contact_phone === "string" && contact_phone.trim()
          ? contact_phone.trim()
          : null,
        is_active ?? null,
        locationId,
        customerId,
      ],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Service location not found for this customer",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Service location updated successfully",
      location: result.rows[0],
    });
  } catch (error) {
    console.error("Update service location error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getCustomers = async (req, res) => {
  try {
    const { search, status, page, limit } = req.query;
    const conditions = [];
    const values = [];

    if (status) {
      if (!["ACTIVE", "INACTIVE"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Status filter must be ACTIVE or INACTIVE",
        });
      }

      values.push(status);
      conditions.push(`c.status = $${values.length}`);
    }

    if (typeof search === "string" && search.trim()) {
      values.push(`%${search.trim()}%`);
      conditions.push(
        `(
          c.reference ILIKE $${values.length}
          OR c.name ILIKE $${values.length}
          OR EXISTS (
            SELECT 1
            FROM "Contact" ct_search
            WHERE ct_search.customer_id = c.customer_id
              AND (
                ct_search.contact_value ILIKE $${values.length}
                OR ct_search.normalized_value ILIKE $${values.length}
              )
          )
        )`,
      );
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const countResult = await pool.query(
      `SELECT COUNT(*)::integer AS total
       FROM "Customer" c
       ${whereClause}`,
      values,
    );

    const total = countResult.rows[0].total;
    const usePagination = page !== undefined || limit !== undefined;
    const pageNumber = Math.max(1, parseInt(page, 10) || 1);
    const limitNumber = usePagination
      ? Math.min(100, Math.max(1, parseInt(limit, 10) || 10))
      : Math.max(total, 1);
    const offset = usePagination ? (pageNumber - 1) * limitNumber : 0;

    const queryValues = usePagination
      ? [...values, limitNumber, offset]
      : values;
    const paginationClause = usePagination
      ? `LIMIT $${values.length + 1} OFFSET $${values.length + 2}`
      : "";

    const result = await pool.query(
      `SELECT
         c.customer_id,
         c.reference,
         c.name,
         c.status,
         c.created_at,
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'contact_id', ct.contact_id,
                 'contact_type', ct.contact_type,
                 'contact_value', ct.contact_value,
                 'normalized_value', ct.normalized_value,
                 'is_primary', ct.is_primary
               )
               ORDER BY ct.is_primary DESC, ct.contact_id ASC
             )
             FROM "Contact" ct
             WHERE ct.customer_id = c.customer_id
           ),
           '[]'
         ) AS contacts,
         (
           SELECT COUNT(*)::integer
           FROM "ServiceLocation" sl
           WHERE sl.customer_id = c.customer_id
         ) AS location_count,
         (
           SELECT COUNT(*)::integer
           FROM "Request" r
           WHERE r.customer_id = c.customer_id
         ) AS request_count
       FROM "Customer" c
       ${whereClause}
       ORDER BY c.created_at DESC, c.customer_id DESC
       ${paginationClause}`,
      queryValues,
    );

    return res.status(200).json({
      success: true,
      total,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: usePagination ? Math.ceil(total / limitNumber) : total > 0 ? 1 : 0,
      },
      customers: result.rows,
    });
  } catch (error) {
    console.error("Get customers error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getCustomerById = async (req, res) => {
  const customerId = parsePositiveInt(req.params.id);
  if (!customerId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID must be a positive integer",
    });
  }

  try {
    const result = await pool.query(
      `SELECT
         c.customer_id,
         c.reference,
         c.name,
         c.status,
         c.created_at,
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'contact_id', ct.contact_id,
                 'contact_type', ct.contact_type,
                 'contact_value', ct.contact_value,
                 'normalized_value', ct.normalized_value,
                 'is_primary', ct.is_primary
               )
               ORDER BY ct.is_primary DESC, ct.contact_id ASC
             )
             FROM "Contact" ct
             WHERE ct.customer_id = c.customer_id
           ),
           '[]'
         ) AS contacts,
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'location_id', sl.location_id,
                 'label', sl.label,
                 'address', sl.address,
                 'contact_name', sl.contact_name,
                 'contact_phone', sl.contact_phone,
                 'is_active', sl.is_active
               )
               ORDER BY sl.location_id ASC
             )
             FROM "ServiceLocation" sl
             WHERE sl.customer_id = c.customer_id
           ),
           '[]'
         ) AS service_locations,
         (
           SELECT COUNT(*)::integer
           FROM "Request" r
           WHERE r.customer_id = c.customer_id
         ) AS request_count
       FROM "Customer" c
       WHERE c.customer_id = $1`,
      [customerId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      customer: result.rows[0],
    });
  } catch (error) {
    console.error("Get customer error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const updateCustomer = async (req, res) => {
  const customerId = parsePositiveInt(req.params.id);
  if (!customerId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID must be a positive integer",
    });
  }

  const { name, contacts } = req.body;

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({
      success: false,
      message: "A valid customer name is required",
    });
  }

  const normalizedContacts = normalizeContactPayload(contacts, res);
  if (!normalizedContacts) return;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const customerResult = await client.query(
      `SELECT customer_id
       FROM "Customer"
       WHERE customer_id = $1
       FOR UPDATE`,
      [customerId],
    );

    if (customerResult.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    const duplicateContacts = await findDuplicateContacts(
      client,
      normalizedContacts,
      customerId,
    );

    if (duplicateContacts.length > 0) {
      await client.query("ROLLBACK");
      return duplicateContactResponse(res, duplicateContacts);
    }

    await client.query(
      `UPDATE "Customer"
       SET name = $1, updated_at = NOW()
       WHERE customer_id = $2`,
      [name.trim(), customerId],
    );

    await client.query(
      `DELETE FROM "Contact"
       WHERE customer_id = $1`,
      [customerId],
    );

    for (const contact of normalizedContacts) {
      await client.query(
        `INSERT INTO "Contact"
         (customer_id, contact_type, contact_value,
          normalized_value, is_primary)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          customerId,
          contact.contact_type,
          contact.contact_value,
          contact.normalized_value,
          contact.is_primary,
        ],
      );
    }

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      message: "Customer updated successfully",
    });
  } catch (error) {
    await client.query("ROLLBACK");

    if (
      error.code === "23505" &&
      error.constraint === CONTACT_UNIQUE_CONSTRAINT
    ) {
      const duplicateContacts = await findDuplicateContacts(
        pool,
        normalizedContacts,
        customerId,
      );
      return duplicateContactResponse(res, duplicateContacts);
    }

    console.error("Update customer error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};

export const updateCustomerStatus = async (req, res) => {
  const customerId = parsePositiveInt(req.params.id);
  if (!customerId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID must be a positive integer",
    });
  }

  const { status } = req.body;

  if (!["ACTIVE", "INACTIVE"].includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Status must be ACTIVE or INACTIVE",
    });
  }

  try {
    const result = await pool.query(
      `UPDATE "Customer"
       SET status = $1,
           updated_at = NOW()
       WHERE customer_id = $2
       RETURNING customer_id, reference, name, status`,
      [status, customerId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Customer ${status.toLowerCase()} successfully`,
      customer: result.rows[0],
    });
  } catch (error) {
    console.error("Update customer status error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const deleteCustomer = async (req, res) => {
  const customerId = parsePositiveInt(req.params.id);
  if (!customerId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID must be a positive integer",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const customerResult = await client.query(
      `SELECT customer_id
       FROM "Customer"
       WHERE customer_id = $1
       FOR UPDATE`,
      [customerId],
    );

    if (customerResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Customer not found",
      });
    }

    const requestHistory = await client.query(
      `SELECT 1
       FROM "Request"
       WHERE customer_id = $1
       LIMIT 1`,
      [customerId],
    );

    if (requestHistory.rowCount > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message:
          "Cannot delete a customer with service request history. Deactivate the customer instead.",
      });
    }

    await client.query(`DELETE FROM "Contact" WHERE customer_id = $1`, [
      customerId,
    ]);
    await client.query(`DELETE FROM "ServiceLocation" WHERE customer_id = $1`, [
      customerId,
    ]);
    await client.query(`DELETE FROM "Customer" WHERE customer_id = $1`, [
      customerId,
    ]);

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      message: "Customer deleted successfully",
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Delete customer error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};
