import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export const createCustomer = async (req, res) => {
  const { reference, name, contacts = [] } = req.body;

  if (
    typeof reference !== 'string' ||
    !reference.trim() ||
    typeof name !== 'string' ||
    !name.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: 'Reference and name are required',
    });
  }

  if (!Array.isArray(contacts)) {
    return res.status(400).json({
      success: false,
      message: 'Contacts must be an array',
    });
  }

  const normalizedContacts = [];

  for (const contact of contacts) {
    if (
      !contact ||
      !['EMAIL', 'PHONE'].includes(contact.contact_type) ||
      typeof contact.contact_value !== 'string'
    ) {
      return res.status(400).json({
        success: false,
        message: 'Valid contact type and value are required',
      });
    }

    const value = contact.contact_value.trim();

    const normalizedValue =
      contact.contact_type === 'EMAIL'
        ? value.toLowerCase()
        : value.replace(/\D/g, '');

    if (!value || !normalizedValue) {
      return res.status(400).json({
        success: false,
        message: 'Contact value cannot be empty',
      });
    }

    normalizedContacts.push({
      contact_type: contact.contact_type,
      contact_value: value,
      normalized_value: normalizedValue,
      is_primary: Boolean(contact.is_primary),
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const duplicateContacts = [];

    for (const contact of normalizedContacts) {
      const existing = await client.query(
        `SELECT contact_id
         FROM "Contact"
         WHERE contact_type = $1
         AND normalized_value = $2
         LIMIT 1`,
        [contact.contact_type, contact.normalized_value],
      );

      if (existing.rowCount > 0) {
        duplicateContacts.push({
          contact_type: contact.contact_type,
          contact_value: contact.contact_value,
        });
      }
    }

    if (duplicateContacts.length > 0) {
      await client.query('ROLLBACK');

      return res.status(409).json({
        success: false,
        message: 'Possible duplicate contacts found',
        duplicates: duplicateContacts,
      });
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

    await client.query('COMMIT');

    return res.status(201).json({
      success: true,
      message: 'Customer created successfully',
      customer,
    });
  } catch (error) {
    await client.query('ROLLBACK');

    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'Customer reference already exists',
      });
    }

    console.error('Create customer error:', error);

    return res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  } finally {
    client.release();
  }
};

export const addServiceLocation = async (req, res) => {
  const { id } = req.params;
  const { label, address, contact_name, contact_phone } = req.body;

  if (
    !label?.trim() ||
    !address?.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: 'Location label and address are required',
    });
  }

  try {
    const customerResult = await pool.query(
      `SELECT customer_id
       FROM "Customer"
       WHERE customer_id = $1
       AND status = 'ACTIVE'`,
      [id],
    );

    if (customerResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Active customer not found',
      });
    }

    const result = await pool.query(
      `INSERT INTO "ServiceLocation"
       (customer_id, label, address, contact_name, contact_phone)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING location_id, customer_id, label,
                 address, contact_name, contact_phone, is_active`,
      [
        id,
        label.trim(),
        address.trim(),
        contact_name?.trim() || null,
        contact_phone?.trim() || null,
      ],
    );

    return res.status(201).json({
      success: true,
      message: 'Service location added successfully',
      location: result.rows[0],
    });
  } catch (error) {
    console.error('Add service location error:', error);

    return res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
};

export const getCustomers = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         c.customer_id,
         c.reference,
         c.name,
         c.status,
         c.created_at,
         COALESCE(
           json_agg(
             json_build_object(
               'contact_id', ct.contact_id,
               'contact_type', ct.contact_type,
               'contact_value', ct.contact_value,
               'is_primary', ct.is_primary
             )
           ) FILTER (WHERE ct.contact_id IS NOT NULL),
           '[]'
         ) AS contacts
       FROM "Customer" c
       LEFT JOIN "Contact" ct
         ON ct.customer_id = c.customer_id
       GROUP BY c.customer_id
       ORDER BY c.created_at DESC`,
    );

    return res.status(200).json({
      success: true,
      total: result.rowCount,
      customers: result.rows,
    });
  } catch (error) {
    console.error('Get customers error:', error);

    return res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
};
