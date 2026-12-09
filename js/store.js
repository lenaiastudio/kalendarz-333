// Wszystkie dane zostają na urządzeniu: profil w localStorage, pierwsze razy w IndexedDB.

const PROFILE_KEY = 'k333.profile';
const DB_NAME = 'kalendarz-333';
const STORE = 'firsts';

export function getProfile() {
  try { return JSON.parse(localStorage.getItem(PROFILE_KEY)) || null; } catch { return null; }
}

export function setProfile(p) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
}

export function clearProfile() {
  localStorage.removeItem(PROFILE_KEY);
  localStorage.removeItem(DAYS_KEY);
  localStorage.removeItem(PAWS_KEY);
  localStorage.removeItem(SEEN_KEY);
}

// Zaznaczone punkty z „Co jest dziś normalne”: { "2026-12-08": ["Je mało.", ...] }
const SEEN_KEY = 'k333.seen';

export function getSeen() {
  try { return cleanSeen(JSON.parse(localStorage.getItem(SEEN_KEY))); } catch { return {}; }
}

export function setSeen(iso, list) {
  const all = getSeen();
  if (list && list.length) all[iso] = list.map(t => String(t).slice(0, 300)).slice(0, 20);
  else delete all[iso];
  localStorage.setItem(SEEN_KEY, JSON.stringify(all));
}

function cleanSeen(s) {
  const out = {};
  if (!s || typeof s !== 'object' || Array.isArray(s)) return out;
  for (const [k, v] of Object.entries(s)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(v)) continue;
    const list = v.filter(t => typeof t === 'string' && t).map(t => t.slice(0, 300)).slice(0, 20);
    if (list.length) out[k] = list;
  }
  return out;
}

// "Jak minął dzień?": { "2026-12-08": { mood: "calm" | "mixed" | "hard", note: "..." } }
const DAYS_KEY = 'k333.days';
export const MOOD_KEYS = ['calm', 'mixed', 'hard'];

export function getDays() {
  try { return JSON.parse(localStorage.getItem(DAYS_KEY)) || {}; } catch { return {}; }
}

export function setDay(iso, entry) {
  const all = getDays();
  if (entry && MOOD_KEYS.includes(entry.mood)) {
    all[iso] = { mood: entry.mood, note: String(entry.note || '').slice(0, 140) };
  } else {
    delete all[iso];
  }
  localStorage.setItem(DAYS_KEY, JSON.stringify(all));
}

function cleanDays(d) {
  const out = {};
  if (!d || typeof d !== 'object') return out;
  for (const [k, v] of Object.entries(d)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && MOOD_KEYS.includes(v.mood)) {
      out[k] = { mood: v.mood, note: typeof v.note === 'string' ? v.note.slice(0, 140) : '' };
    }
  }
  return out;
}

// Łapki dane psu przez opiekuna: [{ id, date, text }]
const PAWS_KEY = 'k333.paws';

export function getPaws() {
  try { return cleanPaws(JSON.parse(localStorage.getItem(PAWS_KEY))); } catch { return []; }
}

export function addPaw(p) {
  const all = getPaws();
  all.push({ id: p.id, date: p.date, text: String(p.text || '').slice(0, 140) });
  localStorage.setItem(PAWS_KEY, JSON.stringify(all));
}

export function removePaw(id) {
  localStorage.setItem(PAWS_KEY, JSON.stringify(getPaws().filter(p => p.id !== id)));
}

function cleanPaws(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(p => p && typeof p.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date || ''))
    .map(p => ({ id: p.id, date: p.date, text: typeof p.text === 'string' ? p.text.slice(0, 140) : '' }));
}

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export async function listFirsts() {
  const all = await tx('readonly', s => s.getAll());
  return (all || []).sort((a, b) => (a.date + a.created).localeCompare(b.date + b.created));
}

export function saveFirst(f) {
  return tx('readwrite', s => s.put(f));
}

export function deleteFirst(id) {
  return tx('readwrite', s => s.delete(id));
}

