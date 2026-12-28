import {
  $, $$, esc, uid, parseMoney, parseNum, zl, moneyInput, numInput, isoDate, monthOf, shiftMonth,
  monthName, dayName, shortDate, isoTime, toDate, reminderLabel, toast, shareFile, settings,
} from './util.js';
import * as db from './db.js';
import * as google from './google.js';
import { loadPhoto, readInvoice } from './ocr.js';
import { photosToPdf } from './pdf.js';

const TITLES = { calendar: 'Kalendarz', invoices: 'Faktury', jobs: 'Zlecenia', trips: 'Wyjazdy', summary: 'Podsumowanie' };
const S = { tab: 'calendar', month: isoDate().slice(0, 7), day: isoDate(), jobs: [], invoices: [], pending: 0 };

// ---------------------------------------------------------------- dane
async function refresh() {
  const [jobs, invoices] = await Promise.all([db.all('jobs'), db.all('invoices')]);
  S.pending = jobs.filter(google.isPending).length;
  S.jobs = jobs.filter((j) => !j.deleted);
  S.invoices = invoices;
  render();
}
const sum = (list, f) => list.reduce((t, x) => t + (f(x) || 0), 0);
const byDate = (a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || (a.updated || 0) - (b.updated || 0);
const byDateDesc = (a, b) => byDate(b, a);
const inMonth = (list) => list.filter((x) => monthOf(x.date) === S.month).sort(byDate);
const invoicesOf = (id) => S.invoices.filter((i) => i.jobId === id);

// ---------------------------------------------------------------- widoki
const plate = (p) => (p ? `<span class="plate"><i>PL</i>${esc(p)}</span>` : '');
const monthBar = () => `<div class="monthbar">
  <button class="icon" data-act="month" data-by="-1" aria-label="Poprzedni miesiąc">‹</button>
  <h2>${monthName(S.month)}</h2>
  <button class="icon" data-act="month" data-by="1" aria-label="Następny miesiąc">›</button></div>`;
const empty = (msg) => `<p class="empty">${msg}</p>`;

/** Przycisk plus: każda zakładka ma w nim swoje funkcje. */
const PHOTO = `<label>Zrób zdjęcie faktury<input type="file" accept="image/*" capture="environment" data-photos hidden></label>
  <label>Wybierz fakturę z galerii<input type="file" accept="image/*" multiple data-photos hidden></label>`;
const NEW_JOB = '<button data-act="new-job" data-kind="shop">Dodaj zlecenie</button>';
const NEW_TRIP = '<button data-act="new-job" data-kind="trip">Dodaj wyjazd</button>';
const NEW_INVOICE = '<button data-act="new-invoice">Dodaj fakturę ręcznie</button>';
const PLUS = {
  calendar: NEW_JOB + NEW_TRIP,
  invoices: PHOTO + NEW_INVOICE,
  jobs: NEW_JOB + NEW_TRIP,
  trips: NEW_TRIP + NEW_INVOICE,
  summary: '<button data-act="csv">Zapisz listę faktur do Excela</button><button data-act="backup">Zapisz kopię zapasową</button>',
};
function toggleMenu(open) {
  $('#menu').hidden = !open;
  $('#plus').setAttribute('aria-expanded', open);
}

function render() {
  $('#title').textContent = TITLES[S.tab];
  $$('#tabs button').forEach((b) => {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $('#menu').innerHTML = PLUS[S.tab];
  toggleMenu(false);
  $('#main').innerHTML = { calendar, invoices, jobs, trips, summary }[S.tab]();
}

/** Wspólny wiersz zlecenia; `lead` to godzina w kalendarzu albo dzień na listach. */
function jobRow(j, lead) {
  const trip = j.kind === 'trip';
  const due = j.repair == null && (j.done || j.date <= isoDate());
  const ring = j.alert && toDate(j.alert.date, j.alert.time) > new Date();
  const tel = (j.phone || '').replace(/[^\d+]/g, '');
  return `<div class="row job ${trip ? 'trip' : ''} ${j.done ? 'done' : ''}" data-act="job" data-id="${esc(j.id)}">
    <button class="check" data-act="done" data-id="${esc(j.id)}" aria-pressed="${!!j.done}" aria-label="Zrealizowane: ${esc(j.client)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7.500 12.500 3 3 6-6.500"/></svg></button>
    <button class="open" data-act="job" data-id="${esc(j.id)}">
    <time>${lead}</time>
    <span class="body"><strong>${esc(j.client)}</strong><span>${esc(j.car)} ${plate(j.plate)}</span>
    <span class="dim">${[trip && S.tab !== 'trips' && 'Wyjazd', esc(j.desc)].filter(Boolean).join(': ')}</span>
    ${ring ? `<span class="ring">Przypomnienie: ${shortDate(j.alert.date)}, ${esc(j.alert.time)}</span>` : ''}
    ${j.done ? '<span class="finished">Zrealizowane</span>' : ''}</span></button>
    <div class="side">${j.repair != null ? `<b class="sum ${j.done ? 'in' : ''}">${zl(j.repair)}</b>` : due ? '<span class="dim">Bez kwoty</span>' : ''}
    <div class="quick"><button class="call ${ring ? 'on' : ''}" data-act="alert" data-id="${esc(j.id)}" aria-label="${ring ? 'Zmień' : 'Dodaj'} przypomnienie: ${esc(j.client)}"><svg viewBox="0 0 24 24"><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500a2.200 2.200 0 0 0 4 0"/></svg></button>
    ${tel ? `<a class="call" data-act="call" href="tel:${tel}" aria-label="Zadzwoń: ${esc(j.client)}"><svg viewBox="0 0 24 24"><path d="M6 3.500h3.200l1.600 4.300-2.100 1.500a12 12 0 0 0 6 6l1.500-2.100 4.300 1.600V18a2.500 2.500 0 0 1-2.700 2.500A16 16 0 0 1 3.500 6.200 2.500 2.500 0 0 1 6 3.500z"/></svg></a>` : ''}</div></div></div>`;
}
function invoiceRow(i) {
  const j = S.jobs.find((x) => x.id === i.jobId);
  return `<button class="row" data-act="invoice" data-id="${esc(i.id)}">
    <time>${shortDate(i.date)}</time>
    <span class="body"><strong>${esc(i.seller || 'Bez nazwy sprzedawcy')}</strong>
    <span class="dim">${esc(i.number || 'Bez numeru')}</span>
    ${j ? `<span>${esc([j.client, j.car].filter(Boolean).join(', '))} ${plate(j.plate)}</span>` : ''}</span>
    <b class="sum out">${zl(i.gross)}</b></button>`;
}
/** Lista od najnowszych, z nagłówkami miesięcy. */
function byMonths(list, row, none) {
  if (!list.length) return empty(none);
  let month = '';
  return `<section>${[...list].sort(byDateDesc).map((x) => {
    const m = monthOf(x.date);
    const head = m === month ? '' : `<h3>${monthName(m)}</h3>`;
    month = m;
    return head + row(x);
  }).join('')}</section>`;
}

function calendar() {
  const [y, m] = S.month.split('-').map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  let cells = '<span></span>'.repeat(lead);
  for (let d = 1; d <= days; d++) {
    const date = `${S.month}-${String(d).padStart(2, '0')}`;
    const on = S.jobs.filter((j) => j.date === date);
    const cls = [date === isoDate() && 'today', date === S.day && 'sel'].filter(Boolean).join(' ');
    cells += `<button class="${cls}" data-act="day" data-date="${date}" aria-pressed="${date === S.day}"
      aria-label="${dayName(date)}, zlecenia: ${on.length}">${d}<span class="dots">${
      on.slice(0, 4).map((j) => `<i class="${j.kind === 'trip' ? 'trip' : ''} ${j.done ? 'done' : ''}"></i>`).join('')}</span></button>`;
  }
  const today = S.jobs.filter((j) => j.date === S.day).sort(byDate);
  return `${google.configured() && S.pending ? `<button class="notice" data-act="sync">Do wysłania do Google: ${S.pending}<b>Wyślij</b></button>` : ''}
  ${monthBar()}
  <div class="grid"><b>pn</b><b>wt</b><b>śr</b><b>cz</b><b>pt</b><b>sb</b><b>nd</b>${cells}</div>
  <section><h3>${dayName(S.day)}</h3>
  ${today.map((j) => jobRow(j, esc(j.time || '–'))).join('') || empty('Nic nie zaplanowano na ten dzień.')}</section>
  <button class="add" data-act="new-job" data-kind="shop">Dodaj zlecenie</button>`;
}
const invoices = () => byMonths(S.invoices, invoiceRow,
  'Nie ma jeszcze faktur. Dotknij plusa i zrób zdjęcie, a pozycje i ceny wpiszą się same.');
const jobs = () => byMonths(S.jobs, (j) => jobRow(j, shortDate(j.date)), 'Nie ma jeszcze zleceń. Dotknij plusa, żeby dodać pierwsze.');
const trips = () => byMonths(S.jobs.filter((j) => j.kind === 'trip'), (j) => jobRow(j, shortDate(j.date)),
  'Nie ma jeszcze wyjazdów. Dotknij plusa, żeby dodać pierwszy.');

function summary() {
  // Do zarobku liczą się tylko zlecenia odhaczone jako zrealizowane.
  const month = inMonth(S.jobs);
  const all = month.filter((j) => j.done);
  const open = month.filter((j) => !j.done);
  const away = all.filter((j) => j.kind === 'trip');
  const shop = all.filter((j) => j.kind !== 'trip');
  const inv = inMonth(S.invoices);
  const missing = all.filter((j) => j.repair == null).length;
  const income = sum(all, (j) => j.repair);
  const travel = sum(away, (j) => j.travel), parts = sum(all, bareParts), bills = sum(inv, (i) => i.gross);
  const costs = travel + parts + bills;
  const line = (label, gr, cls = '') => `<dt>${label}</dt><dd class="${cls}">${zl(gr)}</dd>`;
  return `${monthBar()}
  <h3>Naprawy</h3>
  <div class="total"><dl>${line(`Warsztat (${shop.length})`, sum(shop, (j) => j.repair), 'in')}${line(`Wyjazdy (${away.length})`, sum(away, (j) => j.repair), 'in')}${line('<b>Razem</b>', income, 'in')}${open.length ? line(`Niezrealizowane (${open.length})`, sum(open, (j) => j.repair)) : ''}</dl>
    ${missing ? `<p class="missing">Zrealizowane bez wpisanej kwoty: ${missing}</p>` : ''}</div>
  <h3>Koszty</h3>
  <div class="total"><dl>${line('Dojazdy', travel, 'out')}${line('Części bez faktury', parts, 'out')}${line('Faktury brutto', bills, 'out')}${line('<b>Razem</b>', costs, 'out')}</dl></div>
  <h3>Zarobek</h3>
  <div class="total"><span>Naprawy minus koszty</span><strong class="${income < costs ? 'out' : 'in'}">${zl(income - costs)}</strong></div>
  <h3>Faktury</h3>
  <div class="total"><dl>${line('Netto', sum(inv, (i) => i.net), 'out')}${line('VAT', sum(inv, (i) => i.vat), 'out')}${line('Brutto', sum(inv, (i) => i.gross), 'out')}</dl></div>
  <section>${inv.map(invoiceRow).join('') || empty('W tym miesiącu nie ma faktur.')}</section>`;
}

/** Lista faktur z wybranego miesiąca jako plik, który otworzy Excel lub Numbers. */
function exportCsv() {
  const list = inMonth(S.invoices);
  if (!list.length) return toast('W tym miesiącu nie ma faktur.');
  // Apostrof chroni przed tekstem, który Excel wziąłby za formułę.
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const rows = list.map((i) => {
    const j = S.jobs.find((x) => x.id === i.jobId) || {};
    return [cell(i.date), cell(i.seller), cell(i.number), cell(j.client), cell(j.car), cell(j.plate),
      moneyInput(i.net), moneyInput(i.vat), moneyInput(i.gross)].join(';');
  });
  const text = ['Data;Sprzedawca;Numer;Klient;Samochód;Rejestracja;Netto;VAT;Brutto', ...rows].join('\r\n');
  return shareFile(new File(['\ufeff' + text], `faktury-${S.month}.csv`, { type: 'text/csv' }));
}
async function backup() {
  const f = new File([JSON.stringify(await db.exportAll())], `warsztat-kopia-${isoDate()}.json`, { type: 'application/json' });
  if (await shareFile(f)) settings.set({ lastBackup: isoDate() });
}

// ---------------------------------------------------------------- arkusz z formularzem
const sheet = $('#sheet');
let form = null; // { dirty, submit, input, acts, onClose }

function openSheet(title, body, handlers, save = 'Zatwierdź') {
  form?.onClose?.();
  form = { dirty: false, ...handlers };
  sheet.innerHTML = `<form novalidate><div class="bar"><button type="button" data-act="close">Anuluj</button>
    <h2>${title}</h2></div><div class="fields">${body}</div><div class="foot"><button class="add" id="save">${save}</button></div></form>`;
  if (!sheet.open) sheet.showModal();
  $('.fields', sheet).scrollTop = 0;
}
function closeSheet(force) {
  if (!force && form?.dirty && !confirm('Odrzucić niezapisane zmiany?')) return;
  form?.onClose?.();
  form = null;
  document.body.append($('#toast'));
  sheet.close();
  sheet.innerHTML = '';
}
const F = (n) => sheet.querySelector(`[name="${n}"]`);
const val = (n) => F(n)?.value.trim() ?? '';

const field = (label, name, value = '', attrs = '') =>
  `<label class="f"><span>${label}</span><input name="${name}" value="${esc(value)}" autocomplete="off" ${attrs}></label>`;
const money = (label, name, gr) => field(label, name, moneyInput(gr), 'inputmode="decimal" placeholder="0,00"');
const area = (label, name, value = '') =>
  `<label class="f"><span>${label}</span><textarea name="${name}" rows="2">${esc(value)}</textarea></label>`;
const del = (label) => `<button type="button" class="danger" data-act="delete">${label}</button>`;

/** Znani klienci ze zleceń, najnowsze dane pierwsze. */
function clients() {
  const map = new Map();
  for (const x of [...S.jobs].sort((a, b) => (b.updated || 0) - (a.updated || 0)))
    if (!map.has(x.client)) map.set(x.client, x);
  return map;
}
const clientFields = (x) => `<div class="group">
  ${field('Klient', 'client', x.client, 'list="clients" autocapitalize="words" placeholder="Imię i nazwisko"')}
  <datalist id="clients">${[...clients().keys()].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
  ${field('Telefon', 'phone', x.phone, 'type="tel"')}
  ${field('Samochód', 'car', x.car, 'placeholder="Marka i model"')}
  ${field('Nr rejestracyjny', 'plate', x.plate, 'autocapitalize="characters" class="up"')}</div>`;
const readClient = () => ({
  client: val('client'), phone: val('phone'), car: val('car'), plate: val('plate').toUpperCase(),
});
function autofill(e) {
  if (e.target.name !== 'client') return;
  const c = clients().get(e.target.value.trim());
  if (c) for (const n of ['phone', 'car', 'plate', 'address']) if (F(n) && !val(n) && c[n]) F(n).value = c[n];
}
/** Sprawdza pola wymagane i kwoty; pierwsze błędne pole dostaje kursor. */
function valid(required, moneyFields = []) {
  $$('.bad', sheet).forEach((x) => x.classList.remove('bad'));
  const bad = (el, msg) => {
    el.classList.add('bad');
    el.focus();
    toast(msg);
    return false;
  };
  for (const [n, msg] of required) if (!val(n)) return bad(F(n), msg);
  for (const n of moneyFields) if (val(n) && (parseMoney(val(n)) ?? -1) < 0) return bad(F(n), 'Wpisz kwotę, na przykład 250,00.');
  return true;
}

// ---------------------------------------------------------------- przypomnienia
const PRESETS = [15, 60, 120, 1440, 2880];
function reminderField(selected) {
  const opts = [...new Set([...PRESETS, ...selected])].sort((a, b) => a - b);
  return `<fieldset class="reminders"><legend>Przypomnij wcześniej</legend><div class="chips">
    ${opts.map((m) => `<label><input type="checkbox" name="rem" value="${m}" ${selected.includes(m) ? 'checked' : ''}><span>${reminderLabel(m)}</span></label>`).join('')}</div>
    <div class="inline"><input name="remN" inputmode="numeric" placeholder="Ile" aria-label="Ile wcześniej">
    <select name="remU" aria-label="Jednostka"><option value="1">minut</option><option value="60">godzin</option><option value="1440">dni</option></select>
    <button type="button" data-act="add-reminder">Dodaj</button></div></fieldset>`;
}
const readReminders = () => $$('[name=rem]:checked', sheet).map((x) => Number(x.value)).sort((a, b) => a - b);
function addReminder() {
  const min = Math.round((parseNum(val('remN')) ?? 0) * Number(val('remU')));
  if (!(min > 0 && min <= 40320)) return toast('Przypomnienie może być najwyżej 28 dni wcześniej.');
  const now = [...new Set([...readReminders(), min])];
  if (now.length > 5) return toast('Kalendarz Google przyjmuje najwyżej 5 przypomnień.');
  $('.reminders', sheet).outerHTML = reminderField(now);
  form.dirty = true;
}

// ---------------------------------------------------------------- Google
async function autoSync() {
  if (google.configured() && google.connected()) await runSync(false);
}
async function runSync(loud = true) {
  if (!navigator.onLine) return toast('Brak internetu. Zlecenia czekają na wysłanie.');
  if (!google.connected()) return google.login();
  try {
    const n = await google.sync();
    if (n || loud) toast('Kalendarz Google jest aktualny.');
  } catch (e) {
    toast(e instanceof TypeError ? 'Brak internetu. Zlecenia czekają na wysłanie.' : e.message);
  }
  await refresh();
}

// ---------------------------------------------------------------- zlecenia i wyjazdy
// Część zlecenia jest wpisana ręcznie { name, cost } albo wybrana z faktury { name, cost, src: id faktury, item: id pozycji, qty }.
const itemId = (x, n) => x.id ?? String(n); // starsze pozycje nie mają id, więc liczy się ich kolejność
const itemQty = (x) => (x.qty > 0 ? x.qty : 1);
const round3 = (n) => Math.round(n * 1000) / 1000;
const billOf = (p) => p.src && S.invoices.find((i) => i.id === p.src);
const itemOf = (p) => billOf(p)?.items.find((x, n) => itemId(x, n) === p.item);
/** Cena wybranej części zawsze z faktury, więc poprawka na fakturze zmienia też zlecenie. */
const partCost = (p) => {
  const x = itemOf(p);
  return x ? Math.round((x.gross || 0) * p.qty / itemQty(x)) : p.cost;
};
const partsOf = (j) => j.partList || (j.parts ? [{ name: 'Części', cost: j.parts }] : []);
/** Koszt części, których nie ma na żadnej zapisanej fakturze. */
const bareParts = (j) => sum(partsOf(j).filter((p) => !billOf(p)), (p) => p.cost);
const pickedElsewhere = (jobId) => S.jobs.filter((x) => x.id !== jobId).flatMap(partsOf).filter((p) => p.src);
const usedQty = (list, src, item) => sum(list.filter((p) => p.src === src && p.item === item), (p) => p.qty);
const billName = (i) => i.seller || i.number || 'Faktura';

const partRow = (p = {}) => {
  const bill = billOf(p), x = itemOf(p);
  const remove = '<button type="button" class="x" data-act="del-part" aria-label="Usuń część">×</button>';
  if (bill) return `<div class="part" data-src="${esc(p.src)}" data-item="${esc(p.item)}" data-qty="${p.qty}" data-cost="${p.cost}" data-name="${esc(p.name)}">
    <span class="pname">${esc(p.name || 'Pozycja')}<small>${esc(billName(bill))}, ${shortDate(bill.date)}</small></span>
    ${x && itemQty(x) !== 1 ? `<label class="pqty"><input name="partQty" value="${numInput(p.qty)}" inputmode="decimal" aria-label="Ilość" autocomplete="off"> z ${numInput(itemQty(x))}</label>` : ''}
    <b class="sum out">${zl(partCost(p))}</b>${remove}</div>`;
  return `<div class="part"><input name="partName" value="${esc(p.name || '')}" placeholder="Nazwa części" aria-label="Nazwa części" autocomplete="off">
  <span class="out"><input name="partCost" value="${moneyInput(p.cost)}" inputmode="decimal" placeholder="0,00" aria-label="Cena części" autocomplete="off"></span>
  ${remove}</div>`;
};
/** Części w otwartym zleceniu; puste wiersze pomijamy. */
const readParts = () => $$('.part', sheet).map((r) => {
  const { src, item, name, qty, cost } = r.dataset;
  if (!src) return { name: $('[name=partName]', r).value.trim(), cost: parseMoney($('[name=partCost]', r).value.trim()) };
  const typed = $('[name=partQty]', r);
  const p = { name, src, item, qty: typed ? parseNum(typed.value) ?? 0 : Number(qty), cost: Number(cost) };
  return { ...p, cost: partCost(p) };
}).filter((p) => p.src || p.name || p.cost != null);
function validParts(jobId) {
  const elsewhere = pickedElsewhere(jobId);
  for (const r of $$('.part', sheet)) {
    if (r.dataset.src) {
      const qty = $('[name=partQty]', r);
      if (!qty) continue;
      const { src, item } = r.dataset;
      const left = round3(itemQty(itemOf({ src, item })) - usedQty(elsewhere, src, item));
      const n = parseNum(qty.value);
      if (n > 0 && n <= left) continue;
      qty.classList.add('bad');
      qty.focus();
      toast(`Wpisz ilość większą od zera, najwyżej ${numInput(left)}.`);
      return false;
    }
    const name = $('[name=partName]', r).value.trim(), cost = $('[name=partCost]', r);
    if ((name || cost.value.trim()) && (parseMoney(cost.value.trim()) ?? -1) < 0) {
      cost.classList.add('bad');
      cost.focus();
      toast('Wpisz cenę części, na przykład 120,00.');
      return false;
    }
  }
  return true;
}

function editJob(j, kind = 'shop') {
  const isNew = !j;
  j ??= S.tab === 'calendar'
    ? { id: uid(), kind, date: S.day, time: '09:00', duration: 60, reminders: settings.all.reminders }
    : { id: uid(), kind, date: isoDate(), time: '', duration: 60, reminders: settings.all.reminders };
  const linked = invoicesOf(j.id);
  const elsewhere = pickedElsewhere(j.id);
  // Z faktury przypisanej do tego zlecenia odpada to, co wybrano już w innych zleceniach.
  const givenAway = (i) => sum(elsewhere.filter((p) => p.src === i.id), partCost);
  const linkedSum = sum(linked, (i) => (i.gross || 0) - givenAway(i));
  const own = partsOf(j).filter((p) => !linked.some((i) => i.id === p.src));
  const showTotal = () => {
    const now = readParts();
    const bare = sum(now.filter((p) => !p.src), (p) => p.cost);
    const billed = sum(now.filter((p) => p.src), (p) => p.cost) + linkedSum;
    $$('.part[data-src]', sheet).forEach((r, n) => { $('.sum', r).textContent = zl(now.filter((p) => p.src)[n].cost); });
    const line = (label, gr) => `<dt>${label}</dt><dd class="out">${zl(gr)}</dd>`;
    $('.parts-total dl', sheet).innerHTML = `${billed ? line('Bez faktury', bare) + line('Z faktur', billed) : ''}${line('<b>Części łącznie</b>', bare + billed)}`;
  };
  /** Pozycje z nieprzypisanych faktur, z których coś jeszcze zostało. */
  const showPicker = () => {
    const taken = [...elsewhere, ...readParts()];
    const find = val('partFind').toLowerCase();
    const free = [...S.invoices].sort(byDateDesc).filter((i) => !i.jobId).flatMap((i) => i.items.map((x, n) => {
      const item = itemId(x, n);
      return { i, x, item, left: round3(itemQty(x) - usedQty(taken, i.id, item)) };
    })).filter((o) => o.x.gross != null && o.left > 0);
    const hits = free.filter((o) => `${o.x.name} ${billName(o.i)}`.toLowerCase().includes(find));
    $('#picks', sheet).innerHTML = hits.slice(0, 40).map((o) => `<button type="button" class="row" data-act="pick-part" data-src="${esc(o.i.id)}" data-item="${esc(o.item)}" data-left="${o.left}">
      <span class="body"><strong>${esc(o.x.name || 'Pozycja')}</strong><span class="dim">${esc(billName(o.i))}, ${shortDate(o.i.date)}${itemQty(o.x) !== 1 ? `, zostało ${numInput(o.left)} z ${numInput(itemQty(o.x))}` : ''}</span></span>
      <b class="sum out">${zl(partCost({ src: o.i.id, item: o.item, qty: o.left }))}</b></button>`).join('')
      + (hits.length > 40 ? '<p class="hint more">Wpisz nazwę, żeby zobaczyć pozostałe części.</p>' : '')
      || `<p class="hint more">${free.length ? 'Nie ma takiej części na fakturach.' : 'Nie ma wolnych części. Dodaj fakturę z pozycjami albo wpisz część ręcznie.'}</p>`;
  };
  const MONEY = ['repair', 'travel'];
  const check = (needTime) => valid([['client', 'Wpisz klienta.'], ['date', 'Wybierz datę.'],
    ...(needTime ? [['time', 'Wybierz godzinę.']] : [])], MONEY) && validParts(j.id);
  const collect = () => ({
    ...j, ...readClient(), kind: $('[name=kind]:checked', sheet).value, desc: val('desc'), address: val('address'),
    date: val('date'), time: val('time'), duration: Number(val('duration')), reminders: readReminders(),
    ...Object.fromEntries(MONEY.map((n) => [n, parseMoney(val(n))])),
    partList: readParts(), parts: null, updated: Date.now(),
  });
  const save = async () => {
    if (!check()) return false;
    if (readReminders().length > 5) return toast('Kalendarz Google przyjmuje najwyżej 5 przypomnień.'), false;
    const rec = collect();
    await db.put('jobs', rec);
    S.day = rec.date;
    S.month = monthOf(rec.date);
    closeSheet(true);
    await refresh();
    autoSync();
    return true;
  };
  const durations = [...new Set([30, 60, 90, 120, 180, 240, 480, j.duration])].sort((x, y) => x - y);
  const radio = (v, label) => `<label><input type="radio" name="kind" value="${v}" ${(j.kind === 'trip' ? 'trip' : 'shop') === v ? 'checked' : ''}><span>${label}</span></label>`;
  openSheet(isNew ? 'Nowe zlecenie' : 'Zlecenie', `
    ${j.done ? '<p class="banner"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7.500 12.500 3 3 6-6.500"/></svg>Zrealizowane</p>' : ''}
    <div class="seg">${radio('shop', 'W warsztacie')}${radio('trip', 'Wyjazd')}</div>
    ${clientFields(j)}
    <div class="group">${area('Co do zrobienia', 'desc', j.desc)}<div class="trip-only">${field('Adres wyjazdu', 'address', j.address)}</div></div>
    <div class="group">${field('Data', 'date', j.date, 'type="date"')}${field('Godzina', 'time', j.time, 'type="time"')}
    <label class="f"><span>Czas trwania</span><select name="duration">${durations.map((d) => `<option value="${d}" ${d === j.duration ? 'selected' : ''}>${d < 60 ? `${d} min` : `${numInput(d / 60)} godz.`}</option>`).join('')}</select></label></div>
    <h3>Rozliczenie</h3>
    <div class="group"><div class="in">${money('Naprawa', 'repair', j.repair)}</div>
    <div class="trip-only out">${money('Dojazd', 'travel', j.travel)}</div></div>
    <h3>Części</h3>
    <div class="group" id="parts">${own.map(partRow).join('')}</div>
    <div class="actions two"><button type="button" data-act="toggle-picker" aria-expanded="false">Wybierz z faktur</button>
      <button type="button" data-act="add-part">Wpisz ręcznie</button></div>
    <div id="picker" class="group" hidden><label class="f"><span>Szukaj</span><input name="partFind" type="search" placeholder="Nazwa lub sklep" autocomplete="off"></label><div id="picks"></div></div>
    ${linked.length ? `<h3>Faktury tego zlecenia</h3><div class="group">${linked.map((i) => `<button type="button" class="row bill" data-act="open-invoice" data-id="${esc(i.id)}">
      <span class="billhead"><strong>${esc(i.seller || i.number || 'Faktura')}</strong><b class="sum out">${zl(i.gross)}</b></span>
      ${i.items.map((x) => `<span class="billhead dim"><span>${esc(x.name || 'Pozycja')}</span><span class="sum">${zl(x.gross)}</span></span>`).join('')}
      ${givenAway(i) ? `<span class="billhead dim"><span>Użyte w innych zleceniach</span><span class="sum">${zl(-givenAway(i))}</span></span>` : ''}</button>`).join('')}</div>` : ''}
    <div class="total parts-total"><dl></dl></div>
    ${reminderField(j.reminders)}
    <p class="hint">Bez wpisanej godziny zlecenie nie trafi do Kalendarza Google i nie będzie przypomnień.</p>
    ${isNew ? '' : `<div class="actions">
      <button type="button" data-act="ics">Dodaj do Kalendarza Apple</button></div>${del('Usuń zlecenie')}`}`, {
    submit: save,
    input: (e) => { autofill(e); showTotal(); showPicker(); },
    acts: {
      'toggle-picker': (b) => {
        const box = $('#picker', sheet);
        box.hidden = !box.hidden;
        b.setAttribute('aria-expanded', !box.hidden);
        showPicker();
      },
      'pick-part': (b) => {
        const { src, item, left } = b.dataset;
        const same = $$('.part[data-src]', sheet).find((r) => r.dataset.src === src && r.dataset.item === item);
        // Ta sama pozycja jest już w zleceniu: dobieramy resztę do tego samego wiersza.
        const p = { src, item, qty: round3(Number(left) + (same ? parseNum($('[name=partQty]', same)?.value) || 0 : 0)) };
        const row = partRow({ ...p, name: itemOf(p).name, cost: partCost(p) });
        if (same) same.outerHTML = row;
        else $('#parts', sheet).insertAdjacentHTML('beforeend', row);
        form.dirty = true;
        showTotal();
        showPicker();
      },
      'add-part': () => {
        $('#parts', sheet).insertAdjacentHTML('beforeend', partRow());
        $('.part:last-child input', sheet).focus();
      },
      'del-part': (b) => { b.closest('.part').remove(); form.dirty = true; showTotal(); showPicker(); },
      'add-reminder': addReminder,
      ics: () => check(true) && shareFile(google.toIcs(collect())),
      'open-invoice': async (b) => {
        const inv = S.invoices.find((i) => i.id === b.dataset.id);
        if (form.dirty && !(await save())) return;
        editInvoice(inv);
      },
      delete: async () => {
        if (!confirm('Usunąć to zlecenie?')) return;
        // Jeśli zlecenie mogło trafić do Google, zostaje znacznik, żeby usunąć je także tam.
        const gone = google.configured() || j.synced || j.alertSynced ? ['put', 'jobs', { ...j, deleted: true }] : ['del', 'jobs', j.id];
        await db.write([gone, ...linked.map((i) => ['put', 'invoices', { ...i, jobId: '' }])]);
        closeSheet(true);
        await refresh();
        autoSync();
      },
    },
  });
  showTotal();
}

// ---------------------------------------------------------------- przypomnienie do zlecenia
function editAlert(j) {
  const at = (days, time) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return { date: isoDate(d), time };
  };
  const hour = new Date(Date.now() + 3600000);
  const before = toDate(j.date);
  before.setDate(before.getDate() - 1);
  const quick = [
    ['Za godzinę', { date: isoDate(hour), time: isoTime(hour) }],
    ['Jutro o 8:00', at(1, '08:00')],
    ['Dzień przed zleceniem', { date: isoDate(before), time: '17:00' }],
  ].filter(([, q]) => toDate(q.date, q.time) > new Date());
  const now = j.alert || { ...at(1, '08:00'), text: [j.client, j.car, j.desc].filter(Boolean).join(', ') };
  const collect = () => {
    if (!valid([['text', 'Wpisz, o czym przypomnieć.'], ['date', 'Wybierz datę.'], ['time', 'Wybierz godzinę.']])) return null;
    if (toDate(val('date'), val('time')) <= new Date()) return toast('Ta godzina już minęła. Wybierz późniejszą.'), null;
    return { text: val('text'), date: val('date'), time: val('time') };
  };
  const store = async (alert) => {
    await db.put('jobs', { ...(await db.get('jobs', j.id)), alert });
    closeSheet(true);
    await refresh();
  };
  openSheet('Przypomnienie', `
    <div class="group">${area('O czym przypomnieć', 'text', now.text)}</div>
    <div class="group">${field('Data', 'date', now.date, 'type="date"')}${field('Godzina', 'time', now.time, 'type="time"')}</div>
    <div class="quicks">${quick.map(([label, q]) => `<button type="button" data-act="quick" data-date="${q.date}" data-time="${q.time}">${label}</button>`).join('')}</div>
    <p class="hint">${google.configured()
      ? 'O tej godzinie telefon pokaże powiadomienie z aplikacji Kalendarz Google. Musi być zainstalowana i mieć włączone powiadomienia.'
      : 'Kalendarz Google nie jest jeszcze połączony, więc telefon nie pokaże powiadomienia. Połącz go w ustawieniach albo użyj Kalendarza Apple.'}</p>
    ${google.configured() ? '' : '<div class="actions"><button type="button" data-act="ics">Dodaj do Kalendarza Apple</button></div>'}
    ${j.alert ? del('Usuń przypomnienie') : ''}`, {
    submit: async () => {
      const alert = collect();
      if (!alert) return;
      await store(alert);
      if (google.configured()) await runSync();
      else toast('Zapisano w aplikacji. Powiadomienie zadziała po połączeniu z Kalendarzem Google.');
    },
    acts: {
      quick: (b) => { F('date').value = b.dataset.date; F('time').value = b.dataset.time; form.dirty = true; },
      ics: () => {
        const alert = collect();
        return alert && shareFile(google.toIcs(google.alertOf({ ...j, alert })));
      },
      delete: async () => {
        await store(null);
        autoSync();
      },
    },
  });
}

// ---------------------------------------------------------------- faktury
const itemRow = (i = {}, n) => `<div class="item" data-id="${esc(i.id ?? n ?? uid())}">
  <textarea name="iName" rows="1" aria-label="Nazwa pozycji" placeholder="Nazwa pozycji">${esc(i.name)}</textarea>
  <button type="button" class="x" data-act="del-item" aria-label="Usuń pozycję">×</button>
  <div class="nums">
  <label>Ilość<input name="iQty" inputmode="decimal" value="${numInput(i.qty)}"></label>
  <label>Cena netto<input name="iNet" inputmode="decimal" value="${moneyInput(i.unitNet)}"></label>
  <label>VAT %<input name="iVat" inputmode="decimal" value="${numInput(i.vat)}"></label>
  <label>Brutto<input name="iGross" inputmode="decimal" value="${moneyInput(i.gross)}"></label></div></div>`;
const readItems = () => $$('.item', sheet).map((r) => {
  const v = (n) => $(`[name=${n}]`, r).value;
  return { id: r.dataset.id, name: v('iName').trim(), qty: parseNum(v('iQty')), unitNet: parseMoney(v('iNet')), vat: parseNum(v('iVat')), gross: parseMoney(v('iGross')) };
}).filter((i) => i.name || i.gross != null);

async function editInvoice(inv, newPages) {
  const isNew = !inv;
  inv ??= { id: uid(), date: isoDate(), items: [], jobId: '' };
  const pages = newPages || (await db.get('pages', inv.id))?.pages || [];
  let abort = null;

  const check = () => {
    const items = readItems();
    const total = parseMoney(val('gross'));
    const s = sum(items, (i) => i.gross);
    const box = $('#check', sheet);
    if (!items.length || total == null) box.textContent = '';
    // Zaokrąglenia VAT mogą dać do grosza lub dwóch różnicy na pozycję.
    else if (Math.abs(s - total) <= 2 * items.length) box.textContent = `Pozycje zgadzają się z sumą faktury.`;
    else box.textContent = `Pozycje dają ${zl(s)}, a faktura ${zl(total)}. Sprawdź kwoty ze zdjęciem.`;
    box.classList.toggle('warn', box.textContent.includes('Sprawdź'));
  };
  const fill = (r) => {
    F('seller').value = r.seller;
    F('number').value = r.number;
    if (r.date) F('date').value = r.date;
    $('#items', sheet).innerHTML = r.items.map((i) => itemRow({ ...i, id: uid() })).join('');
    for (const n of ['net', 'vat', 'gross']) F(n).value = moneyInput(r[n]);
    check();
  };
  const thumbs = () => {
    $('#thumbs', sheet).innerHTML = pages.map((p, i) =>
      `<div class="thumb"><button type="button" data-act="photo" aria-label="Powiększ stronę ${i + 1}"><img src="data:image/jpeg;base64,${p.data}" alt=""></button>
      <button type="button" class="remove" data-act="del-photo" data-i="${i}" aria-label="Usuń zdjęcie ${i + 1}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg></button></div>`).join('')
      + '<label>Dodaj stronę<input type="file" accept="image/*" multiple data-more hidden></label>';
    $('#readwrap', sheet).hidden = !pages.length;
  };
  const stopReading = () => {
    const a = abort;
    abort = null;
    a?.abort();
    sheet.classList.remove('busy');
    if ($('#save')) $('#save').disabled = false;
  };
  const removePhoto = (i) => {
    stopReading();
    pages.splice(i, 1);
    form.dirty = true;
    thumbs();
    $('#status', sheet).textContent = '';
    const filled = readItems().length || ['seller', 'number', 'net', 'vat', 'gross'].some(val);
    if (!pages.length && filled && confirm('Wyczyścić też dane wpisane z tej faktury?'))
      fill({ seller: '', number: '', items: [], net: null, vat: null, gross: null });
  };
  const read = async () => {
    const { geminiKey } = settings.all;
    const status = $('#status', sheet);
    if (!geminiKey) {
      status.textContent = 'Żeby pozycje wpisywały się same, dodaj darmowy klucz Gemini w ustawieniach. Bez niego wpisz je ręcznie.';
      return;
    }
    if (readItems().length && !confirm('Zastąpić wpisane pozycje nowym odczytem?')) return;
    abort = new AbortController();
    const mine = abort;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; mine.abort(); }, 180000);
    status.textContent = 'Odczytuję pozycje i ceny. To może potrwać do minuty.';
    sheet.classList.add('busy');
    $('#save').disabled = true;
    try {
      const r = await readInvoice(pages, geminiKey, mine.signal);
      if (mine !== abort) return;
      fill(r);
      form.dirty = true;
      status.textContent = 'Odczytano. Porównaj kwoty ze zdjęciem przed zapisaniem.';
    } catch (e) {
      if (mine !== abort) return; // okno już zamknięte
      status.textContent = timedOut ? 'Odczyt trwał za długo. Spróbuj ponownie.' : e.message;
    } finally {
      clearTimeout(timer);
      if (mine === abort) {
        abort = null;
        sheet.classList.remove('busy');
        $('#save').disabled = false;
      }
    }
  };

  const options = [...S.jobs].sort(byDateDesc).filter((j, i) => i < 60 || j.id === inv.jobId).map((j) =>
    `<option value="${esc(j.id)}" ${j.id === inv.jobId ? 'selected' : ''}>${esc(`${shortDate(j.date)}, ${j.client}${j.car ? `, ${j.car}` : ''}${j.kind === 'trip' ? ' (wyjazd)' : ''}`)}</option>`).join('');
  openSheet(isNew ? 'Nowa faktura' : 'Faktura', `
    <div id="thumbs"></div><p id="status" role="status"></p>
    <div id="readwrap" class="actions"><button type="button" data-act="read">Odczytaj ze zdjęcia</button>
    <button type="button" data-act="pdf">Zapisz kopię PDF</button></div>
    <div class="group">${field('Sprzedawca', 'seller', inv.seller)}${field('Numer', 'number', inv.number)}
      ${field('Data wystawienia', 'date', inv.date, 'type="date"')}
      <label class="f"><span>Zlecenie</span><select name="jobId"><option value="">Nie przypisano</option>${options}</select></label></div>
    <h3>Pozycje</h3><div id="items">${inv.items.map(itemRow).join('')}</div>
    <div class="actions"><button type="button" data-act="add-item">Dodaj pozycję</button></div>
    <h3>Podsumowanie</h3><div class="group">${money('Netto', 'net', inv.net)}${money('VAT', 'vat', inv.vat)}${money('Brutto', 'gross', inv.gross)}</div>
    <p id="check" class="hint"></p>
    ${isNew ? '' : del('Usuń fakturę')}`, {
    onClose: stopReading,
    submit: async () => {
      if (!valid([['date', 'Wybierz datę.'], ['gross', 'Wpisz kwotę brutto.']], ['net', 'vat', 'gross'])) return;
      const rec = {
        ...inv, seller: val('seller'), number: val('number'), date: val('date'), jobId: val('jobId'), items: readItems(),
        net: parseMoney(val('net')), vat: parseMoney(val('vat')), gross: parseMoney(val('gross')), updated: Date.now(),
      };
      const twin = rec.number && S.invoices.find((i) => i.id !== rec.id && i.number === rec.number && i.seller === rec.seller);
      if (twin && !confirm('Faktura o tym numerze jest już zapisana. Zapisać mimo to?')) return;
      await db.write([['put', 'invoices', rec], ['put', 'pages', { id: rec.id, pages }]]);
      S.month = monthOf(rec.date);
      closeSheet(true);
      await refresh();
    },
    input: (e) => {
      const r = e.target.closest('.item');
      if (r && ['iQty', 'iNet', 'iVat'].includes(e.target.name)) {
        const [q, n, v] = ['iQty', 'iNet', 'iVat'].map((k) => $(`[name=${k}]`, r).value);
        const [qty, net, vat] = [parseNum(q), parseMoney(n), parseNum(v)];
        if (qty != null && net != null && vat != null) $('[name=iGross]', r).value = moneyInput(Math.round(qty * net * (1 + vat / 100)));
      }
      check();
    },
    more: async (files) => {
      for (const f of files) pages.push(await loadPhoto(f));
      form.dirty = true;
      thumbs();
      $('#status', sheet).textContent = 'Dodano stronę. Dotknij „Odczytaj ze zdjęcia”, żeby odczytać całość.';
    },
    acts: {
      read,
      'add-item': () => {
        $('#items', sheet).insertAdjacentHTML('beforeend', itemRow({ qty: 1, vat: 23 }));
        $('.item:last-child textarea', sheet).focus();
      },
      'del-item': (b) => { b.closest('.item').remove(); form.dirty = true; check(); },
      photo: (b) => b.closest('.thumb').classList.toggle('big'),
      'del-photo': (b) => removePhoto(Number(b.dataset.i)),
      pdf: () => {
        const name = `Faktura ${val('number') || val('date')} ${val('seller')}`.replace(/[^\p{L}\p{N} _.-]/gu, '-').trim().slice(0, 80);
        return shareFile(new File([photosToPdf(pages)], `${name}.pdf`, { type: 'application/pdf' }));
      },
      delete: async () => {
        if (!confirm('Usunąć fakturę razem ze zdjęciem?')) return;
        await db.write([['del', 'invoices', inv.id], ['del', 'pages', inv.id]]);
        closeSheet(true);
        await refresh();
      },
    },
  });
  thumbs();
  check();
  if (newPages) {
    form.dirty = true;
    await read();
  }
}

