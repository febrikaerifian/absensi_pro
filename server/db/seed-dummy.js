require('dotenv').config();
const bcrypt = require('bcryptjs');
const { connect, initDb, pool } = require('../config/db');
const { getLocalDate } = require('../utils/time');

const TIME_ZONE = 'Asia/Jakarta';
const DAYS = 30;
const SELFIE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';

const EMPLOYEES = [
  ['Andi Pratama', 'Staf Operasional'],
  ['Rina Wulandari', 'Staf HR'],
  ['Bambang Suryanto', 'Supervisor Lapangan'],
  ['Dewi Lestari', 'Staf Keuangan'],
  ['Fajar Nugroho', 'Staf IT'],
  ['Siti Rahmawati', 'Admin Cabang'],
  ['Agus Setiawan', 'Teknisi'],
  ['Maya Kusuma', 'Customer Service'],
  ['Hendra Gunawan', 'Staf Logistik'],
  ['Putri Amelia', 'Staf Marketing'],
  ['Rizky Ramadhan', 'Staf Operasional'],
  ['Nur Aisyah', 'Staf Keuangan'],
  ['Taufik Hidayat', 'Supervisor Lapangan'],
  ['Lina Marlina', 'Staf HR'],
  ['Eko Susilo', 'Teknisi'],
  ['Dian Puspita', 'Customer Service'],
  ['Bayu Saputra', 'Staf Logistik'],
  ['Intan Permata', 'Staf Marketing'],
  ['Wahyu Kurniawan', 'Staf IT'],
  ['Yuni Kartika', 'Admin Cabang']
];

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function addDays(dateStr, offset) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dayOfWeek(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

function formatClock(totalMinutes) {
  const minutes = ((totalMinutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
}

function localIso(dateStr, clock) {
  return new Date(`${dateStr}T${clock.slice(0, 8)}+07:00`).toISOString();
}

function haversine(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function randomGps(rand, officeLat, officeLng, maxRadius = 115) {
  const angle = rand() * 2 * Math.PI;
  const radius = Math.sqrt(rand()) * maxRadius;
  const lat = officeLat + (radius * Math.cos(angle)) / 111320;
  const lng = officeLng + (radius * Math.sin(angle)) / (111320 * Math.cos((officeLat * Math.PI) / 180));
  return {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
    accuracy: Number((5 + rand() * 16).toFixed(1)),
    distance: Number(haversine(officeLat, officeLng, lat, lng).toFixed(2))
  };
}

async function insertRows(client, table, columns, rows, chunkSize = 80) {
  const cols = columns.join(', ');
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const placeholders = chunk.map((_, i) => {
      const base = i * columns.length;
      return `(${columns.map((__, j) => `$${base + j + 1}`).join(', ')})`;
    }).join(', ');
    await client.query(`INSERT INTO ${table} (${cols}) VALUES ${placeholders}`, chunk.flat());
  }
}

async function main() {
  await initDb();
  const client = await connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query("SELECT id FROM users WHERE username LIKE 'dummy%'");
    const existingIds = existing.rows.map((row) => row.id);
    if (existingIds.length) {
      await client.query('DELETE FROM attendance_records WHERE user_id = ANY($1::int[])', [existingIds]);
      await client.query('DELETE FROM leave_requests WHERE user_id = ANY($1::int[])', [existingIds]);
      await client.query('DELETE FROM users WHERE id = ANY($1::int[])', [existingIds]);
    }

    const admin = await client.query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
    const adminId = admin.rows[0].id;
    const settingsRes = await client.query('SELECT key, value FROM settings');
    const settings = Object.fromEntries(settingsRes.rows.map((row) => [row.key, row.value]));
    const officeLat = Number(settings.office_latitude) || -6.2088;
    const officeLng = Number(settings.office_longitude) || 106.8456;
    const officeName = settings.office_name || 'Kantor Pusat';
    const maxRadius = Math.min(Number(settings.geofence_radius_m) || 150, 150) * 0.76;
    const shiftStart = settings.work_start_time || '08:00';
    const shiftEnd = settings.work_end_time || '17:00';
    const startMinutes = Number(shiftStart.slice(0, 2)) * 60 + Number(shiftStart.slice(3, 5));
    const endMinutes = Number(shiftEnd.slice(0, 2)) * 60 + Number(shiftEnd.slice(3, 5));
    const today = getLocalDate(new Date(), TIME_ZONE);
    const dates = Array.from({ length: DAYS }, (_, index) => addDays(today, index - DAYS + 1));

    const passwordHash = await bcrypt.hash('dummy123', 10);
    const rand = makeRandom(20261229);
    const addrRand = makeRandom(778899);
    const leaveReasons = {
      izin: ['Keperluan keluarga', 'Urusan administrasi', 'Keperluan pribadi'],
      sakit: ['Demam dan istirahat', 'Sakit gigi', 'Gangguan kesehatan'],
      cuti: ['Cuti tahunan', 'Libur bersama keluarga']
    };
    const streets = [
      'Jl. Jend. Sudirman', 'Jl. M.H. Thamrin', 'Jl. Imam Bonjol', 'Jl. Menteng Raya',
      'Jl. Cikini Raya', 'Jl. Teuku Umar', 'Jl. Sutan Syahrir', 'Jl. Kebon Sirih'
    ];
    const districts = ['Menteng', 'Tanah Abang', 'Gambir', 'Sawah Besar', 'Cikini', 'Kebon Sirih'];

    const userRows = EMPLOYEES.map(([name, position], i) => [
      name,
      `dummy${String(i + 1).padStart(2, '0')}`,
      passwordHash,
      'user',
      1,
      `0812-3456-${String(7000 + i).padStart(4, '0')}`,
      position
    ]);
    const users = await client.query(
      `INSERT INTO users (name, username, password_hash, role, is_active, phone, position)
       VALUES ${userRows.map((_, i) => `(${userRows[i].map((__, j) => `$${i * 7 + j + 1}`).join(', ')})`).join(', ')}
       RETURNING id, username, name`,
      userRows.flat()
    );

    const attendanceRows = [];
    const leaveRows = [];

    for (const user of users.rows) {
      for (const date of dates) {
        const weekday = dayOfWeek(date);
        if (weekday === 0) continue;
        if (weekday === 6 && rand() > 0.32) continue;

        const roll = rand();
        if (date !== today && roll < 0.055) {
          const type = rand() < 0.45 ? 'izin' : rand() < 0.75 ? 'sakit' : 'cuti';
          const reasons = leaveReasons[type];
          const reason = reasons[Math.floor(rand() * reasons.length)];
          const createdAt = new Date(`${addDays(date, -2)}T02:00:00.000Z`).toISOString();
          leaveRows.push([user.id, type, date, date, reason, 'approved', adminId, createdAt, 'Disetujui', createdAt, createdAt]);
          continue;
        }
        if (roll < 0.135) continue;

        const isLate = rand() < 0.22;
        const checkInMinutes = isLate
          ? startMinutes + 2 + Math.floor(rand() * 46)
          : startMinutes - 25 + Math.floor(rand() * 25);
        const checkInAt = localIso(date, formatClock(checkInMinutes));
        const lateMinutes = Math.max(0, checkInMinutes - startMinutes);
        const gpsIn = randomGps(rand, officeLat, officeLng, maxRadius);

        let checkOutAt = null;
        let selfieOut = null;
        let gpsOut = null;
        if (date !== today) {
          const checkOutMinutes = endMinutes - 12 + Math.floor(rand() * 68);
          checkOutAt = localIso(date, formatClock(checkOutMinutes));
          selfieOut = SELFIE;
          gpsOut = randomGps(rand, officeLat, officeLng, maxRadius);
        }

        const street = streets[Math.floor(addrRand() * streets.length)];
        const district = districts[Math.floor(addrRand() * districts.length)];
        const address = Math.abs(officeLat + 6.2088) < 0.2 && Math.abs(officeLng - 106.8456) < 0.2
          ? `${street} No. ${1 + Math.floor(addrRand() * 120)}, ${district}, Jakarta Pusat`
          : `${street} No. ${1 + Math.floor(addrRand() * 120)}, Sekitar ${officeName}`;
        attendanceRows.push([
          user.id, date, checkInAt, checkOutAt, lateMinutes > 0 ? 1 : 0, lateMinutes,
          address, checkOutAt ? address : null,
          SELFIE, selfieOut,
          gpsIn.latitude, gpsIn.longitude, gpsIn.accuracy, gpsIn.distance,
          gpsOut ? gpsOut.latitude : null, gpsOut ? gpsOut.longitude : null,
          gpsOut ? gpsOut.accuracy : null, gpsOut ? gpsOut.distance : null,
          user.name, user.username, shiftStart, shiftEnd
        ]);
      }

      const pendingCount = Number(user.username.slice(-2)) <= 6 ? 1 : 0;
      for (let p = 0; p < pendingCount; p++) {
        const startDate = addDays(today, 1 + p);
        const endDate = addDays(startDate, p % 2);
        const type = p % 2 === 0 ? 'cuti' : 'izin';
        const createdAt = new Date().toISOString();
        leaveRows.push([user.id, type, startDate, endDate, leaveReasons[type][0], 'pending', null, null, null, createdAt, createdAt]);
      }
    }

    await insertRows(client, 'attendance_records', [
      'user_id', 'attendance_date', 'check_in_at', 'check_out_at', 'is_late', 'late_minutes',
      'check_in_address', 'check_out_address',
      'selfie_in', 'selfie_out', 'check_in_latitude', 'check_in_longitude', 'check_in_gps_accuracy', 'check_in_distance_m',
      'check_out_latitude', 'check_out_longitude', 'check_out_gps_accuracy', 'check_out_distance_m',
      'user_name_snapshot', 'user_username_snapshot', 'shift_start_snapshot', 'shift_end_snapshot'
    ], attendanceRows);

    await insertRows(client, 'leave_requests', [
      'user_id', 'type', 'start_date', 'end_date', 'reason', 'status',
      'reviewed_by', 'reviewed_at', 'review_note', 'created_at', 'updated_at'
    ], leaveRows);

    await client.query('COMMIT');
    console.log(`Dummy seed selesai: ${users.rows.length} karyawan, ${attendanceRows.length} absensi (${dates[0]} s/d ${today}), ${leaveRows.length} pengajuan izin/cuti.`);
    console.log('Login dummy: dummy01 / dummy123 ... dummy20 / dummy123');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Gagal seeding dummy:', err);
  process.exit(1);
});
