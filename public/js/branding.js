(function () {
  const DEFAULT_NAME = 'Absensi Pro';
  const DEFAULT_SUBTITLE = 'Sistem Kehadiran Digital';
  const DEFAULT_LOGO = '/icons/icon-192.png';
  const AVATAR_SVG = '<svg class="avatar-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 12.2a4.3 4.3 0 1 0 0-8.6 4.3 4.3 0 0 0 0 8.6Zm0 2.1c-4.15 0-7.5 2.75-7.5 6.2 0 .38.3.7.7.7h13.6c.4 0 .7-.32.7-.7 0-3.45-3.35-6.2-7.5-6.2Z"/></svg>';

  let appliedOnce = false;
  let loadingPromise = null;

  function escapeAttr(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeImageUrl(url) {
    const text = String(url || '').trim();
    if (!text) return '';
    if (/^data:image\/(png|jpe?g|webp);base64,/i.test(text)) return text;
    if (/^(\/|https?:\/\/|blob:)/i.test(text)) return text;
    return '';
  }

  function avatarInnerHtml(url) {
    const safe = safeImageUrl(url);
    return safe ? `<img class="avatar-img" src="${escapeAttr(safe)}" alt="">` : AVATAR_SVG;
  }

  function renderAvatarInto(element, url) {
    if (!element) return;
    const safe = safeImageUrl(url);
    element.innerHTML = avatarInnerHtml(safe);
    element.classList.toggle('has-image', Boolean(safe));
  }

  function avatarCircleHtml(url, extraClass = '') {
    const safe = safeImageUrl(url);
    const cls = String(extraClass || '').replace(/[^a-zA-Z0-9 _-]/g, '').trim();
    return `<span class="avatar-circle${cls ? ` ${cls}` : ''}${safe ? ' has-image' : ''}">${avatarInnerHtml(safe)}</span>`;
  }

  function applyBranding(raw) {
    const data = raw || {};
    const name = String(data.company_name || '').trim() || DEFAULT_NAME;
    const subtitle = String(data.company_subtitle || '').trim() || DEFAULT_SUBTITLE;
    const logo = safeImageUrl(data.company_logo);
    const logoSrc = logo || DEFAULT_LOGO;

    window.currentBranding = { company_name: name, company_subtitle: subtitle, company_logo: logo };
    appliedOnce = true;

    document.querySelectorAll('[data-brand-name]').forEach((el) => { el.textContent = name; });
    document.querySelectorAll('[data-brand-subtitle]').forEach((el) => { el.textContent = subtitle; });
    document.querySelectorAll('img[data-brand-logo]').forEach((img) => {
      img.src = logoSrc;
      img.alt = name;
      img.classList.toggle('has-custom-logo', Boolean(logo));
      if (img.parentElement) img.parentElement.classList.toggle('has-custom-logo', Boolean(logo));
    });

    document.querySelectorAll('link[rel="icon"]').forEach((link) => { link.href = logoSrc; });

    if (document.body) {
      if (document.body.dataset.brandPage) {
        document.title = `${document.body.dataset.brandPage} — ${name}`;
      } else if (document.body.classList.contains('login-stage')) {
        document.title = `Masuk — ${name}`;
      } else if (document.body.classList.contains('desktop-stage')) {
        document.title = `${name} — Kehadiran & Cuti`;
      }
    }
  }

  async function loadBranding(force = false) {
    if (loadingPromise && !force) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const res = await fetch('/api/settings/branding', { credentials: 'same-origin', cache: 'no-cache' });
        const type = res.headers.get('content-type') || '';
        if (!res.ok || !type.includes('application/json')) throw new Error('Branding tidak tersedia');
        const data = await res.json();
        applyBranding(data);
        return data;
      } catch {
        if (!appliedOnce) applyBranding(window.currentBranding || {});
        return window.currentBranding || {};
      } finally {
        loadingPromise = null;
      }
    })();
    return loadingPromise;
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG, JPG, atau WebP)'));
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        reject(new Error('Ukuran file gambar terlalu besar (maksimal 15 MB)'));
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Gambar tidak dapat dibaca atau format tidak didukung'));
      };
      img.src = objectUrl;
    });
  }

  async function avatarDataUrl(file) {
    const img = await loadImageFromFile(file);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const side = Math.min(width, height);
    if (!side) throw new Error('Ukuran gambar tidak valid');
    const sx = Math.floor((width - side) / 2);
    const sy = Math.floor((height - side) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 200, 200);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 200, 200);
    return canvas.toDataURL('image/jpeg', 0.8);
  }

  async function logoDataUrl(file, maxWidth = 200) {
    const img = await loadImageFromFile(file);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error('Ukuran logo tidak valid');
    const scale = Math.min(1, maxWidth / width);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    if (file.type === 'image/png') {
      const pngUrl = canvas.toDataURL('image/png');
      if (pngUrl.length <= 450000) return pngUrl;
    }

    const flat = document.createElement('canvas');
    flat.width = targetW;
    flat.height = targetH;
    const flatCtx = flat.getContext('2d');
    flatCtx.fillStyle = '#ffffff';
    flatCtx.fillRect(0, 0, targetW, targetH);
    flatCtx.drawImage(canvas, 0, 0);
    return flat.toDataURL('image/jpeg', 0.85);
  }

  window.AbsenBranding = {
    DEFAULT_LOGO,
    AVATAR_SVG,
    applyBranding,
    loadBranding,
    renderAvatarInto,
    avatarCircleHtml,
    avatarInnerHtml
  };
  window.AbsenImageTools = { avatarDataUrl, logoDataUrl };
  window.loadBranding = loadBranding;
  window.applyBranding = applyBranding;
})();