// ---------------------------------------------------------------- ustawienia
const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
const googleFields = (s) => `<h3>Kalendarz Google</h3>
  <p class="hint">Zlecenia trafią do Twojego kalendarza, a telefon pokaże przypomnienia.</p>
  <div class="group">${field('Identyfikator klienta', 'googleClientId', s.googleClientId, 'placeholder="…apps.googleusercontent.com" autocapitalize="off" spellcheck="false"')}</div>
  <details><summary>Skąd wziąć identyfikator</summary><ol>
    <li>Wejdź na ${link('https://console.cloud.google.com', 'console.cloud.google.com')} i utwórz projekt, na przykład „Warsztat”.</li>
    <li>Wyszukaj „Google Calendar API” i włącz je.</li>
    <li>W „Google Auth Platform” wpisz nazwę aplikacji i swój e-mail, a odbiorców ustaw na „External”.</li>
    <li>W zakładce „Audience” dodaj swój adres Gmail jako użytkownika testowego.</li>
    <li>W zakładce „Clients” utwórz klienta „Web application”. W „Authorized redirect URIs” wklej ten adres:<br>
      <code>${esc(google.redirectUri())}</code> <button type="button" data-act="copy-uri">Kopiuj adres</button></li>
    <li>Skopiuj identyfikator klienta i wklej go powyżej.</li></ol></details>`;