export function clearFirsts() {
  return tx('readwrite', s => s.clear());
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch { /* przeglądarka może odmówić, dane i tak zostają */ }
}

// Eksport / import

export async function exportData() {
  return {
    app: 'kalendarz-333',
    version: 1,
    exported: new Date().toISOString(),
    profile: getProfile(),
    days: getDays(),
    paws: getPaws(),
    seen: getSeen(),
    firsts: await listFirsts(),
  };
}

export function validateImport(data) {
  if (!data || data.app !== 'kalendarz-333') throw new Error('Plik pochodzi z innej aplikacji. Wybierz kopię zapisaną w Paw by Paw.');
  const p = data.profile;
  if (!p || typeof p.name !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.adopted || '')) {
    throw new Error('W pliku brakuje imienia psa albo daty adopcji.');
  }
  if (p.photo != null && !(typeof p.photo === 'string' && p.photo.startsWith('data:image/'))) {
    throw new Error('Zdjęcie psa w pliku jest uszkodzone.');
  }
  if (!Array.isArray(data.firsts)) throw new Error('W pliku brakuje listy pierwszych razów.');
  for (const f of data.firsts) {
    if (typeof f.id !== 'string' || typeof f.text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f.date || '')) {
      throw new Error('Jeden z wpisów w pliku jest uszkodzony.');
    }
    if (f.photo != null && !(typeof f.photo === 'string' && f.photo.startsWith('data:image/'))) {
      throw new Error('Jedno ze zdjęć w pliku jest uszkodzone.');
    }
  }
  return data;
}

export const CONTACT_KINDS = ['shelter', 'vet', 'emergency', 'behaviorist'];

export function cleanContacts(c) {
  const out = {};
  for (const k of CONTACT_KINDS) {
    const v = (c && typeof c === 'object' && c[k]) || {};
    out[k] = {
      name: typeof v.name === 'string' ? v.name.slice(0, 80) : '',
      person: typeof v.person === 'string' ? v.person.slice(0, 80) : '',
      phone: typeof v.phone === 'string' ? v.phone.slice(0, 30) : '',
    };
  }
  return out;
}

const AGE_GROUP_KEYS = ['puppy', 'young', 'adult', 'senior', 'unknown'];

function cleanAge(a) {
  if (!a || typeof a !== 'object') return null;
  const months = Number.isInteger(a.months) && a.months >= 0 && a.months <= 300 ? a.months : null;
  const group = AGE_GROUP_KEYS.includes(a.group) ? a.group : null;
  if (months === null && !group) return null;
  return { months, approx: a.approx !== false, group };
}

export async function importData(data) {
  validateImport(data);
  const p = data.profile;
  setProfile({
    name: p.name.slice(0, 40),
    adopted: p.adopted,
    remindAt: p.remindAt || '09:00',
    photo: p.photo || null,
    notes: typeof p.notes === 'string' ? p.notes.slice(0, 2000) : '',
    contacts: cleanContacts(p.contacts),
    age: cleanAge(p.age),
    stageLens: Array.isArray(p.stageLens) && p.stageLens.length === 3 && p.stageLens.every(Number.isInteger) ? p.stageLens : undefined,
    paceAsked: p.paceAsked && typeof p.paceAsked === 'object' ? p.paceAsked : undefined,
    celebrated: p.celebrated && typeof p.celebrated === 'object' ? p.celebrated : undefined,
  });
  localStorage.setItem(DAYS_KEY, JSON.stringify(cleanDays(data.days)));
  localStorage.setItem(PAWS_KEY, JSON.stringify(cleanPaws(data.paws)));
  localStorage.setItem(SEEN_KEY, JSON.stringify(cleanSeen(data.seen)));
  await clearFirsts();
  for (const f of data.firsts) {
    await saveFirst({
      id: f.id,
      date: f.date,
      text: f.text.slice(0, 500),
      photo: f.photo || null,
      created: f.created || new Date().toISOString(),
    });
  }
}
