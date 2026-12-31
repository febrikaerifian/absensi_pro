const bcrypt = require('bcryptjs');
const { query, connect } = require('../config/db');
const { getSettings, publicSettings, publicBranding } = require('../config/settings');
const { AppError } = require('../middleware/error');
const { getLocalDate, formatLocalTime, formatLocalDateTime, parseTimeToMinutes, isValidTimeZone } = require('../utils/time');
const { buildCsv } = require('../utils/csv');
const { serializeRecord } = require('./attendance.controller');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,30}$/;
const EMPLOYEE_FIELDS = 'id, name, username, role, is_active, phone, position, avatar_url, created_at, updated_at';
const MONTH_NAMES_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function isValidDate(value) {
  if (!DATE_RE.test(String(value || ''))) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function cleanText(value, min, max, field, optional = false) {
  const text = String(value === undefined || value === null ? '' : value).trim();
  if (optional && text === '') return null;
  if (text.length < min || text.length > max) {
    throw new AppError(400, `${field} harus antara ${min}–${max} karakter`);
  }
  return text;
}

function validateUsername(value) {
  const username = String(value === undefined || value === null ? '' : value).trim();
  if (!USERNAME_RE.test(username)) {
    throw new AppError(400, 'Username 3–30 karakter, hanya huruf, angka, titik, underscore, atau strip');
  }
  return username;
}

function validateRole(value) {
  if (value !== 'admin' && value !== 'user') {
    throw new AppError(400, 'Role harus admin atau user');
  }
  return value;
}

function validateActive(value) {
  const num = Number(value);
  if (num !== 0 && num !== 1) {
    throw new AppError(400, 'is_active harus 0 atau 1');
  }
  return num;
}

function validateCoordinate(value, min, max, field) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new AppError(400, `${field} tidak valid`);
  }
  return num;
}

function validateCompanyLogo(value) {
  if (value === null || value === '') return '';
  const text = String(value).trim();
  if (!/^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(text)) {
    throw new AppError(400, 'Logo perusahaan harus berupa gambar PNG atau JPG yang valid');
  }
  if (text.length > 600000) {
    throw new AppError(400, 'Ukuran logo perusahaan terlalu besar (maksimal 450 KB)');
  }
  return text;
}

async function findEmployee(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, 'ID karyawan tidak valid');
  }
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [num]);
  const user = rows[0];
  if (!user) {
    throw new AppError(404, 'Karyawan tidak ditemukan');
  }
  return user;
}

function guardSelfLock(req, user, { role, isActive }) {
  if (req.user.id === user.id) {
    if (isActive === 0) {
      throw new AppError(400, 'Tidak dapat menonaktifkan akun sendiri');
    }
    if (role && role !== 'admin') {
      throw new AppError(400, 'Tidak dapat mengubah role admin sendiri');
    }
  }
}