const geminiFields = (s) => `<h3>Odczyt faktur ze zdjęć</h3>
  <p class="hint">Darmowy klucz Gemini sam wpisze pozycje i ceny. Klucz zostaje na tym telefonie, a zdjęcia faktur są wysyłane do odczytu do Google.</p>
  <div class="group">${field('Klucz Gemini', 'geminiKey', s.geminiKey, 'type="password" placeholder="Z Google AI Studio" autocapitalize="off" spellcheck="false"')}</div>
  <details><summary>Skąd wziąć klucz</summary><ol>
    <li>Wejdź na ${link('https://aistudio.google.com/apikey', 'aistudio.google.com/apikey')} i zaloguj się kontem Google.</li>
    <li>Utwórz klucz API. Nie włączaj płatności w tym projekcie, wtedy nic nie zapłacisz.</li>
    <li>Skopiuj klucz i wklej go powyżej. Zacznie działać po około minucie.</li></ol></details>`;
const goodClientId = () => /^[\w-]+\.apps\.googleusercontent\.com$/.test(val('googleClientId'));
function checkClientId() {
  if (!val('googleClientId') || goodClientId()) return true;
  F('googleClientId').focus();
  toast('Identyfikator klienta kończy się na .apps.googleusercontent.com. Skopiuj go jeszcze raz.');
  return false;
}

