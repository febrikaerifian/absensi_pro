let user = null;
let settings = null;
let todayData = null;
let dashData = null;
let employees = [];
let chartInstance = null;
let leaveType = 'izin';
let period = 'week';
let adminLeaveStatus = 'pending';
let deferredInstallPrompt = null;
let clockTimer = null;
let recapRows = [];
let recordMapInstance = null;
let currentAdminView = 'stats';
let monthlyData = null;
let savedCompanyLogo = '';
let pendingCompanyLogo;

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function initials(name) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] || '')
    .join('')
    .toUpperCase();
}

function formatShortDate(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function statusBadge(record) {
  const late = record.is_late
    ? `<span class="badge badge-amber">Terlambat +${record.late_minutes} mnt</span>`
    : '<span class="badge badge-green">Tepat Waktu</span>';
  return record.check_out_at
    ? late
    : `${late} <span class="badge badge-gray">Belum Pulang</span>`;
}

function gpsBadge(record) {
  if (record.check_in_distance_m !== null && record.check_in_distance_m !== undefined) {
    return `<span class="badge badge-green">GPS ✓ ${Math.round(record.check_in_distance_m)} m</span>`;
  }
  return '<span class="badge badge-gray">GPS -</span>';
}

function thumbHtml(record, label) {
  const image = record.selfie_in || record.selfie_out;
  const text = initials(label || record.user_name || 'K');
  if (image) {
    return `<img class="thumb" src="${image}" alt="Selfie" data-selfie="${image}" data-selfie-label="Selfie ${escapeHtml(record.user_name || label || '')}">`;
  }
  return `<button class="thumb" type="button" title="Belum ada selfie">${escapeHtml(text)}</button>`;
}

function leaveBadge(status) {
  if (status === 'approved') return '<span class="badge badge-green">Disetujui</span>';
  if (status === 'rejected') return '<span class="badge badge-red">Ditolak</span>';
  return '<span class="badge badge-amber">Menunggu</span>';
}

function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'map-modal' && recordMapInstance) {
    window.AbsenMap.destroy(recordMapInstance);
    recordMapInstance = null;
  }
  document.dispatchEvent(new CustomEvent('absen:modal-closed', { detail: { id } }));
}

