let toastTimer = null;

window.showToast = function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
};

window.setAlert = function setAlert(id, message, type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message;
  el.className = `alert alert-${type} show`;
};

window.clearAlert = function clearAlert(id) {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = '';
    el.className = 'alert';
  }
};

window.initSession = async function initSession(expectedRole = null) {
  try {
    const data = await window.api.get('/api/auth/me');
    const user = data.user;
    document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = user.name; });
    document.querySelectorAll('[data-user-role]').forEach((el) => {
      el.textContent = user.role === 'admin' ? 'Admin' : 'Karyawan';
    });
    document.querySelectorAll('[data-logout]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try { await window.api.post('/api/auth/logout'); } catch {}
        window.location.href = '/login.html';
      });
    });
    return user;
  } catch {
    window.location.href = '/login.html';
    return null;
  }
};
