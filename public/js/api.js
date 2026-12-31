const API_BASE_URL = '';

async function apiRequest(path, options = {}) {
  const { body, ...rest } = options;
  const headers = { ...(rest.headers || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const normalizedPath = path.startsWith('/') || path.startsWith('http') ? path : `/${path}`;
  const url = normalizedPath.startsWith('http') ? normalizedPath : `${API_BASE_URL}${normalizedPath}`;

  const res = await fetch(url, {
    credentials: 'include',
    ...rest,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  if (res.status === 401 && path !== '/api/auth/login') {
    window.location.href = '/login.html';
    throw new Error('Sesi berakhir, silakan login lagi');
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Koneksi ke server bermasalah (${res.status}). Muat ulang halaman lalu coba lagi.`);
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error((data && data.error) || `Permintaan gagal (${res.status})`);
  }
  return data;
}

function buildQuery(params) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== '' && value !== null && value !== undefined) query.set(key, value);
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

window.api = {
  request: apiRequest,
  get: (path) => apiRequest(path),
  post: (path, body) => apiRequest(path, { method: 'POST', body }),
  put: (path, body) => apiRequest(path, { method: 'PUT', body }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
  delete: (path) => apiRequest(path, { method: 'DELETE' }),
  buildQuery
};
