// Baza na urządzeniu (IndexedDB). Zdjęcia faktur są osobno, żeby listy ładowały się szybko.
export const STORES = ['jobs', 'invoices', 'pages'];

// Dawniej zlecenie miało wpisywany ręcznie zarobek (amount). Teraz jest tylko kwota za naprawę, a zarobek liczy podsumowanie.
const modern = ({ amount, ...j }) => ({ ...j, repair: j.repair ?? amount ?? null });

function upgrade(d, tx, from) {
  if (from < 1) return STORES.forEach((s) => d.createObjectStore(s, { keyPath: 'id' }));
  if (from === 2) {
    const s = tx.objectStore('jobs');
    s.getAll().onsuccess = (e) => e.target.result.forEach((j) => s.put(modern(j)));
    return;
  }
  // Wersja 1 trzymała wizyty osobno. Teraz wizyta i zlecenie to jeden wpis.
  const jobs = tx.objectStore('jobs');
  const visits = tx.objectStore('appts').getAll();
  visits.onsuccess = () => {
    const old = jobs.getAll();
    old.onsuccess = () => {
      for (const { type, reason, synced, ...v } of visits.result.filter((x) => !x.deleted)) {
        const job = old.result.find((j) => j.apptId === v.id);
        jobs.put(modern({ ...v, kind: type, desc: reason, ...job, time: v.time, duration: v.duration, reminders: v.reminders }));
      }
      for (const j of old.result.filter((x) => !visits.result.some((v) => v.id === x.apptId)))
        jobs.put(modern({ time: '', duration: 60, reminders: [], ...j }));
    };
  };
}

const opened = new Promise((res, rej) => {
  const r = indexedDB.open('warsztat', 3);
  r.onupgradeneeded = (e) => upgrade(r.result, r.transaction, e.oldVersion);
  r.onsuccess = () => {
    r.result.onversionchange = () => r.result.close(); // nie blokuj nowszej wersji w innym oknie
    res(r.result);
  };
  r.onerror = () => rej(r.error);
});

const ask = (req) => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error);
});

export const all = async (s) => ask((await opened).transaction(s).objectStore(s).getAll());
export const get = async (s, id) => ask((await opened).transaction(s).objectStore(s).get(id));

/** Zapisuje wszystko albo nic: ops = [['put', store, obiekt], ['del', store, id]] */
export async function write(ops) {
  if (!ops.length) return;
  const tx = (await opened).transaction([...new Set(ops.map((o) => o[1]))], 'readwrite');
  for (const [op, store, v] of ops) {
    const s = tx.objectStore(store);
    if (op === 'put') s.put(v);
    else s.delete(v);
  }
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
export const put = (s, v) => write([['put', s, v]]);

export async function exportAll() {
  const out = { app: 'warsztat', version: 2, exported: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  return out;
}

export async function importAll(data) {
  if (data?.app !== 'warsztat' || data.version !== 2) throw new Error('To nie jest kopia zapasowa tej aplikacji.');
  const ops = [];
  for (const s of STORES) {
    if (!Array.isArray(data[s]) || data[s].some((r) => typeof r?.id !== 'string' || !/^[0-9a-f]{32}$/.test(r.id)))
      throw new Error('Plik kopii jest uszkodzony.');
    for (const r of data[s]) ops.push(['put', s, s === 'jobs' ? modern(r) : r]);
  }
  await write(ops);
}
