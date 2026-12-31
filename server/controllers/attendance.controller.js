const { query } = require('../config/db');
const { getSettings, publicSettings } = require('../config/settings');
const { AppError } = require('../middleware/error');
const { getLocalDate, formatLocalTime, computeLateness } = require('../utils/time');
const { validateGps, validateSelfie } = require('../utils/geo');

function serializeRecord(row, timeZone) {
  return {
    id: row.id,
    user_id: row.user_id,
    user_name: row.user_name || row.user_name_snapshot || null,
    user_username: row.user_username || row.user_username_snapshot || null,
    user_avatar: row.user_avatar || null,
    attendance_date: row.attendance_date,
    check_in_at: row.check_in_at,
    check_out_at: row.check_out_at,
    check_in_time: formatLocalTime(row.check_in_at, timeZone),
    check_out_time: formatLocalTime(row.check_out_at, timeZone),
    is_late: row.is_late,
    late_minutes: row.late_minutes,
    status: row.is_late ? 'terlambat' : 'hadir',
      note: row.note,
      check_in_address: row.check_in_address || null,
      check_out_address: row.check_out_address || null,
      selfie_in: row.selfie_in || null,
    selfie_out: row.selfie_out || null,
    check_in_latitude: row.check_in_latitude,
    check_in_longitude: row.check_in_longitude,
    check_in_gps_accuracy: row.check_in_gps_accuracy,
    check_in_distance_m: row.check_in_distance_m,
    check_out_latitude: row.check_out_latitude,
    check_out_longitude: row.check_out_longitude,
    check_out_gps_accuracy: row.check_out_gps_accuracy,
    check_out_distance_m: row.check_out_distance_m,
    shift_start_snapshot: row.shift_start_snapshot,
    shift_end_snapshot: row.shift_end_snapshot
  };
}

