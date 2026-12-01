// Layout for the rights-valuation report: the buyer-facing PDF a production
// house hands to an OTT or satellite platform. Drawn with jsPDF (vector, A4,
// millimetres) from the backend's RightsValuationReportResponse, so every
// movie gets the same template:
//
//   hero (poster, title, chips) -> "the case" headline -> KPI strip ->
//   "Why this film" ranked bars -> Film at a glance -> "Where it stands"
//   heatmap -> one page per peer cohort (outcome tiles + hit donut, metric
//   dot tracks, closest comparable films as budget/gross bars) -> live social
//   reach -> methodology.
//
// Type is Inter (body) and Poppins (headings), loaded from /fonts on first
// use. If they can't be loaded the report falls back to Helvetica, which has
// no rupee sign, so text then goes through safe().

import { safe } from './pdfKit';

const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;
const CW = PAGE_W - 2 * M;
const TOP = 16;
const BOTTOM = PAGE_H - 14;

const C = {
  navy: [13, 21, 42],
  ink: [17, 24, 39],
  body: [55, 65, 81],
  muted: [107, 114, 128],
  faint: [156, 163, 175],
  rule: [229, 231, 235],
  tile: [243, 245, 250],
  track: [229, 233, 240],
  blue: [37, 99, 235],
  cyan: [34, 211, 238],
  heroText: [203, 213, 233],
  heroLabel: [165, 180, 210],
  gold: [234, 179, 8],
  amber: [234, 160, 20],
  amberSoft: [254, 240, 210],
  green: [22, 163, 74],
  red: [220, 38, 38],
  white: [255, 255, 255],
  thisRow: [224, 236, 254],
};

const VERDICT_COLORS = {
  this: { strong: C.blue, light: [147, 197, 253] },
  hit: { strong: C.green, light: [167, 224, 190] },
  flop: { strong: C.red, light: [248, 190, 190] },
  avg: { strong: C.amber, light: [252, 222, 160] },
  none: { strong: [148, 163, 184], light: [214, 220, 228] },
};
const VERDICT_PILL = {
  hit: { label: 'Hit', bg: [220, 252, 231], fg: [21, 128, 61] },
  flop: { label: 'Flop', bg: [254, 226, 226], fg: C.red },
  avg: { label: 'Avg', bg: [254, 243, 199], fg: [161, 98, 7] },
};
const PLATFORM = {
  X: { label: 'X', color: [15, 23, 42] },
  TWITTER: { label: 'X', color: [15, 23, 42] },
  YOUTUBE: { label: 'YouTube', color: [220, 38, 38] },
  INSTAGRAM: { label: 'Instagram', color: [219, 39, 119] },
  FACEBOOK: { label: 'Facebook', color: C.blue },
  REDDIT: { label: 'Reddit', color: [249, 115, 22] },
  THREADS: { label: 'Threads', color: [71, 85, 105] },
};

// ---- fonts -----------------------------------------------------------------

const FONT_FILES = {
  Inter400: 'Inter-400.ttf',
  Inter500: 'Inter-500.ttf',
  Inter600: 'Inter-600.ttf',
  Inter700: 'Inter-700.ttf',
  Poppins500: 'Poppins-500.ttf',
  Poppins600: 'Poppins-600.ttf',
  Poppins700: 'Poppins-700.ttf',
};
const HELVETICA = {
  Inter400: 'normal', Inter500: 'normal', Inter600: 'bold', Inter700: 'bold',
  Poppins500: 'bold', Poppins600: 'bold', Poppins700: 'bold',
};

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

let fontData;
function loadFontData() {
  fontData ??= (async () => {
    const base = `${import.meta.env?.BASE_URL ?? '/'}fonts/`;
    const entries = await Promise.all(Object.entries(FONT_FILES).map(async ([family, file]) => {
      const res = await fetch(base + file);
      if (!res.ok) throw new Error(`Font ${file}: ${res.status}`);
      return [family, file, toBase64(await res.arrayBuffer())];
    }));
    return entries;
  })().catch((error) => {
    fontData = undefined;
    throw error;
  });
  return fontData;
}

async function registerFonts(doc) {
  try {
    const entries = await loadFontData();
    for (const [family, file, b64] of entries) {
      doc.addFileToVFS(file, b64);
      doc.addFont(file, family, 'normal');
    }
    return true;
  } catch {
    return false;
  }
}

// ---- formatting ------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const TALENT_KINDS = ['SAME_LEAD_ACTOR', 'SAME_DIRECTOR', 'SAME_MUSIC_DIRECTOR'];

