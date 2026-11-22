'use strict';

const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { query } = require('./db');

const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const municipalitiesRoutes = require('./routes/municipalities');
const goodsRoutes = require('./routes/goods');
const batchesRoutes = require('./routes/batches');
const dispatchesRoutes = require('./routes/dispatches');
const reportsRoutes = require('./routes/reports');
const auditLogsRoutes = require('./routes/auditLogs');

const app = express();
const CLIENT_DIR = path.resolve(__dirname, '../../client');

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:4000',
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Health check endpoint verifying PostgreSQL connectivity
app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1 AS ok');
    return res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    return res.status(503).json({ status: 'error', database: 'disconnected', detail: err.message });
  }
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/municipalities', municipalitiesRoutes);
app.use('/api/goods', goodsRoutes);
app.use('/api/batches', batchesRoutes);
app.use('/api/dispatches', dispatchesRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/audit-logs', auditLogsRoutes);

// 404 JSON handler strictly for unknown /api/* endpoints
app.use('/api', (req, res) => {
  return res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Serve frontend SPA statically from /client on the same port
app.use(express.static(CLIENT_DIR));
app.get('*', (_req, res) => {
  return res.sendFile(path.join(CLIENT_DIR, 'index.html'));
});

// Centralized fallback error handler (e.g., malformed JSON body)
app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request body.' });
  }
  console.error('[Unhandled Server Error]', err);
  return res.status(500).json({ error: 'Internal server error.' });
});

module.exports = app;