async function listEmployees(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT ${EMPLOYEE_FIELDS}
       FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, id ASC`
    );
    res.json({ employees: rows });
  } catch (err) {
    next(err);
  }
}

async function createEmployee(req, res, next) {
  try {
    const body = req.body || {};
    const name = cleanText(body.name, 2, 100, 'Nama');
    const username = validateUsername(body.username);
    const password = cleanText(body.password, 6, 128, 'Password');
    const role = validateRole(body.role || 'user');
    const phone = cleanText(body.phone, 5, 30, 'No. telepon', true);
    const position = cleanText(body.position, 2, 80, 'Jabatan', true);

    const existing = await query('SELECT id FROM users WHERE username = $1', [username]);
    if (existing.rows.length) {
      throw new AppError(409, 'Username sudah digunakan');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await query(
      `INSERT INTO users (name, username, password_hash, role, is_active, phone, position)
       VALUES ($1, $2, $3, $4, 1, $5, $6)
       RETURNING ${EMPLOYEE_FIELDS}`,
      [name, username, passwordHash, role, phone, position]
    );
    res.status(201).json({ employee: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updateEmployee(req, res, next) {
  try {
    const user = await findEmployee(req.params.id);
    const body = req.body || {};
    const name = body.name !== undefined ? cleanText(body.name, 2, 100, 'Nama') : user.name;
    const username = body.username !== undefined ? validateUsername(body.username) : user.username;
    const role = body.role !== undefined ? validateRole(body.role) : user.role;
    const isActive = body.is_active !== undefined ? validateActive(body.is_active) : user.is_active;
    const phone = body.phone !== undefined ? cleanText(body.phone, 5, 30, 'No. telepon', true) : user.phone;
    const position = body.position !== undefined ? cleanText(body.position, 2, 80, 'Jabatan', true) : user.position;
    const passwordHash =
      body.password !== undefined && body.password !== ''
        ? await bcrypt.hash(cleanText(body.password, 6, 128, 'Password'), 10)
        : user.password_hash;

    guardSelfLock(req, user, { role, isActive });

    const duplicate = await query('SELECT id FROM users WHERE username = $1 AND id != $2', [username, user.id]);
    if (duplicate.rows.length) {
      throw new AppError(409, 'Username sudah digunakan');
    }

    const { rows } = await query(
      `UPDATE users
       SET name = $1, username = $2, role = $3, is_active = $4, password_hash = $5,
           phone = $6, position = $7, updated_at = NOW()
       WHERE id = $8
       RETURNING ${EMPLOYEE_FIELDS}`,
      [name, username, role, isActive, passwordHash, phone, position, user.id]
    );
    res.json({ employee: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function setEmployeeStatus(req, res, next) {
  try {
    const user = await findEmployee(req.params.id);
    const isActive = validateActive((req.body || {}).is_active);
    guardSelfLock(req, user, { isActive });
    const { rows } = await query(
      `UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING ${EMPLOYEE_FIELDS}`,
      [isActive, user.id]
    );
    res.json({ employee: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deleteEmployee(req, res, next) {
  try {
    const user = await findEmployee(req.params.id);
    if (req.user.id === user.id) {
      throw new AppError(400, 'Tidak dapat menghapus akun sendiri');
    }
    if (user.role === 'admin') {
      throw new AppError(400, 'Akun admin tidak dapat dihapus');
    }
    await query('DELETE FROM users WHERE id = $1', [user.id]);
    res.json({ ok: true, id: user.id });
  } catch (err) {
    next(err);
  }
}

function buildFilter(queryParams) {
  const clauses = [];
  const params = [];
  const { from, to, user_id } = queryParams || {};

  if (from !== undefined && from !== '') {
    if (!isValidDate(from)) throw new AppError(400, 'Format tanggal from tidak valid (YYYY-MM-DD)');
    params.push(from);
    clauses.push(`a.attendance_date >= $${params.length}`);
  }
  if (to !== undefined && to !== '') {
    if (!isValidDate(to)) throw new AppError(400, 'Format tanggal to tidak valid (YYYY-MM-DD)');
    params.push(to);
    clauses.push(`a.attendance_date <= $${params.length}`);
  }
  if (user_id !== undefined && user_id !== '') {
    const id = Number(user_id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError(400, 'user_id tidak valid');
    params.push(id);
    clauses.push(`a.user_id = $${params.length}`);
  }

  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

async function getFilteredRecords(queryParams) {
  const settings = await getSettings();
  const { where, params } = buildFilter(queryParams);
  const { rows } = await query(
    `SELECT a.*,
            COALESCE(u.name, a.user_name_snapshot) AS user_name,
            COALESCE(u.username, a.user_username_snapshot) AS user_username,
            u.position AS user_position,
            u.avatar_url AS user_avatar
     FROM attendance_records a
     LEFT JOIN users u ON u.id = a.user_id
     ${where}
     ORDER BY a.attendance_date DESC, a.check_in_at DESC, user_name ASC
     LIMIT 200`,
    params
  );
  return { rows, settings };
}

function summarize(rows) {
  let tepatWaktu = 0;
  let terlambat = 0;
  let sudahPulang = 0;
  let totalLateMinutes = 0;
  for (const row of rows) {
    if (row.is_late) {
      terlambat += 1;
      totalLateMinutes += row.late_minutes;
    } else {
      tepatWaktu += 1;
    }
    if (row.check_out_at) sudahPulang += 1;
  }
  return {
    total: rows.length,
    tepat_waktu: tepatWaktu,
    terlambat,
    sudah_pulang: sudahPulang,
    belum_pulang: rows.length - sudahPulang,
    total_late_minutes: totalLateMinutes
  };
}

async function recap(req, res, next) {
  try {
    const { rows, settings } = await getFilteredRecords(req.query);
    const timeZone = settings.timezone;
    res.json({
      filters: {
        from: req.query.from || null,
        to: req.query.to || null,
        user_id: req.query.user_id ? Number(req.query.user_id) : null
      },
      settings: publicSettings(settings),
      summary: summarize(rows),
      records: rows.map((row) => ({ ...serializeRecord(row, timeZone), user_position: row.user_position }))
    });
  } catch (err) {
    next(err);
  }
}

async function exportCsv(req, res, next) {
  try {
    const { rows, settings } = await getFilteredRecords(req.query);
    const timeZone = settings.timezone;
    const headers = [
      'Tanggal',
      'Nama',
      'Username',
      'Jabatan',
      'Jam Masuk (WIB)',
      'Jam Pulang (WIB)',
      'Status',
      'Terlambat',
      'Menit Terlambat',
      'Status GPS',
      'Jarak Masuk (m)',
      'Koordinat Masuk',
      'Alamat Masuk',
      'Jarak Pulang (m)',
      'Koordinat Pulang',
      'Alamat Pulang',
      'Shift',
      'Catatan'
    ];
    const csvRows = rows.map((row) => [
      row.attendance_date,
      row.user_name || '',
      row.user_username || '',
      row.user_position || '',
      formatLocalTime(row.check_in_at, timeZone),
      formatLocalTime(row.check_out_at, timeZone) || '',
      row.check_out_at ? 'Selesai' : 'Belum Pulang',
      row.is_late ? 'Ya' : 'Tidak',
      row.late_minutes,
      row.check_in_distance_m !== null ? 'Dalam Radius' : 'Tidak Tercatat',
      row.check_in_distance_m !== null ? row.check_in_distance_m : '',
      row.check_in_latitude !== null ? `${row.check_in_latitude}, ${row.check_in_longitude}` : '',
      row.check_in_address || '',
      row.check_out_distance_m !== null ? row.check_out_distance_m : '',
      row.check_out_latitude !== null ? `${row.check_out_latitude}, ${row.check_out_longitude}` : '',
      row.check_out_address || '',
      `${row.shift_start_snapshot || settings.work_start_time}-${row.shift_end_snapshot || settings.work_end_time}`,
      row.note || ''
    ]);
    const from = req.query.from || 'all';
    const to = req.query.to || 'all';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rekap-absensi-${from}-${to}.csv"`);
    res.send(buildCsv(headers, csvRows));
  } catch (err) {
    next(err);
  }
}