export function compact(v) {
  if (!isNum(v)) return 'n/a';
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export function money(v, currency, { short = false } = {}) {
  if (!isNum(v)) return 'n/a';
  if (currency === 'USD') {
    return Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(short ? 1 : 2)}M` : `$${Math.round(v / 1e3)}K`;
  }
  if (Math.abs(v) >= 1e7) {
    const cr = v / 1e7;
    return `₹${short ? cr.toFixed(cr >= 100 ? 0 : 1) : cr.toFixed(2)} Cr`;
  }
  return `₹${(v / 1e5).toFixed(short ? 1 : 2)} L`;
}

export function formatValue(v, unit, currency) {
  if (!isNum(v)) return 'n/a';
  switch (unit) {
    case 'MONEY': return money(v, currency);
    case 'RATIO': return `${v.toFixed(2)}x`;
    case 'RATING': return `${v.toFixed(1)}/10`;
    case 'PERCENT': return `${v.toFixed(1)}%`;
    default: return compact(v);
  }
}

function day(iso) {
  if (!iso) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function stamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const date = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return `${date}, ${time} UTC`;
}

const titleCase = (s) => String(s ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// ---- what the report says ----------------------------------------------------

// How a group of peers reads in running text: "similar-budget Tamil films",
// "Suriya's previous films", "tracked Tamil movies".
function cohortNoun(cohort) {
  return TALENT_KINDS.includes(cohort.kind) ? cohort.label : lowerFirst(cohort.label);
}

// Every ranking in the report (cohort metrics and social comparisons), each
// with the group it was ranked against.
export function allComparisons(data) {
  const language = data.movie?.language ? `${data.movie.language} ` : '';
  const out = [];
  for (const cohort of data.peerCohorts ?? []) {
    for (const m of cohort.metrics ?? []) out.push({ ...m, noun: cohortNoun(cohort), cohort });
  }
  for (const m of data.socialReach?.peerComparison ?? []) {
    out.push({ ...m, noun: `tracked ${language}movies`, social: true });
  }
  return out;
}

// "Why this film": the movie's strongest rankings, one per metric (its best
// group), strongest first.
export function strongestRankings(data, { min = 60, limit = 8 } = {}) {
  const best = new Map();
  for (const c of allComparisons(data)) {
    if (c.percentile == null || c.percentile < min || c.rank == null) continue;
    const prev = best.get(c.metric);
    if (!prev || c.percentile > prev.percentile || (c.percentile === prev.percentile && c.rank < prev.rank)) {
      best.set(c.metric, c);
    }
  }
  return [...best.values()]
    .sort((a, b) => b.percentile - a.percentile || a.rank - b.rank || b.peersWithData - a.peersWithData)
    .slice(0, limit);
}

const LEADS = {
  returnOnBudget: (v) => `Returned ${v} its budget`,
  worldwideGross: (v) => `Grossed ${v} worldwide`,
  audienceRating: (v) => `Rated ${v} by audiences`,
  totalVideoViews: (v) => `Drew ${v} trailer, teaser and song views`,
  trailerViews: (v) => `Drew ${v} trailer views`,
  trailerComments: (v) => `Drew ${v} trailer comments`,
  posts: (v) => `Drew ${v} social posts`,
  views: (v) => `Drew ${v} social views`,
  engagement: (v) => `Drew ${v} social engagements`,
};
const LEAD_PRIORITY = ['returnOnBudget', 'worldwideGross', 'audienceRating'];

function contextPhrase(c) {
  const total = c.peersWithData + 1;
  let noun = c.noun;
  if (c.cohort && TALENT_KINDS.includes(c.cohort.kind)) {
    const who = c.cohort.label.replace(/ previous films$/, '');
    noun = `${who} last ${NUMBER_WORDS[total] ?? total} films`;
  } else if (!c.social) {
    noun = noun.replace(/ films$/, ' releases');
  } else {
    noun = `${total} ${noun}`;
  }
  if (c.rank === 1) return c.social ? `#1 of ${noun}` : `the best result of ${noun}`;
  if (c.percentile >= 75) return `top-quartile for ${noun}`;
  return `ahead of ${c.percentile}% of ${noun}`;
}

// One-line headline: the movie's single strongest fact and where it stands.
export function theCase(data) {
  const comparisons = allComparisons(data).filter((c) => c.percentile != null && c.rank != null);
  // Box-office facts lead over social ones, return on budget first.
  const priority = (c) => (LEAD_PRIORITY.includes(c.metric) ? 3 - LEAD_PRIORITY.indexOf(c.metric) : 0);
  const score = (c) => c.percentile + (c.rank === 1 ? 5 : 0) + priority(c);
  const best = comparisons.reduce((a, c) => (!a || score(c) > score(a) ? c : a), null);
  if (best && best.percentile >= 60) {
    const sameMetric = comparisons
      .filter((c) => c.metric === best.metric && c.percentile >= 75)
      .sort((a, b) => score(b) - score(a));
    const contexts = [best, ...sameMetric.filter((c) => c !== best)].slice(0, 2).map(contextPhrase);
    const value = formatValue(best.value, best.unit, data.currency);
    const lead = LEADS[best.metric]?.(value) ?? `${best.label.replace(/\s*\(.*\)$/, '')} of ${value}`;
    return `${lead}: ${contexts.join(', and ')}.`;
  }
  if (data.sellingPoints?.length) return data.sellingPoints[0];
  const groups = (data.peerCohorts ?? []).length;
  return groups
    ? `Benchmarked against ${groups} group${groups === 1 ? '' : 's'} of comparable films and tracked social reach.`
    : 'Benchmarked against tracked movies in the same language.';
}

// Five headline numbers, the first five the report has.
export function kpis(data) {
  const m = data.movie ?? {};
  const s = data.socialReach ?? {};
  const cur = data.currency;
  const candidates = [
    ['Budget', m.budget, (v) => money(v, cur)],
    ['Worldwide gross', m.worldwideGross, (v) => money(v, cur)],
    ['Return on budget', m.returnOnBudget, (v) => `${v.toFixed(2)}x`, m.returnOnBudget >= 1 ? C.green : C.red],
    ['Audience rating', m.audienceRating, (v) => `${v.toFixed(1)}/10`],
    ['Trailer views', m.trailerViews, compact],
    ['Video views', m.trailerViews == null ? m.totalVideoViews : null, compact],
    ['Social views', s.views || null, compact],
    ['Social engagement', s.engagement || null, compact],
    ['Social posts', s.posts || null, compact],
    ['Runtime', m.runtimeMinutes, (v) => `${v} min`],
  ];
  return candidates
    .filter(([, v]) => isNum(v))
    .slice(0, 5)
    .map(([label, v, fmt, color]) => ({ label, value: fmt(v), color }));
}

function facts(data) {
  const m = data.movie ?? {};
  const cur = data.currency;
  return [
    ['Budget', isNum(m.budget) && money(m.budget, cur)],
    ['Worldwide gross', isNum(m.worldwideGross) && money(m.worldwideGross, cur)],
    ['Return on budget', isNum(m.returnOnBudget) && `${m.returnOnBudget.toFixed(2)}x`],
    ['Audience rating', isNum(m.audienceRating) && `${m.audienceRating.toFixed(1)}/10`],
    ['Trailer views', isNum(m.trailerViews) && compact(m.trailerViews)],
    ['Trailer comments', isNum(m.trailerComments) && compact(m.trailerComments)],
    ['Teaser views', isNum(m.teaserViews) && compact(m.teaserViews)],
    ['Song views', isNum(m.songViews) && compact(m.songViews)],
    ['Release screens', isNum(m.screens) && String(m.screens)],
    ['Runtime', isNum(m.runtimeMinutes) && `${m.runtimeMinutes} min`],
    ['Certification', m.cbfcRating],
    ['Released in', m.releaseLanguages?.length ? m.releaseLanguages.join(', ') : null],
    ['Lead actor', m.leadActor],
    ['Director', m.director],
    ['Music director', m.musicDirector],
    ['Production', m.productionCompanies],
  ].filter(([, v]) => v);
}

const HEATMAP_METRICS = ['worldwideGross', 'returnOnBudget', 'audienceRating', 'trailerViews', 'trailerComments',
  'totalVideoViews', 'songViews', 'teaserViews', 'screens'];

// "Where it stands": cohorts x the metrics the movie has a value for.
export function heatmap(data) {
  const cohorts = (data.peerCohorts ?? []).filter((c) => c.metrics?.length);
  const labels = new Map();
  for (const c of cohorts) for (const m of c.metrics) if (isNum(m.value)) labels.set(m.metric, m.label);
  const columns = HEATMAP_METRICS.filter((k) => labels.has(k)).slice(0, 5).map((k) => ({ metric: k, label: labels.get(k) }));
  if (!columns.length) return null;
  return {
    columns,
    rows: cohorts.map((c) => ({
      label: c.label,
      count: c.peerCount,
      cells: columns.map((col) => c.metrics.find((m) => m.metric === col.metric)?.percentile ?? null),
    })),
  };
}

function heatColor(p) {
  if (p == null) return { bg: [243, 244, 246], fg: C.faint };
  if (p >= 90) return { bg: [21, 128, 61], fg: C.white };
  if (p >= 75) return { bg: [74, 179, 120], fg: C.white };
  if (p >= 60) return { bg: [196, 234, 211], fg: [21, 101, 52] };
  if (p >= 40) return { bg: [239, 241, 245], fg: C.body };
  return { bg: [253, 220, 220], fg: [185, 28, 28] };
}

// ---- drawing primitives ------------------------------------------------------

function createPainter(doc, fontsOk) {
  let y = TOP;
  const p = {
    get y() { return y; },
    set y(v) { y = v; },
    str: (s) => (fontsOk ? String(s ?? '') : safe(s)),
    font(family, size, color = C.ink) {
      if (fontsOk) doc.setFont(family, 'normal');
      else doc.setFont('helvetica', HELVETICA[family] ?? 'normal');
      doc.setFontSize(size);
      doc.setTextColor(...color);
    },
    width(s, charSpace = 0) {
      const t = p.str(s);
      return doc.getTextWidth(t) + charSpace * Math.max(0, t.length - 1);
    },
    text(s, x, yy, { align = 'left', charSpace = 0 } = {}) {
      const t = p.str(s);
      if (!t) return;
      let xx = x;
      if (align !== 'left') {
        const w = p.width(t, charSpace);
        xx = align === 'right' ? x - w : x - w / 2;
      }
      doc.text(t, xx, yy, charSpace ? { charSpace } : undefined);
    },
    lines(s, maxWidth) {
      return doc.splitTextToSize(p.str(s), maxWidth);
    },
    fill(rgb) { doc.setFillColor(...rgb); },
    stroke(rgb, w = 0.25) { doc.setDrawColor(...rgb); doc.setLineWidth(w); },
    rect(x, yy, w, h, rgb) { p.fill(rgb); doc.rect(x, yy, w, h, 'F'); },
    round(x, yy, w, h, r, rgb) { p.fill(rgb); doc.roundedRect(x, yy, w, h, r, r, 'F'); },
    line(x1, y1, x2, y2, rgb, w = 0.25) { p.stroke(rgb, w); doc.line(x1, y1, x2, y2); },
    dot(x, yy, r, rgb) { p.fill(rgb); doc.circle(x, yy, r, 'F'); },
    newPage() { doc.addPage(); y = TOP; },
    ensure(h) { if (y + h > BOTTOM) p.newPage(); },
    // Horizontal gradient bar with rounded ends.
    gradient(x, yy, w, h, from, to) {
      if (w <= 0) return;
      const steps = Math.max(2, Math.ceil(w / 1.5));
      const mix = (t) => from.map((c, i) => Math.round(c + (to[i] - c) * t));
      for (let i = 0; i < steps; i += 1) {
        p.rect(x + (w * i) / steps, yy, w / steps + 0.05, h, mix(i / (steps - 1)));
      }
      p.dot(x, yy + h / 2, h / 2, from);
      p.dot(x + w, yy + h / 2, h / 2, mix(1));
    },
    track(x, yy, w, h, rgb) {
      p.round(x - h / 2, yy, w + h, h, h / 2, rgb);
    },
    pill(label, xRight, yy, { bg, fg, h = 3.6, size = 5.8, family = 'Inter600' }) {
      p.font(family, size, fg);
      const w = p.width(label) + 3.6;
      p.round(xRight - w, yy, w, h, h / 2, bg);
      p.text(label, xRight - w / 2, yy + h / 2 + size * 0.13, { align: 'center' });
      return w;
    },
    donut(cx, cy, r, fraction, w = 1.3) {
      p.stroke(C.track, w);
      doc.circle(cx, cy, r, 'S');
      if (fraction > 0) {
        doc.setLineCap('round');
        p.stroke(C.green, w);
        const steps = Math.max(2, Math.ceil(64 * fraction));
        let px = cx;
        let py = cy - r;
        for (let i = 1; i <= steps; i += 1) {
          const a = -Math.PI / 2 + 2 * Math.PI * fraction * (i / steps);
          const nx = cx + r * Math.cos(a);
          const ny = cy + r * Math.sin(a);
          doc.line(px, py, nx, ny);
          px = nx;
          py = ny;
        }
        doc.setLineCap('butt');
      }
    },
    withClip(buildPath, draw) {
      doc.saveGraphicsState();
      buildPath();
      doc.clip();
      doc.discardPath();
      draw();
      doc.restoreGraphicsState();
    },
    opacity(alpha, draw) {
      if (typeof doc.GState !== 'function') return;
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: alpha }));
      draw();
      doc.restoreGraphicsState();
    },
  };
  return p;
}

