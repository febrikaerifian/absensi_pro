const bcrypt = require('bcryptjs');
const { query } = require('../config/db');
const { AppError } = require('../middleware/error');
const { signToken, setAuthCookie, clearAuthCookie } = require('../middleware/auth');

async function login(req, res, next) {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      throw new AppError(400, 'Username dan password wajib diisi');
    }
    const { rows } = await query('SELECT * FROM users WHERE username = $1', [String(username).trim()]);
    const user = rows[0];
    const passwordValid = user ? await bcrypt.compare(String(password), user.password_hash) : false;
    if (!user || !user.is_active || !passwordValid) {
      throw new AppError(401, 'Username atau password salah');
    }
    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({ user: { id: user.id, name: user.name, username: user.username, role: user.role } });
  } catch (err) {
    next(err);
  }
}

function logout(req, res) {
  clearAuthCookie(res);
  res.json({ ok: true });
}

function me(req, res) {
  res.json({ user: req.user });
}

module.exports = { login, logout, me };
