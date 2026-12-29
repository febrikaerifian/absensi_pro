function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const earthRadius = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidCoordinate(value) {
  const num = Number(value);
  return Number.isFinite(num) && !Number.isNaN(num);
}

function validateGps(gps, settings, locations = []) {
  if (settings.require_gps === '0') {
    const loc = locations[0] || { id: null, name: settings.office_name || 'Kantor Pusat' };
    return { latitude: null, longitude: null, accuracy: null, distance: null, office_location_id: loc.id || null, office_location_name: loc.name };
  }
  if (!gps || !isValidCoordinate(gps.latitude) || !isValidCoordinate(gps.longitude)) {
    return { error: 'GPS wajib diaktifkan untuk melakukan absensi', code: 'GPS_REQUIRED' };
  }
  const latitude = Number(gps.latitude);
  const longitude = Number(gps.longitude);
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { error: 'Koordinat GPS tidak valid', code: 'GPS_INVALID' };
  }

  const list = locations.length ? locations : [{
    id: null,
    name: settings.office_name || 'Kantor Pusat',
    latitude: Number(settings.office_latitude),
    longitude: Number(settings.office_longitude),
    radius_m: Number(settings.geofence_radius_m)
  }];

  let bestMatch = null;
  let minDistance = Infinity;

  for (const loc of list) {
    const dist = distanceMeters(latitude, longitude, Number(loc.latitude), Number(loc.longitude));
    if (dist <= loc.radius_m) {
      if (dist < minDistance) {
        minDistance = dist;
        bestMatch = loc;
      }
    }
  }

  if (!bestMatch) {
    // Find closest to report distance
    let closestDist = Infinity;
    let closestLoc = list[0];
    for (const loc of list) {
      const dist = distanceMeters(latitude, longitude, Number(loc.latitude), Number(loc.longitude));
      if (dist < closestDist) {
        closestDist = dist;
        closestLoc = loc;
      }
    }
    const radius = closestLoc.radius_m;
    return {
      error: `Anda berada ${Math.round(closestDist)} m dari ${closestLoc.name} (maksimal ${radius} m)`,
      code: 'OUT_OF_GEOFENCE',
      distance_m: Math.round(closestDist),
      radius_m: radius
    };
  }

  const accuracy = gps.accuracy !== undefined && Number.isFinite(Number(gps.accuracy)) ? Number(gps.accuracy) : null;
  return {
    latitude,
    longitude,
    accuracy,
    distance: Math.round(minDistance * 100) / 100,
    office_location_id: bestMatch.id || null,
    office_location_name: bestMatch.name
  };
}

function validateSelfie(dataUrl, settings) {
  if (settings.require_selfie === '0') {
    return { value: null, error: null };
  }
  if (typeof dataUrl !== 'string' || !/^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    return { value: null, error: 'Foto selfie wajib diambil menggunakan kamera' };
  }
  if (dataUrl.length > 2000000) {
    return { value: null, error: 'Ukuran foto selfie terlalu besar' };
  }
  return { value: dataUrl, error: null };
}

module.exports = { distanceMeters, validateGps, validateSelfie };
