// Wysyłanie zleceń do Kalendarza Google (w jedną stronę: aplikacja -> Google) oraz pliki .ics.
import { settings, isoDate, isoTime, toDate, reminderLabel } from './util.js';
import * as db from './db.js';

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export const redirectUri = () => new URL('./', location.href.split(/[?#]/)[0]).href;
export const configured = () => !!settings.all.googleClientId;

function token() {
  try {
    const t = JSON.parse(localStorage.getItem('gtoken'));
    return t && t.exp > Date.now() + 60000 ? t.value : null;
  } catch {
    return null;
  }
}
export const connected = () => !!token();

export function login() {
  const state = crypto.randomUUID();
  localStorage.setItem('gstate', state);
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: settings.all.googleClientId, redirect_uri: redirectUri(),
    response_type: 'token', scope: SCOPE, state,
  });
}

/** Odbiera wynik logowania po powrocie z Google. Zwraca 'ok', komunikat błędu albo null. */
export function handleRedirect() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('state')) return null;
  history.replaceState(null, '', location.pathname);
  const expected = localStorage.getItem('gstate');
  localStorage.removeItem('gstate');
  if (!expected || h.get('state') !== expected) return 'Logowanie do Google nie powiodło się. Spróbuj ponownie.';
  if (h.has('error')) return 'Google nie dostał zgody na dostęp do kalendarza.';
  if (!(h.get('scope') || '').includes('calendar.events')) return 'Zaznacz zgodę na kalendarz podczas logowania.';
  localStorage.setItem('gtoken', JSON.stringify({
    value: h.get('access_token'), exp: Date.now() + Number(h.get('expires_in') || 3600) * 1000,
  }));
  return 'ok';
}

/** Osobne przypomnienie zlecenia (dzwonek na liście) jako wydarzenie z powiadomieniem o ustalonej godzinie. */
export const alertOf = (j) => ({
  id: `${j.id}a`, title: j.alert.text, desc: [j.client, j.car, j.plate].filter(Boolean).join(', '), phone: j.phone,
  date: j.alert.date, time: j.alert.time, duration: 15, reminders: [0], free: true,
});

function details(a) {
  const end = new Date(toDate(a.date, a.time).getTime() + a.duration * 60000);
  return {
    summary: a.title || `${a.client} – ${[a.car, a.plate].filter(Boolean).join(' ')}`.replace(/ – $/, ''),
    description: [a.desc, a.phone && `Tel. ${a.phone}`, a.kind === 'trip' && 'Wyjazd do klienta']
      .filter(Boolean).join('\n'),
    end,
  };
}

export function toEvent(a) {
  const { summary, description, end } = details(a);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    status: 'confirmed', summary, description, location: a.address || '',
    start: { dateTime: `${a.date}T${a.time}:00`, timeZone },
    end: { dateTime: `${isoDate(end)}T${isoTime(end)}:00`, timeZone },
    reminders: { useDefault: false, overrides: a.reminders.map((minutes) => ({ method: 'popup', minutes })) },
    ...(a.free ? { transparency: 'transparent' } : {}),
  };
}

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) {
    localStorage.removeItem('gtoken');
    throw new Error('Sesja Google wygasła. Zaloguj się ponownie.');
  }
  return res;
}

/**
 * Co z tego zlecenia trzeba zmienić w Google: samo zlecenie i jego osobne przypomnienie.
 * W `synced` / `alertSynced` pamiętamy dokładnie to, co wysłano, więc wpisanie kwoty nie wymaga ponownej wysyłki.
 * Nie wysyłamy zleceń bez godziny ani dawnych, których nigdy nie było w Google.
 */
function changes(j) {
  const one = (key, id, event, past) => ({ key, id, event, sent: event && JSON.stringify(event), past });
  const alert = j.alert && !j.deleted ? alertOf(j) : null;
  return [
    one('synced', j.id, j.time && !j.deleted ? toEvent(j) : null, j.date < isoDate()),
    one('alertSynced', `${j.id}a`, alert && toEvent(alert), alert && toDate(alert.date, alert.time) < new Date()),
  ].filter((c) => {
    if (!c.event) return !!j[c.key] || (j.deleted && (c.key === 'synced' || !!j.alert));
    return j[c.key] ? j[c.key] !== c.sent : !c.past;
  });
}
export const isPending = (j) => !!j.deleted || changes(j).length > 0;

let running = null;
/** Wysyła wszystkie niewysłane zmiany. Zwraca liczbę wysłanych. */
export function sync() {
  running ??= doSync().finally(() => (running = null));
  return running;
}
async function doSync() {
  let sent = 0;
  for (const j of (await db.all('jobs')).filter(isPending)) {
    for (const c of changes(j)) {
      let res;
      if (c.event) {
        // Id wydarzenia nadaje aplikacja, więc ponowna próba nigdy nie tworzy duplikatu.
        res = await call('POST', API, { id: c.id, ...c.event });
        if (res.status === 409) res = await call('PATCH', `${API}/${c.id}`, c.event);
      } else {
        res = await call('DELETE', `${API}/${c.id}`);
      }
      if (!res.ok && (c.event || ![404, 410].includes(res.status))) {
        const err = await res.json().catch(() => null);
        throw new Error(`Google odrzucił zlecenie (błąd ${res.status}). ${err?.error?.message || ''}`);
      }
      const now = await db.get('jobs', j.id); // zlecenie mogło się zmienić w trakcie wysyłania
      if (now) await db.put('jobs', { ...now, [c.key]: c.event ? c.sent : undefined });
      sent++;
    }
    if (j.deleted) await db.write([['del', 'jobs', j.id]]);
  }
  return sent;
}

// ---- Plik .ics: działa bez logowania, przypomnienia trafiają do Kalendarza Apple ----
export function toIcs(a) {
  const { summary, description, end } = details(a);
  const utc = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const t = (s) => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Warsztat//PL', 'BEGIN:VEVENT',
    `UID:${a.id}@warsztat`, `DTSTAMP:${utc(new Date())}`,
    `DTSTART:${utc(toDate(a.date, a.time))}`, `DTEND:${utc(end)}`,
    `SUMMARY:${t(summary)}`, `DESCRIPTION:${t(description)}`,
    ...(a.address ? [`LOCATION:${t(a.address)}`] : []),
    ...a.reminders.flatMap((m) => [
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t(summary)} (${reminderLabel(m)})`, `TRIGGER:-PT${m}M`, 'END:VALARM',
    ]),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  // Format wymaga łamania długich wierszy.
  const fold = (l) => {
    const c = [...l], out = [];
    for (let i = 0; i < c.length; i += 36) out.push(c.slice(i, i + 36).join(''));
    return out.join('\r\n ');
  };
  return new File([lines.map(fold).join('\r\n') + '\r\n'], 'zlecenie.ics', { type: 'text/calendar' });
}