// Section title with an optional small blue tag on the right.
function sectionTitle(p, title, tag, { size = 13, gap = 8 } = {}) {
  p.ensure(30);
  p.font('Poppins600', size, C.ink);
  p.text(title, M, p.y + 5);
  if (tag) {
    p.font('Inter600', 6.3, C.blue);
    p.text(tag.toUpperCase(), M + CW, p.y + 4.6, { align: 'right', charSpace: 0.35 });
  }
  p.y += gap + 2;
}

function subTitle(p, title) {
  p.ensure(24);
  p.font('Poppins600', 9.5, C.ink);
  p.text(title, M, p.y + 4);
  p.y += 7.5;
}

// ---- sections ------------------------------------------------------------------

function drawHero(doc, p, data, poster, upcoming) {
  const m = data.movie ?? {};
  const h = 74;
  p.rect(0, 0, PAGE_W, h, C.navy);
  if (poster) {
    // The poster, cropped to cover the band and faded into the navy.
    p.withClip(() => doc.rect(0, 0, PAGE_W, h, null), () => {
      const { width, height } = poster;
      const scale = Math.max(PAGE_W / width, h / height);
      const w = width * scale;
      const hh = height * scale;
      p.opacity(0.16, () => doc.addImage(poster.dataUrl, 'JPEG', (PAGE_W - w) / 2, (h - hh) / 2, w, hh));
    });
  }

  const textW = poster ? 128 : CW;
  p.dot(M + 1, 29.2, 0.9, C.cyan);
  p.font('Inter600', 6.5, C.heroLabel);
  p.text('FRAMEHOUSE · RIGHTS VALUATION REPORT', M + 3.4, 30, { charSpace: 0.4 });

  let size = 30;
  p.font('Poppins700', size, C.white);
  while (size > 18 && p.width(m.name) > textW) {
    size -= 1;
    p.font('Poppins700', size, C.white);
  }
  const titleLines = p.lines(m.name ?? 'Movie', textW).slice(0, 2);
  const lineH = size * 0.42;
  let ty = 40 + size * 0.2;
  for (const line of titleLines) {
    p.text(line, M, ty);
    ty += lineH;
  }
  ty -= lineH;

  p.font('Inter400', 9.5, C.heroText);
  p.text(upcoming ? 'Pre-release: buzz, talent track record and comparable films' : 'Performance against comparable films', M, ty + 7);

  const chips = [
    m.language,
    m.genre,
    m.releaseDate
      ? upcoming
        ? `Releases ${day(m.releaseDate)}${m.daysToRelease != null ? ` (${m.daysToRelease} days away)` : ''}`
        : `Released ${day(m.releaseDate)}`
      : upcoming ? 'Release date to be announced' : null,
    data.generatedAt && `Generated ${stamp(data.generatedAt)}`,
  ].filter(Boolean);
  let cx = M;
  const cy = ty + 11;
  p.font('Inter500', 6.6, C.white);
  for (const chip of chips) {
    const w = p.width(chip) + 5;
    if (cx + w > M + textW + 4) break;
    p.stroke([125, 140, 175], 0.25);
    doc.roundedRect(cx, cy, w, 5.4, 2.7, 2.7, 'S');
    p.text(chip, cx + 2.5, cy + 3.65);
    cx += w + 1.8;
  }

  if (poster) {
    const pw = 33;
    const ph = Math.min(52, (pw * poster.height) / poster.width);
    const px = M + CW - pw;
    const py = (h - ph) / 2 + 1;
    p.withClip(() => doc.roundedRect(px, py, pw, ph, 1.8, 1.8, null), () => {
      doc.addImage(poster.dataUrl, 'JPEG', px, py, pw, ph);
    });
    p.stroke([90, 105, 140], 0.35);
    doc.roundedRect(px, py, pw, ph, 1.8, 1.8, 'S');
  }
  p.y = h;
}

