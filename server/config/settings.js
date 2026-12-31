const { query } = require('./db');
const env = require('./env');

const DEFAULTS = {
  work_start_time: env.workStartTime,
  work_end_time: env.workEndTime,
  late_tolerance_minutes: String(env.lateToleranceMinutes),
  timezone: env.timezone,
  office_name: env.officeName,
  office_latitude: env.officeLatitude,
  office_longitude: env.officeLongitude,
  geofence_radius_m: String(env.geofenceRadiusM),
  require_gps: '1',
  require_selfie: '1',
  annual_leave_quota: '12',
  company_name: 'Absensi Pro',
  company_subtitle: 'Sistem Kehadiran Digital',
  company_logo: ''
};

async function getSettings() {
  const { rows } = await query('SELECT key, value FROM settings');
  return { ...DEFAULTS, ...Object.fromEntries(rows.map((row) => [row.key, row.value])) };
}

async function getActiveLocations() {
  const { rows } = await query('SELECT id, name, latitude, longitude, radius_m FROM office_locations WHERE is_active = 1 ORDER BY id');
  if (rows.length) {
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      radius_m: Number(r.radius_m)
    }));
  }
  const settings = await getSettings();
  return [{
    id: 1,
    name: settings.office_name || 'Kantor Pusat',
    latitude: Number(settings.office_latitude) || -6.2088,
    longitude: Number(settings.office_longitude) || 106.8456,
    radius_m: Number(settings.geofence_radius_m) || 150
  }];
}

function publicSettings(settings, locations = []) {
  return {
    work_start_time: settings.work_start_time,
    work_end_time: settings.work_end_time,
    late_tolerance_minutes: Number(settings.late_tolerance_minutes),
    timezone: settings.timezone,
    office_name: settings.office_name,
    office_latitude: Number(settings.office_latitude),
    office_longitude: Number(settings.office_longitude),
    geofence_radius_m: Number(settings.geofence_radius_m),
    require_gps: settings.require_gps !== '0',
    require_selfie: settings.require_selfie !== '0',
    annual_leave_quota: Number(settings.annual_leave_quota),
    company_name: settings.company_name || 'Absensi Pro',
    company_subtitle: settings.company_subtitle || 'Sistem Kehadiran Digital',
    company_logo: settings.company_logo || '',
    locations
  };
}

function publicBranding(settings) {
  return {
    company_name: settings.company_name || 'Absensi Pro',
    company_subtitle: settings.company_subtitle || 'Sistem Kehadiran Digital',
    company_logo: settings.company_logo || ''
  };
}

module.exports = { getSettings, getActiveLocations, publicSettings, publicBranding, DEFAULTS };
