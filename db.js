const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL
    ? { rejectUnauthorized: false }
    : false,
});

pool.connect()
  .then(client => {
    console.log("✅ PostgreSQL (Supabase) connected");
    client.release();
  })
  .catch(err => {
    console.error("❌ PostgreSQL connection error:", err.message);
    process.exit(1);
  });

// ============================================
// HALLS
// ============================================
const upsertHall = async (hall_id, hall_name, capacity, total_rows, total_cols) => {
  return await pool.query(
    `INSERT INTO halls (hall_id, hall_name, capacity, total_rows, total_cols)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (hall_id) DO UPDATE SET
       hall_name  = EXCLUDED.hall_name,
       capacity   = EXCLUDED.capacity,
       total_rows = EXCLUDED.total_rows,
       total_cols = EXCLUDED.total_cols`,
    [hall_id, hall_name, capacity, total_rows, total_cols]
  );
};

const getAllHalls = async () => {
  const { rows } = await pool.query(`SELECT * FROM halls ORDER BY hall_id`);
  return rows;
};

const getHallById = async (hall_id) => {
  const { rows } = await pool.query(`SELECT * FROM halls WHERE hall_id = $1`, [hall_id]);
  return rows[0] || null;
};

const deleteHall = async (hall_id) => {
  return await pool.query(`DELETE FROM halls WHERE hall_id = $1`, [hall_id]);
};

const getTotalCapacity = async () => {
  const { rows } = await pool.query(`SELECT COALESCE(SUM(capacity), 0)::INT AS total FROM halls`);
  return rows[0].total;
};

// ============================================
// STUDENTS
// ============================================
const insertStudent = async (student_id, student_name, subject_code) => {
  const res = await pool.query(
    `INSERT INTO students (student_id, student_name, subject_code)
     VALUES ($1, $2, $3)
     ON CONFLICT (student_id) DO NOTHING`,
    [student_id, student_name, subject_code]
  );
  return { inserted: res.rowCount > 0 };
};

