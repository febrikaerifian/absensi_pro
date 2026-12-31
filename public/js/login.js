const form = document.getElementById('login-form');
const alertBox = document.getElementById('login-alert');
const submitBtn = document.getElementById('login-btn');

window.loadBranding();

document.getElementById('fill-admin').addEventListener('click', () => {
  document.getElementById('username').value = 'admin';
  document.getElementById('password').value = 'admin123';
});
document.getElementById('fill-user').addEventListener('click', () => {
  document.getElementById('username').value = 'karyawan';
  document.getElementById('password').value = 'karyawan123';
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  alertBox.classList.remove('show');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Memproses...';
  try {
    const data = await window.api.post('/api/auth/login', {
      username: document.getElementById('username').value.trim(),
      password: document.getElementById('password').value
    });
    window.location.href = data.user.role === 'admin' ? '/app.html?tab=dashboard' : '/app.html';
  } catch (err) {
    alertBox.textContent = err.message;
    alertBox.classList.add('show');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Masuk ke Aplikasi';
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .then((registration) => registration.update())
    .catch(() => {});
}
