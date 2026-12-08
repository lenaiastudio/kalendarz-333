import { loadCards, cardForDay } from './cards.js';
import {
  getProfile, setProfile, clearProfile, listFirsts, saveFirst, deleteFirst, clearFirsts,
  exportData, importData, requestPersistence,
} from './store.js';
import {
  LAST_DAY, dayNumber, dateOfDay, stageOf, todayISO, formatDate, formatDateShort, pluralDni, parseISODate,
} from './dates.js';
import { buildICS } from './ics.js';

const DISCLAIMER =
  'Reguła 3-3-3 to orientacyjna wskazówka, a nie harmonogram. Każdy pies ma swoje tempo. ' +
  'Jeśli twój pies idzie wolniej albo szybciej, to też jest w porządku.';

const STAGES = [
  { n: 1, from: 1, to: 3, name: '3 dni', desc: 'Wyciszenie. Wszystko jest nowe.', cls: 'p1', color: 'var(--s1)' },
  { n: 2, from: 4, to: 21, name: '3 tygodnie', desc: 'Nauka rytmu domu. Pies pokazuje charakter.', cls: 'p2', color: 'var(--s2)' },
  { n: 3, from: 22, to: 90, name: '3 miesiące', desc: 'Budowanie zaufania i więzi.', cls: 'p3', color: 'var(--s3)' },
];

const FIRST_IDEAS = [
  'Pierwszy spacer', 'Pierwsze merdanie ogonem', 'Pierwszy raz zjadł przy mnie',
  'Pierwsza zabawa', 'Pierwsza drzemka obok mnie', 'Pierwszy raz przyszedł sam',
];

const main = document.getElementById('main');
const tabs = document.getElementById('tabs');
const topTitle = document.getElementById('top-title');

let CARDS = null;
let ALWAYS = null;