/** Okno pierwszego uruchomienia. Wraca przy starcie, dopóki nie zostanie zatwierdzone albo odłożone. */
function openSetup() {
  const s = settings.all;
  openSheet('Pierwsze uruchomienie', `
    ${navigator.standalone === false ? '<p class="hint warn">Najpierw dodaj aplikację do ekranu początkowego (Udostępnij, potem „Do ekranu początkowego”) i otwórz ją z ikony. Dane wpisane tutaj, w Safari, nie przejdą do ikony.</p>' : ''}
    <p class="hint">Połącz swoje konto, żeby działały przypomnienia i odczyt faktur. Możesz uzupełnić tylko jedną część albo zrobić to później w ustawieniach.</p>
    ${googleFields(s)}${geminiFields(s)}`, {
    // Zapis na bieżąco: iPhone może zamknąć aplikację, gdy szukasz klucza w przeglądarce.
    input: () => {
      settings.set({ geminiKey: val('geminiKey'), ...(goodClientId() || !val('googleClientId') ? { googleClientId: val('googleClientId') } : {}) });
      form.dirty = false;
    },
    onClose: () => settings.set({ setupDone: true }),
    submit: async () => {
      if (!val('googleClientId') && !val('geminiKey')) return toast('Wklej identyfikator lub klucz albo dotknij „Później”.');
      if (!checkClientId()) return;
      settings.set({ geminiKey: val('geminiKey'), googleClientId: val('googleClientId') });
      closeSheet(true);
      render();
      if (google.configured()) await runSync();
      else toast('Zapisano. Możesz dodać pierwszą fakturę.');
    },
  });
  $('[data-act=close]', sheet).textContent = 'Później';
}