function drawCase(p, data) {
  const lines = (() => {
    p.font('Poppins600', 10.2, C.ink);
    return p.lines(theCase(data), CW - 19);
  })();
  const h = Math.max(21, lines.length * 4.8 + 11);
  p.rect(0, p.y, PAGE_W, h, C.tile);
  const top = p.y + (h - lines.length * 4.8) / 2 + 3.4;
  p.font('Inter700', 6.2, C.blue);
  p.text('THE CASE', M, top - 0.2, { charSpace: 0.35 });
  p.font('Poppins600', 10.2, C.ink);
  lines.forEach((line, i) => p.text(line, M + 19, top + i * 4.8));
  p.y += h;
}

function drawKpis(p, data) {
  const tiles = kpis(data);
  if (!tiles.length) return;
  const h = 22;
  const w = PAGE_W / tiles.length;
  tiles.forEach((t, i) => {
    const x = i * w;
    if (i) p.line(x, p.y, x, p.y + h, C.rule);
    p.font('Inter500', 6, C.muted);
    p.text(t.label.toUpperCase(), x + 5, p.y + 8, { charSpace: 0.25 });
    p.font('Poppins600', 13, t.color ?? C.ink);
    p.text(t.value, x + 5, p.y + 15.5);
  });
  p.line(0, p.y + h, PAGE_W, p.y + h, C.rule);
  p.y += h + 12;
}

