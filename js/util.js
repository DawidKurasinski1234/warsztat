export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Id z samych znaków 0-9a-f: taki format przyjmuje też Kalendarz Google jako id wydarzenia.
export const uid = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---- Kwoty: w całej aplikacji trzymane jako liczba całkowita groszy ----
export function parseMoney(text) {
  let s = String(text ?? '').replace(/[\s\u00a0\u202f]|zł/gi, '');
  if (!s) return null;
  // Ostatni przecinek lub kropka to separator dziesiętny.
  const i = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (i >= 0) s = s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1);
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
export function parseNum(text) {
  const s = String(text ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const fmt = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
export const zl = (gr) => fmt.format((gr || 0) / 100);
export const moneyInput = (gr) => (gr == null ? '' : (gr / 100).toFixed(2).replace('.', ','));
export const numInput = (n) => (n == null ? '' : String(n).replace('.', ','));

// ---- Daty: zawsze czas lokalny, format RRRR-MM-DD ----
const p2 = (n) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const isoTime = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const toDate = (date, time = '12:00') => new Date(`${date}T${time}:00`);
export const monthOf = (date) => date.slice(0, 7);
export function shiftMonth(ym, by) {
  const [y, m] = ym.split('-').map(Number);
  return isoDate(new Date(y, m - 1 + by, 1)).slice(0, 7);
}
export const monthName = (ym) => {
  const s = toDate(`${ym}-01`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
  return s[0].toUpperCase() + s.slice(1);
};
export const dayName = (date) =>
  toDate(date).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (date) => toDate(date).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });

export function reminderLabel(min) {
  if (min === 0) return 'o tej godzinie';
  if (min % 1440 === 0) return min === 1440 ? '1 dzień' : `${min / 1440} dni`;
  if (min % 60 === 0) return `${min / 60} godz.`;
  return `${min} min`;
}

export function toast(msg) {
  const t = $('#toast');
  // Otwarte okno dialogowe zasłania resztę strony, więc komunikat musi być w nim.
  const dlg = $('dialog[open]');
  (dlg || document.body).append(t);
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 4500);
}

/** Otwiera arkusz udostępniania iPhone'a (np. „Zachowaj w Plikach”), a gdzie go nie ma, pobiera plik. */
export async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

// ---- Ustawienia (tylko na tym urządzeniu, nie trafiają do kopii zapasowej) ----
const DEFAULTS = { reminders: [1440, 60], geminiKey: '', googleClientId: '', lastBackup: '', setupDone: false };
export const settings = {
  get all() {
    try {
      return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('settings') || '{}') };
    } catch {
      return { ...DEFAULTS };
    }
  },
  set(patch) {
    localStorage.setItem('settings', JSON.stringify({ ...this.all, ...patch }));
  },
};