async function getMonthlySummary(userId, today, timeZone, annualLeaveQuota) {
  const monthPrefix = `${today.slice(0, 7)}-%`;
  const yearPrefix = `${today.slice(0, 4)}-%`;
  const attendance = await query(
    `SELECT
       COUNT(*)::int AS total_hadir,
       COUNT(*) FILTER (WHERE is_late = 1)::int AS terlambat
     FROM attendance_records
     WHERE user_id = $1 AND attendance_date LIKE $2`,
    [userId, monthPrefix]
  );
  const leaves = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'approved' AND type IN ('izin', 'sakit'))::int AS izin_cuti,
       COALESCE(SUM((end_date::date - start_date::date) + 1) FILTER (WHERE status = 'approved' AND type = 'cuti'), 0)::int AS cuti_terpakai
     FROM leave_requests
     WHERE user_id = $1 AND start_date LIKE $2`,
    [userId, yearPrefix]
  );
  const cutiTerpakai = leaves.rows[0].cuti_terpakai;
  return {
    total_hadir: attendance.rows[0].total_hadir,
    terlambat: attendance.rows[0].terlambat,
    izin_cuti: leaves.rows[0].izin_cuti,
    cuti_terpakai: cutiTerpakai,
    sisa_cuti: Math.max(0, annualLeaveQuota - cutiTerpakai),
    timezone: timeZone
  };
}

async function getTodayRecord(req, res, next) {
  try {
    const rawSettings = await getSettings();
    const settings = publicSettings(rawSettings);
    const timeZone = settings.timezone;
    const today = getLocalDate(new Date(), timeZone);

    const [recordResult, leaveResult, recentResult, monthly] = await Promise.all([
      query(
        `SELECT ar.*, u.avatar_url AS user_avatar
         FROM attendance_records ar
         LEFT JOIN users u ON u.id = ar.user_id
         WHERE ar.user_id = $1 AND ar.attendance_date = $2`,
        [req.user.id, today]
      ),
      query(
        `SELECT id, type, start_date, end_date, reason, status
         FROM leave_requests
         WHERE user_id = $1 AND status = 'approved' AND start_date <= $2 AND end_date >= $2
         LIMIT 1`,
        [req.user.id, today]
      ),
      query(
        `SELECT ar.*, u.avatar_url AS user_avatar
         FROM attendance_records ar
         LEFT JOIN users u ON u.id = ar.user_id
         WHERE ar.user_id = $1 ORDER BY ar.attendance_date DESC, ar.check_in_at DESC LIMIT 6`,
        [req.user.id]
      ),
      getMonthlySummary(req.user.id, today, timeZone, settings.annual_leave_quota)
    ]);

    res.json({
      date: today,
      settings,
      user: { id: req.user.id, name: req.user.name, username: req.user.username, role: req.user.role, avatar_url: req.user.avatar_url || null },
      record: recordResult.rows[0] ? serializeRecord(recordResult.rows[0], timeZone) : null,
      leave_today: leaveResult.rows[0] || null,
      monthly,
      recent: recentResult.rows.map((row) => serializeRecord(row, timeZone))
    });
  } catch (err) {
    next(err);
  }
}

async function checkIn(req, res, next) {
  try {
    const rawSettings = await getSettings();
    const settings = publicSettings(rawSettings);
    const timeZone = settings.timezone;
    const now = new Date();
    const today = getLocalDate(now, timeZone);

    const existing = await query(
      'SELECT id FROM attendance_records WHERE user_id = $1 AND attendance_date = $2',
      [req.user.id, today]
    );
    if (existing.rows.length) {
      throw new AppError(409, 'Anda sudah absen masuk hari ini');
    }

    const gps = validateGps(req.body && req.body.gps, rawSettings);
    if (gps.error) {
      throw new AppError(403, gps.error, gps.code ? { code: gps.code, distance_m: gps.distance_m, radius_m: gps.radius_m } : undefined);
    }
    const selfie = validateSelfie(req.body && req.body.selfie, rawSettings);
    if (selfie.error) {
      throw new AppError(400, selfie.error);
    }

    const checkInAt = now.toISOString();
    const { isLate, lateMinutes } = computeLateness(
      now,
      rawSettings.work_start_time,
      Number(rawSettings.late_tolerance_minutes),
      timeZone
    );
    const note = req.body && typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 255) : null;
    const address = req.body && typeof req.body.address === 'string' ? req.body.address.trim().slice(0, 300) : null;
    const userRow = await query('SELECT name, username FROM users WHERE id = $1', [req.user.id]);

    const { rows } = await query(
      `INSERT INTO attendance_records (
         user_id, attendance_date, check_in_at, is_late, late_minutes, note, check_in_address,
         selfie_in, check_in_latitude, check_in_longitude, check_in_gps_accuracy, check_in_distance_m,
         user_name_snapshot, user_username_snapshot, shift_start_snapshot, shift_end_snapshot
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING *`,
      [
        req.user.id,
        today,
        checkInAt,
        isLate,
        lateMinutes,
        note || null,
        address || null,
        selfie.value,
        gps.latitude,
        gps.longitude,
        gps.accuracy,
        gps.distance,
        userRow.rows[0].name,
        userRow.rows[0].username,
        rawSettings.work_start_time,
        rawSettings.work_end_time
      ]
    );
    res.status(201).json({ record: serializeRecord(rows[0], timeZone), gps_distance_m: gps.distance });
  } catch (err) {
    next(err);
  }
}

async function checkOut(req, res, next) {
  try {
    const rawSettings = await getSettings();
    const settings = publicSettings(rawSettings);
    const timeZone = settings.timezone;
    const today = getLocalDate(new Date(), timeZone);
    const { rows } = await query(
      'SELECT * FROM attendance_records WHERE user_id = $1 AND attendance_date = $2',
      [req.user.id, today]
    );
    const row = rows[0];
    if (!row) {
      throw new AppError(400, 'Anda belum absen masuk hari ini');
    }
    if (row.check_out_at) {
      throw new AppError(409, 'Anda sudah absen pulang hari ini');
    }

    const gps = validateGps(req.body && req.body.gps, rawSettings);
    if (gps.error) {
      throw new AppError(403, gps.error, gps.code ? { code: gps.code, distance_m: gps.distance_m, radius_m: gps.radius_m } : undefined);
    }
    const selfie = validateSelfie(req.body && req.body.selfie, rawSettings);
    if (selfie.error) {
      throw new AppError(400, selfie.error);
    }

    const now = new Date();
    const checkOutAt = now.toISOString();
    if (checkOutAt < row.check_in_at) {
      throw new AppError(400, 'Waktu absen pulang tidak valid');
    }

    const address = req.body && typeof req.body.address === 'string' ? req.body.address.trim().slice(0, 300) : null;
    const updated = await query(
      `UPDATE attendance_records
       SET check_out_at = $1,
           selfie_out = $2,
           check_out_address = $3,
           check_out_latitude = $4,
           check_out_longitude = $5,
           check_out_gps_accuracy = $6,
           check_out_distance_m = $7,
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [checkOutAt, selfie.value, address || null, gps.latitude, gps.longitude, gps.accuracy, gps.distance, row.id]
    );
    res.json({ record: serializeRecord(updated.rows[0], timeZone), gps_distance_m: gps.distance });
  } catch (err) {
    next(err);
  }
}

module.exports = { getTodayRecord, checkIn, checkOut, serializeRecord, getMonthlySummary };