function openSettings() {
  const s = settings.all;
  openSheet('Ustawienia', `
    <h3>Domyślne przypomnienia</h3>${reminderField(s.reminders)}
    ${googleFields(s)}
    <div class="actions"><button type="button" data-act="connect">${google.connected() ? 'Wyślij zlecenia teraz' : 'Zaloguj do Google'}</button></div>
    ${geminiFields(s)}
    <h3>Kopia zapasowa</h3>
    <p class="hint">${s.lastBackup ? `Ostatnia kopia: ${dayName(s.lastBackup)}.` : 'Nie masz jeszcze kopii.'} Dane są tylko na tym telefonie, więc zapisuj kopię regularnie, na przykład w iCloud Drive.</p>
    <div class="actions"><button type="button" data-act="backup">Zapisz kopię</button>
    <label>Wczytaj kopię<input type="file" accept=".json,application/json" data-restore hidden></label></div>`, {
    submit: () => { if (store()) { closeSheet(true); render(); } },
    acts: {
      'add-reminder': addReminder,
      connect: () => {
        if (!val('googleClientId')) return toast('Najpierw wklej identyfikator klienta z Google Cloud.');
        if (!store()) return;
        closeSheet(true);
        return runSync();
      },
    },
  });
  const store = () => {
    const reminders = readReminders();
    if (reminders.length > 5) return toast('Kalendarz Google przyjmuje najwyżej 5 przypomnień.'), false;
    if (!checkClientId()) return false;
    settings.set({ reminders, geminiKey: val('geminiKey'), googleClientId: val('googleClientId') });
    return true;
  };
}

