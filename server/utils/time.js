function getLocalParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const map = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}:${map.second}`,
    hour: Number(map.hour),
    minute: Number(map.minute)
  };
}

function getLocalDate(date = new Date(), timeZone = 'Asia/Jakarta') {
  return getLocalParts(date, timeZone).date;
}

function formatLocalDateTime(isoString, timeZone = 'Asia/Jakarta') {
  if (!isoString) return null;
  const parts = getLocalParts(new Date(isoString), timeZone);
  return `${parts.date} ${parts.time}`;
}

function formatLocalTime(isoString, timeZone = 'Asia/Jakarta') {
  if (!isoString) return null;
  return getLocalParts(new Date(isoString), timeZone).time;
}

function parseTimeToMinutes(timeString) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(timeString || ''));
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function computeLateness(checkInDate, workStartTime, toleranceMinutes, timeZone = 'Asia/Jakarta') {
  const startMinutes = parseTimeToMinutes(workStartTime);
  if (startMinutes === null) {
    throw new Error('Format jam masuk tidak valid');
  }
  const parts = getLocalParts(checkInDate, timeZone);
  const checkInMinutes = parts.hour * 60 + parts.minute;
  const lateMinutes = Math.max(0, checkInMinutes - (startMinutes + toleranceMinutes));
  return {
    isLate: lateMinutes > 0 ? 1 : 0,
    lateMinutes
  };
}

function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  getLocalDate,
  getLocalParts,
  formatLocalDateTime,
  formatLocalTime,
  parseTimeToMinutes,
  computeLateness,
  isValidTimeZone
};
