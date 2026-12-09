import { loadCards, cardForDay } from './cards.js';
import {
  getProfile, setProfile, clearProfile, listFirsts, saveFirst, deleteFirst, clearFirsts,
  exportData, importData, requestPersistence, cleanContacts, getDays, setDay, getPaws, addPaw, removePaw, getSeen, setSeen,
} from './store.js';
import {
  LAST_DAY, dayNumber, dateOfDay, stageOf, todayISO, toISODate, addDays, formatDate, formatDateShort, pluralDni, parseISODate,
} from './dates.js';
import { buildICS } from './ics.js';
import { makePlan, lengths as stageLens, BASE as BASE_LENS, MAX as MAX_LENS } from './plan.js';

// Plan dni dla bieżącego psa (etapy mogą być wydłużone).
const PL = () => makePlan(getProfile(), CARDS);
// Etapy z datami dopasowanymi do psa.
const stagesFor = pl => STAGES.map((s, i) => ({ ...s, from: pl.starts[i], to: pl.ends[i] }));

const DISCLAIMER =
  'Reguła 3-3-3 daje orientację w czasie. Każdy pies ma swoje tempo. ' +
  'Twój pies może iść wolniej albo szybciej niż kalendarz.';

const STAGES = [
  { n: 1, from: 1, to: 3, name: '3 dni', short: 'Wyciszenie', desc: 'Wyciszenie. Wszystko jest nowe.' },
  { n: 2, from: 4, to: 21, name: '3 tygodnie', short: 'Rytm domu', desc: 'Nauka rytmu domu. Pies pokazuje charakter.' },
  { n: 3, from: 22, to: 90, name: '3 miesiące', short: 'Zaufanie', desc: 'Budowanie zaufania i więzi.' },
];

// Wiek: dokładny albo przybliżony (lata + miesiące w dniu adopcji) albo tylko grupa.
const AGE_GROUPS = [
  { key: 'puppy', label: 'Szczeniak', hint: 'do roku' },
  { key: 'young', label: 'Młody', hint: '1–2 lata' },
  { key: 'adult', label: 'Dorosły', hint: '' },
  { key: 'senior', label: 'Senior', hint: '' },
  { key: 'unknown', label: 'Nie wiem', hint: '' },
];

function plYears(n) {
  if (n === 1) return '1 rok';
  const d = n % 10, t = n % 100;
  return `${n} ${d >= 2 && d <= 4 && (t < 12 || t > 14) ? 'lata' : 'lat'}`;
}

// Wiek dziś: wiek w dniu adopcji + czas od adopcji.
function ageLabel(p) {
  const a = p && p.age;
  if (!a) return '';
  if (Number.isFinite(a.months)) {
    const since = Math.max(0, Math.floor((dayNumber(p.adopted) - 1) / 30.44));
    const m = a.months + since;
    const y = Math.floor(m / 12), rest = m % 12;
    const txt = y === 0 ? `${m} mies.` : rest && !a.approx ? `${plYears(y)} i ${rest} mies.` : plYears(y);
    return (a.approx ? 'ok. ' : '') + txt;
  }
  const g = AGE_GROUPS.find(x => x.key === a.group);
  return g && g.key !== 'unknown' ? g.label.toLowerCase() : '';
}

function ageFields(p) {
  const a = (p && p.age) || {};
  const y = Number.isFinite(a.months) ? Math.floor(a.months / 12) : '';
  const m = Number.isFinite(a.months) ? a.months % 12 : '';
  return `
    <fieldset class="agefield">
      <legend>Ile pies ma lat?</legend>
      <div class="chips" role="radiogroup" aria-label="Wiek w przybliżeniu">
        ${AGE_GROUPS.map(g => `<label class="chip radio"><input type="radio" name="age-group" value="${g.key}" ${a.group === g.key ? 'checked' : ''}><span>${esc(g.label)}${g.hint ? ` <small>${esc(g.hint)}</small>` : ''}</span></label>`).join('')}
      </div>
      <p class="small muted" style="margin:12px 0 0">Albo wpisz wiek, który podało schronisko:</p>
      <div class="agerow">
        <label>Lata<input id="age-y" type="number" inputmode="numeric" min="0" max="25" value="${y}"></label>
        <label>Miesiące<input id="age-m" type="number" inputmode="numeric" min="0" max="11" value="${m}"></label>
      </div>
      <label class="check"><input id="age-approx" type="checkbox" ${a.approx === false ? '' : 'checked'}> Wiek w przybliżeniu</label>
    </fieldset>`;
}

function readAgeFields() {
  const yRaw = document.getElementById('age-y').value.trim();
  const mRaw = document.getElementById('age-m').value.trim();
  const group = document.querySelector('input[name="age-group"]:checked')?.value || null;
  const approx = document.getElementById('age-approx').checked;
  if (yRaw !== '' || mRaw !== '') {
    const y = Math.min(25, Math.max(0, parseInt(yRaw || '0', 10) || 0));
    const m = Math.min(11, Math.max(0, parseInt(mRaw || '0', 10) || 0));
    const months = y * 12 + m;
    const derived = months < 12 ? 'puppy' : months < 24 ? 'young' : group && group !== 'puppy' && group !== 'young' ? group : 'adult';
    return { months, approx, group: derived };
  }
  return group ? { months: null, approx: true, group } : null;
}

const CONTACTS = [
  { kind: 'shelter', label: 'Schronisko', person: true, hint: 'Pierwszy telefon przy każdej wątpliwości.' },
  { kind: 'vet', label: 'Weterynarz', person: false, hint: 'Zdrowie, jedzenie, objawy.' },
  { kind: 'emergency', label: 'Całodobowa lecznica', person: false, hint: 'Na noc i weekend.' },
  { kind: 'behaviorist', label: 'Behawiorysta', person: false, hint: 'Najlepiej z polecenia schroniska.' },
];

const SECTION_ICON ={ normal: 'check', dont: 'pause', call: 'phone', other: 'info' };

const FIRST_IDEAS = [
  'Pierwszy spacer', 'Pierwsze merdanie ogonem', 'Pierwszy raz zjadł przy mnie',
  'Pierwsza zabawa', 'Pierwsza drzemka obok mnie', 'Pierwszy raz przyszedł sam',
];

// Rysunek psa: zastępuje zdjęcie, dopóki opiekun nie doda własnego.
const DOG_SVG = `
<svg viewBox="0 0 200 200" aria-hidden="true">
  <ellipse cx="100" cy="194" rx="62" ry="6" fill="#23303d" opacity=".08"/>
  <ellipse cx="100" cy="160" rx="50" ry="38" fill="#e7b276"/>
  <ellipse cx="100" cy="158" rx="24" ry="28" fill="#fff4e2"/>
  <ellipse cx="80" cy="190" rx="14" ry="8" fill="#fff4e2"/>
  <ellipse cx="120" cy="190" rx="14" ry="8" fill="#fff4e2"/>
  <ellipse cx="60" cy="86" rx="17" ry="32" fill="#b97a43" transform="rotate(18 60 86)"/>
  <ellipse cx="140" cy="86" rx="17" ry="32" fill="#b97a43" transform="rotate(-18 140 86)"/>
  <ellipse cx="100" cy="90" rx="44" ry="41" fill="#e7b276"/>
  <ellipse cx="118" cy="76" rx="14" ry="12" fill="#d39253"/>
  <ellipse cx="100" cy="108" rx="25" ry="19" fill="#fff4e2"/>
  <circle cx="84" cy="83" r="5.5" fill="#23303d"/>
  <circle cx="116" cy="83" r="5.5" fill="#23303d"/>
  <circle cx="86" cy="81" r="1.8" fill="#fff"/>
  <circle cx="118" cy="81" r="1.8" fill="#fff"/>
  <ellipse cx="100" cy="99" rx="9" ry="6.5" fill="#23303d"/>
  <path d="M100 105v4M100 109q-6 7-12 3M100 109q6 7 12 3" fill="none" stroke="#23303d" stroke-width="2.4" stroke-linecap="round"/>
  <ellipse cx="100" cy="117" rx="5" ry="6" fill="#ff8a7a"/>
</svg>`;

const main = document.getElementById('main');
const tabs = document.getElementById('tabs');

let CARDS = null;
let ALWAYS = null;
let HELP = null;
let PREVIEWS = {};