// ---------------------------------------------------------------- zdarzenia
const ACTS = {
  settings: openSettings,
  close: () => closeSheet(),
  sync: () => runSync(),
  'copy-uri': async () => {
    await navigator.clipboard.writeText(google.redirectUri());
    toast('Adres skopiowany.');
  },
  month: (b) => {
    S.month = shiftMonth(S.month, Number(b.dataset.by));
    S.day = S.month === monthOf(isoDate()) ? isoDate() : `${S.month}-01`;
    render();
  },
  day: (b) => { S.day = b.dataset.date; render(); },
  plus: () => toggleMenu($('#menu').hidden),
  csv: exportCsv,
  backup,
  'new-invoice': () => editInvoice(),
  'new-job': (b) => editJob(null, b.dataset.kind),
  job: (b) => editJob(S.jobs.find((j) => j.id === b.dataset.id)),
  alert: (b) => editAlert(S.jobs.find((j) => j.id === b.dataset.id)),
  done: async (b) => {
    const j = await db.get('jobs', b.dataset.id);
    await db.put('jobs', { ...j, done: !j.done });
    await refresh();
    $(`.check[data-id="${j.id}"]`)?.focus({ preventScroll: true });
  },
  invoice: (b) => editInvoice(S.invoices.find((i) => i.id === b.dataset.id)),
};
const guard = (fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (e) {
    console.error(e);
    toast(e?.name === 'QuotaExceededError' ? 'Brak miejsca w pamięci telefonu.' : e?.message || 'Coś poszło nie tak. Spróbuj ponownie.');
  }
};

