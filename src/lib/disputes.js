// src/lib/disputes.js
// Extracted from WarRoom.jsx — shared dispute logic

export function getSLA(createdAt) {
  if (!createdAt) return { hours: 0, level: 'normal', label: '—' };
  const diff = Date.now() - new Date(createdAt).getTime();
  const hours = diff / 36e5;
  let level, label;
  if (hours < 1) {
    level = 'normal'; label = `${Math.floor(diff / 60000)}m`;
  } else if (hours < 4) {
    level = 'warning'; label = `${hours.toFixed(1)}h`;
  } else {
    level = 'critical'; label = `${Math.floor(hours)}h`;
  }
  return { hours, level, label };
}
