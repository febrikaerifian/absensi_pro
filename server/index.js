const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const { initDb } = require('./config/db');
const { seed } = require('./db/seed');
const { errorHandler } = require('./middleware/error');
const authRoutes = require('./routes/auth.routes');
const attendanceRoutes = require('./routes/attendance.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const leaveRoutes = require('./routes/leave.routes');
const adminRoutes = require('./routes/admin.routes');
const settingsRoutes = require('./routes/settings.routes');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

const extraOrigins = [env.renderExternalUrl, ...env.corsOrigins.split(',')]
  .map((origin) => String(origin || '').trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: [
    /^https?:\/\/localhost(:\d+)?$/,
    /^https?:\/\/127\.0\.0\.1(:\d+)?$/,
    /^https:\/\/[a-z0-9-]+\.onrender\.com$/i,
    /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i,
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i,
    ...extraOrigins
  ],
  credentials: true
}));
app.use(express.json({ limit: '3mb' }));
app.use(cookieParser());

let readyPromise = null;

function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await initDb();
      await seed();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

app.use('/api', (req, res, next) => {
  ensureReady().then(() => next()).catch(next);
});

app.get('/healthz', (req, res) => res.status(200).json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/absen', attendanceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));

app.use('/vendor/chart.umd.js', express.static(path.join(__dirname, '../node_modules/chart.js/dist/chart.umd.js')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, '../node_modules/leaflet/dist')));
app.get('/', (req, res) => res.redirect('/login.html'));
app.use(express.static(path.join(__dirname, '../public'), {
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.includes(`${path.sep}js${path.sep}`)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));
app.use(errorHandler);

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});

if (require.main === module) {
  ensureReady()
    .then(() => {
      app.listen(env.port, env.host, () => {
        console.log(`Aplikasi Absensi berjalan di http://${env.host}:${env.port} (PostgreSQL/Supabase)`);
        console.log(`Demo Admin   : ${env.adminUsername} / ${env.adminPassword}`);
        console.log(`Demo Karyawan: ${env.demoUsername} / ${env.demoPassword}`);
      });
    })
    .catch((err) => {
      console.error('Gagal menginisialisasi database PostgreSQL:', err.message);
      process.exit(1);
    });
}

module.exports = app;
