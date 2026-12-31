const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const env = require('../config/env');

const TOKEN_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, env.jwtSecret, { expiresIn: '12h' });
}

function setAuthCookie(res, token) {
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: TOKEN_MAX_AGE_MS,
    path: '/'
  });
}

function clearAuthCookie(res) {
  res.clearCookie('token', { httpOnly: true, sameSite: 'lax', path: '/' });
}

async function authenticate(req, res, next) {
  const token = req.cookies && req.cookies.token;
  if (!token) {
    return res.status(401).json({ error: 'Silakan login terlebih dahulu' });
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const { rows } = await query(
      'SELECT id, name, username, role, is_active, position, phone, avatar_url FROM users WHERE id = $1',
      [payload.id]
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      clearAuthCookie(res);
      return res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan' });
    }
    req.user = user;
    return next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      clearAuthCookie(res);
      return res.status(401).json({ error: 'Sesi berakhir, silakan login lagi' });
    }
    return next(err);
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      return res.status(403).json({ error: 'Akses ditolak' });
    }
    return next();
  };
}

module.exports = {
  signToken,
  setAuthCookie,
  clearAuthCookie,
  authenticate,
  requireRole
};