document.addEventListener('click', guard(async (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    S.tab = tab.dataset.tab;
    render();
    scrollTo(0, 0);
    return;
  }
  const b = e.target.closest('[data-act]');
  if (b?.id !== 'plus') toggleMenu(false);
  if (b) await (form?.acts?.[b.dataset.act] || ACTS[b.dataset.act])?.(b);
}));
sheet.addEventListener('submit', guard(async (e) => {
  e.preventDefault();
  const btn = $('#save');
  if (btn.disabled) return;
  btn.disabled = true; // podwójne dotknięcie nie zapisze dwa razy
  try {
    await form.submit();
  } finally {
    btn.disabled = false;
  }
}));
sheet.addEventListener('input', (e) => {
  if (e.target.type === 'file') return;
  form.dirty = true;
  form.input?.(e);
});
sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });
document.addEventListener('change', guard(async (e) => {
  const input = e.target;
  if (input.type !== 'file' || !input.files.length) return;
  const files = [...input.files];
  input.value = '';
  if ('photos' in input.dataset) {
    const pages = [];
    for (const f of files) pages.push(await loadPhoto(f));
    await editInvoice(null, pages);
  } else if ('more' in input.dataset) {
    await form.more(files);
  } else if ('restore' in input.dataset) {
    let data;
    try {
      data = JSON.parse(await files[0].text());
    } catch {
      throw new Error('To nie jest kopia zapasowa tej aplikacji.');
    }
    if (!confirm('Wczytać kopię? Wpisy z kopii zastąpią te same wpisy w telefonie, reszta zostanie.')) return;
    await db.importAll(data);
    closeSheet(true);
    await refresh();
    toast('Kopia wczytana.');
  }
}));

// ---------------------------------------------------------------- start
const back = google.handleRedirect();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
guard(async () => {
  await refresh();
  if (back === 'ok') await runSync();
  else if (back) toast(back);
  else if (!settings.all.setupDone) openSetup();
})();