function drawWhy(p, data) {
  const rows = strongestRankings(data);
  if (!rows.length) return;
  sectionTitle(p, 'Why this film', 'Strongest rankings');
  const barX = M + 26;
  const barW = 118;
  const rowH = 15.4;
  for (const r of rows) {
    p.ensure(rowH);
    const y = p.y;
    p.font('Poppins700', 12, r.rank === 1 ? C.gold : C.ink);
    p.text(`#${r.rank}`, M, y + 5.6);
    p.font('Inter400', 6.3, C.muted);
    p.text(`of ${r.peersWithData + 1}`, M, y + 9.4);

    const label = r.label.replace(/\s*\(.*\)$/, '');
    p.font('Inter600', 7.8, C.ink);
    p.text(label, barX, y + 5);
    const lw = p.width(label);
    p.font('Inter400', 6.5, C.muted);
    p.text(` vs ${r.peersWithData} ${r.noun} · ahead of ${r.percentile}%`, barX + lw, y + 5);

    p.track(barX, y + 7.4, barW, 1.6, C.track);
    p.gradient(barX, y + 7.4, (barW * r.percentile) / 100, 1.6, C.blue, C.cyan);

    p.font('Poppins600', 9.5, C.ink);
    p.text(formatValue(r.value, r.unit, data.currency), M + CW, y + 5.4, { align: 'right' });
    p.font('Inter400', 6.3, C.muted);
    p.text(`peer median ${formatValue(r.peerMedian, r.unit, data.currency)}`, M + CW, y + 9.3, { align: 'right' });
    p.line(M, y + rowH - 2.2, M + CW, y + rowH - 2.2, C.rule, 0.2);
    p.y += rowH;
  }
}

function drawGlance(doc, p, data) {
  const rows = facts(data);
  if (!rows.length) return;
  sectionTitle(p, 'Film at a glance');
  const rowH = 9.7;
  const half = CW / 2;
  const nRows = Math.ceil(rows.length / 2);
  p.ensure(nRows * rowH + 4);
  const top = p.y;
  for (let i = 0; i < nRows; i += 1) {
    const y = top + i * rowH;
    if (i) p.line(M, y, M + CW, y, C.rule, 0.2);
    [rows[i * 2], rows[i * 2 + 1]].forEach((row, col) => {
      if (!row) return;
      const x = M + col * half;
      p.font('Inter400', 7.3, C.muted);
      p.text(row[0], x + 4, y + 6.1);
      p.font('Inter600', 7.3, C.ink);
      const maxW = half - 34;
      let value = row[1];
      while (p.width(value) > maxW && value.length > 4) value = `${value.slice(0, -2)}…`;
      p.text(value, x + half - 4, y + 6.1, { align: 'right' });
    });
  }
  p.line(M + half, top, M + half, top + nRows * rowH, C.rule, 0.2);
  p.stroke([226, 232, 240], 0.3);
  doc.roundedRect(M, top, CW, nRows * rowH, 1.6, 1.6, 'S');
  p.y = top + nRows * rowH + 12;
}

function drawWhereItStands(p, data) {
  const map = heatmap(data);
  if (!map) return;
  sectionTitle(p, 'Where it stands', 'Share of peers beaten');
  const labelW = 57;
  const gap = 1.2;
  const cellW = (CW - labelW - gap * (map.columns.length - 1)) / map.columns.length;
  p.ensure(10 + map.rows.length * 10 + 10);
  p.font('Inter600', 6.3, C.muted);
  p.text('Compared with', M + 1, p.y + 3);
  p.font('Inter600', 6.3, C.body);
  map.columns.forEach((c, i) => {
    const x = M + labelW + i * (cellW + gap) + cellW / 2;
    const lines = p.lines(c.label, cellW - 1).slice(0, 2);
    lines.forEach((line, j) => p.text(line, x, p.y + 3 - (lines.length - 1 - j) * 2.8, { align: 'center' }));
  });
  p.y += 6;
  for (const row of map.rows) {
    p.font('Inter500', 7.3, C.ink);
    let label = row.label;
    while (p.width(`${label} (${row.count})`) > labelW - 3 && label.length > 6) label = `${label.slice(0, -2)}…`;
    p.text(label, M + 1, p.y + 5.5);
    const lw = p.width(label);
    p.font('Inter400', 7.3, C.muted);
    p.text(` (${row.count})`, M + 1 + lw, p.y + 5.5);
    row.cells.forEach((pct, i) => {
      const x = M + labelW + i * (cellW + gap);
      const { bg, fg } = heatColor(pct);
      p.round(x, p.y + 0.8, cellW, 8.4, 1.2, bg);
      p.font(pct == null ? 'Inter400' : 'Inter600', 7.3, fg);
      p.text(pct == null ? 'n/a' : `${pct}%`, x + cellW / 2, p.y + 6, { align: 'center' });
    });
    p.y += 10;
  }
  p.y += 2;
  p.font('Inter400', 6.3, C.muted);
  p.text('Behind most peers', M, p.y + 3);
  const gx = M + p.width('Behind most peers') + 3;
  p.gradient(gx, p.y + 1.6, 18, 1.8, [253, 205, 205], C.green);
  p.font('Inter400', 6.3, C.muted);
  p.text('Ahead of most peers · n/a = not enough peers with data', gx + 21, p.y + 3);
  p.y += 12;
}

