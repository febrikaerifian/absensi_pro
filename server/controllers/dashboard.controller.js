const { query } = require('../config/db');
const { getSettings, publicSettings } = require('../config/settings');
const { getLocalDate } = require('../utils/time');
const { getMonthlySummary, serializeRecord } = require('./attendance.controller');

function listDays(endDate, count, timeZone) {
  const days = [];
  const base = new Date(`${endDate}T12:00:00Z`);
  for (let i = count - 1; i >= 0; i--) {
    const day = new Date(base.getTime() - i * 86400000);
    days.push(getLocalDate(day, timeZone));
  }
  return days;
}

function countLeaveDays(leave, date) {
  if (leave.start_date <= date && leave.end_date >= date) return 1;
  return 0;
}

async function getDashboard(req, res, next) {
  try {
    const rawSettings = await getSettings();
    const settings = publicSettings(rawSettings);
    const timeZone = settings.timezone;
    const period = req.query.period === 'month' ? 'month' : 'week';
    const dayCount = period === 'month' ? 30 : 7;
    const today = getLocalDate(new Date(), timeZone);
    const days = listDays(today, dayCount, timeZone);
    const firstDate = days[0];
    const isAdmin = req.user.role === 'admin';
    const attendanceParams = isAdmin ? [firstDate] : [firstDate, req.user.id];
    const additionalAttendanceWhere = isAdmin ? '' : ' AND user_id = $2';

    const [attendanceRows, leaveRows, monthly, recentRows] = await Promise.all([
      query(
        `SELECT user_id, attendance_date, is_late
         FROM attendance_records
         WHERE attendance_date >= $1${additionalAttendanceWhere}`,
        attendanceParams
      ),
      query(
        `SELECT user_id, start_date, end_date
         FROM leave_requests
         WHERE status = 'approved' AND end_date >= $1${additionalAttendanceWhere}`,
        attendanceParams
      ),
      getMonthlySummary(req.user.id, today, timeZone, settings.annual_leave_quota),
      isAdmin
        ? query(
            `SELECT ar.*, u.name AS user_name, u.username AS user_username, u.avatar_url AS user_avatar
             FROM attendance_records ar
             LEFT JOIN users u ON u.id = ar.user_id
             ORDER BY ar.attendance_date DESC, ar.check_in_at DESC
             LIMIT 8`
          )
        : query(
            `SELECT ar.*, u.name AS user_name, u.username AS user_username, u.avatar_url AS user_avatar
             FROM attendance_records ar
             LEFT JOIN users u ON u.id = ar.user_id
             WHERE ar.user_id = $1
             ORDER BY ar.attendance_date DESC, ar.check_in_at DESC
             LIMIT 8`,
            [req.user.id]
          )
    ]);

    const chart = days.map((date) => {
      const dayAttendance = attendanceRows.rows.filter((row) => row.attendance_date === date);
      const dayLeaves = leaveRows.rows.filter((leave) => countLeaveDays(leave, date));
      return {
        date,
        hadir: dayAttendance.length,
        tepat_waktu: dayAttendance.filter((row) => !row.is_late).length,
        terlambat: dayAttendance.filter((row) => row.is_late).length,
        izin: dayLeaves.length
      };
    });

    let summary = monthly;
    if (isAdmin) {
      const [todayAttendance, pendingLeaves, employeeCount] = await Promise.all([
        query('SELECT COUNT(*)::int AS total FROM attendance_records WHERE attendance_date = $1', [today]),
        query("SELECT COUNT(*)::int AS total FROM leave_requests WHERE status = 'pending'"),
        query("SELECT COUNT(*)::int AS total FROM users WHERE is_active = 1 AND role = 'user'")
      ]);
      summary = {
        ...monthly,
        today_hadir: todayAttendance.rows[0].total,
        pending_leaves: pendingLeaves.rows[0].total,
        active_employees: employeeCount.rows[0].total
      };
    }

    res.json({
      period,
      today,
      settings,
      summary,
      chart,
      recent: recentRows.rows.map((row) => serializeRecord(row, timeZone))
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getDashboard };
