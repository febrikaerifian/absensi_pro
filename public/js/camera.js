function distanceMeters(lat1, lon1, lat2, lon2) {
  const r = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lon2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getGps(settings) {
  if (!settings.require_gps) return Promise.resolve(null);
  if (!navigator.geolocation) {
    return Promise.reject(new Error('Perangkat tidak mendukung GPS'));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const gps = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy
        };
        const distance = distanceMeters(gps.latitude, gps.longitude, settings.office_latitude, settings.office_longitude);
        if (distance > settings.geofence_radius_m) {
          const err = new Error(`Anda berada ${Math.round(distance)} m dari kantor (maksimal ${settings.geofence_radius_m} m)`);
          err.code = 'OUT_OF_GEOFENCE';
          err.distance_m = Math.round(distance);
          reject(err);
          return;
        }
        resolve({ ...gps, distance_m: Math.round(distance) });
      },
      (err) => {
        const messages = {
          1: 'Izin lokasi ditolak. Aktifkan GPS di pengaturan browser.',
          2: 'Lokasi tidak tersedia. Pastikan GPS aktif.',
          3: 'Waktu pencarian lokasi habis. Coba lagi.'
        };
        reject(new Error(messages[err.code] || 'Gagal mendeteksi lokasi'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

function confirmLocation(gpsInfo, settings, mode) {
  return new Promise((resolve, reject) => {
    const modal = document.getElementById('location-modal');
    const info = document.getElementById('location-info');
    const continueBtn = document.getElementById('location-continue');
    const cancelBtn = document.getElementById('location-cancel');
    let map = null;
    let address = null;
    let settled = false;

    function finish(error, result) {
      if (settled) return;
      settled = true;
      continueBtn.removeEventListener('click', onContinue);
      cancelBtn.removeEventListener('click', onCancel);
      document.removeEventListener('absen:modal-closed', onClosed);
      if (map) {
        window.AbsenMap.destroy(map);
        map = null;
      }
      modal.classList.remove('open');
      if (error) reject(error);
      else resolve(result);
    }

    function onContinue() {
      finish(null, address);
    }
    function onCancel() {
      finish(new Error('Pembatalan lokasi'));
    }
    function onClosed(event) {
      if (event.detail && event.detail.id === 'location-modal') {
        finish(new Error('Pembatalan lokasi'));
      }
    }

    if (!gpsInfo) {
      finish(null, null);
      return;
    }

    info.innerHTML = `<div class="map-info-address">Memuat alamat...</div>
      <div class="map-info-sub">${Math.round(gpsInfo.distance_m)} m dari ${settings.office_name} · Dalam Radius</div>`;
    modal.classList.add('open');
    continueBtn.addEventListener('click', onContinue);
    cancelBtn.addEventListener('click', onCancel);
    document.addEventListener('absen:modal-closed', onClosed);

    map = window.AbsenMap.render(document.getElementById('location-map'), {
      office: {
        name: settings.office_name,
        latitude: settings.office_latitude,
        longitude: settings.office_longitude,
        radius: settings.geofence_radius_m
      },
      points: [{
        lat: gpsInfo.latitude,
        lng: gpsInfo.longitude,
        label: mode === 'pulang' ? 'Lokasi Absen Pulang' : 'Lokasi Absen Masuk',
        distance: gpsInfo.distance_m,
        kind: 'in'
      }]
    });

    window.AbsenMap.reverseGeocode(gpsInfo.latitude, gpsInfo.longitude).then((found) => {
      if (settled) return;
      address = found;
      info.innerHTML = `<div class="map-info-address">${escapeHtml(found || 'Alamat tidak tersedia (koordinat tercatat)')}</div>
        <div class="map-info-sub">${Math.round(gpsInfo.distance_m)} m dari ${settings.office_name} · ${gpsInfo.latitude.toFixed(6)}, ${gpsInfo.longitude.toFixed(6)}</div>`;
    });
  });
}

function applySelfieWatermark(ctx, width, height, info = {}) {
  const now = info.now instanceof Date ? info.now : new Date();
  const dateText = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(now);
  const timeText = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).format(now).replace(/\./g, ':');
  const name = String(info.name || 'Karyawan').trim() || 'Karyawan';
  const hasCoords = info.latitude !== null && info.latitude !== undefined && info.longitude !== null && info.longitude !== undefined
    && Number.isFinite(Number(info.latitude)) && Number.isFinite(Number(info.longitude));
  const coordText = hasCoords
    ? `Koordinat: ${Number(info.latitude).toFixed(6)}, ${Number(info.longitude).toFixed(6)}`
    : 'Koordinat: GPS tidak tersedia';
  const lines = [name, `${dateText} ${timeText} WIB`, coordText];

  const padX = Math.max(10, Math.round(width * 0.03));
  const maxTextWidth = Math.max(40, width - padX * 2);
  let fontSize = Math.max(11, Math.round(width * 0.033));
  let lineHeight = Math.round(fontSize * 1.38);
  const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const widestLine = () => {
    let max = 0;
    lines.forEach((line, index) => {
      ctx.font = `${index === 0 ? 700 : 500} ${fontSize}px ${fontFamily}`;
      max = Math.max(max, ctx.measureText(line).width);
    });
    return max;
  };
  while (fontSize > 8 && widestLine() > maxTextWidth) {
    fontSize -= 1;
    lineHeight = Math.round(fontSize * 1.38);
  }

  const padY = Math.max(6, Math.round(fontSize * 0.6));
  const boxHeight = Math.min(height, padY * 2 + lineHeight * lines.length);
  const boxTop = height - boxHeight;

  ctx.save();
  ctx.fillStyle = 'rgba(10, 18, 32, 0.72)';
  ctx.fillRect(0, boxTop, width, boxHeight);
  ctx.fillStyle = 'rgba(96, 165, 250, 0.95)';
  ctx.fillRect(0, boxTop, width, Math.max(2, Math.round(fontSize * 0.14)));

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
  const textTop = boxTop + padY;
  lines.forEach((line, index) => {
    ctx.font = `${index === 0 ? 700 : 500} ${fontSize}px ${fontFamily}`;
    ctx.fillText(line, padX, textTop + index * lineHeight, maxTextWidth);
  });
  ctx.restore();
}

function captureSelfie(gpsInfo, settings, address, meta) {
  return new Promise((resolve, reject) => {
    const modal = document.getElementById('camera-modal');
    const video = document.getElementById('camera-video');
    const placeholder = document.getElementById('camera-placeholder');
    const status = document.getElementById('camera-status');
    const captureBtn = document.getElementById('camera-capture');
    const cancelBtn = document.getElementById('camera-cancel');
    const mapWrap = document.getElementById('camera-map-wrap');
    let stream = null;
    let map = null;
    let settled = false;

    function finish(error, dataUrl) {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      if (map) {
        window.AbsenMap.destroy(map);
        map = null;
      }
      modal.classList.remove('open');
      captureBtn.removeEventListener('click', onCapture);
      cancelBtn.removeEventListener('click', onCancel);
      document.removeEventListener('absen:modal-closed', onClosed);
      mapWrap.classList.add('hidden');
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve({ dataUrl, address: address || null });
    }

    function onCapture() {
      if (!video.videoWidth) return;
      const maxWidth = 480;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      applySelfieWatermark(ctx, canvas.width, canvas.height, {
        name: (meta && meta.name) || '',
        latitude: gpsInfo ? gpsInfo.latitude : null,
        longitude: gpsInfo ? gpsInfo.longitude : null
      });
      const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
      finish(null, dataUrl);
    }

    function onCancel() {
      finish(new Error('Pembatalan pengambilan foto'));
    }

    function onClosed(event) {
      if (event.detail && event.detail.id === 'camera-modal') {
        finish(new Error('Pembatalan pengambilan foto'));
      }
    }

    status.textContent = gpsInfo
      ? `GPS aktif · ${gpsInfo.distance_m} m dari ${settings.office_name}`
      : 'GPS tidak diwajibkan';
    placeholder.classList.remove('hidden');
    video.classList.add('hidden');
    captureBtn.disabled = true;
    modal.classList.add('open');
    captureBtn.addEventListener('click', onCapture);
    cancelBtn.addEventListener('click', onCancel);
    document.addEventListener('absen:modal-closed', onClosed);

    if (gpsInfo) {
      mapWrap.classList.remove('hidden');
      document.getElementById('camera-address').textContent = address || 'Alamat tidak tersedia (koordinat tercatat)';
      document.getElementById('camera-location-sub').textContent =
        `${Math.round(gpsInfo.distance_m)} m dari ${settings.office_name} · ${gpsInfo.latitude.toFixed(6)}, ${gpsInfo.longitude.toFixed(6)}`;
      map = window.AbsenMap.render(document.getElementById('camera-map'), {
        office: {
          name: settings.office_name,
          latitude: settings.office_latitude,
          longitude: settings.office_longitude,
          radius: settings.geofence_radius_m
        },
        points: [{
          lat: gpsInfo.latitude,
          lng: gpsInfo.longitude,
          label: 'Lokasi Anda',
          distance: gpsInfo.distance_m,
          kind: 'in'
        }],
        interactive: false
      });
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      finish(new Error('Kamera tidak tersedia. Buka aplikasi melalui HTTPS atau localhost.'));
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } }, audio: false })
      .then((mediaStream) => {
        stream = mediaStream;
        video.srcObject = mediaStream;
        return video.play();
      })
      .then(() => {
        placeholder.classList.add('hidden');
        video.classList.remove('hidden');
        captureBtn.disabled = false;
      })
      .catch(() => {
        finish(new Error('Izin kamera ditolak atau kamera sedang dipakai aplikasi lain.'));
      });
  });
}

function showImage(dataUrl, caption) {
  const modal = document.getElementById('image-modal');
  document.getElementById('image-modal-title').textContent = caption || 'Foto Selfie';
  document.getElementById('image-modal-img').src = dataUrl || '';
  modal.classList.add('open');
}

window.AbsenCapture = { getGps, confirmLocation, captureSelfie, showImage, distanceMeters, applySelfieWatermark };
