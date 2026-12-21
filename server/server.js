'use strict';

require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');

const PORT = Number(process.env.PORT) || 4000;
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 16) {
  console.error('FATAL: Set a strong JWT_SECRET (min 16 chars) in server/.env');
  process.exit(1);
}

const allowedOrigins = String(process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    origin(origin, cb) {
      // Allow same-origin, curl, mobile webviews, or explicitly allowed origins (including file:// "null")
      if (!origin || origin === 'null' || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      return cb(new Error('Origin not allowed by CORS'));
    },
    credentials: false,
  })
);
app.use(express.json({ limit: '5mb' }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again in 15 minutes.' },
});

const DB_NAME = process.env.DB_NAME || 'pennywise';
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_SSL = process.env.DB_SSL === 'true';
const DB_SSL_CA = process.env.DB_SSL_CA ? process.env.DB_SSL_CA.replace(/\\n/g, '\n') : undefined;
const isLocalDb = DB_HOST === '127.0.0.1' || DB_HOST === 'localhost' || DB_HOST === '::1';

const dbBaseConfig = {
  host: DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  ssl: DB_SSL ? (DB_SSL_CA ? { ca: DB_SSL_CA, rejectUnauthorized: true } : { rejectUnauthorized: true }) : undefined,
  // Required by MySQL 8+ caching_sha2_password on non-TLS local loopback connections
  allowPublicKeyRetrieval: !DB_SSL && isLocalDb,
  timezone: 'Z',
};

const pool = mysql.createPool({
  ...dbBaseConfig,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

function toMysqlDateTime(isoStr) {
  const dt = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 23).replace('T', ' ');
  return dt.toISOString().slice(0, 23).replace('T', ' ');
}

function toIso(val) {
  if (!val) return new Date().toISOString();
  const dt = val instanceof Date ? val : new Date(String(val).replace(' ', 'T') + (String(val).endsWith('Z') ? '' : 'Z'));
  return Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
}

function parseJson(val) {
  if (val && typeof val === 'object') return val;
  try { return JSON.parse(String(val || '{}')); } catch { return {}; }
}

function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = { id: payload.sub, email: payload.email };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function sanitizeSettings(raw) {
  const copy = raw && typeof raw === 'object' ? { ...raw } : {};
  // Device PIN hash stays strictly local on each device
  delete copy.security;
  return copy;
}

function mergeRecords(localArr, remoteRows, deletedIds) {
  const deletedSet = new Set(Array.isArray(deletedIds) ? deletedIds : []);
  const remoteDeleted = new Set();
  const merged = new Map();

  for (const row of remoteRows) {
    if (row.deleted) {
      remoteDeleted.add(row.id);
      continue;
    }
    const obj = parseJson(row.data);
    merged.set(row.id, { ...obj, id: row.id, updatedAt: toIso(row.updated_at) });
  }

  for (const item of Array.isArray(localArr) ? localArr : []) {
    if (!item || !item.id || deletedSet.has(item.id) || remoteDeleted.has(item.id)) continue;
    const existing = merged.get(item.id);
    if (!existing) {
      merged.set(item.id, item);
    } else {
      const localTs = Date.parse(item.updatedAt || item.createdAt || 0) || 0;
      const remoteTs = Date.parse(existing.updatedAt || existing.createdAt || 0) || 0;
      if (localTs > remoteTs) merged.set(item.id, item);
    }
  }

  return Array.from(merged.values());
}

async function initSchema() {
  // Ensure database exists first when user has global CREATE privilege (no-op if DB already exists / scoped user)
  if (/^[a-zA-Z0-9_]+$/.test(DB_NAME)) {
    let adminConn;
    try {
      adminConn = await mysql.createConnection(dbBaseConfig);
      await adminConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      if (err.code !== 'ER_DBACCESS_DENIED_ERROR' && err.code !== 'ER_ACCESS_DENIED_ERROR') {
        throw err;
      }
    } finally {
      if (adminConn) await adminConn.end();
    }
  }

  const schemaPath = path.join(__dirname, 'schema.sql');
  if (!fs.existsSync(schemaPath)) return;
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const statements = sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/--.*$/gm, '').trim())
    .filter(Boolean);
  for (const stmt of statements) {
    await pool.query(stmt);
  }
  console.log(`MySQL schema verified (${DB_NAME}).`);
}

// --- Routes ---

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ ok: true, database: 'mysql', timestamp: new Date().toISOString() });
  } catch (err) {
    console.error('Health check failed:', err.message);
    return res.status(503).json({ ok: false, error: 'Database unreachable' });
  }
});

app.post('/api/auth/signup', authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const name = String(req.body.name || '').trim().slice(0, 120);

    if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

    const [existing] = await pool.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing.length > 0) return res.status(409).json({ error: 'An account with this email already exists.' });

    const id = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.execute(
      'INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)',
      [id, email, passwordHash, name]
    );

    const user = { id, email, name };
    return res.status(201).json({ token: signToken(user), user });
  } catch (err) {
    console.error('Signup error:', err.message);
    return res.status(500).json({ error: 'Could not create account.' });
  }
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const [rows] = await pool.execute(
      'SELECT id, email, name, password_hash FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (rows.length === 0) return res.status(401).json({ error: 'Invalid email or password.' });

    const match = await bcrypt.compare(password, rows[0].password_hash);
    if (!match) return res.status(401).json({ error: 'Invalid email or password.' });

    const user = { id: rows[0].id, email: rows[0].email, name: rows[0].name || '' };
    return res.json({ token: signToken(user), user });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Could not sign in.' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, email, name, created_at FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (rows.length === 0) return res.status(401).json({ error: 'Account not found.' });
    return res.json({ user: rows[0] });
  } catch (err) {
    console.error('Auth me error:', err.message);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

app.post('/api/auth/change-password', requireAuth, authLimiter, async (req, res) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });

    const [rows] = await pool.execute('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

    const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: 'Current password is incorrect.' });

    const hash = await bcrypt.hash(newPassword, 12);
    await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Change password error:', err.message);
    return res.status(500).json({ error: 'Could not update password.' });
  }
});

