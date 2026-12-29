const path = require('path');
const express = require('express');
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

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '3mb' }));
app.use(cookieParser());

app.use('/api/auth', authRoutes);
app.use('/api/absen', attendanceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));

app.use('/vendor/chart.umd.js', express.static(path.join(__dirname, '../node_modules/chart.js/dist/chart.umd.js')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, '../node_modules/leaflet/dist')));
app.get('/', (req, res) => res.redirect('/login.html'));
app.use(express.static(path.join(__dirname, '../public'), { extensions: ['html'] }));
app.use(errorHandler);

async function start() {
  try {
    await initDb();
    await seed();
    app.listen(env.port, () => {
      console.log(`Aplikasi Absensi berjalan di http://localhost:${env.port} (PostgreSQL/Supabase)`);
      console.log(`Demo Admin   : ${env.adminUsername} / ${env.adminPassword}`);
      console.log(`Demo Karyawan: ${env.demoUsername} / ${env.demoPassword}`);
    });
  } catch (err) {
    console.error('Gagal menginisialisasi database PostgreSQL:', err.message);
    process.exit(1);
  }
}

start();