// One metric row: the movie's value as a dot on a track against the peers'
// median and top-quartile marks.
function drawMetricRow(p, c, currency) {
  const subLabel = `median ${formatValue(c.peerMedian, c.unit, currency)} · top 25% ${formatValue(c.peerTopQuartile, c.unit, currency)}`;
  p.font('Inter400', 6.2, C.muted);
  const subLines = p.lines(subLabel, 46);
  p.font('Inter500', 7.6, C.ink);
  const labelLines = p.lines(c.label, 46);
  const h = Math.max(11.5, 4 + labelLines.length * 3.4 + subLines.length * 2.9 + 2.5);
  p.ensure(h);
  const y = p.y;
  const has = isNum(c.value);

  p.font('Inter500', 7.6, has ? C.ink : C.faint);
  labelLines.forEach((line, i) => p.text(line, M, y + 4.4 + i * 3.4));
  p.font('Inter400', 6.2, has ? C.muted : C.faint);
  subLines.forEach((line, i) => p.text(line, M, y + 4.4 + labelLines.length * 3.4 + i * 2.9 - 0.4));

  const tx = M + 54;
  const tw = 75;
  const ty = y + h / 2 - 1.6;
  const vals = [c.value, c.peerMedian, c.peerTopQuartile].filter(isNum);
  const max = Math.max(...vals, 0) * 1.075 || 1;
  const at = (v) => tx + Math.min(1, Math.max(0, v / max)) * tw;
  p.track(tx, ty, tw, 1.3, [236, 239, 244]);
  if (isNum(c.peerMedian)) p.rect(at(c.peerMedian), ty, tx + tw - at(c.peerMedian), 1.3, C.amberSoft);
  if (isNum(c.peerMedian)) p.rect(at(c.peerMedian) - 0.25, ty - 1.2, 0.5, 3.7, [30, 41, 59]);
  if (isNum(c.peerTopQuartile)) p.rect(at(c.peerTopQuartile) - 0.25, ty - 1.2, 0.5, 3.7, C.gold);
  if (has) {
    const good = !isNum(c.peerMedian) || c.value >= c.peerMedian;
    const color = good ? C.green : C.red;
    const x = at(c.value);
    p.dot(x, ty + 0.65, 1.55, C.white);
    p.dot(x, ty + 0.65, 1.25, color);
    p.font('Inter600', 6.2, color);
    const label = formatValue(c.value, c.unit, currency);
    const lw = p.width(label);
    p.text(label, Math.min(Math.max(x, tx + lw / 2), tx + tw - lw / 2), ty + 4.6, { align: 'center' });
  } else {
    p.font('Inter400', 5.8, C.muted);
    p.text('no data for this film', tx - 0.6, ty + 4.6);
  }

  if (c.percentile != null) {
    p.font('Poppins600', 8.3, C.ink);
    p.text(`${c.percentile}%`, M + 162, y + h / 2 + 0.8, { align: 'right' });
  } else {
    p.font('Inter400', 7.2, C.muted);
    p.text('n/a', M + 162, y + h / 2 + 0.8, { align: 'right' });
  }
  p.font('Inter600', 7.2, C.ink);
  p.text(c.rank != null ? `#${c.rank} / ${c.peersWithData + 1}` : 'n/a', M + CW, y + h / 2 + 0.8, { align: 'right' });
  p.line(M, y + h, M + CW, y + h, C.rule, 0.2);
  p.y += h;
}

function drawMetricTable(p, metrics, currency, header) {
  if (!metrics?.length) return;
  p.ensure(20);
  p.font('Inter600', 5.8, C.muted);
  p.text('METRIC', M, p.y + 3, { charSpace: 0.3 });
  p.text(header, M + 49, p.y + 3, { charSpace: 0.3 });
  p.text('AHEAD OF', M + 162, p.y + 3, { align: 'right', charSpace: 0.3 });
  p.text('RANK', M + CW, p.y + 3, { align: 'right', charSpace: 0.3 });
  p.line(M, p.y + 5, M + CW, p.y + 5, C.rule, 0.2);
  p.y += 5;
  for (const c of metrics) drawMetricRow(p, c, currency);
  p.ensure(8);
  const y = p.y + 4.6;
  let x = M;
  const item = (draw, label) => {
    draw(x, y - 1.1);
    p.font('Inter400', 6.2, C.body);
    p.text(label, x + 2.6, y);
    x += 2.6 + p.width(label) + 4;
  };
  item((xx, yy) => p.dot(xx + 1, yy, 1, C.green), 'This film, at or above median');
  item((xx, yy) => p.dot(xx + 1, yy, 1, C.red), 'Below median');
  item((xx, yy) => p.rect(xx + 0.8, yy - 1.5, 0.45, 3, [30, 41, 59]), 'Peer median');
  item((xx, yy) => p.rect(xx + 0.8, yy - 1.5, 0.45, 3, C.gold), 'Top 25%');
  p.y += 10;
}

function drawOutcomeTiles(p, o, currency) {
  if (!o || (!o.filmsWithGross && !o.classified)) return;
  const gap = 3;
  const w = (CW - 3 * gap) / 4;
  const h = 19;
  p.ensure(h + 6);
  const tiles = [
    ['Median gross', money(o.medianGross, currency)],
    ['Top 25% gross', money(o.topQuartileGross, currency)],
    ['Median return', isNum(o.medianReturnOnBudget) ? `${o.medianReturnOnBudget.toFixed(2)}x` : 'n/a'],
  ];
  tiles.forEach(([label, value], i) => {
    const x = M + i * (w + gap);
    p.round(x, p.y, w, h, 2, C.tile);
    p.font('Inter600', 5.8, C.muted);
    p.text(label.toUpperCase(), x + 3.6, p.y + 7.4, { charSpace: 0.3 });
    p.font('Poppins700', 11, C.ink);
    p.text(value, x + 3.6, p.y + 13.6);
  });
  const x = M + 3 * (w + gap);
  p.round(x, p.y, w, h, 2, C.tile);
  p.font('Inter600', 5.8, C.muted);
  p.text('HITS', x + 3.6, p.y + 5.6, { charSpace: 0.3 });
  p.font('Poppins700', 11, C.ink);
  p.text(o.classified ? `${o.hits} of ${o.classified}` : 'n/a', x + 3.6, p.y + 11.4);
  if (o.classified) {
    const share = o.hits / o.classified;
    p.font('Inter400', 6, C.muted);
    p.text(`${Math.round(share * 100)}% of the cohort`, x + 3.6, p.y + 15.4);
    p.donut(x + w - 7.5, p.y + h / 2, 4, share);
  }
  p.y += h + 6;
}

