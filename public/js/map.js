(function () {
  const addressCache = new Map();
  const activeMaps = new WeakMap();

  function escapeHtml(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function uniqueParts(parts) {
    const seen = new Set();
    return parts.filter((part) => {
      const key = String(part).trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  async function fetchJson(url, timeoutMs = 4500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function reverseGeocode(lat, lng) {
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (addressCache.has(key)) return addressCache.get(key);

    let address = null;
    const nominatim = await fetchJson(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1&accept-language=id`,
      5000
    );
    if (nominatim && nominatim.display_name) {
      address = uniqueParts(nominatim.display_name.split(',').map((part) => part.trim())).slice(0, 4).join(', ');
    }

    if (!address) {
      const bigData = await fetchJson(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=id`
      );
      if (bigData) {
        const parts = uniqueParts([
          bigData.road || bigData.localityInfo && bigData.localityInfo.administrative && bigData.localityInfo.administrative[3] && bigData.localityInfo.administrative[3].name,
          bigData.subLocality || bigData.neighbourhood,
          bigData.city || bigData.locality || bigData.principalSubdivision
        ]);
        if (parts.length) address = parts.join(', ');
      }
    }

    addressCache.set(key, address);
    return address;
  }

  function pinIcon(kind, letter) {
    if (typeof L === 'undefined') return null;
    return L.divIcon({
      className: 'map-pin-wrapper',
      html: `<div class="map-pin map-pin-${kind}"><span>${escapeHtml(letter)}</span></div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -14]
    });
  }

  function render(container, options) {
    if (!container) return null;
    if (typeof L === 'undefined') {
      container.innerHTML = '<div class="map-unavailable">Peta tidak dapat dimuat saat ini. Koordinat tetap tercatat.</div>';
      return null;
    }
    const opts = options || {};
    const office = opts.office;
    const points = opts.points || [];
    const interactive = opts.interactive !== false;
    if (activeMaps.has(container)) {
      activeMaps.get(container).remove();
      activeMaps.delete(container);
    }
    if (container._leaflet_id) container._leaflet_id = undefined;
    container.innerHTML = '';

    const map = L.map(container, {
      zoomControl: interactive,
      scrollWheelZoom: interactive,
      dragging: interactive,
      touchZoom: interactive,
      doubleClickZoom: interactive,
      attributionControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    const bounds = [];
    if (office && typeof office.latitude === 'number' && typeof office.longitude === 'number') {
      const center = [office.latitude, office.longitude];
      if (office.radius) {
        L.circle(center, {
          radius: Number(office.radius),
          color: '#10b981',
          weight: 2,
          dashArray: '6 6',
          fillColor: '#10b981',
          fillOpacity: 0.12
        }).addTo(map);
      }
      L.marker(center, { icon: pinIcon('office', 'K') })
        .bindPopup(`<strong>${escapeHtml(office.name || 'Kantor')}</strong><br>${center[0].toFixed(6)}, ${center[1].toFixed(6)}`)
        .addTo(map);
      bounds.push(center);
    }

    points.forEach((point) => {
      if (typeof point.lat !== 'number' || typeof point.lng !== 'number') return;
      const marker = L.marker([point.lat, point.lng], {
        icon: pinIcon(point.kind || 'in', point.kind === 'out' ? 'P' : 'M')
      });
      const lines = [`<strong>${escapeHtml(point.label || 'Lokasi Absen')}</strong>`];
      if (point.time) lines.push(`Waktu: ${escapeHtml(point.time)}`);
      if (point.distance !== null && point.distance !== undefined) lines.push(`Jarak: ${Math.round(point.distance)} m`);
      if (point.address) lines.push(escapeHtml(point.address));
      lines.push(`${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`);
      marker.bindPopup(lines.join('<br>'));
      marker.addTo(map);
      bounds.push([point.lat, point.lng]);
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], office && office.radius ? 16 : 15);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 16 });
    } else {
      map.setView([-6.2088, 106.8456], 14);
    }

    activeMaps.set(container, map);
    setTimeout(() => map.invalidateSize(), 120);
    return map;
  }

  function destroy(map) {
    if (map && typeof map.remove === 'function') {
      if (map._container) activeMaps.delete(map._container);
      map.remove();
    }
  }

  window.AbsenMap = { reverseGeocode, render, destroy };
})();
