async function apiRequest(path, options = {}) {
  const { body, ...rest } = options;
  const headers = { ...(rest.headers || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  if (res.status === 401 && path !== '/api/auth/login') {
    window.location.href = '/login.html';
    throw new Error('Sesi berakhir, silakan login lagi');
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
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