// Atomic transactional sync (Pull + Tombstones + Last-Write-Wins Merge + Upsert)
app.post('/api/sync', requireAuth, async (req, res) => {
  const userId = req.user.id;
  const body = req.body || {};
  const dirty = Boolean(body.dirty);
  const deletedLoans = Array.isArray(body.deletedLoans) ? body.deletedLoans : [];
  const deletedPayments = Array.isArray(body.deletedPayments) ? body.deletedPayments : [];
  const deletedReminders = Array.isArray(body.deletedReminders) ? body.deletedReminders : [];
  const nowIso = new Date().toISOString();
  const nowSql = toMysqlDateTime(nowIso);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Apply local delete tombstones
    for (const id of deletedLoans) {
      await conn.execute(
        `INSERT INTO pw_loans (user_id, id, data, updated_at, deleted)
         VALUES (?, ?, '{}', ?, 1)
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at), deleted = 1`,
        [userId, String(id), nowSql]
      );
    }
    for (const id of deletedPayments) {
      await conn.execute(
        `INSERT INTO pw_payments (user_id, id, loan_id, data, updated_at, deleted)
         VALUES (?, ?, '', '{}', ?, 1)
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at), deleted = 1`,
        [userId, String(id), nowSql]
      );
    }
    for (const id of deletedReminders) {
      await conn.execute(
        `INSERT INTO pw_reminders (user_id, id, loan_id, data, updated_at, deleted)
         VALUES (?, ?, '', '{}', ?, 1)
         ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at), deleted = 1`,
        [userId, String(id), nowSql]
      );
    }

    // 2. Pull existing remote rows scoped strictly to userId
    const [remoteLoans] = await conn.execute('SELECT id, data, updated_at, deleted FROM pw_loans WHERE user_id = ?', [userId]);
    const [remotePayments] = await conn.execute('SELECT id, loan_id, data, updated_at, deleted FROM pw_payments WHERE user_id = ?', [userId]);
    const [remoteReminders] = await conn.execute('SELECT id, loan_id, data, updated_at, deleted FROM pw_reminders WHERE user_id = ?', [userId]);
    const [remoteSettingsRows] = await conn.execute('SELECT data, updated_at FROM pw_settings WHERE user_id = ? LIMIT 1', [userId]);

    // 3. Merge local + remote (last-write-wins)
    const mergedLoans = mergeRecords(body.loans, remoteLoans, deletedLoans);
    const mergedPayments = mergeRecords(body.payments, remotePayments, deletedPayments);
    const mergedReminders = mergeRecords(body.reminders, remoteReminders, deletedReminders);

    let mergedSettings = sanitizeSettings(body.settings);
    const remoteSettingsRow = remoteSettingsRows[0];
    if (remoteSettingsRow && !dirty) {
      mergedSettings = { ...mergedSettings, ...sanitizeSettings(parseJson(remoteSettingsRow.data)) };
    }

    // 4. Upsert merged records when dirty or remote is empty
    if (dirty || remoteLoans.length === 0) {
      for (const l of mergedLoans) {
        await conn.execute(
          `INSERT INTO pw_loans (user_id, id, data, updated_at, deleted)
           VALUES (?, ?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at), deleted = 0`,
          [userId, String(l.id), JSON.stringify(l), toMysqlDateTime(l.updatedAt || nowIso)]
        );
      }
    }
    if (dirty || remotePayments.length === 0) {
      for (const p of mergedPayments) {
        await conn.execute(
          `INSERT INTO pw_payments (user_id, id, loan_id, data, updated_at, deleted)
           VALUES (?, ?, ?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE loan_id = VALUES(loan_id), data = VALUES(data), updated_at = VALUES(updated_at), deleted = 0`,
          [userId, String(p.id), String(p.loanId || ''), JSON.stringify(p), toMysqlDateTime(p.updatedAt || nowIso)]
        );
      }
    }
    if (dirty || remoteReminders.length === 0) {
      for (const r of mergedReminders) {
        await conn.execute(
          `INSERT INTO pw_reminders (user_id, id, loan_id, data, updated_at, deleted)
           VALUES (?, ?, ?, ?, ?, 0)
           ON DUPLICATE KEY UPDATE loan_id = VALUES(loan_id), data = VALUES(data), updated_at = VALUES(updated_at), deleted = 0`,
          [userId, String(r.id), String(r.loanId || ''), JSON.stringify(r), toMysqlDateTime(r.updatedAt || nowIso)]
        );
      }
    }
    if (dirty || !remoteSettingsRow) {
      await conn.execute(
        `INSERT INTO pw_settings (user_id, data, updated_at)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)`,
        [userId, JSON.stringify(mergedSettings), nowSql]
      );
    }

    await conn.commit();
    return res.json({
      ok: true,
      syncedAt: nowIso,
      loans: mergedLoans,
      payments: mergedPayments,
      reminders: mergedReminders,
      settings: mergedSettings,
    });
  } catch (err) {
    await conn.rollback();
    console.error('Sync error:', err.message);
    return res.status(500).json({ error: 'Sync failed. Please try again.' });
  } finally {
    conn.release();
  }
});

initSchema()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`PennyWise MySQL API running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize MySQL schema:', err.message);
    process.exit(1);
  });
