import pg from "pg";
import crypto from "crypto";

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const SLA_HOURS = {
  URGENT: 4,
  NORMAL: 24,
  LOW: 72,
};

const REQUEST_EDITABLE_FIELDS = new Set([
  "customer_id",
  "location_id",
  "category",
  "title",
  "description",
  "priority",
]);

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

export const createRequest = async (req, res) => {
  const {
    customer_id,
    location_id,
    category,
    title,
    description,
    priority,
    client_request_id,
  } = req.body;

  if (
    !customer_id ||
    !location_id ||
    typeof category !== "string" ||
    !category.trim() ||
    typeof title !== "string" ||
    !title.trim() ||
    typeof description !== "string" ||
    !description.trim() ||
    !priority ||
    typeof client_request_id !== "string" ||
    !client_request_id.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "All request fields are required",
    });
  }

  const parsedCustomerId = parsePositiveInt(customer_id);
  const parsedLocationId = parsePositiveInt(location_id);

  if (!parsedCustomerId || !parsedLocationId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID and location ID must be positive integers",
    });
  }

  const slaHours = SLA_HOURS[priority];

  if (!slaHours) {
    return res.status(400).json({
      success: false,
      message: "Priority must be URGENT, NORMAL or LOW",
    });
  }

  const createdAt = req.app.locals.clock();
  const dueAt = new Date(createdAt.getTime() + slaHours * 60 * 60 * 1000);

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Check whether this request was already submitted.
    const existingRequest = await client.query(
      `SELECT *
       FROM "Request"
       WHERE client_request_id = $1`,
      [client_request_id.trim()],
    );

    if (existingRequest.rowCount > 0) {
      await client.query("COMMIT");

      return res.status(200).json({
        success: true,
        message: "Request already exists",
        request: existingRequest.rows[0],
      });
    }

    // Verify that the location belongs to the selected customer.
    const locationResult = await client.query(
      `SELECT sl.location_id
       FROM "ServiceLocation" sl
       JOIN "Customer" c
         ON c.customer_id = sl.customer_id
       WHERE sl.location_id = $1
         AND sl.customer_id = $2
         AND sl.is_active = TRUE
         AND c.status = 'ACTIVE'`,
      [parsedLocationId, parsedCustomerId],
    );

    if (locationResult.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(400).json({
        success: false,
        message: "Invalid customer or service location",
      });
    }

    const requestRef = `REQ-${crypto.randomUUID()}`;

    const requestResult = await client.query(
      `INSERT INTO "Request"
       (
         request_ref,
         client_request_id,
         customer_id,
         location_id,
         created_by_staff_id,
         category,
         title,
         description,
         priority,
         sla_hours,
         created_at,
         due_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING *`,
      [
        requestRef,
        client_request_id.trim(),
        parsedCustomerId,
        parsedLocationId,
        req.user.staffId,
        category.trim(),
        title.trim(),
        description.trim(),
        priority,
        slaHours,
        createdAt,
        dueAt,
      ],
    );

    // Handle a simultaneous retry with the same client request ID.
    if (requestResult.rowCount === 0) {
      const existing = await client.query(
        `SELECT *
         FROM "Request"
         WHERE client_request_id = $1`,
        [client_request_id.trim()],
      );

      await client.query("COMMIT");

      return res.status(200).json({
        success: true,
        message: "Request already exists",
        request: existing.rows[0],
      });
    }

    const request = requestResult.rows[0];

    await client.query(
      `INSERT INTO "RequestEvent"
       (request_id, actor_staff_id, event_type, to_status, event_notes, created_at)
       VALUES ($1, $2, $3, $4, $5, clock_timestamp())`,
      [
        request.request_id,
        req.user.staffId,
        "REQUEST_CREATED",
        "NEW",
        "Request created",
      ],
    );

    await client.query("COMMIT");

    return res.status(201).json({
      success: true,
      message: "Request created successfully",
      request,
    });
  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Create request error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};

