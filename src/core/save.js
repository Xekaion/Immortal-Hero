const KEY = 'leesunshin_save';

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!Array.isArray(data.cleared)) return null;
    return data;
  } catch {
    return null;
  }
}

export function saveProgress(cleared) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ cleared, savedAt: new Date().toISOString() }));
  } catch { /* storage unavailable */ }
}

export function clearSave() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