// ---------- pomocnicze ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tekst z karty: escapowanie + linki markdown i gołe adresy.
function rich(s) {
  let out = esc(s);
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`);
  out = out.replace(/(^|[\s(–-])(https?:\/\/[^\s<]+)/g, (_, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  return out;
}

function pluralFirsts(n) {
  if (n === 1) return '1 pierwszy raz';
  const d = n % 10, t = n % 100;
  if (d >= 2 && d <= 4 && (t < 12 || t > 14)) return `${n} pierwsze razy`;
  return `${n} pierwszych razów`;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

function download(filename, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function appUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'pies';
}

function uid() {
  return (crypto.randomUUID && crypto.randomUUID()) || (Date.now().toString(36) + Math.random().toString(36).slice(2));
}

async function resizePhoto(file, max = 1280) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Nie udało się otworzyć zdjęcia.'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function setView(html, { tab = null, title = 'Kalendarz 3-3-3' } = {}) {
  main.innerHTML = html;
  topTitle.textContent = title;
  tabs.hidden = !getProfile();
  for (const a of tabs.querySelectorAll('a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

// ---------- karta ----------

function renderCard(card, { label }) {
  const sections = card.sections.map(s => `
    <div class="section ${s.kind}">
      <h3>${esc(s.title)}</h3>
      ${s.text.map(t => `<p>${rich(t)}</p>`).join('')}
      ${s.items.length ? `<ul>${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>` : ''}
    </div>`).join('');

  return `
    <article class="card" aria-labelledby="card-title">
      <span class="eyebrow">${esc(label)}</span>
      <h1 id="card-title">${esc(card.title)}</h1>
      ${card.lead.map(l => `<p class="lead">${rich(l)}</p>`).join('')}
      ${sections}
      <div class="sources">${card.sources.map(s => `<p>Źródło: ${rich(s)}</p>`).join('')}</div>
    </article>
    ${renderAlways()}
    <p class="note">${esc(DISCLAIMER)}</p>`;
}

function renderAlways() {
  if (!ALWAYS) return '';
  return `
    <details class="always">
      <summary>${esc(ALWAYS.title)}</summary>
      ${ALWAYS.lead.map(l => `<p>${rich(l)}</p>`).join('')}
      ${ALWAYS.sections.map(s => `
        <div class="section">
          <h3>${esc(s.title)}</h3>
          <ul>${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>
        </div>`).join('')}
      <div class="sources">${ALWAYS.sources.map(s => `<p>Źródło: ${rich(s)}</p>`).join('')}</div>
    </details>`;
}

// ---------- widoki ----------

function viewStart(editing = false) {
  const p = getProfile();
  setView(`
    <div class="card">
      <h1>${editing ? 'Zmień dane' : 'Witaj w domu'}</h1>
      <p>${editing ? 'Popraw imię albo datę adopcji.' :
        'Przez pierwsze 90 dni dostaniesz jedną krótką kartę dziennie. Powie ci, co jest dziś normalne i czego dziś nie wymagać.'}</p>
      <form id="start-form" novalidate>
        <label for="name">Jak ma na imię twój pies?</label>
        <input id="name" name="name" type="text" maxlength="40" autocomplete="off" required value="${esc(p?.name || '')}">
        <label for="adopted">Kiedy pies przyjechał (albo przyjedzie) do domu?</label>
        <input id="adopted" name="adopted" type="date" required value="${esc(p?.adopted || todayISO())}">
        <p class="small muted" style="margin-top:8px">Ten dzień to dzień 1. Resztę aplikacja policzy sama.</p>
        <p id="start-error" class="small" role="alert" style="color:var(--warn)"></p>
        <button class="btn block" type="submit">${editing ? 'Zapisz' : 'Zaczynamy'}</button>
        ${editing ? '<a class="btn ghost block" style="margin-top:10px" href="#/wiecej">Anuluj</a>' : ''}
      </form>
    </div>
    <p class="note">${esc(DISCLAIMER)}</p>
    <p class="small muted">Wszystko zostaje na tym telefonie. Bez kont, bez logowania, bez wysyłania danych.</p>
  `, { tab: editing ? 'wiecej' : null });

  document.getElementById('start-form').addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    const adopted = e.target.adopted.value;
    const err = document.getElementById('start-error');
    if (!name) { err.textContent = 'Wpisz imię psa.'; e.target.name.focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(adopted)) { err.textContent = 'Wybierz datę adopcji.'; e.target.adopted.focus(); return; }
    setProfile({ ...(p || {}), name, adopted, remindAt: p?.remindAt || '09:00' });
    requestPersistence();
    location.hash = '#/dzis';
  });
}

function viewDay(requested) {
  const p = getProfile();
  const today = dayNumber(p.adopted);
  const isToday = requested == null;
  let day = isToday ? today : requested;

  let header = '';
  if (isToday && today < 1) {
    const left = 1 - today;
    header = `<p class="note">${esc(p.name)} przyjedzie za ${pluralDni(left)}. Tak wygląda karta pierwszego dnia, żeby nic cię nie zaskoczyło.</p>`;
    day = 1;
  } else if (isToday && today > LAST_DAY) {
    header = `
      <div class="card">
        <span class="eyebrow">Dzień ${today}</span>
        <h1>90 dni za wami</h1>
        <p>Udało się. Cokolwiek jeszcze przed wami, macie już wspólną historię.</p>
        <a class="btn block" href="#/pamiatka">Zobacz pamiątkę</a>
      </div>`;
    day = LAST_DAY;
  }

  day = Math.max(1, Math.min(LAST_DAY, day));
  const card = cardForDay(CARDS, day);
  const dateLabel = formatDateShort(dateOfDay(p.adopted, day));
  const rangeLabel = card.days[0] === card.days[1]
    ? `Dzień ${day} z ${LAST_DAY} · ${dateLabel}`
    : `Dni ${card.days[0]}–${card.days[1]} z ${LAST_DAY}`;
  const label = `${STAGES[stageOf(day) - 1].name} · ${rangeLabel}`;

  const prev = card.days[0] - 1;
  const next = card.days[1] + 1;
  const nav = `
    <nav class="daynav" aria-label="Karty">
      ${prev >= 1 ? `<a href="#/dzien/${prev}" aria-label="Poprzednia karta">‹</a>` : '<span class="placeholder"></span>'}
      ${!isToday && today >= 1 ? `<a class="today-link" href="#/dzis">Wróć do dziś</a>` : '<span></span>'}
      ${next <= LAST_DAY ? `<a href="#/dzien/${next}" aria-label="Następna karta">›</a>` : '<span class="placeholder"></span>'}
    </nav>`;

  setView(header + nav + renderCard(card, { label }), {
    tab: isToday ? 'dzis' : 'os',
    title: `${p.name} · ${today >= 1 ? 'dzień ' + Math.min(today, LAST_DAY) : 'przed przyjazdem'}`,
  });
}

function viewTimeline() {
  const p = getProfile();
  const today = dayNumber(p.adopted);
  const pos = Math.max(0, Math.min(100, ((Math.min(today, LAST_DAY) - 0.5) / LAST_DAY) * 100));

  const marker = today >= 1
    ? `<div class="marker" style="left:${pos}%">${today > LAST_DAY ? 'po 90 dniach' : 'dziś · ' + today}</div>`
    : `<div class="marker" style="left:0%">przyjazd za ${pluralDni(1 - today)}</div>`;

  const stageBlocks = STAGES.map(s => {
    let items;
    if (s.n < 3) {
      const cells = [];
      for (let d = s.from; d <= s.to; d++) {
        const cls = d === today ? 'now' : d < today ? 'past' : '';
        cells.push(`<a class="day ${cls}" href="#/dzien/${d}" ${d === today ? 'aria-current="date"' : ''} aria-label="Dzień ${d}">${d}</a>`);
      }
      items = `<div class="days">${cells.join('')}</div>`;
    } else {
      const weekly = CARDS.filter(c => c.days[0] >= 22);
      items = `<div class="days weeks">${weekly.map(c => {
        const now = today >= c.days[0] && today <= c.days[1];
        const cls = now ? 'now' : c.days[1] < today ? 'past' : '';
        return `<a class="day ${cls}" href="#/dzien/${c.days[0]}" ${now ? 'aria-current="date"' : ''}>${esc(c.title)}<br><span class="small">dni ${c.days[0]}–${c.days[1]}</span></a>`;
      }).join('')}</div>`;
    }
    const from = formatDate(dateOfDay(p.adopted, s.from));
    const to = formatDate(dateOfDay(p.adopted, s.to));
    return `
      <section class="stage">
        <h2><i style="background:${s.color}"></i>Etap ${s.n}: ${esc(s.name)}</h2>
        <p class="small muted">${esc(s.desc)} Dni ${s.from}–${s.to}, od ${from} do ${to}.</p>
        ${items}
      </section>`;
  }).join('');

  setView(`
    <h1>Oś czasu</h1>
    <p class="muted">${esc(p.name)} jest z tobą od ${formatDate(parseISODate(p.adopted))}.</p>
    <div class="timeline" role="img" aria-label="Oś czasu: 3 dni, 3 tygodnie, 3 miesiące. ${today >= 1 ? 'Dziś dzień ' + today + '.' : ''}">
      <div class="bar-wrap">
        ${marker}
        <div class="bar">
          <span class="p1" style="flex:3"></span><span class="p2" style="flex:18"></span><span class="p3" style="flex:69"></span>
        </div>
      </div>
      <div class="legend">
        <div><b><i style="background:var(--s1)"></i>3 dni</b>dni 1–3</div>
        <div><b><i style="background:var(--s2)"></i>3 tygodnie</b>dni 4–21</div>
        <div><b><i style="background:var(--s3)"></i>3 miesiące</b>dni 22–90</div>
      </div>
    </div>
    ${stageBlocks}
    <p class="note">${esc(DISCLAIMER)}</p>
  `, { tab: 'os', title: 'Oś czasu' });
}

function renderFirst(f, p, { withDelete }) {
  const day = dayNumber(p.adopted, f.date);
  const dayLabel = day >= 1 ? `dzień ${day}` : 'przed przyjazdem';
  return `
    <article class="card first keepsake-item">
      ${f.photo ? `<img src="${f.photo}" alt="${esc(f.text)}">` : ''}
      <div>
        <div class="meta">${esc(formatDate(parseISODate(f.date)))} · ${dayLabel}</div>
        <p class="text">${esc(f.text)}</p>
      </div>
      ${withDelete ? `<div class="actions no-print"><button class="linkbtn" data-del="${esc(f.id)}">Usuń</button></div>` : ''}
    </article>`;
}

async function viewFirsts() {
  const p = getProfile();
  const firsts = await listFirsts();
  const today = todayISO();

  setView(`
    <h1>Pierwsze razy</h1>
    <p class="muted">Zapisuj małe rzeczy. Po 90 dniach złożą się w pamiątkę.</p>
    <form id="first-form" class="card" novalidate>
      <label for="first-text" style="margin-top:0">Co się dziś stało po raz pierwszy?</label>
      <textarea id="first-text" maxlength="200" placeholder="Na przykład: pierwszy raz zasnął przy mnie na kanapie"></textarea>
      <div class="chips" aria-label="Podpowiedzi">
        ${FIRST_IDEAS.map(i => `<button type="button" class="chip" data-idea="${esc(i)}">${esc(i)}</button>`).join('')}
      </div>
      <label for="first-date">Kiedy?</label>
      <input id="first-date" type="date" value="${today}" min="${p.adopted}">
      <label for="first-photo">Zdjęcie (opcjonalnie)</label>
      <input id="first-photo" type="file" accept="image/*">
      <img id="first-preview" class="preview-img" alt="" hidden>
      <p id="first-error" class="small" role="alert" style="color:var(--warn)"></p>
      <button class="btn block" type="submit">Zapisz</button>
    </form>
    <h2>${firsts.length ? 'Wasze pierwsze razy' : 'Jeszcze nic tu nie ma'}</h2>
    ${firsts.length ? '' : '<p class="muted">Pierwszy wpis może być bardzo mały. Pierwsze wyjście z kryjówki też się liczy.</p>'}
    <div id="first-list">${firsts.slice().reverse().map(f => renderFirst(f, p, { withDelete: true })).join('')}</div>
  `, { tab: 'pierwsze', title: 'Pierwsze razy' });

  const form = document.getElementById('first-form');
  const text = document.getElementById('first-text');
  const photo = document.getElementById('first-photo');
  const preview = document.getElementById('first-preview');
  const err = document.getElementById('first-error');
  let photoData = null;

  form.querySelectorAll('[data-idea]').forEach(b => b.addEventListener('click', () => {
    text.value = b.dataset.idea;
    text.focus();
  }));

  photo.addEventListener('change', async () => {
    err.textContent = '';
    photoData = null;
    preview.hidden = true;
    const file = photo.files[0];
    if (!file) return;
    try {
      photoData = await resizePhoto(file);
      preview.src = photoData;
      preview.hidden = false;
    } catch (e) {
      err.textContent = e.message;
      photo.value = '';
    }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const t = text.value.trim();
    const date = document.getElementById('first-date').value || today;
    if (!t) { err.textContent = 'Napisz kilka słów.'; text.focus(); return; }
    try {
      await saveFirst({ id: uid(), date, text: t, photo: photoData, created: new Date().toISOString() });
      requestPersistence();
      toast('Zapisane');
      viewFirsts();
    } catch {
      err.textContent = 'Nie udało się zapisać. Może brakuje miejsca na telefonie.';
    }
  });

  document.getElementById('first-list').addEventListener('click', async e => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id) return;
    if (!confirm('Usunąć ten wpis? Tego nie da się cofnąć.')) return;
    await deleteFirst(id);
    viewFirsts();
  });
}

async function viewKeepsake() {
  const p = getProfile();
  const today = dayNumber(p.adopted);
  const firsts = await listFirsts();
  const ready = today >= LAST_DAY;
  const end = dateOfDay(p.adopted, LAST_DAY);

  setView(`
    ${ready ? '' : `<p class="note no-print">Pamiątka jest gotowa w dniu ${LAST_DAY} (${formatDate(end)}). Poniżej podgląd tego, co już się w niej znajdzie.</p>`}
    <div class="keepsake-head">
      <div class="muted">${formatDate(parseISODate(p.adopted))} – ${formatDate(end)}</div>
      <div class="big">${esc(p.name)}<br>Pierwsze 90 dni</div>
      <p class="muted">${firsts.length ? pluralFirsts(firsts.length) :'Tu pojawią się wasze pierwsze razy.'}</p>
    </div>
    <div class="keepsake-list">${firsts.map(f => renderFirst(f, p, { withDelete: false })).join('')}</div>
    <div class="row no-print">
      <button class="btn" id="print" ${firsts.length ? '' : 'disabled'}>Drukuj albo zapisz jako PDF</button>
    </div>
    <p class="small muted no-print">W oknie drukowania wybierz „Zapisz jako PDF”, jeśli wolisz plik.</p>
  `, { tab: 'wiecej', title: 'Pamiątka' });

  document.getElementById('print').addEventListener('click', () => window.print());
}

function viewMore() {
  const p = getProfile();
  setView(`
    <h1>Więcej</h1>

    <section class="card">
      <h2 style="margin-top:0">Pamiątka po 90 dniach</h2>
      <p>Strona do wydruku z waszymi pierwszymi razami.</p>
      <a class="btn ghost block" href="#/pamiatka">Otwórz pamiątkę</a>
    </section>

    <section class="card">
      <h2 style="margin-top:0">Codzienne przypomnienie</h2>
      <p>Pobierz plik do kalendarza. Codziennie o wybranej godzinie, aż do dnia ${LAST_DAY}, przypomni ci o karcie dnia.</p>
      <label for="remind">Godzina</label>
      <input id="remind" type="time" value="${esc(p.remindAt || '09:00')}">
      <div class="row"><button class="btn" id="ics">Pobierz przypomnienia (.ics)</button></div>
      <p class="small muted" style="margin-top:10px">Na iPhonie otwórz plik i wybierz „Dodaj wszystko”. Na Androidzie otwórz go w aplikacji kalendarza.</p>
    </section>

    <section class="card">
      <h2 style="margin-top:0">Twoje dane</h2>
      <p>Wszystko jest tylko na tym telefonie. Zrób kopię, zanim zmienisz telefon albo wyczyścisz przeglądarkę.</p>
      <div class="row">
        <button class="btn ghost" id="export">Zapisz kopię (.json)</button>
        <button class="btn ghost" id="import-btn">Wczytaj kopię</button>
      </div>
      <input id="import" type="file" accept="application/json,.json" hidden>
      <div class="row">
        <a class="btn ghost" href="#/zmien">Zmień imię lub datę</a>
        <button class="btn danger" id="reset">Usuń wszystko</button>
      </div>
    </section>

    <section class="card">
      <h2 style="margin-top:0">O regule 3-3-3</h2>
      <p>${esc(DISCLAIMER)}</p>
      <p>Karty powstały na podstawie publicznych materiałów schronisk. Przy każdej karcie jest źródło. Wszystkie karty są w jednym pliku, który można dać do przeczytania osobie ze schroniska: <a href="karty.md" target="_blank" rel="noopener">karty.md</a>.</p>
      <p>Karty mówią, co jest normalne. Nie są planem treningowym i nie zastąpią schroniska, behawiorysty ani weterynarza.</p>
    </section>
  `, { tab: 'wiecej', title: 'Więcej' });

  const remind = document.getElementById('remind');
  remind.addEventListener('change', () => setProfile({ ...getProfile(), remindAt: remind.value || '09:00' }));

  document.getElementById('ics').addEventListener('click', () => {
    const prof = { ...getProfile(), remindAt: remind.value || '09:00' };
    setProfile(prof);
    if (dayNumber(prof.adopted) > LAST_DAY) { toast('90 dni już minęło. Nie ma czego przypominać.'); return; }
    download(`przypomnienia-${slug(prof.name)}.ics`, buildICS({ profile: prof, cards: CARDS, appUrl: appUrl() }), 'text/calendar;charset=utf-8');
  });

  document.getElementById('export').addEventListener('click', async () => {
    const data = await exportData();
    download(`kalendarz-333-${slug(p.name)}-${todayISO()}.json`, JSON.stringify(data, null, 2), 'application/json');
  });

  const importInput = document.getElementById('import');
  document.getElementById('import-btn').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    importInput.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!confirm('Wczytanie kopii zastąpi dane na tym telefonie. Kontynuować?')) return;
      await importData(data);
      toast('Kopia wczytana');
      location.hash = '#/dzis';
      route();
    } catch (e) {
      alert(e instanceof SyntaxError ? 'Ten plik nie jest poprawną kopią.' : e.message);
    }
  });

  document.getElementById('reset').addEventListener('click', async () => {
    if (!confirm('Usunąć imię, datę i wszystkie pierwsze razy z tego telefonu? Tego nie da się cofnąć. Jeśli chcesz je zachować, najpierw zapisz kopię.')) return;
    await clearFirsts();
    clearProfile();
    location.hash = '#/start';
    route();
  });
}

// ---------- routing ----------

async function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, arg] = hash.split('/');
  const p = getProfile();

  if (!p) { viewStart(); return; }

  switch (name) {
    case 'dzien': {
      const n = parseInt(arg, 10);
      if (Number.isFinite(n)) return viewDay(Math.max(1, Math.min(LAST_DAY, n)));
      return viewDay(null);
    }
    case 'os': return viewTimeline();
    case 'pierwsze': return viewFirsts();
    case 'pamiatka': return viewKeepsake();
    case 'wiecej': return viewMore();
    case 'zmien': return viewStart(true);
    default: return viewDay(null);
  }
}

async function init() {
  try {
    ({ cards: CARDS, always: ALWAYS } = await loadCards());
    if (!CARDS.length) throw new Error('Plik z kartami jest pusty.');
  } catch (e) {
    main.innerHTML = `<div class="card"><h1>Nie udało się wczytać kart</h1><p>${esc(e.message)}</p><p>Sprawdź połączenie i odśwież stronę.</p></div>`;
    return;
  }
  window.addEventListener('hashchange', route);
  route();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