export const updateRequest = async (req, res) => {
  if (req.user?.role !== "INTAKE") {
    return res.status(403).json({
      success: false,
      message: "Only intake staff can edit requests",
    });
  }

  const requestId = req.params.id;
  if (
    typeof requestId !== "string" ||
    !/^\d+$/.test(requestId) ||
    !Number.isSafeInteger(Number(requestId)) ||
    Number(requestId) <= 0 ||
    Number(requestId) > 2147483647
  ) {
    return res.status(400).json({
      success: false,
      message: "Request ID must be a positive integer",
    });
  }

  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({
      success: false,
      message: "A request edit body is required",
    });
  }

  const fields = Object.keys(req.body);
  if (fields.length === 0) {
    return res.status(400).json({
      success: false,
      message: "At least one editable request field is required",
    });
  }

  const unknownFields = fields.filter(
    (field) => !REQUEST_EDITABLE_FIELDS.has(field),
  );
  if (unknownFields.length > 0) {
    return res.status(400).json({
      success: false,
      message: "Request contains fields that cannot be edited",
      fields: unknownFields,
    });
  }

  const { customer_id, location_id, category, title, description, priority } =
    req.body;

  for (const field of ["customer_id", "location_id"]) {
    if (
      Object.hasOwn(req.body, field) &&
      (!Number.isInteger(req.body[field]) || req.body[field] <= 0)
    ) {
      return res.status(400).json({
        success: false,
        message: `${field} must be a positive integer`,
      });
    }
  }

  for (const [field, value] of Object.entries({ category, title, description })) {
    if (
      Object.hasOwn(req.body, field) &&
      (typeof value !== "string" || !value.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: `${field} must be a non-empty string`,
      });
    }
  }

  if (
    Object.hasOwn(req.body, "priority") &&
    (typeof priority !== "string" || !Object.hasOwn(SLA_HOURS, priority))
  ) {
    return res.status(400).json({
      success: false,
      message: "Priority must be URGENT, NORMAL or LOW",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const requestResult = await client.query(
      `SELECT *
       FROM "Request"
       WHERE request_id = $1
       FOR UPDATE`,
      [Number(requestId)],
    );

    if (requestResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Request not found",
      });
    }

    const request = requestResult.rows[0];
    if (
      request.assigned_staff_id !== null ||
      !["NEW", "TRIAGED"].includes(request.status)
    ) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "Only unassigned NEW or TRIAGED requests can be edited",
      });
    }

    if (Object.hasOwn(req.body, "customer_id") || Object.hasOwn(req.body, "location_id")) {
      const effectiveCustomerId = Object.hasOwn(req.body, "customer_id")
        ? customer_id
        : request.customer_id;
      const effectiveLocationId = Object.hasOwn(req.body, "location_id")
        ? location_id
        : request.location_id;
      const locationResult = await client.query(
        `SELECT sl.location_id
         FROM "Customer" c
         JOIN "ServiceLocation" sl
           ON sl.customer_id = c.customer_id
         WHERE c.customer_id = $1
           AND sl.location_id = $2
           AND c.status = 'ACTIVE'
           AND sl.is_active = TRUE`,
        [effectiveCustomerId, effectiveLocationId],
      );

      if (locationResult.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          message: "Active customer and owned service location are required",
        });
      }
    }

    const requestedValues = {};
    for (const field of fields) {
      requestedValues[field] =
        typeof req.body[field] === "string"
          ? req.body[field].trim()
          : req.body[field];
    }

    const changes = {};
    for (const [field, value] of Object.entries(requestedValues)) {
      if (request[field] !== value) {
        changes[field] = { before: request[field], after: value };
      }
    }

    if (Object.hasOwn(changes, "priority")) {
      const slaHours = SLA_HOURS[requestedValues.priority];
      const dueAt = new Date(
        new Date(request.created_at).getTime() + slaHours * 60 * 60 * 1000,
      );
      changes.sla_hours = { before: request.sla_hours, after: slaHours };
      changes.due_at = { before: request.due_at, after: dueAt };
      requestedValues.sla_hours = slaHours;
      requestedValues.due_at = dueAt;
    }

    if (Object.keys(changes).length === 0) {
      await client.query("COMMIT");
      return res.status(200).json({
        success: true,
        message: "No request changes were needed",
        request,
      });
    }

    const columnNames = {
      customer_id: "customer_id",
      location_id: "location_id",
      category: "category",
      title: "title",
      description: "description",
      priority: "priority",
      sla_hours: "sla_hours",
      due_at: "due_at",
    };
    const updateFields = Object.keys(changes);
    const values = updateFields.map((field) => requestedValues[field]);
    const assignments = updateFields.map(
      (field, index) => `"${columnNames[field]}" = $${index + 1}`,
    );
    values.push(request.request_id);

    const updatedResult = await client.query(
      `UPDATE "Request"
       SET ${assignments.join(", ")}
       WHERE request_id = $${values.length}
       RETURNING *`,
      values,
    );

    await client.query(
      `INSERT INTO "RequestEvent"
       (request_id, actor_staff_id, event_type, event_notes)
       VALUES ($1, $2, 'REQUEST_UPDATED', $3)`,
      [request.request_id, req.user.staffId, JSON.stringify(changes)],
    );

    await client.query("COMMIT");
    return res.status(200).json({
      success: true,
      message: "Request updated successfully",
      request: updatedResult.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Update request error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};

export const updateRequestStatus = async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Request ID must be a positive integer",
    });
  }

  const { status, resolution_notes } = req.body;

  const allowedStatuses = ["TRIAGED", "RESOLVED", "CLOSED"];

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({
      success: false,
      message:
        status === "ASSIGNED"
          ? "Requests must be assigned through the assignment endpoint"
          : "Invalid request status",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const requestResult = await client.query(
      `SELECT *
       FROM "Request"
       WHERE request_id = $1
       FOR UPDATE`,
      [id],
    );

    if (requestResult.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        success: false,
        message: "Request not found",
      });
    }

    const request = requestResult.rows[0];

    const validTransitions = {
      NEW: ["TRIAGED"],
      TRIAGED: [],
      ASSIGNED: ["RESOLVED"],
      RESOLVED: ["CLOSED"],
      CLOSED: [],
    };

    if (!validTransitions[request.status]?.includes(status)) {
      await client.query("ROLLBACK");

      return res.status(400).json({
        success: false,
        message: `Cannot change request status from ${request.status} to ${status}`,
      });
    }

    if (status === "TRIAGED" && req.user.role !== "INTAKE") {
      await client.query("ROLLBACK");

      return res.status(403).json({
        success: false,
        message: "Only intake staff can triage a new request",
      });
    }

    if (status === "RESOLVED" && req.user.role !== "TECHNICIAN") {
      await client.query("ROLLBACK");

      return res.status(403).json({
        success: false,
        message: "Only the assigned technician can resolve this request",
      });
    }

    if (
      status === "RESOLVED" &&
      request.assigned_staff_id !== req.user.staffId
    ) {
      await client.query("ROLLBACK");

      return res.status(403).json({
        success: false,
        message: "Only the assigned technician can resolve this request",
      });
    }

    if (status === "CLOSED" && req.user.role !== "COORDINATOR") {
      await client.query("ROLLBACK");

      return res.status(403).json({
        success: false,
        message: "Only a coordinator can close this request",
      });
    }

    if (
      status === "RESOLVED" &&
      (typeof resolution_notes !== "string" || !resolution_notes.trim())
    ) {
      await client.query("ROLLBACK");

      return res.status(400).json({
        success: false,
        message: "Resolution notes are required",
      });
    }

    const updatedResult = await client.query(
      `UPDATE "Request"
       SET status = $1,
           resolution_notes = CASE
             WHEN $1 = 'RESOLVED' THEN $2
             ELSE resolution_notes
           END,
           resolved_at = CASE
             WHEN $1 = 'RESOLVED' THEN NOW()
             ELSE resolved_at
           END
       WHERE request_id = $3
       RETURNING *`,
      [status, resolution_notes?.trim() || null, id],
    );

    await client.query(
      `INSERT INTO "RequestEvent"
       (request_id, actor_staff_id, event_type,
        from_status, to_status, event_notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())`,
      [
        id,
        req.user.staffId,
        "STATUS_CHANGED",
        request.status,
        status,
        resolution_notes?.trim() || null,
      ],
    );

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      message: "Request status updated successfully",
      request: updatedResult.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Update request status error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};


