// Zdjęcie faktury -> pozycje, ceny i podsumowanie (Google Gemini, darmowy limit).
// Gdy pierwszy model jest zajęty albo wyczerpał limit, próbujemy następnego.
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_EDGE = 2576; // tyle wystarcza, żeby drobny druk był czytelny
const MAX_BYTES = 19e6; // Gemini przyjmuje do 20 MB w jednym zapytaniu

/** Zmniejsza zdjęcie do rozsądnego rozmiaru; zwraca { data: base64, w, h }. */
export async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.85).split(',')[1], w: c.width, h: c.height };
  } catch {
    throw new Error('Nie udało się otworzyć tego zdjęcia.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const text = { type: ['string', 'null'] };
const num = { type: ['number', 'null'] };
const object = (properties) => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const SCHEMA = object({
  is_invoice: { type: 'boolean' },
  seller: text,
  number: text,
  issue_date: { ...text, description: 'RRRR-MM-DD' },
  items: {
    type: 'array',
    items: object({
      name: { type: 'string' },
      quantity: num,
      unit_net: { ...num, description: 'Cena jednostkowa netto po rabacie' },
      vat_percent: { ...num, description: 'Stawka VAT, np. 23. Dla zw/np: 0' },
      gross: { ...num, description: 'Wartość brutto całej pozycji' },
    }),
  },
  total_net: num,
  total_vat: num,
  total_gross: num,
});

const PROMPT = `To zdjęcia kolejnych stron jednej faktury lub paragonu z polskiego warsztatu samochodowego.
Przepisz wszystkie pozycje w kolejności z dokumentu oraz podsumowanie.
Nazwy przepisz dokładnie, razem z numerami katalogowymi. Kwoty podaj jako liczby w złotych.
Jeśli na dokumencie są tylko ceny brutto albo tylko netto, przelicz brakujące według stawki VAT.
Jeśli czegoś nie da się odczytać, wpisz null zamiast zgadywać.
Jeśli zdjęcia nie przedstawiają faktury ani paragonu, ustaw is_invoice na false i zwróć pustą listę pozycji.`;

const HTTP_ERRORS = {
  403: 'Ten klucz nie ma dostępu do Gemini. Utwórz nowy w Google AI Studio.',
  429: 'Darmowy limit Gemini jest na razie wykorzystany. Zapisz zdjęcie i odczytaj je później.',
  500: 'Gemini ma chwilową awarię. Spróbuj ponownie za chwilę.',
  503: 'Gemini jest przeciążone. Spróbuj ponownie za chwilę.',
};
const TRY_NEXT = [404, 429, 500, 503];

export async function readInvoice(pages, apiKey, signal) {
  const parts = pages.flatMap((p, i) => [
    { text: `Strona ${i + 1}:` },
    { inlineData: { mimeType: 'image/jpeg', data: p.data } },
  ]);
  parts.push({ text: PROMPT });
  const request = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },
  });
  if (request.length > MAX_BYTES) throw new Error('Zdjęcia są za duże. Spróbuj z mniejszą liczbą stron.');

  let res, body;
  for (const model of MODELS) {
    try {
      res = await fetch(`${API}/${model}:generateContent`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: request,
      });
      body = await res.json().catch(() => null);
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new Error('Brak połączenia z internetem. Zdjęcie możesz zapisać i odczytać później.');
    }
    if (!TRY_NEXT.includes(res.status)) break;
  }
  if (!res.ok) {
    const msg = body?.error?.message || '';
    if (res.status === 401 || /api key/i.test(msg))
      throw new Error('Klucz Gemini nie działa. Sprawdź go w ustawieniach. Nowy klucz zaczyna działać po około minucie.');
    throw new Error(HTTP_ERRORS[res.status] || `Odczyt nie powiódł się (błąd ${res.status}). ${msg}`);
  }
  const answer = body?.candidates?.[0];
  if (answer?.finishReason === 'MAX_TOKENS') throw new Error('Faktura jest za długa na jeden odczyt. Podziel ją na części.');
  if (answer?.finishReason !== 'STOP') throw new Error('Nie udało się odczytać tej faktury. Spróbuj ponownie.');
  let data;
  try {
    data = JSON.parse((answer.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join(''));
  } catch {
    throw new Error('Odpowiedź była niepełna. Spróbuj ponownie.');
  }
  if (!data.is_invoice || !Array.isArray(data.items)) throw new Error('Na zdjęciu nie widać faktury. Zrób zdjęcie jeszcze raz.');
  return toRecord(data);
}

const gr = (n) => (n == null ? null : Math.round(n * 100));
export function toRecord(d) {
  return {
    seller: d.seller || '',
    number: d.number || '',
    date: /^\d{4}-\d{2}-\d{2}$/.test(d.issue_date || '') ? d.issue_date : null,
    items: d.items.map((i) => ({
      name: i.name, qty: i.quantity, unitNet: gr(i.unit_net), vat: i.vat_percent, gross: gr(i.gross),
    })),
    net: gr(d.total_net), vat: gr(d.total_vat), gross: gr(d.total_gross),
  };
}
