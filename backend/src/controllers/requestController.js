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
    !category?.trim() ||
    !title?.trim() ||
    !description?.trim() ||
    !priority ||
    !client_request_id?.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "All request fields are required",
    });
  }

  const slaHours = SLA_HOURS[priority];

  if (!slaHours) {
    return res.status(400).json({
      success: false,
      message: "Priority must be URGENT, NORMAL or LOW",
    });
  }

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
      [location_id, customer_id],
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
         due_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9,
         $10,
         NOW() + ($10::integer * INTERVAL '1 hour')
       )
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING *`,
      [
        requestRef,
        client_request_id.trim(),
        customer_id,
        location_id,
        req.user.staffId,
        category.trim(),
        title.trim(),
        description.trim(),
        priority,
        slaHours,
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
       (request_id, actor_staff_id, event_type, to_status, event_notes)
       VALUES ($1, $2, $3, $4, $5)`,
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

export const updateRequestStatus = async (req, res) => {
  const { id } = req.params;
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
        from_status, to_status, event_notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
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
    const { priority, overdue, search, page = 1, limit = 10 } = req.query;

    const asOf = req.app.locals.clock();

    const pageNumber = Math.max(1, parseInt(page, 10) || 1);
    const limitNumber = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const offset = (pageNumber - 1) * limitNumber;

    const conditions = [];
    const values = [];

    if (req.user.role === "TECHNICIAN") {
      values.push(req.user.staffId);
      conditions.push(`r.assigned_staff_id = $${values.length}`);
      conditions.push(`r.status NOT IN ('RESOLVED', 'CLOSED')`);
    }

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

    if (overdue === "true") {
      values.push(asOf);
      conditions.push(`
        r.due_at < $${values.length}
        AND r.status NOT IN ('RESOLVED', 'CLOSED')
      `);
    }

    if (overdue === "false") {
      values.push(asOf);
      conditions.push(`
        (
          r.due_at >= $${values.length}
          OR r.status IN ('RESOLVED', 'CLOSED')
        )
      `);
    }

    if (search?.trim()) {
      values.push(`%${search.trim()}%`);
      conditions.push(`
        (
          r.request_ref ILIKE $${values.length}
          OR c.name ILIKE $${values.length}
          OR sl.label ILIKE $${values.length}
          OR r.title ILIKE $${values.length}
        )
      `);
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const countResult = await pool.query(
      `SELECT COUNT(*)::integer AS total
       FROM "Request" r
       JOIN "Customer" c ON c.customer_id = r.customer_id
       JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
       ${whereClause}`,
      values,
    );

    const total = countResult.rows[0].total;

    const statusCountsResult = await pool.query(
      `SELECT
     r.status,
     COUNT(*)::integer AS count
   FROM "Request" r
   JOIN "Customer" c ON c.customer_id = r.customer_id
   JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
   ${whereClause}
   GROUP BY r.status`,
      values,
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

    const result = await pool.query(
      `SELECT
         r.request_id,
         r.request_ref,
         c.name AS customer_name,
         sl.label AS location_label,
         r.priority,
         r.assigned_staff_id,
         s.staff_ref AS assigned_technician,
         r.due_at,
         r.status,
         r.title
       FROM "Request" r
       JOIN "Customer" c ON c.customer_id = r.customer_id
       JOIN "ServiceLocation" sl ON sl.location_id = r.location_id
       LEFT JOIN "Staff" s ON s.staff_id = r.assigned_staff_id
       ${whereClause}
       ORDER BY r.created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limitNumber, offset],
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

export const assignTechnician = async (req, res) => {
  const { id } = req.params;
  const { technician_id } = req.body;

  if (!technician_id) {
    return res.status(400).json({
      success: false,
      message: "Technician ID is required",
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

    if (request.status !== "TRIAGED") {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "Only triaged requests can be assigned",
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
        from_status, to_status, event_notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        req.user.staffId,
        "TECHNICIAN_ASSIGNED",
        request.status,
        "ASSIGNED",
        `Assigned to technician ID ${technician_id}`,
      ],
    );

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      message: "Technician assigned successfully",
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
  const { id } = req.params;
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
  const { id } = req.params;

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