export const getRequests = async (req, res) => {
  try {
    const {
      priority,
      status,
      overdue,
      search,
      page = "1",
      limit = "10",
    } = req.query;

    // Validate pagination parameters.
    const pageNumber = Number(page);
    const limitNumber = Number(limit);

    if (
      !Number.isSafeInteger(pageNumber) ||
      pageNumber < 1 ||
      !Number.isSafeInteger(limitNumber) ||
      limitNumber < 1 ||
      limitNumber > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
      });
    }

    const offset = (pageNumber - 1) * limitNumber;

    if (!Number.isSafeInteger(offset)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
      });
    }

    const asOf = req.app.locals.clock();

    const conditions = [];
    const values = [];

    // Filter by request status.
    if (status) {
      if (
        !["NEW", "TRIAGED", "ASSIGNED", "RESOLVED", "CLOSED"].includes(status)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid status filter",
        });
      }

      values.push(status);
      conditions.push(`r.status = $${values.length}`);
    }

    // Technicians can only view their assigned requests.
    if (req.user.role === "TECHNICIAN") {
      values.push(req.user.staffId);
      conditions.push(`r.assigned_staff_id = $${values.length}`);

      if (!status) {
        conditions.push(`r.status NOT IN ('RESOLVED', 'CLOSED')`);
      }
    }

    // Filter by priority.
    if (priority) {
      if (!["URGENT", "NORMAL", "LOW"].includes(priority)) {
        return res.status(400).json({
          success: false,
          message: "Invalid priority filter",
        });
      }

      values.push(priority);
      conditions.push(`r.priority = $${values.length}`);
    }

    // Filter overdue requests.
    if (overdue === "true") {
      values.push(asOf);
      conditions.push(`
        r.due_at < $${values.length}
        AND r.status NOT IN ('RESOLVED', 'CLOSED')
      `);
    }

    // Filter non-overdue requests.
    if (overdue === "false") {
      values.push(asOf);
      conditions.push(`
        (
          r.due_at >= $${values.length}
          OR r.status IN ('RESOLVED', 'CLOSED')
        )
      `);
    }

    // Search by request reference, customer, location, title or category.
    if (typeof search === "string" && search.trim()) {
      values.push(`%${search.trim()}%`);
      conditions.push(`
        (
          r.request_ref ILIKE $${values.length}
          OR c.name ILIKE $${values.length}
          OR sl.label ILIKE $${values.length}
          OR r.title ILIKE $${values.length}
          OR r.category ILIKE $${values.length}
        )
      `);
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    // Get total matching request count.
    const countResult = await pool.query(
      `SELECT COUNT(*)::integer AS total
       FROM "Request" r
       JOIN "Customer" c ON c.customer_id = r.customer_id
       JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
       ${whereClause}`,
      values
    );

    const total = countResult.rows[0].total;

    // Get status counts using the same active filters.
    const statusCountsResult = await pool.query(
      `SELECT
         r.status,
         COUNT(*)::integer AS count
       FROM "Request" r
       JOIN "Customer" c ON c.customer_id = r.customer_id
       JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
       ${whereClause}
       GROUP BY r.status`,
      values
    );

    const statusCounts = {
      NEW: 0,
      TRIAGED: 0,
      ASSIGNED: 0,
      RESOLVED: 0,
      CLOSED: 0,
    };

    statusCountsResult.rows.forEach((row) => {
      statusCounts[row.status] = row.count;
    });

    // Pagination query parameters.
    const asOfParamIndex = values.length + 1;
    const limitParamIndex = values.length + 2;
    const offsetParamIndex = values.length + 3;

    // Retrieve matching requests.
    const result = await pool.query(
      `SELECT
         r.request_id,
         r.request_ref,
         c.customer_id,
         c.name AS customer_name,
         sl.location_id,
         sl.label AS location_label,
         r.category,
         r.priority,
         r.assigned_staff_id,
         s.staff_ref AS assigned_technician,
         r.sla_hours,
         r.created_at,
         r.due_at,
         r.resolved_at,
         (
           r.due_at < $${asOfParamIndex}
           AND r.status NOT IN ('RESOLVED', 'CLOSED')
         ) AS is_overdue,
         r.status,
         r.title
       FROM "Request" r
       JOIN "Customer" c ON c.customer_id = r.customer_id
       JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
       LEFT JOIN "Staff" s ON s.staff_id = r.assigned_staff_id
       ${whereClause}
       ORDER BY r.created_at DESC, r.request_id DESC
       LIMIT $${limitParamIndex}
       OFFSET $${offsetParamIndex}`,
      [...values, asOf, limitNumber, offset]
    );

    return res.status(200).json({
      success: true,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: Math.ceil(total / limitNumber),
      },
      statusCounts,
      requests: result.rows,
    });
  } catch (error) {
    console.error("Get requests error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getRequestById = async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Request ID must be a positive integer",
    });
  }

  try {
    const asOf = req.app.locals.clock();
    const result = await pool.query(
      `SELECT
         r.request_id,
         r.request_ref,
         r.client_request_id,
         r.customer_id,
         c.reference AS customer_reference,
         c.name AS customer_name,
         c.status AS customer_status,
         r.location_id,
         sl.label AS location_label,
         sl.address AS location_address,
         sl.contact_name AS location_contact_name,
         sl.contact_phone AS location_contact_phone,
         r.created_by_staff_id,
         creator.staff_ref AS created_by_staff_ref,
         r.assigned_staff_id,
         assignee.staff_ref AS assigned_technician,
         r.category,
         r.title,
         r.description,
         r.priority,
         r.status,
         r.sla_hours,
         r.created_at,
         r.due_at,
         r.resolved_at,
         r.resolution_notes,
         (r.due_at < $2 AND r.status NOT IN ('RESOLVED', 'CLOSED')) AS is_overdue
       FROM "Request" r
       JOIN "Customer" c ON c.customer_id = r.customer_id
       JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
       JOIN "Staff" creator ON creator.staff_id = r.created_by_staff_id
       LEFT JOIN "Staff" assignee ON assignee.staff_id = r.assigned_staff_id
       WHERE r.request_id = $1`,
      [id, asOf],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Request not found",
      });
    }

    const request = result.rows[0];
    if (
      req.user.role === "TECHNICIAN" &&
      request.assigned_staff_id !== req.user.staffId
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not assigned to this request",
      });
    }

    return res.status(200).json({
      success: true,
      request,
    });
  } catch (error) {
    console.error("Get request by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getActiveTechnicians = async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         s.staff_id,
         s.staff_ref,
         u.email
       FROM "Staff" s
       JOIN "User" u ON u.user_id = s.user_id
       WHERE s.role = 'TECHNICIAN'
         AND s.is_active = TRUE
         AND u.is_active = TRUE
       ORDER BY s.staff_ref ASC, s.staff_id ASC`,
    );

    return res.status(200).json({
      success: true,
      technicians: result.rows,
    });
  } catch (error) {
    console.error("Get active technicians error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const assignTechnician = async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const technicianId = parsePositiveInt(req.body?.technician_id);

  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Request ID must be a positive integer",
    });
  }

  if (!technicianId) {
    return res.status(400).json({
      success: false,
      message: "Technician ID is required",
    });
  }

  const technician_id = technicianId;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const requestResult = await client.query(
      `SELECT *
       FROM "Request"
       WHERE request_id = $1
       FOR UPDATE`,
      [id],
    );

    if (requestResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Request not found",
      });
    }

    const request = requestResult.rows[0];

    const isInitialAssignment =
      request.status === "TRIAGED" && request.assigned_staff_id === null;
    const isReassignment =
      request.status === "ASSIGNED" && request.assigned_staff_id !== null;

    if (!isInitialAssignment && !isReassignment) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message:
          "Requests can be assigned only from TRIAGED or reassigned while ASSIGNED",
      });
    }

    if (
      isReassignment &&
      Number(technician_id) === request.assigned_staff_id
    ) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "Request is already assigned to this technician",
      });
    }

    const technicianResult = await client.query(
      `SELECT s.staff_id
       FROM "Staff" s
       JOIN "User" u ON u.user_id = s.user_id
       WHERE s.staff_id = $1
         AND s.role = 'TECHNICIAN'
         AND s.is_active = TRUE
         AND u.is_active = TRUE`,
      [technician_id],
    );

    if (technicianResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "Valid active technician not found",
      });
    }

    const updatedResult = await client.query(
      `UPDATE "Request"
       SET assigned_staff_id = $1,
           status = 'ASSIGNED'
       WHERE request_id = $2
       RETURNING *`,
      [technician_id, id],
    );

    await client.query(
      `INSERT INTO "RequestEvent"
       (request_id, actor_staff_id, event_type,
        from_status, to_status, event_notes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())`,
      [
        id,
        req.user.staffId,
        isReassignment ? "TECHNICIAN_REASSIGNED" : "TECHNICIAN_ASSIGNED",
        isInitialAssignment ? request.status : null,
        isInitialAssignment ? "ASSIGNED" : null,
        isReassignment
          ? JSON.stringify({
              from_technician_id: request.assigned_staff_id,
              to_technician_id: Number(technician_id),
            })
          : `Assigned to technician ID ${technician_id}`,
      ],
    );

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      message: isReassignment
        ? "Technician reassigned successfully"
        : "Technician assigned successfully",
      request: updatedResult.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Assign technician error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};

export const addTechnicianProgress = async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Request ID must be a positive integer",
    });
  }

  const { progress_notes, work_minutes } = req.body;

  if (
    typeof progress_notes !== "string" ||
    !progress_notes.trim() ||
    !Number.isInteger(work_minutes) ||
    work_minutes <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Valid progress notes and work minutes are required",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const requestResult = await client.query(
      `SELECT *
       FROM "Request"
       WHERE request_id = $1
       FOR UPDATE`,
      [id],
    );

    if (requestResult.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        success: false,
        message: "Request not found",
      });
    }

    const request = requestResult.rows[0];

    if (request.assigned_staff_id !== req.user.staffId) {
      await client.query("ROLLBACK");

      return res.status(403).json({
        success: false,
        message: "You are not assigned to this request",
      });
    }

    if (request.status !== "ASSIGNED") {
      await client.query("ROLLBACK");

      return res.status(400).json({
        success: false,
        message: "Progress can only be added to assigned requests",
      });
    }

    const eventResult = await client.query(
      `INSERT INTO "RequestEvent"
       (
         request_id,
         actor_staff_id,
         event_type,
         event_notes,
         work_minutes
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        id,
        req.user.staffId,
        "WORK_PROGRESS",
        progress_notes.trim(),
        work_minutes,
      ],
    );

    await client.query("COMMIT");

    return res.status(201).json({
      success: true,
      message: "Technician progress recorded successfully",
      event: eventResult.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Add technician progress error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  } finally {
    client.release();
  }
};

export const getRequestHistory = async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Request ID must be a positive integer",
    });
  }

  try {
    const requestResult = await pool.query(
      `SELECT request_id, request_ref, assigned_staff_id
       FROM "Request"
       WHERE request_id = $1`,
      [id],
    );

    if (requestResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Request not found",
      });
    }

    if (
      req.user.role === "TECHNICIAN" &&
      requestResult.rows[0].assigned_staff_id !== req.user.staffId
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not assigned to this request",
      });
    }

    const historyResult = await pool.query(
      `SELECT
         e.event_id,
         e.event_type,
         e.from_status,
         e.to_status,
         e.event_notes,
         e.work_minutes,
         e.created_at,
         s.staff_ref,
         s.role
       FROM "RequestEvent" e
       JOIN "Staff" s
         ON s.staff_id = e.actor_staff_id
       WHERE e.request_id = $1
       ORDER BY e.created_at ASC, e.event_id ASC`,
      [id],
    );

    return res.status(200).json({
      success: true,
      request: requestResult.rows[0],
      history: historyResult.rows,
    });
  } catch (error) {
    console.error("Get request history error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
