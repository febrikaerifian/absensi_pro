class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  if (status >= 500) {
    console.error(err);
  }
  let message = err.message || 'Terjadi kesalahan pada server';
  if (err.code === '23505') {
    message = 'Data sudah ada (duplikat)';
  } else if (err.code === '23503') {
    message = 'Data referensi tidak ditemukan';
  } else if (err.code === '23514' || err.code === '22P02') {
    message = 'Nilai data tidak valid';
  } else if (err.code === 'ENOTFOUND' && String(err.hostname || '').includes('https')) {
    message = 'DATABASE_URL salah. Gunakan connection string PostgreSQL Supabase (postgresql://...), bukan URL https://.';
  }
  res.status(status).json({ error: message, ...(err.details || {}) });
}

module.exports = { AppError, errorHandler };
