const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const env = require('./env');

const databaseUrl = String(env.databaseUrl || '').trim();

if (!databaseUrl) {
  throw new Error('DATABASE_URL wajib diisi. Di Vercel: Project Settings > Environment Variables.');
}

if (!/^postgres(ql)?:\/\//i.test(databaseUrl)) {
  throw new Error('DATABASE_URL tidak valid. Gunakan connection string PostgreSQL Supabase (harus diawali postgresql://), bukan URL https:// project.');
}

try {
  const parsed = new URL(databaseUrl);
  if (!parsed.hostname || parsed.hostname === 'https' || parsed.hostname === 'http') {
    throw new Error('Hostname database tidak valid');
  }
} catch (err) {
  if (err.message === 'Hostname database tidak valid') {
    throw new Error('DATABASE_URL tidak valid: hostname database salah. Pastikan formatnya postgresql://USER:PASSWORD@HOST:5432/postgres (tanpa menempelkan https:// di dalamnya).');
  }
  throw new Error('DATABASE_URL tidak valid. Salin dari Supabase > Connect > Connection string (URI), lalu tempel apa adanya.');
}

const pool = new Pool({
  connectionString: databaseUrl,
  connectionString: env.databaseUrl,
  ssl: { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
  query_timeout: 30000,
  statement_timeout: 30000
});

pool.on('error', (err) => {
  console.error('PostgreSQL pool idle client error (koneksi dilepas):', err.message);
});

async function query(text, params = []) {
  return pool.query(text, params);
}

async function connect() {
  return pool.connect();
}

function splitStatements(sql) {
  const statements = [];
  let current = '';
  let inDollarQuote = false;
  for (let i = 0; i < sql.length; i++) {
    if (sql[i] === '$' && sql.slice(i, i + 2) === '$$') {
      inDollarQuote = !inDollarQuote;
      current += '$$';
      i += 1;
      continue;
    }
    if (!inDollarQuote && sql[i] === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += sql[i];
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function initDb() {
  const schema = fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8');
  for (const statement of splitStatements(schema)) {
    await pool.query(statement);
  }
}

module.exports = { pool, query, connect, initDb };