function renderClock() {
  const tz = (settings && settings.timezone) || 'Asia/Jakarta';
  const now = new Date();
  document.getElementById('hero-clock').textContent = new Intl.DateTimeFormat('id-ID', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).format(now);
  document.getElementById('hero-date').textContent = new Intl.DateTimeFormat('id-ID', {
    timeZone: tz,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(now);
}

function renderIdentity() {
  const firstName = user.name.split(/\s+/)[0];
  document.getElementById('hero-greeting-label').textContent = user.role === 'admin' ? 'Panel Admin ·' : 'Selamat Datang,';
  document.getElementById('hero-name').textContent = user.role === 'admin' ? firstName : `${firstName}!`;
  window.AbsenBranding.renderAvatarInto(document.getElementById('hero-avatar'), user.avatar_url);
  window.AbsenBranding.renderAvatarInto(document.getElementById('profile-avatar'), user.avatar_url);
  document.getElementById('profile-name').textContent = user.name;
  document.getElementById('profile-sub').textContent = `${user.username} · ${user.position || (user.role === 'admin' ? 'Administrator' : 'Karyawan')}`;
  document.getElementById('profile-role').textContent = user.role === 'admin' ? 'Admin' : 'Karyawan';
  document.getElementById('home-sub').textContent = user.role === 'admin' ? 'Riwayat absensi seluruh karyawan' : 'Riwayat kehadiran terbaru Anda';
  document.getElementById('admin-subtabs').classList.toggle('hidden', user.role !== 'admin');
}

function renderHero() {
  if (!todayData) return;
  const s = todayData.settings;
  const record = todayData.record;
  const chip = document.getElementById('hero-shift-chip');
  const chipText = document.getElementById('hero-shift-text');
  chip.className = 'shift-chip';
  if (todayData.leave_today) {
    chip.classList.add('done');
    chipText.textContent = `${todayData.leave_today.type.toUpperCase()} HARI INI`;
  } else if (record && record.is_late) {
    chip.classList.add('late');
    chipText.textContent = `Shift ${s.work_start_time}–${s.work_end_time} · Terlambat`;
  } else {
    chipText.textContent = `Shift ${s.work_start_time}–${s.work_end_time}`;
  }

  document.getElementById('hero-leave').textContent = `${todayData.monthly.sisa_cuti} hari`;
  document.getElementById('hero-present').textContent = `${todayData.monthly.total_hadir} hari`;
  document.getElementById('leave-quota-label').textContent = `Sisa cuti tahunan: ${todayData.monthly.sisa_cuti} hari`;

  const absenBtn = document.getElementById('btn-absen');
  absenBtn.className = 'pill-btn';
  if (todayData.leave_today) {
    absenBtn.disabled = true;
    absenBtn.classList.add('pill-ghost');
    absenBtn.textContent = 'Izin / Cuti Aktif';
  } else if (!record) {
    absenBtn.disabled = false;
    absenBtn.classList.add('pill-primary');
    absenBtn.textContent = 'Absen Masuk';
  } else if (!record.check_out_at) {
    absenBtn.disabled = false;
    absenBtn.classList.add('pill-success');
    absenBtn.textContent = 'Absen Pulang';
  } else {
    absenBtn.disabled = true;
    absenBtn.classList.add('pill-ghost');
    absenBtn.textContent = 'Absen Selesai ✓';
  }
}

function renderHome() {
  if (!todayData) return;
  const container = document.getElementById('home-list');
  const rows = todayData.recent || [];
  if (!rows.length) {
    container.innerHTML = '<div class="empty"><span class="empty-icon">🗓️</span>Belum ada aktivitas absensi.<br>Mulai dengan menekan tombol Absen Masuk.</div>';
    return;
  }
  container.innerHTML = rows.map((row) => `
    <div class="activity-card">
      ${thumbHtml(row)}
      <div class="activity-body">
        <div class="activity-title">${escapeHtml(formatShortDate(row.attendance_date))} ${statusBadge(row)}</div>
        <div class="activity-meta"><div class="user-cell-inline">${window.AbsenBranding.avatarCircleHtml(row.user_avatar || (row.user_id === user.id ? user.avatar_url : null), 'avatar-xs')}<span>${escapeHtml(row.user_name || user.name)} · ${escapeHtml(row.user_position || (user.position || ''))}</span></div></div>
        <div class="activity-times">
          <span>Masuk <b>${escapeHtml(row.check_in_time)}</b></span>
          <span>Pulang <b>${escapeHtml(row.check_out_time || '-')}</b></span>
          ${gpsBadge(row)}
        </div>
        ${row.check_in_address ? `<div class="activity-address">${escapeHtml(row.check_in_address)}</div>` : ''}
        ${row.check_in_latitude !== null && row.check_in_latitude !== undefined
          ? `<button class="btn btn-soft btn-sm mt-8" type="button" data-map="${row.id}">Lihat Peta</button>`
          : ''}
      </div>
    </div>
  `).join('');
}

async function loadToday() {
  const data = await window.api.get('/api/absen/hari-ini');
  const previousTz = settings && settings.timezone;
  todayData = data;
  settings = data.settings;
  if (previousTz !== settings.timezone) {
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(renderClock, 1000);
    renderClock();
  }
  renderHero();
  renderHome();
  renderProfileInfo();
}

function renderProfileInfo() {
  if (!settings) return;
  const rows = [
    ['Jabatan', user.position || '-'],
    ['No. Telepon', user.phone || '-'],
    ['Jam Kerja', `${settings.work_start_time} – ${settings.work_end_time} WIB`],
    ['Kantor', settings.office_name],
    ['Radius Geofence', `${settings.geofence_radius_m} meter`],
    ['Wajib GPS', settings.require_gps ? 'Aktif' : 'Tidak'],
    ['Wajib Selfie', settings.require_selfie ? 'Aktif' : 'Tidak'],
    ['Kuota Cuti', `${todayData ? todayData.monthly.sisa_cuti : settings.annual_leave_quota} hari tersisa`]
  ];
  document.getElementById('profile-info').innerHTML = rows.map(([label, value]) =>
    `<div class="info-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
  ).join('');
}

async function loadDashboard() {
  const data = await window.api.get(`/api/dashboard?period=${period}`);
  dashData = data;
  settings = data.settings;
  document.getElementById('chart-period-label').textContent = period === 'month' ? '30 hari' : '7 hari';
  const total = data.chart.reduce((sum, item) => sum + item.hadir, 0);
  const late = data.chart.reduce((sum, item) => sum + item.terlambat, 0);
  const leave = data.chart.reduce((sum, item) => sum + item.izin, 0);
  document.getElementById('dash-metrics').innerHTML = `
    <div class="metric-card"><div class="metric-icon">✅</div><div class="metric-value">${total}</div><div class="metric-label">Total Hadir</div></div>
    <div class="metric-card"><div class="metric-icon">⏰</div><div class="metric-value">${late}</div><div class="metric-label">Terlambat</div></div>
    <div class="metric-card"><div class="metric-icon">📝</div><div class="metric-value">${leave}</div><div class="metric-label">Izin / Cuti</div></div>
  `;
  renderChart();
}

function renderChart() {
  if (!dashData || typeof window.Chart === 'undefined') return;
  const canvas = document.getElementById('attendance-chart');
  if (chartInstance) chartInstance.destroy();
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 200);
  gradient.addColorStop(0, 'rgba(37, 99, 235, 0.32)');
  gradient.addColorStop(1, 'rgba(37, 99, 235, 0.01)');

  chartInstance = new window.Chart(ctx, {
    type: 'line',
    data: {
      labels: dashData.chart.map((item) => item.date.slice(5).replace('-', '/')),
      datasets: [
        { label: 'Hadir', data: dashData.chart.map((item) => item.hadir), borderColor: '#2563eb', backgroundColor: gradient, borderWidth: 2.5, tension: 0.42, fill: true, pointRadius: 2.5, pointBackgroundColor: '#2563eb' },
        { label: 'Terlambat', data: dashData.chart.map((item) => item.terlambat), borderColor: '#f59e0b', backgroundColor: 'transparent', borderWidth: 2, tension: 0.42, fill: false, pointRadius: 2, pointBackgroundColor: '#f59e0b' },
        { label: 'Izin/Cuti', data: dashData.chart.map((item) => item.izin), borderColor: '#8b5cf6', backgroundColor: 'transparent', borderWidth: 2, borderDash: [5, 4], tension: 0.42, fill: false, pointRadius: 2, pointBackgroundColor: '#8b5cf6' }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { backgroundColor: '#162233', padding: 10, cornerRadius: 10, titleFont: { size: 11 }, bodyFont: { size: 11 } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, maxTicksLimit: 7 } },
        y: { beginAtZero: true, grid: { color: '#eef2f7' }, ticks: { color: '#94a3b8', font: { size: 10 }, precision: 0, stepSize: 1 } }
      }
    }
  });
}

async function doAbsen(mode) {
  window.clearAlert('home-alert');
  const button = document.getElementById('btn-absen');
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Memverifikasi...';
  try {
    const gps = await window.AbsenCapture.getGps(settings);
    const address = await window.AbsenCapture.confirmLocation(gps, settings, mode);
    const capture = settings.require_selfie
      ? await window.AbsenCapture.captureSelfie(gps, settings, address, { name: user.name, position: user.position })
      : { dataUrl: null, address };
    button.textContent = 'Menyimpan...';
    await window.api.post(`/api/absen/${mode}`, { gps, selfie: capture.dataUrl, address: capture.address });
    window.showToast(mode === 'masuk' ? 'Absen masuk tersimpan' : 'Absen pulang tersimpan');
    await Promise.all([loadToday(), loadDashboard(), user.role === 'admin' ? loadRecap() : Promise.resolve()]);
  } catch (err) {
    if (err.message !== 'Pembatalan pengambilan foto' && err.message !== 'Pembatalan lokasi') {
      window.setAlert('home-alert', err.message);
      switchTab('home');
    }
  } finally {
    renderHero();
    if (button.textContent === 'Menyimpan...' || button.textContent === 'Memverifikasi...') {
      button.textContent = originalText;
    }
  }
}

async function loadMyLeaves() {
  const data = await window.api.get('/api/leave');
  const quota = (todayData && todayData.monthly.sisa_cuti) || (settings && settings.annual_leave_quota) || '-';
  document.getElementById('leave-quota-label').textContent = `Sisa cuti tahunan: ${quota} hari`;
  const container = document.getElementById('leave-list');
  if (!data.leaves.length) {
    container.innerHTML = '<div class="empty"><span class="empty-icon">📄</span>Belum ada pengajuan izin/cuti.</div>';
    return;
  }
  container.innerHTML = data.leaves.map((item) => `
    <div class="leave-card">
      <div class="leave-head"><strong>${escapeHtml(item.type.toUpperCase())}</strong>${leaveBadge(item.status)}</div>
      <div class="leave-dates">${escapeHtml(formatShortDate(item.start_date))} ${item.start_date !== item.end_date ? `– ${escapeHtml(formatShortDate(item.end_date))}` : ''}</div>
      <div class="leave-reason">${escapeHtml(item.reason)}</div>
      ${item.review_note ? `<div class="leave-note">Catatan admin: ${escapeHtml(item.review_note)}</div>` : ''}
      ${item.status === 'pending' ? `<div class="mt-8"><button class="btn btn-outline btn-sm" data-cancel-leave="${item.id}">Batalkan</button></div>` : ''}
    </div>
  `).join('');
}

async function submitLeave(event) {
  event.preventDefault();
  window.clearAlert('leave-alert');
  window.clearAlert('leave-success');
  const start = document.getElementById('leave-start').value;
  const end = document.getElementById('leave-end').value;
  const reason = document.getElementById('leave-reason').value.trim();
  const button = document.getElementById('leave-submit');
  button.disabled = true;
  try {
    await window.api.post('/api/leave', { type: leaveType, start_date: start, end_date: end, reason });
    window.setAlert('leave-success', 'Pengajuan berhasil dikirim dan menunggu persetujuan', 'success');
    document.getElementById('leave-reason').value = '';
    await Promise.all([loadMyLeaves(), loadToday(), loadDashboard()]);
  } catch (err) {
    window.setAlert('leave-alert', err.message);
  } finally {
    button.disabled = false;
  }
}

async function cancelLeave(id) {
  if (!window.confirm('Batalkan pengajuan ini?')) return;
  try {
    await window.api.delete(`/api/leave/${id}`);
    window.showToast('Pengajuan dibatalkan');
    await Promise.all([loadMyLeaves(), loadToday(), loadDashboard()]);
  } catch (err) {
    window.setAlert('leave-alert', err.message);
  }
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.tab === tab));
  document.querySelectorAll('.panel').forEach((panel) => panel.classList.toggle('active', panel.id === `panel-${tab}`));
  document.getElementById('sheet').scrollTop = 0;
  if (tab === 'dashboard' && !dashData) loadDashboard().catch(() => {});
  if (tab === 'leave') loadMyLeaves().catch(() => {});
  if (tab === 'dashboard' && user.role === 'admin') {
    if (currentAdminView === 'recap') loadRecap().catch(() => {});
    if (currentAdminView === 'monthly') loadMonthlyRecap().catch(() => {});
    if (currentAdminView === 'employees') loadEmployees().catch(() => {});
    if (currentAdminView === 'leaves') loadAdminLeaves().catch(() => {});
    if (currentAdminView === 'settings') loadSettings().catch(() => {});
  }
}

function switchAdminView(view) {
  currentAdminView = view;
  document.querySelectorAll('.subtab').forEach((el) => el.classList.toggle('active', el.dataset.adminView === view));
  ['stats', 'recap', 'monthly', 'leaves', 'employees', 'settings'].forEach((name) => {
    document.getElementById(`admin-view-${name}`).classList.toggle('hidden', name !== view);
  });
  if (view === 'recap') loadRecap().catch(() => {});
  if (view === 'monthly') loadMonthlyRecap().catch(() => {});
  if (view === 'employees') loadEmployees().catch(() => {});
  if (view === 'leaves') loadAdminLeaves().catch(() => {});
  if (view === 'settings') loadSettings().catch(() => {});
  if (view === 'stats') loadDashboard().catch(() => {});
}

function recapQuery() {
  return window.api.buildQuery({
    from: document.getElementById('recap-from').value,
    to: document.getElementById('recap-to').value,
    user_id: document.getElementById('recap-user').value
  });
}

async function loadRecap() {
  const query = recapQuery();
  document.getElementById('btn-export-csv').href = `/api/admin/export.csv${query}`;
  const data = await window.api.get(`/api/admin/recap${query}`);
  recapRows = data.records;
  const select = document.getElementById('recap-user');
  const selected = select.value;
  select.innerHTML = '<option value="">Semua Karyawan</option>' +
    employees.map((emp) => `<option value="${emp.id}">${escapeHtml(emp.name)}</option>`).join('');
  select.value = selected && employees.some((emp) => String(emp.id) === selected) ? selected : '';

  const s = data.summary;
  document.getElementById('recap-summary').innerHTML = `
    <div class="metric-card"><div class="metric-value">${s.total}</div><div class="metric-label">Total Absensi</div></div>
    <div class="metric-card"><div class="metric-value">${s.terlambat}</div><div class="metric-label">Terlambat (${s.total_late_minutes} mnt)</div></div>
    <div class="metric-card"><div class="metric-value">${s.belum_pulang}</div><div class="metric-label">Belum Pulang</div></div>
  `;

  const tbody = document.getElementById('recap-body');
  if (!data.records.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty">Tidak ada data pada filter ini</td></tr>';
    return;
  }
  tbody.innerHTML = data.records.map((row) => {
    const selfieBtn = row.selfie_in
      ? `<button class="btn btn-soft btn-sm" data-selfie="${row.selfie_in}" data-selfie-label="Masuk · ${escapeHtml(row.user_name)}">Lihat</button>`
      : '-';
    const mapBtn = row.check_in_latitude !== null && row.check_in_latitude !== undefined
      ? `<button class="btn btn-soft btn-sm" type="button" data-map="${row.id}" data-map-source="recap">Peta</button>`
      : '';
    return `<tr>
      <td>${escapeHtml(row.attendance_date)}</td>
      <td><div class="user-cell-inline">${window.AbsenBranding.avatarCircleHtml(row.user_avatar || (row.user_id === user.id ? user.avatar_url : null), 'avatar-xs')}<div class="recap-user-main"><strong>${escapeHtml(row.user_name || '-')}</strong><span class="muted">${escapeHtml(row.user_position || '')}</span></div></div>${row.check_in_address ? `<div class="muted recap-address mt-8">${escapeHtml(row.check_in_address)}</div>` : ''}</td>
      <td>${escapeHtml(row.check_in_time)}</td>
      <td>${escapeHtml(row.check_out_time || '-')}</td>
      <td>${statusBadge(row)}</td>
      <td>${gpsBadge(row)}</td>
      <td><div class="btn-row">${selfieBtn}${mapBtn}</div></td>
    </tr>`;
  }).join('');
}

async function loadEmployees() {
  const data = await window.api.get('/api/admin/employees');
  employees = data.employees;
  const tbody = document.getElementById('employee-body');
  tbody.innerHTML = employees.map((emp) => `
    <tr>
      <td><div class="user-cell-inline">${window.AbsenBranding.avatarCircleHtml(emp.avatar_url, 'avatar-sm')}<strong>${escapeHtml(emp.name)}</strong></div></td>
      <td>${escapeHtml(emp.username)}</td>
      <td>${escapeHtml(emp.position || '-')}</td>
      <td><span class="badge ${emp.is_active ? 'badge-green' : 'badge-gray'}">${emp.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
      <td>
        <div class="btn-row">
          <button class="btn btn-outline btn-sm" data-emp-action="edit" data-id="${emp.id}">Edit</button>
          <button class="btn ${emp.is_active ? 'btn-red' : 'btn-green'} btn-sm" data-emp-action="toggle" data-id="${emp.id}" ${emp.id === user.id ? 'disabled' : ''}>${emp.is_active ? 'Nonaktif' : 'Aktif'}</button>
          <button class="btn btn-red btn-sm" data-emp-action="delete" data-id="${emp.id}" ${emp.id === user.id || emp.role === 'admin' ? 'disabled' : ''}>Hapus</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function openEmployeeModal(employee) {
  const isEdit = Boolean(employee);
  document.getElementById('form-modal-title').textContent = isEdit ? 'Edit Karyawan' : 'Tambah Karyawan';
  window.clearAlert('form-modal-alert');
  document.getElementById('form-modal-body').innerHTML = `
    <form id="employee-form">
      <div class="field"><label>Nama Lengkap</label><input class="input" id="emp-name" value="${escapeHtml(employee ? employee.name : '')}" required></div>
      <div class="form-row">
        <div class="field"><label>Username</label><input class="input" id="emp-username" value="${escapeHtml(employee ? employee.username : '')}" required></div>
        <div class="field"><label>Jabatan</label><input class="input" id="emp-position" value="${escapeHtml(employee ? employee.position || '' : '')}" placeholder="Staf Operasional"></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Password ${isEdit ? '(kosongkan jika tidak ubah)' : ''}</label><input class="input" type="password" id="emp-password" ${isEdit ? '' : 'required'}></div>
        <div class="field"><label>No. Telepon</label><input class="input" id="emp-phone" value="${escapeHtml(employee ? employee.phone || '' : '')}" placeholder="0812..."></div>
      </div>
      <div class="field"><label>Role</label><select class="select" id="emp-role">
        <option value="user" ${!isEdit || employee.role === 'user' ? 'selected' : ''}>User (Karyawan)</option>
        <option value="admin" ${isEdit && employee.role === 'admin' ? 'selected' : ''}>Admin</option>
      </select></div>
      <button class="btn btn-primary btn-block" type="submit">Simpan</button>
    </form>
  `;
  openModal('form-modal');
  document.getElementById('employee-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    window.clearAlert('form-modal-alert');
    const body = {
      name: document.getElementById('emp-name').value.trim(),
      username: document.getElementById('emp-username').value.trim(),
      position: document.getElementById('emp-position').value.trim() || null,
      phone: document.getElementById('emp-phone').value.trim() || null,
      role: document.getElementById('emp-role').value
    };
    const password = document.getElementById('emp-password').value;
    if (password || !isEdit) body.password = password;
    try {
      if (isEdit) await window.api.put(`/api/admin/employees/${employee.id}`, body);
      else await window.api.post('/api/admin/employees', body);
      closeModal('form-modal');
      window.showToast(isEdit ? 'Data karyawan diperbarui' : 'Karyawan ditambahkan');
      await Promise.all([loadEmployees(), loadRecap()]);
    } catch (err) {
      window.setAlert('form-modal-alert', err.message);
    }
  });
}

async function handleEmployeeAction(event) {
  const button = event.target.closest('[data-emp-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  const emp = employees.find((item) => item.id === id);
  if (!emp) return;
  window.clearAlert('employee-alert');
  const action = button.dataset.empAction;
  if (action === 'edit') {
    openEmployeeModal(emp);
    return;
  }
  if (action === 'toggle') {
    if (!window.confirm(`${emp.is_active ? 'Nonaktifkan' : 'Aktifkan'} akun ${emp.name}?`)) return;
    try {
      await window.api.patch(`/api/admin/employees/${id}/status`, { is_active: emp.is_active ? 0 : 1 });
      window.showToast('Status karyawan diperbarui');
      await Promise.all([loadEmployees(), loadRecap()]);
    } catch (err) {
      window.setAlert('employee-alert', err.message);
    }
    return;
  }
  if (action === 'delete') {
    if (!window.confirm(`Hapus akun ${emp.name}? Riwayat absensinya tetap tersimpan.`)) return;
    try {
      await window.api.delete(`/api/admin/employees/${id}`);
      window.showToast('Akun karyawan dihapus');
      await Promise.all([loadEmployees(), loadRecap()]);
    } catch (err) {
      window.setAlert('employee-alert', err.message);
    }
  }
}

async function loadAdminLeaves() {
  const query = adminLeaveStatus === 'pending' ? '?status=pending' : '';
  const data = await window.api.get(`/api/admin/leaves${query}`);
  const dot = document.getElementById('nav-leave-dot');
  if (data.leaves.some((item) => item.status === 'pending')) {
    dot.classList.add('show');
  } else {
    dot.classList.remove('show');
  }
  const container = document.getElementById('admin-leave-list');
  if (!data.leaves.length) {
    container.innerHTML = '<div class="empty"><span class="empty-icon">✅</span>Tidak ada pengajuan yang perlu ditinjau.</div>';
    return;
  }
  container.innerHTML = data.leaves.map((item) => `
    <div class="leave-card">
      <div class="leave-head"><strong>${escapeHtml(item.user_name)}</strong>${leaveBadge(item.status)}</div>
      <div class="muted" style="font-size:11px">${escapeHtml(item.user_position || item.user_username)}</div>
      <div class="leave-dates">${escapeHtml(item.type.toUpperCase())} · ${escapeHtml(formatShortDate(item.start_date))}${item.start_date !== item.end_date ? ` – ${escapeHtml(formatShortDate(item.end_date))}` : ''}</div>
      <div class="leave-reason">${escapeHtml(item.reason)}</div>
      ${item.review_note ? `<div class="leave-note">Catatan: ${escapeHtml(item.review_note)}</div>` : ''}
      ${item.status === 'pending' ? `
        <div class="btn-row mt-8">
          <button class="btn btn-green btn-sm" data-review="approved" data-id="${item.id}">Setujui</button>
          <button class="btn btn-red btn-sm" data-review="rejected" data-id="${item.id}">Tolak</button>
        </div>` : ''}
    </div>
  `).join('');
}

function openReviewModal(leaveId, status) {
  document.getElementById('form-modal-title').textContent = status === 'approved' ? 'Setujui Pengajuan' : 'Tolak Pengajuan';
  window.clearAlert('form-modal-alert');
  document.getElementById('form-modal-body').innerHTML = `
    <form id="review-form">
      <div class="field"><label>Catatan (opsional)</label><textarea class="textarea" id="review-note" placeholder="Tambahkan catatan untuk karyawan..."></textarea></div>
      <button class="btn ${status === 'approved' ? 'btn-green' : 'btn-red'} btn-block" type="submit">Konfirmasi ${status === 'approved' ? 'Persetujuan' : 'Penolakan'}</button>
    </form>
  `;
  openModal('form-modal');
  document.getElementById('review-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    window.clearAlert('form-modal-alert');
    try {
      await window.api.patch(`/api/admin/leaves/${leaveId}`, {
        status,
        review_note: document.getElementById('review-note').value.trim()
      });
      closeModal('form-modal');
      window.showToast(status === 'approved' ? 'Pengajuan disetujui' : 'Pengajuan ditolak');
      await Promise.all([loadAdminLeaves(), loadDashboard(), loadMyLeaves(), loadToday()]);
    } catch (err) {
      window.setAlert('form-modal-alert', err.message);
    }
  });
}

async function loadSettings() {
  const data = await window.api.get('/api/admin/settings');
  settings = data.settings;
  const s = data.settings;
  document.getElementById('set-start').value = s.work_start_time;
  document.getElementById('set-end').value = s.work_end_time;
  document.getElementById('set-tolerance').value = s.late_tolerance_minutes;
  document.getElementById('set-quota').value = s.annual_leave_quota;
  document.getElementById('set-timezone').value = s.timezone;
  document.getElementById('set-office-name').value = s.office_name;
  document.getElementById('set-lat').value = s.office_latitude;
  document.getElementById('set-lng').value = s.office_longitude;
  document.getElementById('set-radius').value = s.geofence_radius_m;
  document.getElementById('set-require-gps').checked = s.require_gps;
  document.getElementById('set-require-selfie').checked = s.require_selfie;
  document.getElementById('brand-company-name').value = s.company_name || 'Absensi Pro';
  document.getElementById('brand-company-subtitle').value = s.company_subtitle || 'Sistem Kehadiran Digital';
  savedCompanyLogo = s.company_logo || '';
  pendingCompanyLogo = undefined;
  updateBrandingPreview(savedCompanyLogo);
  window.AbsenBranding.applyBranding(s);
}

async function saveSettings(event) {
  event.preventDefault();
  window.clearAlert('settings-alert');
  window.clearAlert('settings-success');
  try {
    await window.api.put('/api/admin/settings', {
      work_start_time: document.getElementById('set-start').value,
      work_end_time: document.getElementById('set-end').value,
      late_tolerance_minutes: Number(document.getElementById('set-tolerance').value),
      annual_leave_quota: Number(document.getElementById('set-quota').value),
      timezone: document.getElementById('set-timezone').value.trim(),
      office_name: document.getElementById('set-office-name').value.trim(),
      office_latitude: Number(document.getElementById('set-lat').value),
      office_longitude: Number(document.getElementById('set-lng').value),
      geofence_radius_m: Number(document.getElementById('set-radius').value),
      require_gps: document.getElementById('set-require-gps').checked,
      require_selfie: document.getElementById('set-require-selfie').checked
    });
    window.setAlert('settings-success', 'Pengaturan kantor & shift tersimpan', 'success');
    window.showToast('Pengaturan disimpan');
    await Promise.all([loadToday(), loadDashboard()]);
  } catch (err) {
    window.setAlert('settings-alert', err.message);
  }
}

function updateBrandingPreview(logoUrl) {
  const src = logoUrl || window.AbsenBranding.DEFAULT_LOGO;
  const img = document.getElementById('branding-logo-img');
  img.src = src;
  document.getElementById('branding-logo-preview').classList.toggle('has-custom-logo', Boolean(logoUrl));
}

async function saveBranding(event) {
  event.preventDefault();
  window.clearAlert('branding-alert');
  window.clearAlert('branding-success');
  const button = document.getElementById('btn-save-branding');
  button.disabled = true;
  try {
    const logo = pendingCompanyLogo !== undefined ? pendingCompanyLogo : savedCompanyLogo;
    const data = await window.api.put('/api/admin/settings', {
      company_name: document.getElementById('brand-company-name').value.trim(),
      company_subtitle: document.getElementById('brand-company-subtitle').value.trim(),
      company_logo: logo || ''
    });
    savedCompanyLogo = data.settings.company_logo || '';
    pendingCompanyLogo = undefined;
    settings = { ...(settings || {}), ...data.settings };
    updateBrandingPreview(savedCompanyLogo);
    window.AbsenBranding.applyBranding(data.settings);
    window.setAlert('branding-success', 'Identitas & logo perusahaan berhasil disimpan', 'success');
    window.showToast('Identitas perusahaan disimpan');
  } catch (err) {
    window.setAlert('branding-alert', err.message);
  } finally {
    button.disabled = false;
  }
}

async function handleLogoFileChange(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  window.clearAlert('branding-alert');
  window.clearAlert('branding-success');
  try {
    const dataUrl = await window.AbsenImageTools.logoDataUrl(file, 200);
    pendingCompanyLogo = dataUrl;
    updateBrandingPreview(dataUrl);
    window.showToast('Logo siap. Klik Simpan Identitas untuk menerapkan');
  } catch (err) {
    window.setAlert('branding-alert', err.message);
  }
}

async function handleAvatarFileChange(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  window.clearAlert('profile-alert');
  window.clearAlert('profile-success');
  const button = document.getElementById('btn-change-avatar');
  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = 'Memproses foto...';
  try {
    const dataUrl = await window.AbsenImageTools.avatarDataUrl(file);
    const response = await window.api.put('/api/auth/avatar', { avatar_url: dataUrl });
    user.avatar_url = response.avatar_url !== undefined
      ? response.avatar_url
      : ((response.user && response.user.avatar_url) || null);
    renderIdentity();
    if (todayData && Array.isArray(todayData.recent)) {
      todayData.recent = todayData.recent.map((row) => ({
        ...row,
        user_avatar: row.user_id === user.id ? user.avatar_url : row.user_avatar
      }));
      renderHome();
    }
    employees = employees.map((emp) => (emp.id === user.id ? { ...emp, avatar_url: user.avatar_url } : emp));
    window.setAlert('profile-success', 'Foto profil berhasil diperbarui', 'success');
    window.showToast('Foto profil diperbarui');
    loadToday().catch(() => {});
    if (user.role === 'admin') {
      loadEmployees().catch(() => {});
      if (currentAdminView === 'recap') loadRecap().catch(() => {});
    }
  } catch (err) {
    window.setAlert('profile-alert', err.message);
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function formatDateTimeWib(date) {
  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(date).replace(/\./g, ':')} WIB`;
}

function ensureMonthlyDefaults() {
  const monthInput = document.getElementById('monthly-month');
  const yearInput = document.getElementById('monthly-year');
  if (!monthInput.value || !yearInput.value) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
    const map = {};
    parts.forEach((part) => { map[part.type] = part.value; });
    monthInput.value = String(Number(map.month));
    yearInput.value = map.year;
  }
}

async function loadMonthlyRecap() {
  if (!user || user.role !== 'admin') return;
  window.clearAlert('monthly-alert');
  ensureMonthlyDefaults();
  const year = Number(document.getElementById('monthly-year').value);
  const month = Number(document.getElementById('monthly-month').value);
  try {
    const data = await window.api.get(`/api/admin/recap/monthly${window.api.buildQuery({ year, month })}`);
    monthlyData = data;
    document.getElementById('monthly-period-label').textContent = data.period.label;
    document.getElementById('print-period-label').textContent = `Periode: ${data.period.label}`;
    document.getElementById('print-office-name').textContent = data.office_name || '';
    document.getElementById('print-generated-at').textContent = `Dicetak pada: ${formatDateTimeWib(new Date())}`;

    const s = data.summary;
    document.getElementById('monthly-summary').innerHTML = `
      <div class="metric-card"><div class="metric-value">${s.total_hadir}</div><div class="metric-label">Total Hadir (Hari)</div></div>
      <div class="metric-card"><div class="metric-value">${s.tepat_waktu}</div><div class="metric-label">Tepat Waktu</div></div>
      <div class="metric-card"><div class="metric-value">${s.terlambat}</div><div class="metric-label">Terlambat (Kali)</div></div>
      <div class="metric-card"><div class="metric-value">${s.total_late_minutes}</div><div class="metric-label">Total Menit Terlambat</div></div>
      <div class="metric-card"><div class="metric-value">${s.izin_cuti}</div><div class="metric-label">Total Izin/Cuti (Hari)</div></div>
      <div class="metric-card"><div class="metric-value">${s.employee_count}</div><div class="metric-label">Jumlah Karyawan</div></div>
    `;

    const tbody = document.getElementById('monthly-body');
    const tfoot = document.getElementById('monthly-foot');
    if (!data.rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty">Belum ada data karyawan</td></tr>';
      tfoot.innerHTML = '';
      return;
    }
    tbody.innerHTML = data.rows.map((row, index) => `
      <tr>
        <td>${index + 1}</td>
        <td><div class="user-cell-inline">${window.AbsenBranding.avatarCircleHtml(row.avatar_url, 'avatar-xs')}<div class="recap-user-main"><strong>${escapeHtml(row.name)}</strong><span class="muted">${escapeHtml(row.position || row.username)}</span></div></div></td>
        <td>${row.total_hadir}</td>
        <td>${row.tepat_waktu}</td>
        <td>${row.terlambat}</td>
        <td>${row.total_late_minutes}</td>
        <td>${row.izin_cuti}</td>
      </tr>
    `).join('');
    tfoot.innerHTML = `
      <tr>
        <th colspan="2">Total Keseluruhan</th>
        <th>${s.total_hadir}</th>
        <th>${s.tepat_waktu}</th>
        <th>${s.terlambat}</th>
        <th>${s.total_late_minutes}</th>
        <th>${s.izin_cuti}</th>
      </tr>
    `;
  } catch (err) {
    monthlyData = null;
    window.setAlert('monthly-alert', err.message);
  }
}

async function printMonthlyRecap() {
  document.getElementById('btn-monthly-print').disabled = true;
  try {
    if (!monthlyData) await loadMonthlyRecap();
    if (!monthlyData) return;
    await window.loadBranding(true);
    document.getElementById('print-generated-at').textContent = `Dicetak pada: ${formatDateTimeWib(new Date())}`;
    document.body.classList.add('printing-monthly');
    window.print();
  } finally {
    document.getElementById('btn-monthly-print').disabled = false;
  }
}

function openRecordMap(recordId, source) {
  const list = source === 'recap' ? recapRows : ((todayData && todayData.recent) || []);
  const record = list.find((item) => String(item.id) === String(recordId));
  if (!record) return;
  const s = settings || (todayData && todayData.settings) || {};
  const office = {
    name: s.office_name || 'Kantor',
    latitude: s.office_latitude,
    longitude: s.office_longitude,
    radius: s.geofence_radius_m
  };
  const points = [];
  if (record.check_in_latitude !== null && record.check_in_latitude !== undefined) {
    points.push({
      lat: record.check_in_latitude,
      lng: record.check_in_longitude,
      kind: 'in',
      label: 'Absen Masuk',
      time: record.check_in_time,
      distance: record.check_in_distance_m,
      address: record.check_in_address
    });
  }
  if (record.check_out_latitude !== null && record.check_out_latitude !== undefined) {
    points.push({
      lat: record.check_out_latitude,
      lng: record.check_out_longitude,
      kind: 'out',
      label: 'Absen Pulang',
      time: record.check_out_time,
      distance: record.check_out_distance_m,
      address: record.check_out_address
    });
  }
  if (!points.length) return;

  document.getElementById('map-modal-title').textContent = `Peta Absen · ${formatShortDate(record.attendance_date)}`;
  const lines = [`<strong>${escapeHtml(record.user_name || user.name || '')}</strong> · ${escapeHtml(formatShortDate(record.attendance_date))}`];
  lines.push(`Masuk: ${escapeHtml(record.check_in_time || '-')} · ${record.check_in_distance_m !== null && record.check_in_distance_m !== undefined ? `${Math.round(record.check_in_distance_m)} m dari kantor` : 'GPS -'}`);
  if (record.check_in_address) lines.push(`Alamat masuk: ${escapeHtml(record.check_in_address)}`);
  if (record.check_out_time || record.check_out_address) {
    lines.push(`Pulang: ${escapeHtml(record.check_out_time || '-')} · ${record.check_out_distance_m !== null && record.check_out_distance_m !== undefined ? `${Math.round(record.check_out_distance_m)} m` : 'GPS -'}`);
  }
  if (record.check_out_address) lines.push(`Alamat pulang: ${escapeHtml(record.check_out_address)}`);
  document.getElementById('map-modal-info').innerHTML = lines.map((line) => `<div>${line}</div>`).join('');

  openModal('map-modal');
  if (recordMapInstance) window.AbsenMap.destroy(recordMapInstance);
  recordMapInstance = window.AbsenMap.render(document.getElementById('map-modal-canvas'), { office, points });
}

function setupEvents() {
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', () => switchTab(item.dataset.tab));
  });
  document.getElementById('hero-avatar').addEventListener('click', () => switchTab('profile'));
  document.getElementById('btn-absen').addEventListener('click', () => {
    const record = todayData && todayData.record;
    doAbsen(record && !record.check_out_at ? 'pulang' : 'masuk');
  });
  document.getElementById('btn-ajukan').addEventListener('click', () => switchTab('leave'));
  document.getElementById('btn-refresh').addEventListener('click', () => {
    Promise.all([loadToday(), loadDashboard(), loadMyLeaves()]).then(() => window.showToast('Data diperbarui'));
  });

  document.querySelectorAll('#period-segmented button').forEach((button) => {
    button.addEventListener('click', () => {
      period = button.dataset.period;
      document.querySelectorAll('#period-segmented button').forEach((el) => el.classList.toggle('active', el === button));
      loadDashboard().catch(() => {});
    });
  });
  document.querySelectorAll('.subtab').forEach((button) => {
    button.addEventListener('click', () => switchAdminView(button.dataset.adminView));
  });

  document.getElementById('btn-recap-apply').addEventListener('click', () => loadRecap().catch(() => {}));
  document.getElementById('btn-recap-reset').addEventListener('click', () => {
    document.getElementById('recap-from').value = '';
    document.getElementById('recap-to').value = '';
    document.getElementById('recap-user').value = '';
    loadRecap().catch(() => {});
  });
  document.getElementById('btn-export-csv').addEventListener('click', (event) => {
    if (!event.currentTarget.getAttribute('href') || event.currentTarget.getAttribute('href') === '#') {
      event.preventDefault();
    }
  });

  document.querySelectorAll('#leave-type-pills button').forEach((button) => {
    button.addEventListener('click', () => {
      leaveType = button.dataset.type;
      document.querySelectorAll('#leave-type-pills button').forEach((el) => el.classList.toggle('active', el === button));
    });
  });
  document.getElementById('leave-form').addEventListener('submit', submitLeave);
  document.getElementById('leave-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-cancel-leave]');
    if (button) cancelLeave(button.dataset.cancelLeave);
  });

  document.getElementById('btn-add-employee').addEventListener('click', () => openEmployeeModal(null));
  document.getElementById('employee-body').addEventListener('click', handleEmployeeAction);

  document.querySelectorAll('#leave-filter-segmented button').forEach((button) => {
    button.addEventListener('click', () => {
      adminLeaveStatus = button.dataset.leaveStatus;
      document.querySelectorAll('#leave-filter-segmented button').forEach((el) => el.classList.toggle('active', el === button));
      loadAdminLeaves().catch(() => {});
    });
  });
  document.getElementById('admin-leave-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-review]');
    if (button) openReviewModal(button.dataset.id, button.dataset.review);
  });

  document.getElementById('settings-form').addEventListener('submit', saveSettings);
  document.getElementById('branding-form').addEventListener('submit', saveBranding);
  document.getElementById('btn-upload-logo').addEventListener('click', () => document.getElementById('brand-logo-input').click());
  document.getElementById('brand-logo-input').addEventListener('change', handleLogoFileChange);
  document.getElementById('btn-remove-logo').addEventListener('click', () => {
    pendingCompanyLogo = '';
    updateBrandingPreview('');
    window.clearAlert('branding-success');
    window.showToast('Logo dihapus dari pratinjau. Klik Simpan Identitas');
  });
  document.getElementById('btn-change-avatar').addEventListener('click', () => document.getElementById('avatar-file-input').click());
  document.getElementById('avatar-file-input').addEventListener('change', handleAvatarFileChange);
  document.getElementById('btn-monthly-apply').addEventListener('click', () => loadMonthlyRecap());
  document.getElementById('btn-monthly-print').addEventListener('click', () => {
    printMonthlyRecap().catch((err) => window.setAlert('monthly-alert', err.message));
  });
  window.addEventListener('afterprint', () => document.body.classList.remove('printing-monthly'));
  document.getElementById('btn-use-my-location').addEventListener('click', () => {
    if (!navigator.geolocation) return window.showToast('GPS tidak tersedia');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        document.getElementById('set-lat').value = pos.coords.latitude.toFixed(6);
        document.getElementById('set-lng').value = pos.coords.longitude.toFixed(6);
        window.showToast('Koordinat kantor diisi dari lokasi Anda');
      },
      () => window.showToast('Gagal membaca lokasi'),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  });

  document.getElementById('sheet').addEventListener('click', (event) => {
    const mapTarget = event.target.closest('[data-map]');
    if (mapTarget) {
      openRecordMap(mapTarget.dataset.map, mapTarget.dataset.mapSource);
      return;
    }
    const target = event.target.closest('[data-selfie]');
    if (target) {
      window.AbsenCapture.showImage(target.dataset.selfie, target.dataset.selfieLabel || 'Foto Selfie');
    }
  });

  document.querySelectorAll('[data-close-modal]').forEach((button) => {
    button.addEventListener('click', () => closeModal(button.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop && backdrop.id !== 'camera-modal') closeModal(backdrop.id);
    });
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    try { await window.api.post('/api/auth/logout'); } catch {}
    window.location.href = '/login.html';
  });
  document.getElementById('btn-install').addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      return;
    }
    window.showToast('Di HP: buka menu browser → Tambah ke Layar Utama');
  });
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => {});
  }
}

async function init() {
  window.loadBranding();
  user = await window.initSession();
  if (!user) return;
  renderIdentity();
  setupEvents();
  renderClock();
  clockTimer = setInterval(renderClock, 1000);
  const tasks = [loadToday(), loadDashboard(), loadMyLeaves()];
  if (user.role === 'admin') {
    tasks.push(loadEmployees(), loadAdminLeaves(), loadSettings());
  }
  await Promise.all(tasks).catch((err) => window.showToast(err.message));

  const params = new URLSearchParams(window.location.search);
  const requestedTab = params.get('tab');
  if (requestedTab && ['home', 'dashboard', 'leave', 'profile'].includes(requestedTab)) {
    switchTab(requestedTab);
  }
  const requestedView = params.get('view');
  if (user.role === 'admin' && requestedView && ['stats', 'recap', 'monthly', 'leaves', 'employees', 'settings'].includes(requestedView)) {
    switchTab('dashboard');
    switchAdminView(requestedView);
  }
}

init();