async function getSettingsController(req, res, next) {
  try {
    res.json({ settings: publicSettings(await getSettings()) });
  } catch (err) {
    next(err);
  }
}

async function updateSettings(req, res, next) {
  let client = null;
  try {
    const body = req.body || {};
    const current = await getSettings();
    const choices = {
      work_start_time: body.work_start_time !== undefined ? String(body.work_start_time).trim() : current.work_start_time,
      work_end_time: body.work_end_time !== undefined ? String(body.work_end_time).trim() : current.work_end_time,
      late_tolerance_minutes: body.late_tolerance_minutes !== undefined ? body.late_tolerance_minutes : current.late_tolerance_minutes,
      timezone: body.timezone !== undefined ? String(body.timezone).trim() : current.timezone,
      office_name: body.office_name !== undefined ? cleanText(body.office_name, 2, 80, 'Nama kantor') : current.office_name,
      office_latitude: body.office_latitude !== undefined ? validateCoordinate(body.office_latitude, -90, 90, 'Latitude kantor') : current.office_latitude,
      office_longitude: body.office_longitude !== undefined ? validateCoordinate(body.office_longitude, -180, 180, 'Longitude kantor') : current.office_longitude,
      geofence_radius_m: body.geofence_radius_m !== undefined ? validateCoordinate(body.geofence_radius_m, 10, 10000, 'Radius geofence') : current.geofence_radius_m,
      require_gps: body.require_gps !== undefined ? (body.require_gps ? '1' : '0') : current.require_gps,
      require_selfie: body.require_selfie !== undefined ? (body.require_selfie ? '1' : '0') : current.require_selfie,
      annual_leave_quota: Number(
        body.annual_leave_quota !== undefined
          ? validateCoordinate(body.annual_leave_quota, 0, 365, 'Kuota cuti')
          : current.annual_leave_quota
      ),
      company_name: body.company_name !== undefined ? cleanText(body.company_name, 2, 100, 'Nama perusahaan') : current.company_name,
      company_subtitle: body.company_subtitle !== undefined ? cleanText(body.company_subtitle, 2, 120, 'Subjudul perusahaan') : current.company_subtitle,
      company_logo: body.company_logo !== undefined ? validateCompanyLogo(body.company_logo) : (current.company_logo || '')
    };

    if (parseTimeToMinutes(choices.work_start_time) === null) {
      throw new AppError(400, 'Format jam masuk harus HH:mm');
    }
    if (parseTimeToMinutes(choices.work_end_time) === null) {
      throw new AppError(400, 'Format jam pulang harus HH:mm');
    }
    const tolerance = Number(choices.late_tolerance_minutes);
    if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 240) {
      throw new AppError(400, 'Toleransi keterlambatan harus bilangan bulat 0–240 menit');
    }
    if (!isValidTimeZone(choices.timezone)) {
      throw new AppError(400, 'Timezone tidak valid');
    }
    if (!Number.isInteger(choices.annual_leave_quota)) {
      throw new AppError(400, 'Kuota cuti harus bilangan bulat 0–365');
    }

    client = await connect();
    await client.query('BEGIN');
    for (const [key, value] of Object.entries(choices)) {
      await client.query(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, String(value)]
      );
    }
    await client.query('COMMIT');
    res.json({ settings: publicSettings({ ...current, ...choices }) });
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch {}
    }
    next(err);
  } finally {
    if (client) client.release();
  }
}