const bulkInsertStudents = async (students) => {
  let inserted = 0, duplicates = 0;
  const errors = [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const s of students) {
      const res = await client.query(
        `INSERT INTO students (student_id, student_name, subject_code)
         VALUES ($1, $2, $3)
         ON CONFLICT (student_id) DO NOTHING`,
        [s.student_id, s.student_name, s.subject_code]
      );
      if (res.rowCount > 0) inserted++;
      else {
        duplicates++;
        errors.push(`Duplicate: ${s.student_id}`);
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  return { inserted, duplicates, errors };
};

const getAllStudents = async () => {
  const { rows } = await pool.query(`SELECT * FROM students ORDER BY subject_code, student_id`);
  return rows;
};

const getStudentsGroupedBySubject = async () => {
  const { rows } = await pool.query(
    `SELECT subject_code, student_id, student_name FROM students ORDER BY subject_code, student_id`
  );
  const grouped = {};
  for (const s of rows) {
    if (!grouped[s.subject_code]) grouped[s.subject_code] = [];
    grouped[s.subject_code].push(s);
  }
  return grouped;
};

const getTotalStudentCount = async () => {
  const { rows } = await pool.query(`SELECT COUNT(*)::INT AS total FROM students`);
  return rows[0].total;
};

const getStudentCountBySubject = async () => {
  const { rows } = await pool.query(
    `SELECT subject_code, COUNT(*)::INT AS total FROM students GROUP BY subject_code ORDER BY subject_code`
  );
  return rows;
};

const clearStudents = async () => {
  return await pool.query(`DELETE FROM students`);
};

// ============================================
// SEAT ALLOCATIONS
// ============================================
const bulkInsertAllocations = async (allocations) => {
  if (!allocations.length) return { inserted: 0 };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const a of allocations) {
      await client.query(
        `INSERT INTO seat_allocations (student_id, hall_id, seat_row, seat_col, seat_label)
         VALUES ($1, $2, $3, $4, $5)`,
        [a.student_id, a.hall_id, a.seat_row, a.seat_col, a.seat_label]
      );
    }
    await client.query("COMMIT");
    return { inserted: allocations.length };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

const getAllAllocations = async () => {
  const { rows } = await pool.query(`SELECT * FROM v_seating_chart`);
  return rows;
};

const getAllocationsByHall = async (hall_id) => {
  const { rows } = await pool.query(
    `SELECT * FROM v_seating_chart WHERE hall_id = $1 ORDER BY seat_row, seat_col`,
    [hall_id]
  );
  return rows;
};

const clearAllocations = async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM unallocated_students`);
    await client.query(`DELETE FROM seat_allocations`);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

// ============================================
// UNALLOCATED STUDENTS
// ============================================
const bulkInsertUnallocated = async (students) => {
  if (!students.length) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const s of students) {
      await client.query(
        `INSERT INTO unallocated_students (student_id, student_name, subject_code, reason)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (student_id) DO NOTHING`,
        [s.student_id, s.student_name || "", s.subject_code || "", s.reason || "Capacity overflow"]
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

const getUnallocatedStudents = async () => {
  const { rows } = await pool.query(
    `SELECT student_id, student_name, subject_code, reason, logged_at
     FROM unallocated_students ORDER BY subject_code, student_id`
  );
  return rows;
};

// ============================================
// REPORTS
// ============================================
const getSubjectPerHall = async () => {
  const { rows } = await pool.query(`SELECT * FROM v_subject_per_hall`);
  return rows;
};

const getHallSummary = async () => {
  const { rows } = await pool.query(`SELECT * FROM v_hall_summary`);
  return rows;
};

// ============================================
// ALLOCATION LOGS
// ============================================
const insertAllocationLog = async (log) => {
  return await pool.query(
    `INSERT INTO allocation_logs
       (total_students, total_allocated, total_unallocated, constraint_violations, duration_ms, status, message)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      log.total_students,
      log.total_allocated,
      log.total_unallocated,
      log.constraint_violations || 0,
      log.duration_ms,
      log.status,
      log.message || null,
    ]
  );
};

const getLatestLog = async () => {
  const { rows } = await pool.query(`SELECT * FROM allocation_logs ORDER BY run_at DESC LIMIT 1`);
  return rows[0] || null;
};

const getAllLogs = async () => {
  const { rows } = await pool.query(`SELECT * FROM allocation_logs ORDER BY run_at DESC`);
  return rows;
};

// ============================================
// USERS
// ============================================
const getAllUsers = async () => {
  const { rows } = await pool.query(
    `SELECT id, username, role, created_at FROM users ORDER BY id DESC`
  );
  return rows;
};

const getUserByUsername = async (username) => {
  const { rows } = await pool.query(`SELECT * FROM users WHERE username = $1`, [username]);
  return rows[0] || null;
};

const createUser = async (username, password, role) => {
  return await pool.query(
    `INSERT INTO users (username, password, role) VALUES ($1, $2, $3)`,
    [username, password, role]
  );
};

const updateUserPassword = async (username, newPassword) => {
  return await pool.query(
    `UPDATE users SET password = $1 WHERE username = $2`,
    [newPassword, username]
  );
};

const deleteUser = async (id) => {
  const res = await pool.query(`DELETE FROM users WHERE id = $1`, [id]);
  return { affectedRows: res.rowCount };
};

// ============================================
// EXPORTS
// ============================================
module.exports = {
  pool,
  upsertHall, getAllHalls, getHallById, deleteHall, getTotalCapacity,
  insertStudent, bulkInsertStudents, getAllStudents, getStudentsGroupedBySubject,
  getTotalStudentCount, getStudentCountBySubject, clearStudents,
  bulkInsertAllocations, getAllAllocations, getAllocationsByHall, clearAllocations,
  bulkInsertUnallocated, getUnallocatedStudents,
  getSubjectPerHall, getHallSummary,
  insertAllocationLog, getLatestLog, getAllLogs,
  getAllUsers, getUserByUsername, createUser, deleteUser, updateUserPassword,
};
