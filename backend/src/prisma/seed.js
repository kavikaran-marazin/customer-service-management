import "dotenv/config";
import pg from "pg";
import bcrypt from "bcrypt";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const staffAccounts = [
  {
    email: "intake@example.com",
    password: "Intake@123",
    staffRef: "STF001",
    role: "INTAKE",
  },
  {
    email: "coordinator@example.com",
    password: "Coordinator@123",
    staffRef: "STF002",
    role: "COORDINATOR",
  },
  {
    email: "technician@example.com",
    password: "Technician@123",
    staffRef: "STF003",
    role: "TECHNICIAN",
  },
];

async function seedStaff() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    for (const account of staffAccounts) {
      const passwordHash = await bcrypt.hash(account.password, 12);

      const userResult = await client.query(
        `INSERT INTO "User" (email, password_hash, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (email) DO NOTHING
         RETURNING user_id`,
        [account.email, passwordHash],
      );

      let userId = userResult.rows[0]?.user_id;

      if (!userId) {
        const existingUser = await client.query(
          'SELECT user_id FROM "User" WHERE email = $1',
          [account.email],
        );
        userId = existingUser.rows[0].user_id;
      }

      await client.query(
        `INSERT INTO "Staff" (user_id, staff_ref, role, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_id) DO NOTHING`,
        [userId, account.staffRef, account.role],
      );
    }

    await client.query("COMMIT");
    console.log("Staff accounts seeded successfully!");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seedStaff();
