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
    res.json({ user: { id: user.id, name: user.name, username: user.username, role: user.role, avatar_url: user.avatar_url || null } });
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

function validateAvatarDataUrl(value) {
  if (value === null || value === '') return null;
  const text = String(value).trim();
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(text)) {
    throw new AppError(400, 'Foto profil harus berupa gambar JPG, PNG, atau WebP yang valid');
  }
  if (text.length > 500000) {
    throw new AppError(400, 'Ukuran foto profil terlalu besar');
  }
  return text;
}

async function updateAvatar(req, res, next) {
  try {
    const body = req.body || {};
    if (body.avatar_url === undefined && body.avatar === undefined) {
      throw new AppError(400, 'avatar_url wajib diisi');
    }
    const avatarUrl = validateAvatarDataUrl(body.avatar_url !== undefined ? body.avatar_url : body.avatar);
    const { rows } = await query(
      `UPDATE users SET avatar_url = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, name, username, role, is_active, position, phone, avatar_url`,
      [avatarUrl, req.user.id]
    );
    if (!rows[0]) throw new AppError(404, 'Pengguna tidak ditemukan');
    res.json({ ok: true, avatar_url: rows[0].avatar_url, user: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { login, logout, me, updateAvatar };
