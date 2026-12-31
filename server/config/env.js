require('dotenv').config();

const env = {
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || '0.0.0.0',
  corsOrigins: process.env.CORS_ORIGINS || '',
  renderExternalUrl: process.env.RENDER_EXTERNAL_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-please-change-in-env-123456',
  databaseUrl: process.env.DATABASE_URL || '',
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  demoUsername: process.env.DEMO_USERNAME || 'karyawan',
  demoPassword: process.env.DEMO_PASSWORD || 'karyawan123',
  workStartTime: process.env.WORK_START_TIME || '08:00',
  workEndTime: process.env.WORK_END_TIME || '17:00',
  lateToleranceMinutes: Number(process.env.LATE_TOLERANCE_MINUTES) || 0,
  timezone: process.env.TIMEZONE || 'Asia/Jakarta',
  officeName: process.env.OFFICE_NAME || 'Kantor Pusat',
  officeLatitude: process.env.OFFICE_LATITUDE || '-6.2088',
  officeLongitude: process.env.OFFICE_LONGITUDE || '106.8456',
  geofenceRadiusM: process.env.GEOFENCE_RADIUS_M || '150'
};

module.exports = env;