function drawClosest(p, cohort, data) {
  const peers = cohort.closestPeers ?? [];
  if (!peers.length) return;
  const m = data.movie ?? {};
  const cur = data.currency;
  subTitle(p, 'Closest comparable films');
  p.font('Inter600', 5.8, C.muted);
  p.text('FILM', M, p.y + 2, { charSpace: 0.3 });
  p.text('BUDGET (LIGHT) AND WORLDWIDE GROSS', M + 41, p.y + 2, { charSpace: 0.3 });
  p.text('RETURN', M + 162, p.y + 2, { align: 'right', charSpace: 0.3 });
  p.text('VERDICT', M + CW, p.y + 2, { align: 'right', charSpace: 0.3 });
  p.line(M, p.y + 4, M + CW, p.y + 4, C.rule, 0.2);
  p.y += 4.5;

  const rows = [
    {
      title: m.name, sub: day(m.releaseDate), budget: m.budget, gross: m.worldwideGross,
      roi: m.returnOnBudget, verdict: 'this', isThis: true,
    },
    ...peers.map((f) => ({
      title: f.title,
      sub: [day(f.releaseDate), isNum(f.audienceRating) && `rated ${+f.audienceRating.toFixed(1)}`,
        isNum(f.totalVideoViews) && f.totalVideoViews > 0 && `${compact(f.totalVideoViews)} video views`].filter(Boolean).join(' · '),
      budget: f.budget, gross: f.worldwideGross, roi: f.returnOnBudget,
      verdict: VERDICT_PILL[f.verdict] ? f.verdict : 'none', outgrossed: f.outgrossedByThisMovie === true,
    })),
  ];
  const scale = Math.max(...rows.flatMap((r) => [r.budget, r.gross]).filter(isNum), 1);
  const barX = M + 54;
  const barW = 64;

  for (const r of rows) {
    p.font('Inter600', 7.6, C.ink);
    const outW = r.outgrossed ? 15 : 0;
    const titleLines = p.lines(r.title ?? '', 40 - outW).slice(0, 2);
    p.font('Inter400', 6, C.muted);
    const subLines = r.sub ? p.lines(r.sub, 40) : [];
    const h = Math.max(11, 3 + titleLines.length * 3.4 + subLines.length * 2.8 + 2);
    p.ensure(h);
    const y = p.y;
    if (r.isThis) p.round(M - 2, y + 0.4, CW + 4, h - 0.8, 1.6, C.thisRow);

    p.font('Inter600', 7.6, C.ink);
    titleLines.forEach((line, i) => p.text(line, M, y + 4.2 + i * 3.4));
    if (r.outgrossed) {
      const tw = p.width(titleLines[titleLines.length - 1]);
      const x = M + tw + 1.5;
      p.font('Inter600', 5.2, [21, 128, 61]);
      const pw = p.width('out-grossed') + 2.8;
      p.round(x, y + 4.2 + (titleLines.length - 1) * 3.4 - 2.6, pw, 3.3, 1.65, [220, 252, 231]);
      p.text('out-grossed', x + 1.4, y + 4.2 + (titleLines.length - 1) * 3.4 - 0.25);
    }
    p.font('Inter400', 6, C.muted);
    subLines.forEach((line, i) => p.text(line, M, y + 4.2 + titleLines.length * 3.4 + i * 2.8 - 0.4));

    const colors = VERDICT_COLORS[r.verdict] ?? VERDICT_COLORS.none;
    const mid = y + h / 2;
    if (isNum(r.budget)) {
      const w = Math.max(0.8, (r.budget / scale) * barW);
      p.round(barX, mid - 3.6, w, 2.1, 0.5, colors.light);
      p.font('Inter400', 5.6, C.muted);
      p.text(money(r.budget, cur, { short: true }), barX + w + 1.2, mid - 1.9);
    }
    if (isNum(r.gross)) {
      const w = Math.max(0.8, (r.gross / scale) * barW);
      p.round(barX, mid - 0.6, w, 2.8, 0.5, colors.strong);
      p.font('Inter700', 6.2, C.ink);
      p.text(money(r.gross, cur, { short: true }), barX + w + 1.2, mid + 1.6);
    } else if (r.isThis) {
      p.font('Inter400', 5.6, C.muted);
      p.text('gross not reported yet', barX, mid + 1.6);
    }

    p.font('Poppins600', 8.2, C.ink);
    p.text(isNum(r.roi) ? `${r.roi.toFixed(2)}x` : 'n/a', M + 162, mid + 1, { align: 'right' });
    if (r.isThis) {
      p.pill('This film', M + CW, mid - 1.9, { bg: C.blue, fg: C.white });
    } else if (VERDICT_PILL[r.verdict]) {
      const v = VERDICT_PILL[r.verdict];
      p.pill(v.label, M + CW, mid - 1.9, { bg: v.bg, fg: v.fg });
    } else {
      p.font('Inter400', 6.5, C.faint);
      p.text('n/a', M + CW, mid + 1, { align: 'right' });
    }
    if (!r.isThis) p.line(M, y + h, M + CW, y + h, C.rule, 0.2);
    p.y += h;
  }
  p.y += 6;
}

function drawCohort(p, cohort, index, total, data, upcoming) {
  p.newPage();
  p.font('Poppins700', 14, C.ink);
  p.text(cohort.label, M, p.y + 5.5);
  const lw = p.width(cohort.label);
  p.font('Poppins500', 14, [148, 155, 170]);
  p.text(` (${cohort.peerCount} film${cohort.peerCount === 1 ? '' : 's'})`, M + lw, p.y + 5.5);
  p.font('Inter600', 6.3, C.blue);
  p.text(`COHORT ${index} OF ${total}`, M + CW, p.y + 5, { align: 'right', charSpace: 0.35 });
  p.y += 9.5;
  if (cohort.criteria) {
    p.font('Inter400', 7.3, C.muted);
    p.lines(cohort.criteria, CW).forEach((line) => {
      p.text(line, M, p.y + 2);
      p.y += 3.6;
    });
  }
  p.y += 3;
  drawOutcomeTiles(p, cohort.outcomes, data.currency);
  if (cohort.metrics?.length) {
    if (upcoming) subTitle(p, "This film's video reach so far vs the peers' lifetime totals");
    drawMetricTable(p, cohort.metrics, data.currency, 'THIS FILM AGAINST THE COHORT');
  }
  drawClosest(p, cohort, data);
}