function resolveMonthPeriod(queryParams, timeZone) {
  const today = getLocalDate(new Date(), timeZone || 'Asia/Jakarta');
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));

  if (queryParams.month !== undefined && queryParams.month !== '') {
    const rawMonth = String(queryParams.month).trim();
    if (/^\d{4}-\d{2}$/.test(rawMonth)) {
      year = Number(rawMonth.slice(0, 4));
      month = Number(rawMonth.slice(5, 7));
    } else {
      month = Number(rawMonth);
    }
  }
  if (queryParams.year !== undefined && queryParams.year !== '') {
    year = Number(queryParams.year);
  }

  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new AppError(400, 'Parameter bulan/tahun tidak valid (bulan 1–12, tahun 2000–2100)');
  }

  const monthStr = String(month).padStart(2, '0');
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    year,
    month,
    month_key: `${year}-${monthStr}`,
    start_date: `${year}-${monthStr}-01`,
    end_date: `${year}-${monthStr}-${String(daysInMonth).padStart(2, '0')}`,
    days_in_month: daysInMonth,
    label: `${MONTH_NAMES_ID[month - 1]} ${year}`
  };
}

function leaveDaysInRange(leave, startDate, endDate) {
  const start = leave.start_date > startDate ? leave.start_date : startDate;
  const end = leave.end_date < endDate ? leave.end_date : endDate;
  if (end < start) return 0;
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
}

