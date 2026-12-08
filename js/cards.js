// Parser pliku karty.md. Format opisany na górze samego pliku.

export async function loadCards(url = 'karty.md') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Nie udało się wczytać kart (' + res.status + ')');
  return parseCards(await res.text());
}

export function parseCards(md) {
  const blocks = [];
  let cur = null;
  let sec = null;

  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trimEnd();

    if (line.startsWith('## ')) {
      cur = { title: line.slice(3).trim(), days: null, lead: [], sections: [], sources: [] };
      sec = null;
      blocks.push(cur);
      continue;
    }
    if (!cur) continue;

    const daysMatch = line.match(/^Dni:\s*(.+)$/);
    if (daysMatch) {
      const v = daysMatch[1].trim().toLowerCase();
      const m = v.match(/^(\d+)\s*(?:[-–]\s*(\d+))?$/);
      if (m) cur.days = [Number(m[1]), Number(m[2] || m[1])];
      else cur.days = v === 'zawsze' ? 'always' : v;
      continue;
    }

    const stageMatch = line.match(/^Etap:\s*([123])\s*$/);
    if (stageMatch) { cur.stage = Number(stageMatch[1]); continue; }

    const src = line.match(/^Źródło:\s*(.+)$/);
    if (src) { cur.sources.push(src[1].trim()); continue; }

    if (line.startsWith('### ')) {
      const title = line.slice(4).trim();
      sec = { title, kind: sectionKind(title), items: [], text: [] };
      cur.sections.push(sec);
      continue;
    }

    const item = line.match(/^\s*-\s+(.+)$/);
    if (item && sec) { sec.items.push(item[1].trim()); continue; }
    if (/^\s+\S/.test(line) && sec && sec.items.length) {
      // kontynuacja punktu w kolejnej linii
      sec.items[sec.items.length - 1] += ' ' + line.trim();
      continue;
    }

    if (line.trim() && line.trim() !== '---') {
      if (sec) sec.text.push(line.trim());
      else cur.lead.push(line.trim());
    }
  }

  const cards = blocks.filter(b => Array.isArray(b.days)).sort((a, b) => a.days[0] - b.days[0]);
  const always = blocks.find(b => b.days === 'always') || null;
  const help = blocks.find(b => b.days === 'pomoc') || null;
  const previews = {};
  for (const b of blocks) if (b.stage) previews[b.stage] = b;
  return { cards, always, help, previews };
}

function sectionKind(title) {
  const t = title.toLowerCase();
  if (t.includes('nie wymagać')) return 'dont';
  if (t.includes('normalne')) return 'normal';
  if (t.includes('zadzwoni') || t.includes('dzwoni')) return 'call';
  return 'other';
}

export function cardForDay(cards, day) {
  if (day < 1) return cards[0];
  const hit = cards.find(c => day >= c.days[0] && day <= c.days[1]);
  return hit || cards[cards.length - 1];
}
