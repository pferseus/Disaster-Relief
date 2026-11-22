'use strict';

const path = require('path');
const { Pool } = require('pg');
const dotenv = require('dotenv');

// Load server/.env explicitly regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'disaster_relief',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[DB Pool Error]', err.message);
});

/**
 * Execute a single raw parameterized SQL query using the connection pool.
 * @param {string} text - Parameterized SQL statement ($1, $2, ...)
 * @param {Array} [params] - Bound parameter values
 */
async function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Acquire a dedicated client from the pool for explicit BEGIN/COMMIT/ROLLBACK transactions.
 */
async function getClient() {
  return pool.connect();
}

/**
 * Map PostgreSQL DBMS constraint/type error codes to clean HTTP status codes.
 * Preserves DBMS-level enforcement (PK, FK, UNIQUE, NOT NULL, CHECK).
 */
function mapPgError(err) {
  if (!err || !err.code) {
    return { status: 500, message: 'Internal server error.' };
  }

  switch (err.code) {
    case '23505': // unique_violation
      return {
        status: 409,
        code: err.code,
        constraint: err.constraint,
        message: `Duplicate value violates unique constraint (${err.constraint || 'UNIQUE'}).`,
        detail: err.detail,
      };
    case '23503': // foreign_key_violation
      return {
        status: 400,
        code: err.code,
        constraint: err.constraint,
        message: `Referenced record does not exist or cannot be removed (${err.constraint || 'FOREIGN KEY'}).`,
        detail: err.detail,
      };
    case '23514': // check_violation
      return {
        status: 400,
        code: err.code,
        constraint: err.constraint,
        message: `Value violates database check constraint (${err.constraint || 'CHECK'}).`,
        detail: err.detail,
      };
    case '23502': // not_null_violation
      return {
        status: 400,
        code: err.code,
        column: err.column,
        message: `Missing required value for field '${err.column || 'unknown'}' (NOT NULL).`,
      };
    case '22P02': // invalid_text_representation
    case '22007': // invalid_datetime_format
      return {
        status: 400,
        code: err.code,
        message: 'Invalid input syntax for integer, date, or timestamp parameter.',
      };
    default:
      return { status: 500, code: err.code, message: 'Database error occurred.' };
  }
}

module.exports = {
  pool,
  query,
  getClient,
  mapPgError,
};