async function monthlyRecap(req, res, next) {
  try {
    const settings = await getSettings();
    const period = resolveMonthPeriod(req.query || {}, settings.timezone);
    const [usersResult, attendanceResult, leavesResult] = await Promise.all([
      query(
        `SELECT u.id, u.name, u.username, u.position, u.role, u.avatar_url
         FROM users u
         WHERE u.role = 'user' OR EXISTS (
           SELECT 1 FROM attendance_records a
           WHERE a.user_id = u.id AND a.attendance_date >= $1 AND a.attendance_date <= $2
         )
         ORDER BY u.name ASC, u.id ASC`,
        [period.start_date, period.end_date]
      ),
      query(
        `SELECT user_id, is_late, late_minutes
         FROM attendance_records
         WHERE attendance_date >= $1 AND attendance_date <= $2 AND user_id IS NOT NULL`,
        [period.start_date, period.end_date]
      ),
      query(
        `SELECT user_id, type, start_date, end_date
         FROM leave_requests
         WHERE status = 'approved' AND start_date <= $2 AND end_date >= $1`,
        [period.start_date, period.end_date]
      )
    ]);

    const byUser = new Map();
    for (const u of usersResult.rows) {
      byUser.set(Number(u.id), {
        user_id: u.id,
        name: u.name,
        username: u.username,
        position: u.position,
        avatar_url: u.avatar_url || null,
        total_hadir: 0,
        tepat_waktu: 0,
        terlambat: 0,
        total_late_minutes: 0,
        izin: 0,
        sakit: 0,
        cuti: 0,
        izin_cuti: 0,
        total_izin_cuti: 0
      });
    }

    for (const record of attendanceResult.rows) {
      const entry = byUser.get(Number(record.user_id));
      if (!entry) continue;
      entry.total_hadir += 1;
      if (Number(record.is_late) === 1) {
        entry.terlambat += 1;
        entry.total_late_minutes += Number(record.late_minutes) || 0;
      } else {
        entry.tepat_waktu += 1;
      }
    }

    for (const leave of leavesResult.rows) {
      const entry = byUser.get(Number(leave.user_id));
      if (!entry) continue;
      const days = leaveDaysInRange(leave, period.start_date, period.end_date);
      if (days <= 0) continue;
      if (leave.type === 'sakit') entry.sakit += days;
      else if (leave.type === 'cuti') entry.cuti += days;
      else entry.izin += days;
      entry.izin_cuti += days;
      entry.total_izin_cuti += days;
    }

    const rows = Array.from(byUser.values());
    const summary = rows.reduce((acc, row) => {
      acc.employee_count += 1;
      acc.total_hadir += row.total_hadir;
      acc.tepat_waktu += row.tepat_waktu;
      acc.terlambat += row.terlambat;
      acc.total_late_minutes += row.total_late_minutes;
      acc.izin_cuti += row.izin_cuti;
      acc.total_izin_cuti += row.total_izin_cuti;
      return acc;
    }, {
      employee_count: 0,
      total_hadir: 0,
      tepat_waktu: 0,
      terlambat: 0,
      total_late_minutes: 0,
      izin_cuti: 0,
      total_izin_cuti: 0
    });

    res.json({
      period,
      branding: publicBranding(settings),
      office_name: settings.office_name,
      settings: publicSettings(settings),
      summary,
      rows
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listEmployees,
  createEmployee,
  updateEmployee,
  setEmployeeStatus,
  deleteEmployee,
  recap,
  monthlyRecap,
  exportCsv,
  getSettings: getSettingsController,
  updateSettings
};