function drawSocial(p, data, upcoming) {
  const s = data.socialReach;
  if (!s || !s.posts) return;
  p.newPage();
  sectionTitle(p, upcoming ? 'Pre-release buzz' : 'Live social reach', 'Tracked posts', { gap: 6 });
  const tiles = [
    ['Posts', compact(s.posts)], ['Views', compact(s.views)],
    ['Engagement', compact(s.engagement)], ['Engagement / post', isNum(s.engagementPerPost) ? s.engagementPerPost.toFixed(2) : 'n/a'],
    ['Likes', compact(s.likes)], ['Comments', compact(s.comments)],
    ['Shares', compact(s.shares)], ['Positive posts', isNum(s.positiveShare) ? `${s.positiveShare.toFixed(1)}%` : 'n/a'],
  ];
  const gap = 3;
  const w = (CW - 3 * gap) / 4;
  const h = 17;
  tiles.forEach(([label, value], i) => {
    const x = M + (i % 4) * (w + gap);
    const y = p.y + Math.floor(i / 4) * (h + gap);
    p.round(x, y, w, h, 2, C.tile);
    p.font('Inter600', 5.8, C.muted);
    p.text(label.toUpperCase(), x + 3.6, y + 6.6, { charSpace: 0.3 });
    let color = C.ink;
    if (label === 'Positive posts' && isNum(s.positiveShare)) {
      color = s.positiveShare < 40 ? C.red : s.positiveShare >= 60 ? C.green : C.ink;
    }
    p.font('Poppins700', 11, color);
    p.text(value, x + 3.6, y + 12.8);
  });
  p.y += 2 * h + gap + 8;

  const platforms = (s.platforms ?? []).filter((pl) => pl.posts > 0);
  if (platforms.length) {
    subTitle(p, 'Posts by platform');
    const total = platforms.reduce((a, pl) => a + pl.posts, 0);
    let x = M;
    const bh = 6.4;
    platforms.forEach((pl, i) => {
      const meta = PLATFORM[String(pl.platform).toUpperCase()] ?? { label: titleCase(pl.platform), color: [100, 116, 139] };
      const w = (CW * pl.posts) / total;
      const first = i === 0;
      const last = i === platforms.length - 1;
      if (first || last) {
        p.round(x, p.y, w, bh, 1.4, meta.color);
        if (!first) p.rect(x, p.y, Math.min(2, w), bh, meta.color);
        if (!last) p.rect(x + w - Math.min(2, w), p.y, Math.min(2, w), bh, meta.color);
      } else {
        p.rect(x, p.y, w, bh, meta.color);
      }
      p.font('Inter600', 6.2, C.white);
      const label = `${meta.label} · ${compact(pl.posts)}`;
      if (p.width(label) + 5 < w) p.text(label, x + 2.8, p.y + 4.2);
      x += w;
    });
    p.y += bh + 4;
    const caption = platforms.map((pl) => {
      const meta = PLATFORM[String(pl.platform).toUpperCase()] ?? { label: titleCase(pl.platform) };
      return `${meta.label}: ${compact(pl.posts)} posts, ${pl.views ? `${compact(pl.views)} views` : 'views n/a'}, ${compact(pl.engagement)} engagement`;
    }).join('     ');
    p.font('Inter400', 6.2, C.muted);
    p.lines(caption, CW).forEach((line) => {
      p.text(line, M, p.y);
      p.y += 3;
    });
    p.y += 6;
  }

  if (s.peerComparison?.length && s.trackedPeerCount > 0) {
    subTitle(p, `Against ${s.trackedPeerCount} other tracked movies in the same language`);
    if (s.comparisonBasis) {
      p.font('Inter400', 6.6, C.muted);
      p.text(s.comparisonBasis, M, p.y);
      p.y += 3;
    }
    drawMetricTable(p, s.peerComparison, data.currency, 'THIS FILM AGAINST TRACKED MOVIES');
  }
}

function drawMethodology(p, data) {
  const notes = data.methodologyNotes ?? [];
  p.ensure(30);
  if (notes.length) {
    p.y += 4;
    p.font('Poppins700', 13, C.ink);
    p.text('Methodology', M, p.y + 5);
    p.y += 11;
    for (const note of notes) {
      p.font('Inter400', 7, C.body);
      const lines = p.lines(note, CW - 4);
      p.ensure(lines.length * 3.4 + 1.5);
      p.dot(M + 1, p.y - 0.9, 0.5, C.body);
      lines.forEach((line, i) => p.text(line, M + 3.5, p.y + i * 3.4));
      p.y += lines.length * 3.4 + 1.5;
    }
  }
  p.ensure(12);
  p.y += 6;
  p.line(M, p.y, M + CW, p.y, C.rule, 0.25);
  p.font('Inter400', 6.2, C.muted);
  p.text('Framehouse · Wakanda Innovations Lab', M, p.y + 5);
  p.text(`${data.movie?.name ?? ''} · Rights Valuation Report · ${stamp(data.generatedAt)}`, M + CW, p.y + 5, { align: 'right' });
}

// ---- entry point ------------------------------------------------------------

async function posterImage(doc, dataUrl) {
  if (!dataUrl) return null;
  try {
    const { width, height } = doc.getImageProperties(dataUrl);
    return width && height ? { dataUrl, width, height } : null;
  } catch {
    return null;
  }
}

export async function renderRightsValuationPdf(jsPDF, report) {
  const data = report.data ?? {};
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `${report.title} · Rights Valuation Report · Framehouse`, creator: 'FRAMEHOUSE' });
  const fontsOk = await registerFonts(doc);
  const p = createPainter(doc, fontsOk);
  const upcoming = data.movie?.releaseStatus === 'UPCOMING';
  const poster = await posterImage(doc, report.poster);

  drawHero(doc, p, data, poster, upcoming);
  drawCase(p, data);
  drawKpis(p, data);
  drawWhy(p, data);

  p.newPage();
  drawGlance(doc, p, data);
  drawWhereItStands(p, data);

  if (upcoming) drawSocial(p, data, true);
  const cohorts = data.peerCohorts ?? [];
  cohorts.forEach((c, i) => drawCohort(p, c, i + 1, cohorts.length, data, upcoming));
  if (!upcoming) drawSocial(p, data, false);
  drawMethodology(p, data);

  return doc.output('blob');
}
