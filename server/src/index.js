'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('./app');
const { pool } = require('./db');

const PORT = Number(process.env.PORT || 4000);

const server = app.listen(PORT, () => {
  console.log(`[Disaster Relief API] Listening on http://localhost:${PORT}`);
});

async function shutdown(signal) {
  console.log(`[Disaster Relief API] Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