// ---------- pomocnicze ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function icon(name, cls = '') {
  return `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

// Tekst z karty: escapowanie + linki markdown i gołe adresy.
function rich(s) {
  let out = esc(s);
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`);
  out = out.replace(/(^|[\s(–-])(https?:\/\/[^\s<]+)/g, (_, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  return out;
}

function avatar(p) {
  return `<div class="avatar">${p && p.photo ? `<img src="${p.photo}" alt="${esc(p.name)}">` : DOG_SVG}</div>`;
}

function bandPaws() {
  const spots = [[40, 0, -20], [0, 34, 10], [44, 70, -16], [6, 104, 14]];
  return `<div class="band-paws" aria-hidden="true" style="width:90px;height:140px">${spots.map(([x, y, r]) =>
    `<svg class="i" style="left:${x}px;top:${y}px;transform:rotate(${r}deg)"><use href="#i-paw"/></svg>`).join('')}</div>`;
}

function band(inner) {
  return `<header class="band">${bandPaws()}<div class="wrap">${inner}</div></header>`;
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

async function resizePhoto(file, max = 1280, square = false) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Nie udało się otworzyć zdjęcia.'));
      i.src = url;
    });
    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    if (square) {
      const s = Math.min(sw, sh);
      sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s;
    }
    const scale = Math.min(1, max / Math.max(sw, sh));
    const w = Math.round(sw * scale);
    const h = Math.round(sh * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function setView(html, { tab = null, title = 'Paw by Paw' } = {}) {
  main.innerHTML = html;
  document.title = title === 'Paw by Paw' ? title : `${title} · Paw by Paw`;
  tabs.hidden = !getProfile();
  for (const a of tabs.querySelectorAll('a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

function hint(text) {
  return `<p class="hint">${icon('paw')}<span>${esc(text)}</span></p>`;
}

// Stale widoczne przypomnienie, że reguła jest orientacyjna.
function ruleChip() {
  return `<a class="rule-chip" href="#/regula">${icon('info', 'sm')}<span>Orientacyjnie. Każdy pies ma swoje tempo.</span>${icon('right', 'sm')}</a>`;
}

function ruleExplainer(noStages = false) {
  return `
    ${noStages ? '' : `<div class="stages3">
      ${STAGES.map(s => `
        <div class="stage3 s${s.n}">
          <b>${esc(s.name)}</b>
          <span>${esc(s.desc)}</span>
        </div>`).join('')}
    </div>`}
    <ul class="truths">
      <li>${icon('check', 'sm')}<span><b>Reguła daje orientację.</b> Schroniska używają jej, żeby pokazać, że oswajanie trwa.</span></li>
      <li>${icon('paw', 'sm')}<span><b>Każdy pies ma swoje tempo.</b> Wiek, przeszłość i charakter mają znaczenie. Adaptacja trwa od tygodnia do kilku miesięcy.</span></li>
      <li>${icon('heart', 'sm')}<span><b>Schronisko chętnie pomoże.</b> Jeśli coś cię niepokoi, zadzwoń.</span></li>
    </ul>
    <div class="sources">
      <p>Źródło: San Francisco SPCA, „The 3-3-3 Guideline” – <a href="https://www.sfspca.org/blog/3-3-3-guideline/" target="_blank" rel="noopener">https://www.sfspca.org/blog/3-3-3-guideline/</a></p>
      <p>Źródło: Wrocław, WrocŁapki, „Pierwsze dni po adopcji” – <a href="https://www.wroclaw.pl/adopcja-zwierzat/socjalizacja-i-adaptacja-zwierzat-w-domu" target="_blank" rel="noopener">https://www.wroclaw.pl/adopcja-zwierzat/socjalizacja-i-adaptacja-zwierzat-w-domu</a></p>
    </div>`;
}

function telHref(phone) {
  const n = String(phone || '').replace(/[^\d+]/g, '');
  return n ? `tel:${n}` : '';
}

function callButton(c, label) {
  const href = telHref(c && c.phone);
  if (!href) return '';
  return `<a class="btn call" href="${href}">${icon('phone', 'sm')}${esc(label)}</a>`;
}

function contactRows(p) {
  const cs = cleanContacts(p.contacts);
  return CONTACTS.map(({ kind, label, hint: h }) => {
    const c = cs[kind];
    const href = telHref(c.phone);
    const who = [c.name, c.person].filter(Boolean).join(' · ');
    return `
      <div class="contact ${href ? '' : 'empty-contact'}">
        <div class="contact-text">
          <b>${esc(label)}</b>
          <span>${who ? esc(who) : esc(h)}</span>
          ${href ? `<span class="tel">${esc(c.phone)}</span>` : ''}
        </div>
        ${href ? `<a class="iconbtn callbtn" href="${href}" aria-label="Zadzwoń: ${esc(label)}">${icon('phone')}</a>`
          : `<a class="addlink" href="#/kontakty">Dodaj</a>`}
      </div>`;
  }).join('');
}

function contactFields(kinds, p) {
  const cs = cleanContacts(p && p.contacts);
  return CONTACTS.filter(c => kinds.includes(c.kind)).map(({ kind, label, person }) => `
    <fieldset class="cfield">
      <legend>${esc(label)}</legend>
      <label for="c-${kind}-name">Nazwa</label>
      <input id="c-${kind}-name" type="text" maxlength="80" autocomplete="off" value="${esc(cs[kind].name)}">
      ${person ? `<label for="c-${kind}-person">Osoba kontaktowa</label>
      <input id="c-${kind}-person" type="text" maxlength="80" autocomplete="off" value="${esc(cs[kind].person)}">` : ''}
      <label for="c-${kind}-phone">Telefon</label>
      <input id="c-${kind}-phone" type="tel" maxlength="30" autocomplete="off" inputmode="tel" value="${esc(cs[kind].phone)}">
    </fieldset>`).join('');
}

function readContactFields(p) {
  const cs = cleanContacts(p && p.contacts);
  for (const { kind } of CONTACTS) {
    for (const f of ['name', 'person', 'phone']) {
      const el = document.getElementById(`c-${kind}-${f}`);
      if (el) cs[kind][f] = el.value.trim();
    }
  }
  return cs;
}

const NOTES_PLACEHOLDER = 'Na przykład:\nBoi się mężczyzn w czapkach\nNie zna kotów\nW schronisku jadł karmę X\nNie lubi dotykania łap';

function notesList(p) {
  const lines = String(p.notes || '').split('\n').map(s => s.trim()).filter(Boolean);
  return lines.length ? `<ul class="notes">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '';
}

function comingUp(p, day, before) {
  const items = [];
  if (before > 0) {
    const pv = PREVIEWS[1];
    if (pv) items.push({ when: `Za ${pluralDni(before)}`, title: 'Przyjazd i pierwsze 3 dni', text: pv.lead.join(' ') });
  } else {
    const pl = PL();
    const next = pl.span(day)[1] + 1;
    if (next <= pl.last) {
      const nc = pl.card(next);
      const ntitle = nc.days[0] === nc.days[1] ? `Dzień ${next}` : nc.title;
      items.push({ when: next === day + 1 ? 'Jutro' : `Od dnia ${next}`, title: ntitle, text: nc.lead[0] || '' });
    }
    const s = pl.stageOf(day);
    if (s < 3) {
      const ns = stagesFor(pl)[s];
      const left = ns.from - day;
      const pv = PREVIEWS[ns.n];
      if (left <= 3 && pv) items.push({ when: left === 1 ? 'Jutro' : `Za ${pluralDni(left)}`, title: `Nowy etap: ${ns.name}`, text: pv.lead.join(' ') });
    }
  }
  if (!items.length) return '';
  return `
    <section class="panel coming">
      <h2>${icon('trail')}Co was wkrótce czeka</h2>
      ${items.map(i => `
        <div class="coming-item">
          <span class="when">${esc(i.when)}</span>
          <b>${esc(i.title)}</b>
          <p>${rich(i.text)}</p>
        </div>`).join('')}
    </section>`;
}

// ---------- jak minął dzień ----------

const MOODS = [
  { key: 'calm', label: 'Spokojny', msg: 'Dobry dzień. Zapamiętaj, co pomogło, i powtórz jutro.' },
  { key: 'mixed', label: 'Różnie', msg: 'Lepsze i gorsze chwile się przeplatają. Adaptacja idzie falami.' },
  { key: 'hard', label: 'Trudny', msg: 'Po trudnym dniu postępy zostają. Jeśli trudne zachowania narastają albo coś cię niepokoi, zadzwoń do schroniska.' },
];
const moodOf = k => MOODS.find(m => m.key === k);

function isoOfDay(p, day) {
  return toISODate(dateOfDay(p.adopted, day));
}

// Pasek ostatnich dni: jeden kwadrat na dzień, kolor nastroju albo pusty.
function moodStrip(p, endDay, count) {
  const days = getDays();
  const cells = [];
  for (let d = endDay - count + 1; d <= endDay; d++) {
    if (d < 1) { cells.push('<span class="mcell off"></span>'); continue; }
    const e = days[isoOfDay(p, d)];
    const m = e && moodOf(e.mood);
    cells.push(`<span class="mcell ${e ? 'm-' + e.mood : ''}" title="Dzień ${d}${m ? ': ' + m.label : ''}"><b>${d}</b></span>`);
  }
  return `<div class="mstrip">${cells.join('')}</div>`;
}

function weekCompare(p, today) {
  const days = getDays();
  const count = (from, to) => {
    const c = { calm: 0, mixed: 0, hard: 0, n: 0 };
    for (let d = Math.max(1, from); d <= to; d++) {
      const e = days[isoOfDay(p, d)];
      if (e) { c[e.mood]++; c.n++; }
    }
    return c;
  };
  const now = count(today - 6, today);
  const prev = count(today - 13, today - 7);
  if (now.n < 3 || prev.n < 3) return '';
  const shareNow = now.hard / now.n;
  const sharePrev = prev.hard / prev.n;
  if (shareNow < sharePrev) return 'Trudnych dni jest mniej niż tydzień wcześniej. Dobry znak.';
  if (shareNow > sharePrev) return 'Ostatni tydzień był trudniejszy niż poprzedni. Zdarza się, na przykład po zmianach w domu. Jeśli trudnych dni przybywa, zadzwoń do schroniska.';
  if (now.calm > prev.calm) return 'Spokojnych dni jest więcej niż tydzień wcześniej.';
  return '';
}

function moodLegend() {
  return `<div class="mlegend">${MOODS.map(m => `<span><i class="m-${m.key}"></i>${esc(m.label)}</span>`).join('')}<span><i></i>Nie zapisano</span></div>`;
}

// Podsumowanie na Drodze: dwa ostatnie tygodnie obok siebie i jedno zdanie porównania.
function moodSummary(p, today) {
  if (today < 1) return '';
  const end = Math.min(today, PL().last);
  const any = Object.keys(getDays()).length > 0;
  if (!any) {
    return `<section class="panel"><h2>${icon('paw')}Jak mijają dni</h2>
      <p style="margin:0">Pod kartą dnia zaznacz, jak minął dzień: spokojnie, różnie czy trudno. Z czasem pojawi się porównanie kolejnych tygodni.</p></section>`;
  }
  const cmp = weekCompare(p, end);
  return `
    <section class="panel">
      <h2>${icon('paw')}Jak mijają dni</h2>
      ${end > 7 ? `<p class="small muted" style="margin:0 0 4px">Poprzedni tydzień</p>${moodStrip(p, end - 7, 7)}` : ''}
      <p class="small muted" style="margin:10px 0 4px">Ostatnie 7 dni</p>
      ${moodStrip(p, end, 7)}
      ${moodLegend()}
      ${cmp ? `<p style="margin:12px 0 0;font-weight:700">${esc(cmp)}</p>` : ''}
    </section>`;
}

function checkinInner(p, day, isToday) {
  const iso = isoOfDay(p, day);
  const entry = getDays()[iso];
  const m = entry && moodOf(entry.mood);
  return `
    <h2>${icon('paw')}${isToday ? 'Jak minął dzień?' : `Jak minął dzień ${day}?`}</h2>
    <div class="moods" role="group" aria-label="Jak minął dzień">
      ${MOODS.map(x => `<button type="button" class="mood m-${x.key}" data-mood="${x.key}" aria-pressed="${!!(entry && entry.mood === x.key)}">${esc(x.label)}</button>`).join('')}
    </div>
    ${m ? `
      <p class="mood-msg">${esc(m.msg)}${m.key === 'hard' ? ` <a href="#/pomoc">Kontakty</a>` : ''}</p>
      <label for="mood-note" class="small" style="margin-top:12px">Jedno zdanie, jeśli chcesz</label>
      <input id="mood-note" type="text" maxlength="140" placeholder="Na przykład: wyszedł z kryjówki na kolację" value="${esc(entry.note || '')}">
      ${isToday ? `<p class="small muted" style="margin:14px 0 6px">Ostatnie dni</p>${moodStrip(p, day, 7)}` : ''}
    ` : `<p class="small muted" style="margin:10px 0 0">Jedno stuknięcie. Po kilku tygodniach zobaczysz na Drodze, jak zmieniają się dni.</p>`}`;
}

function bindCheckin(p, day, isToday) {
  const box = document.getElementById('checkin');
  if (!box) return;
  const iso = isoOfDay(p, day);
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-mood]');
    if (!b) return;
    const cur = getDays()[iso];
    if (cur && cur.mood === b.dataset.mood) setDay(iso, null);
    else {
      setDay(iso, { mood: b.dataset.mood, note: cur ? cur.note : '' });
      if (!cur) toast('Łapka za zapisany dzień');
    }
    box.innerHTML = checkinInner(p, day, isToday);
    box.querySelector(`[data-mood="${b.dataset.mood}"]`)?.focus();
  });
  box.addEventListener('change', e => {
    if (e.target.id !== 'mood-note') return;
    const cur = getDays()[iso];
    if (cur) { setDay(iso, { mood: cur.mood, note: e.target.value.trim() }); toast('Zapisane'); }
  });
}

// ---------- karta ----------

// check: { p, pl, day } gdy punkty z „Co jest dziś normalne” można zaznaczać.
function renderSections(card, check) {
  return card.sections.map(s => {
    const tick = check && s.kind === 'normal' && s.items.length;
    return `
    <section class="sec ${s.kind}"${tick ? ' id="seen"' : ''}>
      <div class="sec-head"><span class="sec-ico">${icon(SECTION_ICON[s.kind], 'sm')}</span><h3>${esc(s.title)}</h3></div>
      ${s.text.map(t => `<p>${rich(t)}</p>`).join('')}
      ${tick ? seenInner(check.p, check.pl, check.day, s.items)
        : s.items.length ? `<ul>${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>` : ''}
    </section>`;
  }).join('');
}

// ---------- widzę to dziś ----------

// Sygnały stresu wśród punktów kart. Po wyciszeniu pokazują spokojną wskazówkę, bez oceny.
const STRESS_RE = /stres|drży|nerwow|przestraszon|niespokojn|spięty/i;

function seenInner(p, pl, day, items) {
  const marked = getSeen()[isoOfDay(p, day)] || [];
  const stress = day > pl.ends[0] && items.some(i => marked.includes(i) && STRESS_RE.test(i));
  return `
    <ul class="seen-list">
      ${items.map((i, n) => {
        const on = marked.includes(i);
        return `<li><button type="button" class="seen" data-seen="${n}" aria-pressed="${on}">
          <span class="seen-box" aria-hidden="true">${on ? icon('check', 'sm') : ''}</span>
          <span class="seen-text">${rich(i)}${on ? '<em>Widzę to dziś</em>' : ''}</span>
        </button></li>`;
      }).join('')}
    </ul>
    <p class="seen-why">Zaznacz to, co widzisz. Pozostałe punkty mogą się nie pojawić.</p>
    ${stress ? `<p class="seen-hint">Stres bywa normalny także po wyciszeniu, na przykład po zmianach w domu. Jeśli widzisz go codziennie albo się nasila, zadzwoń do schroniska. <a href="#/pomoc">Kontakty</a></p>` : ''}`;
}

function bindSeen(p, pl, day, items) {
  const box = document.getElementById('seen');
  if (!box) return;
  const iso = isoOfDay(p, day);
  const head = box.querySelector('.sec-head').outerHTML;
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-seen]');
    if (!b) return;
    const text = items[Number(b.dataset.seen)];
    const cur = getSeen()[iso] || [];
    setSeen(iso, cur.includes(text) ? cur.filter(t => t !== text) : [...cur, text]);
    box.innerHTML = head + seenInner(p, pl, day, items);
    box.querySelector(`[data-seen="${b.dataset.seen}"]`)?.focus();
  });
}

// Na Drodze: zaznaczenia tydzień po tygodniu.
function seenSummary(p) {
  const seen = getSeen();
  const pl = PL();
  const weeks = new Map();
  for (const [iso, list] of Object.entries(seen)) {
    const d = dayNumber(p.adopted, iso);
    if (d < 1 || d > pl.last) continue;
    const w = Math.ceil(d / 7);
    if (!weeks.has(w)) weeks.set(w, new Map());
    const m = weeks.get(w);
    for (const t of list) m.set(t, (m.get(t) || 0) + 1);
  }
  if (!weeks.size) return '';
  const rows = [...weeks.keys()].sort((a, b) => a - b).map(w => `
    <div class="seen-week">
      <h3>Tydzień ${w}</h3>
      <ul>${[...weeks.get(w)].map(([t, n]) => `<li>${rich(t)}${n > 1 ? ` <span class="muted">(${pluralDni(n)})</span>` : ''}</li>`).join('')}</ul>
    </div>`).join('');
  return `
    <section class="panel seen-panel">
      <h2>${icon('check')}Co widzisz</h2>
      <p class="small muted" style="margin:0 0 6px">Punkty zaznaczone na kartach dnia, tydzień po tygodniu.</p>
      ${rows}
    </section>`;
}

function renderSources(list) {
  return `<div class="sources">${list.map(s => `<p>Źródło: ${rich(s)}</p>`).join('')}</div>`;
}

function renderAlways() {
  if (!ALWAYS) return '';
  return `
    <details class="always">
      <summary>${icon('phone', 'sm')}${esc(ALWAYS.title)}</summary>
      <div class="inner">
        ${ALWAYS.lead.map(l => `<p>${rich(l)}</p>`).join('')}
        ${ALWAYS.sections.map(s => `<h3>${esc(s.title)}</h3><ul>${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>`).join('')}
        ${renderSources(ALWAYS.sources)}
      </div>
    </details>`;
}

function meter(day) {
  const st = stagesFor(PL());
  return `
    <div class="meter" aria-hidden="true">
      <div class="meter-bar">${st.map(s => {
        const f = day < s.from ? 0 : day >= s.to ? 1 : (day - s.from + 1) / (s.to - s.from + 1);
        return `<span style="flex:1"><i style="width:${(f * 100).toFixed(1)}%"></i></span>`;
      }).join('')}</div>
      <div class="meter-labels">${st.map(s =>
        `<span style="flex:1" class="${day >= s.from ? 'on' : 'off'}">${esc(s.name)}</span>`).join('')}</div>
    </div>`;
}

// ---------- widoki ----------

function viewStart(editing = false, step = 1) {
  if (!editing && step === 1) return viewIntro();
  const p = getProfile();
  let photo = p?.photo || null;

  setView(`
    ${band(`
      ${editing ? '' : stepDots(2)}
      <h1>${editing ? 'Zmień dane psa' : 'Twój pies'}</h1>
      <p class="lead" style="margin:10px 0 0">${editing ? 'Popraw imię, datę, wiek albo zdjęcie.' : 'Imię, dzień przyjazdu i wiek.'}</p>`)}
    <div class="wrap">
      <form id="start-form" novalidate>
        <label for="name" style="margin-top:0">Jak ma na imię twój pies?</label>
        <input id="name" name="name" type="text" maxlength="40" autocomplete="off" required value="${esc(p?.name || '')}">
        <label for="adopted">Kiedy pies przyjechał (albo przyjedzie) do domu?</label>
        <input id="adopted" name="adopted" type="date" required value="${esc(p?.adopted || todayISO())}">
        <p class="small muted" style="margin:8px 0 0">Dzień przyjazdu liczy się jako dzień 1. Resztę aplikacja policzy sama.</p>
        ${ageFields(p)}
        <label for="dog-photo">Zdjęcie psa <span class="muted" style="font-weight:600">(nie musisz)</span></label>
        <label class="photo-pick" style="margin:0">
          <span id="dog-avatar">${avatar(p)}</span>
          <span class="cam">${icon('camera', 'sm')}<span id="dog-photo-label">${photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'}</span></span>
          <input id="dog-photo" type="file" accept="image/*">
        </label>
        <p id="start-error" class="err" role="alert"></p>
        <button class="btn block" type="submit">${editing ? 'Zapisz' : 'Dalej'}</button>
        ${editing ? '<a class="btn soft block" style="margin-top:10px" href="#/wiecej">Anuluj</a>' : ''}
      </form>
      <p class="small muted" style="margin-top:16px">Wszystko zostaje na tym telefonie. Bez kont, bez logowania, bez wysyłania danych.</p>
    </div>
  `, { tab: editing ? 'wiecej' : null, title: editing ? 'Zmień dane' : 'Paw by Paw' });

  const err = document.getElementById('start-error');
  document.getElementById('dog-photo').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      photo = await resizePhoto(file, 600, true);
      document.getElementById('dog-avatar').innerHTML = avatar({ name: '', photo });
      document.getElementById('dog-photo-label').textContent = 'Zmień zdjęcie';
    } catch (ex) { err.textContent = ex.message; }
  });

  document.getElementById('start-form').addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    const adopted = e.target.adopted.value;
    if (!name) { err.textContent = 'Wpisz imię psa.'; e.target.name.focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(adopted)) { err.textContent = 'Wybierz datę adopcji.'; e.target.adopted.focus(); return; }
    try {
      setProfile({ ...(p || {}), name, adopted, photo, age: readAgeFields(), remindAt: p?.remindAt || '09:00' });
    } catch {
      err.textContent = 'Nie udało się zapisać. Spróbuj mniejszego zdjęcia.';
      return;
    }
    requestPersistence();
    if (editing) location.hash = '#/dzis';
    else viewShelterStep();
  });
}

function stepDots(n) {
  return `<div class="stepdots" aria-label="Krok ${n} z 3">${[1, 2, 3].map(i => `<span class="${i <= n ? 'on' : ''}"></span>`).join('')}<small>Krok ${n} z 3</small></div>`;
}

// Krok 1: najpierw wyjaśnienie reguły.
function viewIntro() {
  setView(`
    ${band(`
      <div class="welcome">
        ${stepDots(1)}
        <div class="dog">${DOG_SVG}</div>
        <h1>Witaj w domu</h1>
        <p class="lead" style="margin:10px 0 0">Jedna krótka karta dziennie przez pierwsze 90 dni.</p>
      </div>`)}
    <div class="wrap">
      <div class="stages3 compact">
        ${STAGES.map(s => `<div class="stage3 s${s.n}"><b>${esc(s.name)}</b><span>${esc(s.short)}</span></div>`).join('')}
      </div>
      <p class="intro-line">${icon('paw', 'sm')}<span>Kalendarz daje orientację. Każdy pies ma swoje tempo.</span></p>
      <details class="more">
        <summary>Dlaczego orientacyjna?</summary>
        ${ruleExplainer(true)}
      </details>
      <button class="btn block" id="intro-next" style="margin-top:18px">Zaczynamy</button>
    </div>
  `, { title: 'Paw by Paw' });
  document.getElementById('intro-next').addEventListener('click', () => viewStart(false, 2));
}

// Krok 3: schronisko i to, co powiedziało o psie. Można pominąć.
function viewShelterStep() {
  const p = getProfile();
  setView(`
    ${band(`
      ${stepDots(3)}
      <h1>Schronisko</h1>
      <p class="lead" style="margin:10px 0 0">Kontakt i notatki z adopcji. Przydadzą się, gdy pojawią się wątpliwości.</p>`)}
    <div class="wrap">
      <form id="shelter-form" novalidate>
        ${contactFields(['shelter'], p)}
        <label for="notes">Na co uważać? Co powiedzieli w schronisku?</label>
        <textarea id="notes" maxlength="2000" rows="5" placeholder="${esc(NOTES_PLACEHOLDER)}">${esc(p.notes || '')}</textarea>
        <p class="small muted" style="margin:6px 0 0">Jedna rzecz w linii. Możesz uzupełnić później w zakładce Pomoc.</p>
        <button class="btn block" type="submit" style="margin-top:18px">Zaczynamy</button>
        <a class="btn soft block" href="#/dzis" style="margin-top:10px">Pomiń na razie</a>
      </form>
    </div>
  `, { title: 'Schronisko' });
  document.getElementById('shelter-form').addEventListener('submit', e => {
    e.preventDefault();
    const cur = getProfile();
    setProfile({ ...cur, contacts: readContactFields(cur), notes: document.getElementById('notes').value.trim() });
    location.hash = '#/dzis';
    if (location.hash === '#/dzis') route();
  });
}

function viewDay(requested) {
  const p = getProfile();
  const today = dayNumber(p.adopted);
  const isToday = requested == null;
  let day = isToday ? today : requested;

  let bigLine, subLine, extra = '';
  if (isToday && today < 1) {
    day = 1;
    bigLine = `Za ${pluralDni(1 - today)}`;
    subLine = `Przyjazd ${formatDateShort(parseISODate(p.adopted))}. Poniżej karta pierwszego dnia.`;
  }
  const pl = PL();
  const LAST_DAY = pl.last;
  if (isToday && today > LAST_DAY) {
    day = LAST_DAY;
    bigLine = `${LAST_DAY} dni za wami`;
    subLine = 'Macie już wspólną historię.';
    extra = `<a class="btn block" href="#/pamiatka" style="margin-bottom:18px">${icon('book', 'sm')}Zobacz pamiątkę</a>`;
  }

  day = Math.max(1, Math.min(LAST_DAY, day));
  const card = pl.card(day);
  const [spanA, spanB] = pl.span(day);
  // Karta jednodniowa (dni 1–21 reguły) zawsze pokazuje dzień psa, także po wydłużeniu.
  const single = card.days[0] === card.days[1];
  if (!bigLine) {
    bigLine = single ? `Dzień ${day}` : esc(card.title);
    subLine = single
      ? `${formatDateShort(dateOfDay(p.adopted, day))} · z ${LAST_DAY}`
      : `Dni ${spanA}–${spanB} z ${LAST_DAY}`;
  }

  const prev = single ? day - 1 : spanA - 1;
  const next = single ? day + 1 : spanB + 1;
  const showToday = !isToday && today >= 1;
  const canCheck = today >= 1 && day <= today && !(isToday && today > LAST_DAY);
  const ask = isToday ? paceAsk(p, pl, today) : '';

  setView(`
    ${band(`
      <div class="topline">
        <a class="iconbtn" href="#/dzien/${Math.max(prev, 1)}" aria-label="Poprzednia karta" ${prev < 1 ? 'aria-disabled="true"' : ''}>${icon('left')}</a>
        ${showToday ? `<a class="btn sun" style="min-height:44px;padding:8px 16px;background:#fff" href="#/dzis">Wróć do dziś</a>` : `<span class="brand">${icon('paw', 'sm')}${esc(STAGES[pl.stageOf(day) - 1].name)}</span>`}
        <a class="iconbtn" href="#/dzien/${Math.min(next, LAST_DAY)}" aria-label="Następna karta" ${next > LAST_DAY ? 'aria-disabled="true"' : ''}>${icon('right')}</a>
      </div>
      <div class="hero">
        ${avatar(p)}
        <div class="hero-text">
          <div class="hero-name">${esc(p.name)}${ageLabel(p) ? ` <span class="hero-age">${esc(ageLabel(p))}</span>` : ''}</div>
          <div class="hero-day">${bigLine}</div>
          <div class="hero-sub">${esc(subLine)}</div>
        </div>
      </div>
      ${meter(isToday && today < 1 ? 0 : day)}
      ${ruleChip()}
    `)}
    <div class="wrap">
      ${isToday ? celebration(p, pl, today) : ''}
      ${extra}
      ${card.lead.map(l => `<p class="lead">${rich(l)}</p>`).join('')}
      ${renderSections(card, canCheck ? { p, pl, day } : null)}
      ${renderSources(card.sources)}
      ${canCheck ? `<section class="panel checkin" id="checkin">${checkinInner(p, day, isToday)}</section>` : ''}
      ${ask}
      ${canCheck ? `<section class="panel give" id="give">${giveInner(p, pl, day)}</section>` : ''}
      ${p.notes ? `
        <section class="panel notes-panel">
          <h2>${icon('paw')}Ze schroniska: na co uważać</h2>
          ${notesList(p)}
          <a class="small" href="#/kontakty">Zmień notatki</a>
        </section>` : ''}
      ${isToday ? comingUp(p, day, today < 1 ? 1 - today : 0) : ''}
      ${renderAlways()}
      <a class="btn soft block" href="#/pomoc" style="margin-top:12px">${icon('phone', 'sm')}Kontakty i pomoc</a>
    </div>
  `, { tab: isToday ? 'dzis' : 'os', title: `${p.name}: ${single ? 'dzień ' + day : card.title}` });
  if (canCheck) {
    const normal = card.sections.find(s => s.kind === 'normal' && s.items.length);
    if (normal) bindSeen(p, pl, day, normal.items);
    bindCheckin(p, day, isToday);
  }
  if (ask) bindPaceAsk();
  bindCelebration();
  if (canCheck) bindGive(p, day);
}

// ---------- łapka dla psa ----------

// Podpowiedzi, za co dać łapkę, zależą od etapu. Własny powód też się liczy.
const PAW_IDEAS = [
  ['Jedzenie przy mnie', 'Wyjście z kryjówki', 'Spokojna noc', 'Siku na spacerze', 'Pierwsze podejście do mnie'],
  ['Podejście bez zachęty', 'Smakołyk wzięty na spacerze', 'Chwila samotności bez stresu', 'Spokój przy gościu', 'Zaproszenie do zabawy'],
  ['Drzemka przy mnie', 'Szybki spokój po hałasie', 'Przyjście na zawołanie', 'Spokój w nowym miejscu', 'Szukanie u mnie otuchy'],
];

function giveInner(p, pl, day) {
  const iso = isoOfDay(p, day);
  const given = getPaws().filter(x => x.date === iso);
  const ideas = PAW_IDEAS[pl.stageOf(day) - 1];
  return `
    <h2>${icon('paw')}Łapka dla psa</h2>
    <p class="small" style="margin:0 0 10px">Zauważyłeś albo zauważyłaś coś dobrego? Zapisz łapkę. Podpowiedzi pasują do etapu, możesz też wpisać własny powód.</p>
    <div class="chips" aria-label="Podpowiedzi">
      ${ideas.map(i => `<button type="button" class="chip" data-paw-idea="${esc(i)}">${esc(i)}</button>`).join('')}
    </div>
    <div class="give-row">
      <input id="paw-text" type="text" maxlength="140" placeholder="Za co?" aria-label="Za co łapka">
      <button class="btn" type="button" id="paw-give">${icon('paw', 'sm')}Daj łapkę</button>
    </div>
    ${given.length ? `<ul class="given">${given.map(g => `<li>${icon('paw', 'sm')}<span>${esc(g.text || 'Łapka bez powodu')}</span><button class="linkbtn" data-paw-del="${esc(g.id)}" aria-label="Cofnij łapkę: ${esc(g.text)}">Cofnij</button></li>`).join('')}</ul>` : ''}
    <p class="small muted" style="margin:10px 0 0">Łapka w aplikacji zostaje dla was na pamiątkę. Psu daj nagrodę od razu, w chwili dobrego zachowania: smakołyk, pochwałę albo zabawę.</p>`;
}

function bindGive(p, day) {
  const box = document.getElementById('give');
  if (!box) return;
  const iso = isoOfDay(p, day);
  const pl = PL();
  box.addEventListener('click', e => {
    const idea = e.target.closest('[data-paw-idea]');
    if (idea) { document.getElementById('paw-text').value = idea.dataset.pawIdea; document.getElementById('paw-text').focus(); return; }
    const del = e.target.closest('[data-paw-del]');
    if (del) { removePaw(del.dataset.pawDel); box.innerHTML = giveInner(p, pl, day); return; }
    if (e.target.closest('#paw-give')) {
      const text = document.getElementById('paw-text').value.trim();
      addPaw({ id: uid(), date: iso, text });
      toast('Łapka zapisana');
      box.innerHTML = giveInner(p, pl, day);
    }
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'paw-text') { e.preventDefault(); box.querySelector('#paw-give').click(); }
  });
}

// ---------- łapki i świętowanie ----------

// Łapki są za uważność opiekuna, nigdy za tempo psa. Bez serii i bez porównań.
async function pawCount(p) {
  const today = dayNumber(p.adopted);
  const pl = PL();
  const from = p.adopted;
  const days = Object.keys(getDays()).filter(iso => iso >= from).length;
  const firsts = (await listFirsts()).length;
  const stages = pl.ends.filter(e => today > e).length;
  const given = getPaws().length;
  return { days, firsts, stages, given, total: days + firsts + stages + given };
}

function pluralPaws(n) {
  const d = n % 10, t = n % 100;
  return `${n} ${n === 1 ? 'łapka' : d >= 2 && d <= 4 && (t < 12 || t > 14) ? 'łapki' : 'łapek'}`;
}

async function pawsPanel(p) {
  const c = await pawCount(p);
  const shown = Math.min(c.total, 30);
  const recent = getPaws().slice(-5).reverse();
  return `
    <section class="panel paws-panel">
      <h2>${icon('paw')}Wasze łapki</h2>
      <p class="paws-total">${pluralPaws(c.total)}</p>
      ${shown ? `<div class="paws-row" aria-hidden="true">${Array.from({ length: shown }, () => icon('paw', 'sm')).join('')}${c.total > shown ? `<b>+${c.total - shown}</b>` : ''}</div>` : ''}
      <ul class="paws-why">
        <li><b>${c.given}</b> od ciebie dla psa</li>
        <li><b>${c.days}</b> za zapisane dni</li>
        <li><b>${c.firsts}</b> za pierwsze razy</li>
        <li><b>${c.stages}</b> za przebyte etapy</li>
      </ul>
      ${recent.length ? `
        <h3 class="given-h">Ostatnie łapki od ciebie</h3>
        <ul class="given">${recent.map(g => `<li>${icon('paw', 'sm')}<span>${esc(g.text || 'Łapka bez powodu')}</span><small>${esc(formatDateShort(parseISODate(g.date)))}</small></li>`).join('')}</ul>` : ''}
      <p class="small muted" style="margin:10px 0 0">Każda łapka zapisuje dobrą chwilę. Tempo psa nie ma na nie wpływu.</p>
    </section>`;
}

const CELEBRATE = [
  {
    title: 'Wyciszenie za wami',
    ideas: [
      ['Spacer na węszenie', 'Krótki, spokojny, w znanym miejscu. Pies wącha, ile chce.'],
      ['Gryzak w jego kąciku', 'Daj go tam, gdzie nikt mu nie przeszkadza, i nie zabieraj z pyska.'],
      ['Zdjęcie do albumu', 'Na pamiątkę pierwszych dni.'],
      ['Cichy wieczór', 'Bez gości i nowych miejsc.'],
    ],
  },
  {
    title: 'Rytm domu złapany',
    ideas: [
      ['Nowa spokojna trasa', 'Z dala od tłumu i ruchliwych ulic.'],
      ['Zabawka z jedzeniem', 'Mata do lizania albo kong z karmą. Podawaj w spokojnym miejscu.'],
      ['Ulubiona zabawa', 'Taka, którą pies już zna i lubi.'],
      ['Zdjęcie do albumu', 'Porównaj je z pierwszym.'],
    ],
  },
  {
    title: 'Trzy etapy za wami',
    ideas: [
      ['Wycieczka w spokojne miejsce', 'Jeśli pies dobrze znosi nowości. Jeśli nie, wybierz znaną trasę.'],
      ['Nowa zabawka', 'Pokaż ją w domu, gdzie pies czuje się pewnie.'],
      ['Pamiątka', 'Wydrukuj album z pierwszymi razami.'],
    ],
  },
];

// Panel pojawia się po zakończeniu etapu i znika po zamknięciu.
function celebration(p, pl, today) {
  if (today < 2) return '';
  const done = pl.ends.map((e, i) => (today > e ? i + 1 : 0)).filter(Boolean);
  const s = done.reverse().find(n => !(p.celebrated || {})[n]);
  if (!s) return '';
  const c = CELEBRATE[s - 1];
  return `
    <section class="panel celebrate" id="celebrate" data-stage="${s}">
      <div class="celebrate-paws" aria-hidden="true">${icon('paw')}${icon('paw')}${icon('paw')}</div>
      <h2>${esc(c.title)}</h2>
      <p>Za ten etap masz nową łapkę na Drodze. Ty i ${esc(p.name)} możecie go uczcić po swojemu. Kilka spokojnych pomysłów:</p>
      <ul class="ideas">
        ${c.ideas.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join('')}
      </ul>
      <p class="small muted">Pies nie połączy nagrody z etapem. Świętujecie razem, dla przyjemności. Przy nauce nagradzaj od razu, w chwili dobrego zachowania.</p>
      <div class="row">
        <button class="btn" data-done="album">${icon('camera', 'sm')}Dodaj zdjęcie</button>
        <button class="btn soft" data-done="close">Zamknij</button>
      </div>
    </section>`;
}

function bindCelebration() {
  const box = document.getElementById('celebrate');
  if (!box) return;
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-done]');
    if (!b) return;
    const p = getProfile();
    setProfile({ ...p, celebrated: { ...(p.celebrated || {}), [box.dataset.stage]: true } });
    if (b.dataset.done === 'album') location.hash = '#/pierwsze';
    else viewDay();
  });
}

// ---------- tempo psa: wydłużanie etapów ----------

const PACE_STEPS = [[2, 4], [7, 14], [14, 28]];
const PACE_Q = [
  name => `Czy ${name} potrzebuje dłuższego wyciszenia?`,
  name => `Czy ${name} potrzebuje więcej czasu na rytm domu?`,
  name => `Czy ${name} potrzebuje więcej czasu na zaufanie?`,
];
const PACE_WHY = [
  'Jeśli pies wciąż dużo śpi, chowa się albo mało je, możesz wydłużyć ten etap. Karty pójdą wolniej, razem z nim.',
  'Jeśli pies wciąż się płoszy albo nie złapał rytmu dnia, możesz dać mu więcej czasu. Karty pójdą wolniej.',
  'Zaufanie u niektórych psów buduje się dłużej niż 3 miesiące. Możesz przedłużyć kalendarz.',
];

function fmtLen(d) {
  return d % 7 === 0 && d >= 7 ? (d === 7 ? '1 tydzień' : `${d / 7} ${d / 7 <= 4 ? 'tygodnie' : 'tygodni'}`) : pluralDni(d);
}

// Pytanie pojawia się w ostatnich dniach etapu, raz na etap (aż do odpowiedzi).
function paceAsk(p, pl, today) {
  if (today < 1 || today > pl.last) return '';
  const s = pl.stageOf(today);
  const left = pl.ends[s - 1] - today;
  const window = s === 1 ? 1 : s === 2 ? 3 : 7;
  if (left > window) return '';
  const answered = (p.paceAsked || {})[s];
  if (answered && answered >= pl.ends[s - 1]) return '';
  const name = esc(p.name);
  return `
    <section class="panel pace" id="pace" data-stage="${s}">
      <h2>${icon('pause')}${PACE_Q[s - 1](name)}</h2>
      <p>${esc(PACE_WHY[s - 1])} ${left === 0 ? 'Etap kończy się dziś.' : `Etap kończy się za ${pluralDni(left)}.`}</p>
      <div class="row">
        ${PACE_STEPS[s - 1].map(n => `<button class="btn soft" data-add="${n}">Tak, +${fmtLen(n)}</button>`).join('')}
      </div>
      <button class="linkbtn" data-add="0" style="margin-top:6px">Nie, idziemy dalej</button>
      <p class="small muted" style="margin:10px 0 0">Długość etapów zmienisz też w Więcej → Tempo psa.</p>
    </section>`;
}

function bindPaceAsk() {
  const box = document.getElementById('pace');
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const s = Number(box.dataset.stage);
    const add = Number(b.dataset.add);
    const p = getProfile();
    const L = stageLens(p);
    L[s - 1] = Math.min(MAX_LENS[s - 1], L[s - 1] + add);
    const pl = makePlan({ ...p, stageLens: L }, CARDS);
    // „Nie” zamyka pytanie dla tego etapu. Po wydłużeniu zapytamy znowu pod koniec.
    const paceAsked = add ? (p.paceAsked || {}) : { ...(p.paceAsked || {}), [s]: pl.ends[s - 1] };
    setProfile({ ...p, stageLens: L, paceAsked });
    toast(add ? `Etap dłuższy o ${fmtLen(add)}` : 'Idziemy dalej');
    viewDay();
  });
}

function viewPace() {
  const p = getProfile();
  const L = stageLens(p);
  setView(`
    ${band(`<h1>Tempo psa</h1>
      <p class="lead" style="margin:10px 0 0">Reguła 3-3-3 wyznacza punkt wyjścia. Jeśli ${esc(p.name)} potrzebuje więcej czasu, wydłuż etap. Karty rozłożą się na dłużej.</p>`)}
    <div class="wrap">
      <form id="pace-form" novalidate>
        ${STAGES.map((s, i) => `
          <div class="pace-row s${s.n}">
            <div><b>${esc(s.short)}</b><small>zwykle ${fmtLen(BASE_LENS[i])}</small></div>
            <div class="stepper">
              <button type="button" class="iconbtn" data-i="${i}" data-d="-1" aria-label="Krócej: ${esc(s.short)}">−</button>
              <output id="len-${i}" aria-live="polite">${fmtLen(L[i])}</output>
              <button type="button" class="iconbtn" data-i="${i}" data-d="1" aria-label="Dłużej: ${esc(s.short)}">+</button>
            </div>
          </div>`).join('')}
        <p id="pace-total" class="small muted"></p>
        <button class="btn block" type="submit">Zapisz</button>
        <button class="btn soft block" type="button" id="pace-reset" style="margin-top:10px">Wróć do 3-3-3</button>
      </form>
    </div>
  `, { tab: 'wiecej', title: 'Tempo psa' });

  const stepOf = i => (i === 0 ? 1 : 7);
  const render = () => {
    L.forEach((v, i) => { document.getElementById(`len-${i}`).textContent = fmtLen(v); });
    const total = L[0] + L[1] + L[2];
    document.getElementById('pace-total').textContent = `Razem ${pluralDni(total)}${total !== 90 ? ' (reguła: 90)' : ''}.`;
  };
  render();
  document.getElementById('pace-form').addEventListener('click', e => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const i = Number(b.dataset.i);
    const base = BASE_LENS[i];
    // Wyciszenie co 1 dzień, dalsze etapy co tydzień ponad bazę.
    let v = L[i] + Number(b.dataset.d) * stepOf(i);
    if (i > 0 && v > base && (v - base) % 7) v = base + Math.round((v - base) / 7) * 7;
    L[i] = Math.min(MAX_LENS[i], Math.max(base, v));
    render();
  });
  document.getElementById('pace-reset').addEventListener('click', () => {
    BASE_LENS.forEach((v, i) => { L[i] = v; });
    render();
  });
  document.getElementById('pace-form').addEventListener('submit', e => {
    e.preventDefault();
    setProfile({ ...getProfile(), stageLens: L.slice() });
    toast('Zapisane');
    location.hash = '#/dzis';
  });
}

async function viewTimeline() {
  const paws = await pawsPanel(getProfile());
  const p = getProfile();
  const today = dayNumber(p.adopted);
  const days = getDays();
  const moodAt = d => { const e = days[isoOfDay(p, d)]; return e ? e.mood : ''; };

  const pl = PL();
  const LAST_DAY = pl.last;
  const stageBlocks = stagesFor(pl).map(s => {
    const from = formatDate(dateOfDay(p.adopted, s.from));
    const to = formatDate(dateOfDay(p.adopted, s.to));
    let body;
    if (s.n < 3) {
      const steps = [];
      for (let d = s.from; d <= s.to; d++) {
        const cls = d === today ? 'now' : d < today ? 'past' : '';
        const mood = moodAt(d);
        const ml = mood ? `, ${moodOf(mood).label.toLowerCase()}` : '';
        steps.push(`<a class="step ${cls} ${mood ? 'm-' + mood : ''}" href="#/dzien/${d}" aria-label="Dzień ${d}${d === today ? ', dziś' : ''}${ml}" ${d === today ? 'aria-current="date"' : ''}>${icon('paw')}<b>${d}</b></a>`);
      }
      body = `<div class="trail">${steps.join('')}</div>`;
    } else {
      // Odcinki etapu 3 według kart (po wydłużeniu dłuższe niż tydzień).
      const spans = [];
      for (let d = s.from; d <= s.to; d = pl.span(d)[1] + 1) spans.push(pl.span(d));
      body = `<div class="weeks">${spans.map(([a, b]) => {
        const c = pl.card(a);
        const now = today >= a && today <= b;
        const cls = now ? 'now' : b < today ? 'past' : '';
        const dots = [];
        for (let d = a; d <= b; d++) {
          const mood = moodAt(d);
          dots.push(`<i class="${mood ? 'm-' + mood : d <= today ? 'gone' : ''}"></i>`);
        }
        return `<a class="week ${cls}" href="#/dzien/${a}" ${now ? 'aria-current="date"' : ''}>${icon('paw')}<span><b>${esc(pl.adjusted ? `Dni ${a}–${b}` : c.title)}</b>${now ? ' · teraz' : ''}<span class="wdots" aria-hidden="true">${dots.join('')}</span></span><small>${pl.adjusted ? esc(c.title) : `dni ${a}–${b}`}</small></a>`;
      }).join('')}</div>`;
    }
    return `
      <section class="stage s${s.n}">
        <div class="stage-head"><h2>${esc(s.name)}${pl.L[s.n - 1] !== BASE_LENS[s.n - 1] ? ' <small class="longer">dłużej</small>' : ''}</h2><span class="stage-dates">dni ${s.from}–${s.to}</span></div>
        <p class="small muted" style="margin:0">${esc(s.desc)} Od ${from} do ${to}.</p>
        ${body}
      </section>`;
  }).join('');

  const status = today < 1 ? `Przyjazd za ${pluralDni(1 - today)}` : today > LAST_DAY ? 'Cała droga przebyta' : `Dziś dzień ${today}`;

  setView(`
    ${band(`
      <div class="hero">
        ${avatar(p)}
        <div class="hero-text">
          <div class="hero-name">${esc(p.name)}${ageLabel(p) ? ` <span class="hero-age">${esc(ageLabel(p))}</span>` : ''}</div>
          <div class="hero-day">${esc(status)}</div>
          <div class="hero-sub">Każda łapka oznacza jeden dzień. Stuknij, żeby zobaczyć kartę.</div>
        </div>
      </div>
      ${meter(Math.max(0, today))}
      ${ruleChip()}
    `)}
    <div class="wrap">
      ${paws}
      ${moodSummary(p, today)}
      ${seenSummary(p)}
      ${stageBlocks}
    </div>
  `, { tab: 'os', title: 'Droga' });
}

function renderSnap(f, p, { withDelete }) {
  const day = dayNumber(p.adopted, f.date);
  const dayLabel = day >= 1 ? `dzień ${day}` : 'przed przyjazdem';
  return `
    <article class="snap ${f.photo ? '' : 'nopic'}">
      ${f.photo ? `<img src="${f.photo}" alt="">` : ''}
      <p class="text">${f.photo ? '' : icon('paw')}${esc(f.text)}</p>
      <div class="meta"><span>${esc(formatDate(parseISODate(f.date)))} · ${dayLabel}</span>
        ${withDelete ? `<button class="linkbtn no-print" data-del="${esc(f.id)}" aria-label="Usuń wpis: ${esc(f.text)}">Usuń</button>` : ''}</div>
    </article>`;
}

async function viewFirsts() {
  const p = getProfile();
  const firsts = await listFirsts();
  const today = todayISO();

  setView(`
    ${band(`
      <h1>Pierwsze razy</h1>
      <p class="lead" style="margin:8px 0 0">Zapisuj małe rzeczy. Po 90 dniach złożą się w pamiątkę.</p>
    `)}
    <div class="wrap">
      <form id="first-form" class="panel" novalidate>
        <label for="first-text" style="margin-top:0">Co się stało po raz pierwszy?</label>
        <textarea id="first-text" maxlength="200" placeholder="Na przykład: pierwszy raz zasnął przy mnie na kanapie"></textarea>
        <div class="chips" aria-label="Podpowiedzi">
          ${FIRST_IDEAS.map(i => `<button type="button" class="chip" data-idea="${esc(i)}">${esc(i)}</button>`).join('')}
        </div>
        <label for="first-date">Kiedy?</label>
        <input id="first-date" type="date" value="${today}" min="${p.adopted}">
        <label class="photo-pick">
          <span class="cam">${icon('camera', 'sm')}<span id="first-photo-label">Dodaj zdjęcie (nie musisz)</span></span>
          <input id="first-photo" type="file" accept="image/*">
        </label>
        <img id="first-preview" class="preview-img" alt="" hidden>
        <p id="first-error" class="err" role="alert"></p>
        <button class="btn block" type="submit">Zapisz</button>
      </form>
      ${firsts.length ? `<h2 style="margin-top:26px">${pluralFirsts(firsts.length)}</h2>
        <div id="first-list" class="snaps">${firsts.slice().reverse().map(f => renderSnap(f, p, { withDelete: true })).join('')}</div>`
        : `<div class="empty"><div style="width:120px;margin:0 auto">${DOG_SVG}</div><p>Album jest pusty. Pierwsze wyjście z kryjówki też się liczy.</p></div>`}
    </div>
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
      document.getElementById('first-photo-label').textContent = 'Zmień zdjęcie';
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
      toast('Zapisane. Łapka za pierwszy raz');
      viewFirsts();
    } catch {
      err.textContent = 'Nie udało się zapisać. Może brakuje miejsca na telefonie.';
    }
  });

  document.getElementById('first-list')?.addEventListener('click', async e => {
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
  const LAST_DAY = PL().last;
  const ready = today >= LAST_DAY;
  const end = dateOfDay(p.adopted, LAST_DAY);

  setView(`
    <div class="wrap" style="padding-top:calc(18px + env(safe-area-inset-top))">
      <div class="topline no-print">
        <a class="iconbtn" href="#/wiecej" aria-label="Wróć" style="background:var(--paper)">${icon('left')}</a>
        <span></span><span style="width:44px"></span>
      </div>
      ${ready ? '' : `<div class="no-print">${hint(`Pamiątka będzie gotowa w dniu ${LAST_DAY}, ${formatDate(end)}. Poniżej podgląd tego, co już się w niej znajdzie.`)}</div>`}
      <div class="cover">
        ${avatar(p)}
        <h1>${esc(p.name)}</h1>
        <p class="lead" style="margin:6px 0 0">Nasze pierwsze ${LAST_DAY} dni</p>
        <p class="muted">${formatDate(parseISODate(p.adopted))} – ${formatDate(end)}${firsts.length ? ' · ' + pluralFirsts(firsts.length) : ''}</p>
      </div>
      ${firsts.length ? `<div class="snaps">${firsts.map(f => renderSnap(f, p, { withDelete: false })).join('')}</div>`
        : `<p class="empty">Wasze pierwsze razy pojawią się na tej stronie.</p>`}
      <div class="row no-print" style="margin-top:22px">
        <button class="btn" id="print" ${firsts.length ? '' : 'disabled'}>${icon('printer', 'sm')}Drukuj albo zapisz jako PDF</button>
      </div>
      <p class="small muted no-print" style="margin-top:10px">W oknie drukowania wybierz „Zapisz jako PDF”, jeśli wolisz plik.</p>
    </div>
  `, { tab: 'wiecej', title: 'Pamiątka' });

  document.getElementById('print').addEventListener('click', () => window.print());
}

function viewMore() {
  const p = getProfile();
  const pl = PL();
  const LAST_DAY = pl.last;
  setView(`
    ${band(`<h1>Więcej</h1>`)}
    <div class="wrap">
      <section class="panel">
        <h2>${icon('pause')}Tempo psa</h2>
        <p>${pl.adjusted ? `Etapy są wydłużone. Kalendarz trwa ${pluralDni(LAST_DAY)}.` : `Jeśli ${esc(p.name)} potrzebuje więcej czasu, wydłuż wyciszenie albo kolejne etapy.`}</p>
        <a class="btn soft block" href="#/tempo">Zmień tempo</a>
      </section>

      <section class="panel">
        <h2>${icon('book')}Pamiątka po 90 dniach</h2>
        <p>Strona do wydruku z waszymi pierwszymi razami i zdjęciem psa.</p>
        <a class="btn soft block" href="#/pamiatka">Otwórz pamiątkę</a>
      </section>

      <section class="panel">
        <h2>${icon('bell')}Codzienne przypomnienie</h2>
        <p>Pobierz plik do kalendarza. Codziennie o wybranej godzinie, do dnia ${LAST_DAY}, przypomni ci o karcie dnia.</p>
        <label for="remind">Godzina</label>
        <input id="remind" type="time" value="${esc(p.remindAt || '09:00')}" style="max-width:180px">
        <div class="row"><button class="btn" id="ics">${icon('down', 'sm')}Pobierz przypomnienia</button></div>
        <p class="small muted" style="margin:10px 0 0">Na iPhonie otwórz plik i wybierz „Dodaj wszystko”. Na Androidzie otwórz go w aplikacji kalendarza.</p>
      </section>

      <section class="panel">
        <h2>${icon('paw')}Twoje dane</h2>
        <p>Wszystko jest tylko na tym telefonie. Zrób kopię, zanim zmienisz telefon albo wyczyścisz przeglądarkę.</p>
        <div class="row">
          <button class="btn soft" id="export">${icon('down', 'sm')}Zapisz kopię</button>
          <button class="btn soft" id="import-btn">${icon('up', 'sm')}Wczytaj kopię</button>
        </div>
        <input id="import" type="file" accept="application/json,.json" hidden>
        <div class="row">
          <a class="btn soft" href="#/zmien">${icon('edit', 'sm')}Zmień dane psa</a>
          <a class="btn soft" href="#/kontakty">${icon('phone', 'sm')}Kontakty i notatki</a>
        </div>
        <div class="row">
          <button class="btn danger" id="reset">Usuń wszystko</button>
        </div>
      </section>

      <section class="panel">
        <h2>${icon('info')}O regule 3-3-3</h2>
        <p>Jak działa reguła i skąd pochodzą karty.</p>
        <a class="btn soft block" href="#/regula">Przeczytaj</a>
      </section>
    </div>
  `, { tab: 'wiecej', title: 'Więcej' });

  const remind = document.getElementById('remind');
  remind.addEventListener('change', () => setProfile({ ...getProfile(), remindAt: remind.value || '09:00' }));

  document.getElementById('ics').addEventListener('click', () => {
    const prof = { ...getProfile(), remindAt: remind.value || '09:00' };
    setProfile(prof);
    if (dayNumber(prof.adopted) > LAST_DAY) { toast(`${LAST_DAY} dni już minęło. Nie ma czego przypominać.`); return; }
    download(`przypomnienia-${slug(prof.name)}.ics`, buildICS({ profile: prof, cards: CARDS, appUrl: appUrl(), plan: makePlan(prof, CARDS) }), 'text/calendar;charset=utf-8');
  });

  document.getElementById('export').addEventListener('click', async () => {
    const data = await exportData();
    download(`paw-by-paw-${slug(p.name)}-${todayISO()}.json`, JSON.stringify(data, null, 2), 'application/json');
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
      alert(e instanceof SyntaxError ? 'Nie udało się odczytać pliku z kopią.' : e.message);
    }
  });

  document.getElementById('reset').addEventListener('click', async () => {
    if (!confirm('Usunąć imię, datę, zdjęcie i wszystkie pierwsze razy z tego telefonu? Tego nie da się cofnąć. Jeśli chcesz je zachować, najpierw zapisz kopię.')) return;
    await clearFirsts();
    clearProfile();
    location.hash = '#/start';
    route();
  });
}

function viewRule() {
  setView(`
    ${band(`
      <h1>Reguła 3-3-3</h1>
      <p class="lead" style="margin:10px 0 0">Pierwsze 3 dni, 3 tygodnie i 3 miesiące w nowym domu.</p>`)}
    <div class="wrap">
      ${ruleExplainer()}
      <section class="panel" style="margin-top:20px">
        <h2>${icon('book')}Skąd są karty</h2>
        <p>Karty powstały na podstawie publicznych materiałów schronisk. Przy każdej karcie jest źródło. Źródła opisują etapy. Karty dzienne powstały z ich podziału, żeby co dzień przychodziła jedna krótka wiadomość.</p>
        <p>Wszystkie karty są w jednym pliku, który można dać do przeczytania osobie ze schroniska: <a href="karty.md" target="_blank" rel="noopener">karty.md</a>.</p>
        <p style="margin:0">Karty mówią, co jest normalne. W sprawach zachowania i zdrowia odsyłają do schroniska, behawiorysty albo weterynarza.</p>
      </section>
    </div>
  `, { tab: null, title: 'Reguła 3-3-3' });
}

function viewHelp() {
  const p = getProfile();
  const cs = cleanContacts(p.contacts);
  const always = ALWAYS ? `
    <section class="panel urgent">
      <h2>${icon('phone')}${esc(ALWAYS.title)}</h2>
      ${ALWAYS.lead.map(l => `<p>${rich(l)}</p>`).join('')}
      ${ALWAYS.sections.map(s => {
        const t = s.title.toLowerCase();
        const btn = t.includes('schronisk') ? callButton(cs.shelter, 'Zadzwoń do schroniska')
          : t.includes('weterynarz') ? callButton(cs.vet, 'Zadzwoń do weterynarza') || callButton(cs.emergency, 'Zadzwoń do lecznicy') : '';
        return `<h3>${esc(s.title)}</h3><ul>${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>${btn}`;
      }).join('')}
      ${renderSources(ALWAYS.sources)}
    </section>` : '';

  setView(`
    ${band(`
      <h1>Pomoc</h1>
      <p class="lead" style="margin:10px 0 0">Kontakty, notatki ze schroniska i sygnały, przy których warto zadzwonić.</p>
      ${ruleChip()}`)}
    <div class="wrap">
      <section class="panel">
        <h2>${icon('phone')}Kontakty</h2>
        <div class="contacts">${contactRows(p)}</div>
        <a class="btn soft block" href="#/kontakty" style="margin-top:12px">${icon('edit', 'sm')}Uzupełnij kontakty</a>
      </section>

      <section class="panel notes-panel">
        <h2>${icon('paw')}Ze schroniska: na co uważać</h2>
        ${notesList(p) || '<p class="muted">Zapisz, co powiedzieli w schronisku: czego pies się boi, co jadł, czego nie lubi.</p>'}
        <a class="btn soft block" href="#/kontakty" style="margin-top:8px">${icon('edit', 'sm')}${p.notes ? 'Zmień notatki' : 'Dodaj notatki'}</a>
      </section>

      ${always}

      ${HELP ? `
        <section class="panel">
          <h2>${icon('heart')}${esc(HELP.title)}</h2>
          ${HELP.lead.map(l => `<p>${rich(l)}</p>`).join('')}
          ${HELP.sections.map(s => `<ul class="plain">${s.items.map(i => `<li>${rich(i)}</li>`).join('')}</ul>`).join('')}
          ${callButton(cs.behaviorist, 'Zadzwoń do behawiorysty')}
          <p class="small muted" style="margin:10px 0 0">Konkretne osoby najlepiej poleci schronisko.</p>
          ${renderSources(HELP.sources)}
        </section>` : ''}
    </div>
  `, { tab: 'pomoc', title: 'Pomoc' });
}

function viewContacts() {
  const p = getProfile();
  setView(`
    ${band(`
      <h1>Kontakty i notatki</h1>
      <p class="lead" style="margin:10px 0 0">Zostają tylko na tym telefonie.</p>`)}
    <div class="wrap">
      <form id="contacts-form" novalidate>
        <label for="notes" style="margin-top:0">Ze schroniska: na co uważać</label>
        <textarea id="notes" maxlength="2000" rows="5" placeholder="${esc(NOTES_PLACEHOLDER)}">${esc(p.notes || '')}</textarea>
        <p class="small muted" style="margin:6px 0 0">Jedna rzecz w linii.</p>
        ${contactFields(CONTACTS.map(c => c.kind), p)}
        <button class="btn block" type="submit" style="margin-top:18px">Zapisz</button>
        <a class="btn soft block" href="#/pomoc" style="margin-top:10px">Anuluj</a>
      </form>
    </div>
  `, { tab: 'pomoc', title: 'Kontakty i notatki' });
  document.getElementById('contacts-form').addEventListener('submit', e => {
    e.preventDefault();
    const cur = getProfile();
    setProfile({ ...cur, contacts: readContactFields(cur), notes: document.getElementById('notes').value.trim() });
    toast('Zapisane');
    location.hash = '#/pomoc';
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
      if (Number.isFinite(n)) return viewDay(Math.max(1, Math.min(PL().last, n)));
      return viewDay(null);
    }
    case 'tempo': {
      return viewPace();
    }
    case 'os': return viewTimeline();
    case 'pierwsze': return viewFirsts();
    case 'pamiatka': return viewKeepsake();
    case 'wiecej': return viewMore();
    case 'zmien': return viewStart(true);
    case 'regula': return viewRule();
    case 'pomoc': return viewHelp();
    case 'kontakty': return viewContacts();
    default: return viewDay(null);
  }
}

// Ekran powitalny: zostaje, aż aplikacja się wczyta, ale co najmniej chwilę, żeby animacja zdążyła się pokazać.
function hideSplash() {
  const splash = document.getElementById('splash');
  if (!splash) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const min = reduce ? 400 : 1900;
  const go = () => {
    if (!splash.isConnected || splash.classList.contains('out')) return;
    splash.classList.add('out');
    setTimeout(() => splash.remove(), 400);
  };
  splash.addEventListener('click', go, { once: true });
  setTimeout(go, Math.max(0, min - performance.now()));
}

async function init() {
  try {
    ({ cards: CARDS, always: ALWAYS, help: HELP, previews: PREVIEWS } = await loadCards());
    if (!CARDS.length) throw new Error('Plik z kartami jest pusty.');
  } catch (e) {
    main.innerHTML = `<div class="wrap" style="padding-top:40px"><h1>Nie udało się wczytać kart</h1><p>${esc(e.message)}</p><p>Sprawdź połączenie i odśwież stronę.</p></div>`;
    hideSplash();
    return;
  }
  window.addEventListener('hashchange', route);
  await route();
  hideSplash();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
