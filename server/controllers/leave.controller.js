const { query, connect } = require('../config/db');
const { getSettings } = require('../config/settings');
const { AppError } = require('../middleware/error');
const { getLocalDate } = require('../utils/time');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value) {
  if (!DATE_RE.test(String(value || ''))) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function countDays(startDate, endDate) {
  return Math.round((new Date(`${endDate}T00:00:00Z`) - new Date(`${startDate}T00:00:00Z`)) / 86400000) + 1;
}

async function checkQuota(userId, type, days, excludeId = null) {
  if (type !== 'cuti') return;
  const rawSettings = await getSettings();
  const quota = Number(rawSettings.annual_leave_quota);
  const year = getLocalDate(new Date(), rawSettings.timezone).slice(0, 4);
  const used = await query(
    `SELECT COALESCE(SUM((end_date::date - start_date::date) + 1), 0)::int AS total
     FROM leave_requests
     WHERE user_id = $1 AND type = 'cuti' AND status = 'approved'
       AND start_date LIKE $2 AND ($3::int IS NULL OR id != $3)`,
    [userId, `${year}-%`, excludeId]
  );
  if (used.rows[0].total + days > quota) {
    throw new AppError(400, `Kuota cuti tidak cukup (sisa ${Math.max(0, quota - used.rows[0].total)} hari)`);
  }
}

async function checkOverlap(userId, startDate, endDate, statusFilter, excludeId = null) {
  const { rows } = await query(
    `SELECT id FROM leave_requests
     WHERE user_id = $1
       AND start_date <= $2 AND end_date >= $3
       AND status = ANY($4::text[])
       AND ($5::int IS NULL OR id != $5)
     LIMIT 1`,
    [userId, endDate, startDate, statusFilter, excludeId]
  );
  if (rows.length) {
    throw new AppError(409, 'Sudah ada pengajuan izin/cuti pada rentang tanggal tersebut');
  }
}

async function listMyLeaves(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT lr.*, u.name AS user_name, u.username AS user_username,
              r.name AS reviewer_name
       FROM leave_requests lr
       JOIN users u ON u.id = lr.user_id
       LEFT JOIN users r ON r.id = lr.reviewed_by
       WHERE lr.user_id = $1
       ORDER BY lr.created_at DESC`,
      [req.user.id]
    );
    res.json({ leaves: rows });
  } catch (err) {
    next(err);
  }
}

async function createLeave(req, res, next) {
  try {
    const body = req.body || {};
    const type = body.type;
    if (!['izin', 'sakit', 'cuti'].includes(type)) {
      throw new AppError(400, 'Jenis pengajuan harus izin, sakit, atau cuti');
    }
    const { start_date: startDate, end_date: endDate } = body;
    if (!isValidDate(startDate) || !isValidDate(endDate)) {
      throw new AppError(400, 'Format tanggal tidak valid (YYYY-MM-DD)');
    }
    if (endDate < startDate) {
      throw new AppError(400, 'Tanggal selesai tidak boleh sebelum tanggal mulai');
    }
    const rawSettings = await getSettings();
    const today = getLocalDate(new Date(), rawSettings.timezone);
    if (startDate < today) {
      throw new AppError(400, 'Tanggal mulai tidak boleh di masa lalu');
    }
    const days = countDays(startDate, endDate);
    if (days > 365) {
      throw new AppError(400, 'Durasi pengajuan maksimal 365 hari');
    }
    const reason = String(body.reason || '').trim();
    if (reason.length < 3 || reason.length > 500) {
      throw new AppError(400, 'Alasan wajib diisi (3–500 karakter)');
    }

    await checkOverlap(req.user.id, startDate, endDate, ['pending', 'approved']);
    await checkQuota(req.user.id, type, days);

    const { rows } = await query(
      `INSERT INTO leave_requests (user_id, type, start_date, end_date, reason)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.user.id, type, startDate, endDate, reason]
    );
    res.status(201).json({ leave: rows[0], days });
  } catch (err) {
    next(err);
  }
}

async function cancelLeave(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError(400, 'ID pengajuan tidak valid');
    const result = await query(
      "DELETE FROM leave_requests WHERE id = $1 AND user_id = $2 AND status = 'pending' RETURNING id",
      [id, req.user.id]
    );
    if (!result.rows.length) {
      throw new AppError(404, 'Pengajuan tidak ditemukan atau sudah diproses');
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

async function listAllLeaves(req, res, next) {
  try {
    const status = req.query.status;
    const allowed = ['pending', 'approved', 'rejected'];
    const params = [];
    let where = '';
    if (status && allowed.includes(status)) {
      params.push(status);
      where = `WHERE lr.status = $1`;
    }
    const { rows } = await query(
      `SELECT lr.*, u.name AS user_name, u.username AS user_username, u.position AS user_position,
              r.name AS reviewer_name
       FROM leave_requests lr
       JOIN users u ON u.id = lr.user_id
       LEFT JOIN users r ON r.id = lr.reviewed_by
       ${where}
       ORDER BY CASE lr.status WHEN 'pending' THEN 0 ELSE 1 END, lr.created_at DESC`,
      params
    );
    res.json({ leaves: rows });
  } catch (err) {
    next(err);
  }
}

async function reviewLeave(req, res, next) {
  let client = null;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError(400, 'ID pengajuan tidak valid');
    const status = (req.body || {}).status;
    if (status !== 'approved' && status !== 'rejected') {
      throw new AppError(400, 'Status harus approved atau rejected');
    }
    const reviewNote = String((req.body || {}).review_note || '').trim().slice(0, 300) || null;

    client = await connect();
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM leave_requests WHERE id = $1 FOR UPDATE', [id]);
    const leave = found.rows[0];
    if (!leave) {
      throw new AppError(404, 'Pengajuan tidak ditemukan');
    }
    if (leave.status !== 'pending') {
      throw new AppError(409, 'Pengajuan sudah diproses');
    }
    if (status === 'approved') {
      const days = countDays(leave.start_date, leave.end_date);
      await checkOverlap(leave.user_id, leave.start_date, leave.end_date, ['approved'], leave.id);
      await checkQuota(leave.user_id, leave.type, days, leave.id);
    }
    const updated = await client.query(
      `UPDATE leave_requests
       SET status = $1, reviewed_by = $2, reviewed_at = NOW(), review_note = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [status, req.user.id, reviewNote, id]
    );
    await client.query('COMMIT');
    res.json({ leave: updated.rows[0] });
  } catch (err) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch {}
    }
    next(err);
  } finally {
    if (client) client.release();
  }
}

module.exports = { listMyLeaves, createLeave, cancelLeave, listAllLeaves, reviewLeave };
