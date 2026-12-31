// The Progress screen: a strip of sessions over three views of the same log, muscles, strength and stamina.
// app.js loads this file by itself and hands it the data, so a fault here can never stop a workout.
// Anyone can read this file: it holds general knowledge about exercises and no personal value.
import { bodyOf, daysOf, allLifts, lowDay, LOW, defFor, perHand, addDays, mondayOf, gaps } from './rules.js';

// ---- which muscles an exercise works ----
// Before the bar: the main muscles, a full set each. After it: helping muscles, half a set each.
// setting:muscles ({ list: { exercise id: 'chest|triceps' } }) adds or replaces entries. Cardio and stretches count no sets.
const LEGS = 'quads glutes|hams';
const ROW = 'upper lats|biceps rear forearms';
const PULL = 'lats|biceps upper forearms';
const PUSH = 'chest|triceps shoulders';
export const MUSCLES = {
  'leg-press': LEGS,
  'smith-squat': LEGS,
  'split-squat': LEGS,
  'step-up': LEGS,
  'belt-squat': LEGS,
  'hack-squat': 'quads|glutes',
  'goblet-squat': 'quads glutes|core',
  'back-squat': 'quads glutes|hams lower core',
  'front-squat': 'quads|glutes core upper',
  'barbell-deadlift': 'glutes hams lower|quads upper forearms',
  'trap-deadlift': 'glutes quads hams|lower upper forearms',
  'db-rdl': 'hams glutes|lower forearms',
  'cable-pull-through': 'glutes hams|lower',
  'good-morning': 'hams lower|glutes',
  'hip-thrust': 'glutes|hams quads',
  'glute-bridge': 'glutes|hams',
  'leg-curl': 'hams|calves',
  'calf-raise': 'calves|',
  'db-bench': PUSH,
  'chest-press': PUSH,
  'incline-db-press': PUSH,
  'bench-press': PUSH,
  'floor-press': 'chest triceps|shoulders',
  'push-up': 'chest|triceps shoulders core',
  'cable-row': ROW,
  'machine-row': ROW,
  'db-row': ROW,
  'chest-row': ROW,
  'landmine-row': ROW,
  'high-row': 'lats upper|biceps rear',
  'lat-pulldown': PULL,
  'neutral-pulldown': PULL,
  'wide-pulldown': PULL,
  'assisted-pull-up': PULL,
  'db-ohp': 'shoulders|triceps',
  'shoulder-press-machine': 'shoulders|triceps',
  'overhead-press': 'shoulders|triceps core',
  'landmine-press': 'shoulders|chest triceps core',
  'lateral-raise': 'shoulders|',
  'cable-lateral-raise': 'shoulders|',
  'lateral-lift': 'shoulders|',
  'face-pull': 'rear upper|',
  'rear-delt-fly': 'rear|upper',
  'db-curl': 'biceps|forearms',
  'hammer-curl': 'biceps forearms|',
  'triceps-pushdown': 'triceps|',
  'rope-pushdown': 'triceps|',
  plank: 'core|',
  'side-plank': 'core|',
  'dead-bug': 'core|',
  'hollow-hold': 'core|',
  'knee-raise': 'core|forearms',
  'bird-dog': 'core lower|glutes',
  'farmer-carry': 'forearms upper|core',
  'suitcase-carry': 'forearms core|upper',
  'trap-bar-carry': 'forearms upper|core'
};
export const NAMES = {
  chest: 'Chest',
  shoulders: 'Shoulders',
  rear: 'Rear delts',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  core: 'Core',
  upper: 'Upper back',
  lats: 'Lats',
  lower: 'Lower back',
  glutes: 'Glutes',
  quads: 'Quads',
  hams: 'Hamstrings',
  calves: 'Calves'
};
// Shading steps, in sets: under 5, 5 to 9, 10 and more.
export const STEPS = [0.5, 5, 10];
export const level = (n) => STEPS.filter((s) => n >= s).length;
export const ENOUGH = 4; // full sessions of a lift before anything is said about its direction
const SHOWN = 8; // sessions in a row's small chart, and what its change is measured over
const LONG = 16 * 7; // days in an opened chart, until All is tapped

// ---- small helpers ----
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const esc = (s) =>
  String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const dm = (date) => Number(date.slice(8)) + ' ' + MON[Number(date.slice(5, 7)) - 1];
const r1 = (n) => Math.round(n * 10) / 10;
const f1 = (n) => n.toFixed(1).replace(/\.0$/, '');
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const mid = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const clock = (sec) => Math.floor(Math.round(sec) / 60) + ':' + String(Math.round(sec) % 60).padStart(2, '0');
const half = (n) => (n % 1 ? (n > 1 ? Math.floor(n) : '') + '½' : String(n));
const HARD = { easy: 0, right: 1, hard: 2 };
const EFFORT = { easy: 'Easy', right: 'Right', hard: 'Hard' };
const short = (name) =>
  String(name)
    .split(':')[0]
    .replace(/ \(.*\)$/, '');
const ROWER = 'rower'; // the one exercise that can carry metres

// ---- the log, once per redraw ----
// c is what app.js hands over: sessions, sets, results, programs, info(id), dateOf(time), today, metres(session id), rowed(session id) in seconds, muscles.
export function model(c) {
  const rows = new Map();
  c.sets.forEach((x) => {
    if (x.deleted_at || !(x.reps > 0)) return;
    if (!rows.has(x.session_id)) rows.set(x.session_id, []);
    rows.get(x.session_id).push(x);
  });
  const effort = new Map(c.results.map((r) => [r.session_id + '|' + r.lift_id, r]));
  const bodies = c.programs
    .slice()
    .sort((a, b) => b.version - a.version)
    .map((p) => ({ version: p.version, status: p.status, body: bodyOf(p) }));
  const units = {};
  bodies.forEach((p) =>
    allLifts(p.body).forEach((l) =>
      [l.id].concat(l.alts || []).forEach((id) => {
        if (l.unit && !units[id]) units[id] = l.unit;
      })
    )
  );
  const unit = (id) => units[id] || { carry: 'm', cardio: 'min' }[c.info(id).equipment] || 'reps';
  const sessions = c.sessions
    .filter((s) => s.status === 'done' && rows.has(s.id))
    .map((s) => {
      const sets = rows
        .get(s.id)
        .sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)) || a.set_index - b.set_index);
      const at = Date.parse(s.started_at || s.finished_at);
      const lifts = [];
      sets.forEach((x) => {
        let l = lifts.find((y) => y.id === x.lift_id);
        if (!l) {
          const e = effort.get(s.id + '|' + x.lift_id);
          lifts.push((l = { id: x.lift_id, sets: [], effort: e ? e.effort : null, planned: e ? e.planned_lift_id : x.lift_id }));
        }
        l.sets.push(x);
      });
      lifts.forEach((l) => l.sets.sort((a, b) => a.set_index - b.set_index));
      // From the start to the last tap. Finish is often tapped much later, and sets logged in one go say nothing about time.
      const min = Math.round((Date.parse(sets[sets.length - 1].logged_at) - at) / 60000);
      return {
        id: s.id,
        row: s,
        at: at,
        date: c.dateOf(s.started_at || s.finished_at),
        low: s.day_id === LOW.id,
        lifts: lifts,
        sets: sets,
        min: min >= 5 && min < 300 ? min : null
      };
    })
    .sort((a, b) => a.at - b.at);
  const m = { c: c, sessions: sessions, unit: unit, bodies: bodies, cache: {} };
  m.kind = (id) => ({ s: 'hold', m: 'carry', min: 'cardio' })[unit(id)] || 'lift';
  // The active plan's order first, then whatever else was done, latest first.
  const plan = bodies.find((p) => p.status === 'active');
  const order = plan ? allLifts(plan.body).map((l) => l.id) : [];
  const seen = {};
  sessions.forEach((s) =>
    s.lifts.forEach((l) => {
      seen[l.id] = s.at;
    })
  );
  m.ids = order
    .filter((id) => seen[id])
    .concat(
      Object.keys(seen)
        .filter((id) => order.indexOf(id) < 0)
        .sort((a, b) => seen[b] - seen[a])
    );
  return m;
}
export function muscles(m, id) {
  const own = m.c.muscles || {};
  const has = (o) => Object.prototype.hasOwnProperty.call(o, id) && typeof o[id] === 'string';
  const v = has(own) ? own[id] : has(MUSCLES) ? MUSCLES[id] : null;
  if (v === null) return null;
  const p = v.split('|').map((x) => x.split(' ').filter((k) => NAMES[k]));
  return { main: p[0], help: p[1] || [] };
}
// Sets for each muscle over the sessions given.
export function load(m, list) {
  const out = {};
  Object.keys(NAMES).forEach((k) => {
    out[k] = 0;
  });
  list.forEach((s) =>
    s.lifts.forEach((l) => {
      const x = muscles(m, l.id);
      if (!x) return;
      x.main.forEach((k) => {
        out[k] += l.sets.length;
      });
      x.help.forEach((k) => {
        out[k] += l.sets.length / 2;
      });
    })
  );
  return out;
}

// ---- one exercise over time ----
// Each point: w and n are the heaviest weight of the day and the average reps (or seconds, metres, minutes) at it.
export function series(m, id) {
  if (m.cache[id]) return m.cache[id];
  const pace = id.startsWith('pace:');
  const lift = pace ? id.slice(5) : id;
  const info = m.c.info(lift);
  const kind = pace ? 'pace' : m.kind(lift);
  const u = m.unit(lift);
  const pts = [];
  m.sessions.forEach((s) => {
    const l = s.lifts.find((x) => x.id === lift);
    if (!l) return;
    const w = Math.max(...l.sets.map((x) => Number(x.weight_lb) || 0));
    const top = l.sets.filter((x) => (Number(x.weight_lb) || 0) === w);
    const p = { s: s, w: w, n: r1(mean(top.map((x) => x.reps))), sets: l.sets, effort: l.effort, low: s.low };
    if (pace) {
      const d = m.c.metres(s.id);
      if (!(d > 0)) return;
      p.d = d;
      p.n = ((m.c.rowed && m.c.rowed(s.id)) || l.sets.reduce((a, x) => a + x.reps, 0) * 60) / (d / 500);
      p.w = 0;
    }
    pts.push(p);
  });
  const each = perHand(info.equipment) ? ' each' : '';
  const x = {
    id: id,
    lift: lift,
    name: pace ? 'Rowing pace' : short(info.name),
    kind: kind,
    unit: u,
    each: each,
    pts: pts,
    weighted: pts.some((p) => p.w > 0)
  };
  // One number for the height of a point. In a small chart more reps at the same weight sit a little higher, always below the next weight.
  const ws = Array.from(new Set(pts.map((p) => p.w))).sort((a, b) => a - b);
  const step = ws.length > 1 ? Math.min(...ws.slice(1).map((w, i) => w - ws[i])) : 5;
  const most = Math.max(1, ...pts.map((p) => p.n)) + 1;
  x.rise = (p) => (pace ? -p.n : kind === 'carry' && p.w ? p.w * p.n : kind === 'lift' ? p.w + (step * p.n) / most : p.n);
  x.text = (p) => {
    if (pace) return clock(p.n) + ' per 500 m';
    const reps = p.sets.map((q) => q.reps);
    const same = reps.every((n) => n === reps[0]);
    const one = p.sets.every((q) => (Number(q.weight_lb) || 0) === p.w);
    const n = !one ? f1(p.n) : same ? reps[0] : reps.join(', ');
    if (kind === 'cardio') return n + ' min';
    const q = u === 'reps' ? n : n + ' ' + u;
    return p.w > 0 ? p.w + ' lb' + each + ' × ' + q : u === 'reps' ? n + (n === 1 ? ' rep' : ' reps') : String(q);
  };
  return (m.cache[id] = x);
}
// Better or worse than an earlier point: the weight decides, then the reps, then how hard it felt. dir is 1, 0 or -1.
export function change(x, a, b) {
  const sign = (n) => (n > 0 ? '+' : '−');
  if (x.kind === 'pace') {
    const d = Math.round(a.n) - Math.round(b.n);
    return Math.abs(d) > 2
      ? { dir: Math.sign(d), text: Math.abs(d) + ' s ' + (d > 0 ? 'faster' : 'slower') }
      : { dir: 0, text: 'Same' };
  }
  if (a.w !== b.w) return { dir: Math.sign(b.w - a.w), text: sign(b.w - a.w) + f1(Math.abs(b.w - a.w)) + ' lb' };
  const d = r1(b.n - a.n);
  const whole = Math.abs(d) < 1 ? 0 : Math.round(Math.abs(d));
  if (whole)
    return { dir: Math.sign(d), text: sign(d) + whole + ' ' + (x.unit === 'reps' ? (whole === 1 ? 'rep' : 'reps') : x.unit) };
  // Less than one a set: a rep or two missed, or no longer missed.
  if (d)
    return {
      dir: Math.sign(d),
      text: d > 0 ? (b.sets.every((s) => s.reps >= s.target_reps) ? 'Every rep' : 'More reps') : 'Fewer reps'
    };
  const e = HARD[a.effort] - HARD[b.effort];
  if (e > 0) return { dir: 1, text: 'Easier' };
  return e < 0 ? { dir: 0, text: 'Harder' } : { dir: 0, text: 'Same' };
}
// The change over the last sessions shown. Short sessions hold the weight on purpose, so they are left out. Null until there are enough.
export function trend(x) {
  const full = x.pts.filter((p) => !p.low).slice(-SHOWN);
  return full.length < ENOUGH ? null : Object.assign({ since: full[0].s.date }, change(x, full[0], full[full.length - 1]));
}
// ---- time between sets ----
// The middle gap of each lift in each session, by the shared rules in rules.js. Quick switches inside a pair are left out.
export function between(m) {
  const out = {};
  m.sessions.forEach((s) => {
    const p = m.bodies.find((b) => b.version === s.row.program_version);
    if (!p) return;
    const day = s.low ? lowDay(p.body) : daysOf(p.body).find((d) => d.id === s.row.day_id) || daysOf(p.body)[0];
    const defOf = (id) => {
      const l = s.lifts.find((x) => x.id === id);
      const base = day.lifts.find((x) => x.id === (l ? l.planned : id));
      return base
        ? Object.assign({}, id === base.id ? base : defFor(p.body, base.id, id) || base, {
            planned: base.id,
            pair: base.pair,
            rest: base.rest
          })
        : null;
    };
    const day1 = {};
    gaps(s.row, s.sets, defOf, new Set()).forEach((g) => {
      if (g.why || g.planned < 40) return;
      const key = g.next.lift_id === g.lift ? g.lift : g.lift + '>' + g.next.lift_id;
      (day1[key] = day1[key] || []).push(g.seconds);
    });
    Object.keys(day1).forEach((k) => (out[k] = out[k] || []).push({ s: s, sec: mid(day1[k]) }));
  });
  return out;
}

// ---- the figure ----
// Half a body, drawn once and mirrored. The middle line is x = 100. Each muscle is one or more outlines.
const SKIN =
  'M100 6C111 6 118 15 117 29C117 40 112 49 108 54L109 66C114 73 126 76 136 79C147 82 153 92 154 105C155 121 158 134 162 148C168 164 173 184 176 204L178 224C183 232 185 246 181 257C178 264 172 264 170 256L166 240C164 234 165 229 166 225C161 208 153 190 149 174C145 158 141 142 138 128C137 142 131 158 129 174C129 188 136 202 137 222C139 250 134 280 127 304C127 318 131 330 130 346C129 364 121 380 119 394C119 401 124 407 128 411C125 416 111 416 107 411C105 402 108 394 107 384C104 366 101 346 104 324C105 314 104 305 104 296C102 274 102 250 100 229Z';
const FRONT = {
  shoulders: ['M122 80C138 79 151 88 152 106C153 114 151 119 148 122C144 112 137 102 126 95C121 92 118 86 122 80Z'],
  chest: ['M102 88C108 86 115 86 119 91C127 97 135 104 140 114C139 124 130 132 118 131C110 131 104 128 102 123Z'],
  biceps: ['M141 122C147 124 152 128 154 134C158 146 161 156 161 164C158 169 153 169 150 165C145 152 141 137 141 122Z'],
  forearms: ['M152 172C156 173 161 172 164 168C170 184 174 203 175 221C173 223 169 224 167 223C163 206 156 190 152 172Z'],
  core: [
    'M102 128C108 134 113 135 119 135L119 152C119 172 118 192 114 208C110 215 105 219 102 220Z',
    'M123 135C129 134 133 131 135 128C134 144 128 158 126 174C126 184 130 193 132 201C128 206 123 208 118 208C122 186 123 160 123 135Z'
  ],
  quads: [
    'M134 212C137 240 134 270 126 296C122 300 119 296 119 290C121 262 124 236 134 212Z',
    'M130 211C120 234 116 264 116 292C116 302 110 303 107 297C103 274 103 252 104 232C112 228 122 221 130 211Z'
  ]
};
const BACK = {
  upper: ['M102 58C106 68 114 76 126 80C118 86 114 96 114 106C113 120 109 134 102 146Z'],
  rear: ['M130 81C143 82 151 91 152 106C152 111 151 115 149 118C141 112 131 105 119 102C118 94 121 86 130 81Z'],
  triceps: ['M140 116C146 120 151 124 154 132C158 146 162 156 162 166C158 170 154 168 151 164C145 150 140 134 140 116Z'],
  forearms: ['M152 172C156 173 161 172 164 169C170 184 174 203 175 221C173 223 169 224 167 223C163 206 156 190 152 172Z'],
  lats: ['M118 106C127 108 134 113 137 122C136 140 129 155 127 172C120 172 113 166 107 154C113 142 118 124 118 106Z'],
  lower: ['M102 152C107 162 115 172 126 176C126 183 127 188 129 193C119 192 109 197 102 205Z'],
  glutes: ['M102 210C109 199 122 195 131 198C137 208 138 222 135 234C126 242 111 243 102 235Z'],
  hams: [
    'M104 242C113 247 125 247 135 241C135 262 131 284 125 302C121 306 118 298 116 294C113 302 109 304 106 300C103 280 103 260 104 242Z'
  ],
  calves: [
    'M106 316C108 308 113 306 116 309C120 305 126 308 127 316C131 334 129 350 123 366C119 372 111 372 108 366C104 350 103 332 106 316Z'
  ]
};
const LVL = ['', 'under 5 sets', '5 to 9 sets', '10 sets or more'];
function body(parts, sets, picked, title) {
  const shapes = Object.keys(parts)
    .map(
      (k) =>
        '<g class="mu l' +
        level(sets[k]) +
        (picked === k ? ' on' : '') +
        '" data-act="map-muscle" data-k="' +
        k +
        '">' +
        parts[k].map((d) => '<path d="' + d + '"/>').join('') +
        '</g>'
    )
    .join('');
  const side = '<path class="skin" d="' + SKIN + '"/>' + shapes;
  return (
    '<g>' +
    side +
    '</g><g transform="matrix(-1 0 0 1 200 0)">' +
    side +
    '</g><text x="100" y="434" text-anchor="middle">' +
    title +
    '</text>'
  );
}
export function figure(sets, picked) {
  const said = Object.keys(NAMES)
    .filter((k) => sets[k])
    .map((k) => NAMES[k] + ' ' + sets[k])
    .join(', ');
  return (
    '<svg class="fig" viewBox="14 0 372 440" role="img" aria-label="' +
    esc('Body, front and back. Sets: ' + (said || 'none')) +
    '">' +
    body(FRONT, sets, picked, 'Front') +
    '<g transform="translate(200 0)">' +
    body(BACK, sets, picked, 'Back') +
    '</g></svg>'
  );
}

// ---- marks ----
// How hard it felt is a shape, never a color alone: open is easy, half is right, full is hard. A short bar is a short session.
function mark(x, y, r, p, cls) {
  const at = 'cx="' + f1(x) + '" cy="' + f1(y) + '"';
  const c = ' class="mk ' + (cls || '') + '"';
  if (p.low)
    return '<rect' + c + ' data-low x="' + f1(x - r) + '" y="' + f1(y - 1.5) + '" width="' + 2 * r + '" height="3" rx="1.5"/>';
  if (!EFFORT[p.effort]) return '<circle' + c + ' data-none ' + at + ' r="' + f1(r * 0.55) + '"/>';
  if (p.effort === 'hard') return '<circle' + c + ' ' + at + ' r="' + (r + 0.8) + '"/>';
  return (
    '<g' +
    c +
    '><circle class="ring" ' +
    at +
    ' r="' +
    r +
    '"/>' +
    (p.effort === 'right' ? '<path d="M' + f1(x - r) + ' ' + f1(y) + 'a' + r + ' ' + r + ' 0 0 0 ' + 2 * r + ' 0z"/>' : '') +
    '</g>'
  );
}
const dot = (e, cls) =>
  '<svg class="dot1" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">' +
  mark(6, 6, 4, { effort: e }, cls || '') +
  '</svg>';
const key = () =>
  '<div class="key">' + ['easy', 'right', 'hard'].map((e) => '<span>' + dot(e) + EFFORT[e] + '</span>').join('') + '</div>';
const pips = (n) =>
  '<span class="soon" role="img" aria-label="' +
  n +
  ' of ' +
  ENOUGH +
  ' sessions before a trend">' +
  Array.from({ length: ENOUGH }, (v, i) => '<i' + (i < n ? ' class="on"' : '') + '></i>').join('') +
  '</span>';

// ---- the strip: one tile for each session, one mark for each exercise ----
function strip(m) {
  let week = null;
  const across = 3;
  const list = m.sessions.slice(-150);
  const tall = Math.max(2, ...list.map((s) => Math.ceil(s.lifts.length / across))) * 13 - 1;
  return (
    '<div class="strip" id="map-strip">' +
    list
      .map((s) => {
        const w = mondayOf(s.date);
        const cut = week && week !== w;
        week = w;
        const dots = s.lifts
          .map((l, i) => mark(6 + (i % across) * 13, 6 + Math.floor(i / across) * 13, 4, { effort: l.effort }, ''))
          .join('');
        const say =
          dm(s.date) +
          (s.low ? ', short session' : '') +
          (s.min ? ', ' + s.min + ' minutes' : '') +
          ', ' +
          s.lifts.length +
          ' exercises';
        return (
          '<button class="tile' +
          (V.day === s.id ? ' on' : '') +
          (cut ? ' cut' : '') +
          (s.low ? ' low' : '') +
          '" data-act="map-day" data-s="' +
          esc(s.id) +
          '" aria-pressed="' +
          (V.day === s.id) +
          '" aria-label="' +
          esc(say) +
          '"><svg width="38" height="' +
          tall +
          '" viewBox="0 0 38 ' +
          tall +
          '" aria-hidden="true">' +
          dots +
          '</svg><b>' +
          dm(s.date) +
          '</b><span>' +
          (s.low ? 'Short' : s.min ? s.min + ' min' : '') +
          '</span></button>'
        );
      })
      .join('') +
    '</div>'
  );
}

// ---- charts ----
function spark(x, hit) {
  const at = hit ? x.pts.indexOf(hit) : x.pts.length - 1;
  const end = Math.max(at + 1, Math.min(SHOWN, x.pts.length));
  const pts = x.pts.slice(Math.max(0, end - SHOWN), end);
  const ys = pts.map(x.rise);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const W = 92;
  const H = 36;
  const px = (i) => W - 6 - (pts.length - 1 - i) * 11.4;
  const py = (v) => (hi > lo ? H - 7 - ((v - lo) / (hi - lo)) * (H - 14) : H / 2);
  const xy = ys.map((v, i) => [px(i), py(v)]);
  const now = x.pts[at];
  return (
    '<svg class="spark" width="' +
    W +
    '" height="' +
    H +
    '" viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="img" aria-label="' +
    esc(pts.map((p) => dm(p.s.date) + ' ' + x.text(p)).join('; ')) +
    '"><polyline points="' +
    xy.map((p) => p.map(f1).join(',')).join(' ') +
    '"/>' +
    pts.map((p, i) => mark(xy[i][0], xy[i][1], 3.6, p, p === now ? (hit ? 'pick' : 'now') : '')).join('') +
    '</svg>'
  );
}
const LANE = {
  lift: (x) => (x.weighted ? 'lb' + x.each : 'reps'),
  hold: () => 'seconds',
  carry: (x) => (x.weighted ? 'lb' + x.each + ' × metres' : 'metres'),
  cardio: () => 'minutes',
  pace: () => 'per 500 m'
};
// The opened chart: by date, weight above and reps below on the same dates. Tapping anywhere picks the nearest session.
function chart(m, x, W) {
  const today = m.c.today;
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const old = days(x.pts[0].s.date, today) > LONG;
  const from = addDays(today, -LONG);
  let pts = old && !V.all ? x.pts.filter((p) => p.s.date >= from || p.s.id === V.day) : x.pts;
  if (!pts.length) pts = x.pts.slice(-SHOWN);
  const two = x.kind === 'lift' && x.weighted;
  const val = (p) => (x.kind === 'pace' ? -p.n : x.kind === 'carry' && x.weighted ? p.w * p.n : two ? p.w : p.n);
  const show = (v) =>
    x.kind === 'pace' ? clock(-v) : f1(x.kind === 'carry' ? Math.round(v) : v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const L = x.kind === 'pace' || x.kind === 'carry' ? 46 : 34;
  const top = 14;
  const vs = pts.map(val);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const H = hi > lo ? 112 : 36;
  const first = pts[0].s.date;
  const span = Math.max(1, days(first, pts[pts.length - 1].s.date));
  const px = (p) => (pts.length === 1 ? L + (W - L) / 2 : L + 8 + (days(first, p.s.date) / span) * (W - L - 18));
  const py = (v) => (hi > lo ? top + H - ((v - lo) / (hi - lo)) * H : top + H / 2);
  const lines = hi > lo ? [lo, hi] : [lo];
  // Between the lowest and the highest, one more line where a value really was.
  const inner = Array.from(new Set(vs))
    .filter((v) => Math.abs(v - (lo + hi) / 2) < (hi - lo) * 0.2)
    .sort((a, b) => Math.abs(a - (lo + hi) / 2) - Math.abs(b - (lo + hi) / 2))[0];
  if (inner !== undefined && hi > lo) lines.push(inner);
  const base = top + H + (two ? 48 : 12);
  const most = Math.max(...pts.map((p) => p.n));
  const crowd = pts.length > 26;
  const picked = pts.find((p) => p.s.id === V.day);
  let g = lines
    .map(
      (v) =>
        '<line class="grid" x1="' +
        L +
        '" x2="' +
        W +
        '" y1="' +
        f1(py(v)) +
        '" y2="' +
        f1(py(v)) +
        '"/><text x="' +
        (L - 6) +
        '" y="' +
        f1(py(v) + 4) +
        '" text-anchor="end">' +
        show(v) +
        '</text>'
    )
    .join('');
  if (picked) g += '<line class="pick" x1="' + f1(px(picked)) + '" x2="' + f1(px(picked)) + '" y1="4" y2="' + base + '"/>';
  if (two) {
    const near = Math.min(W, ...pts.slice(1).map((p, i) => px(p) - px(pts[i])));
    const w = Math.max(2, Math.min(8, near - 2));
    g +=
      '<text x="' +
      (L - 6) +
      '" y="' +
      (base - 3) +
      '" text-anchor="end">reps</text>' +
      pts
        .map((p) => {
          const h = (p.n / most) * 26;
          return (
            '<rect class="rep' +
            (p === picked ? ' pick' : '') +
            '" x="' +
            f1(px(p) - w / 2) +
            '" y="' +
            f1(base - h) +
            '" width="' +
            f1(w) +
            '" height="' +
            f1(h) +
            '" rx="1.5"/>'
          );
        })
        .join('');
  }
  g += '<polyline points="' + pts.map((p) => f1(px(p)) + ',' + f1(py(val(p)))).join(' ') + '"/>';
  g += pts
    .map((p, i) =>
      crowd && i < pts.length - 1 && p !== picked
        ? ''
        : mark(px(p), py(val(p)), 4.6, p, p === picked ? 'pick' : !picked && p === pts[pts.length - 1] ? 'now' : '')
    )
    .join('');
  const y2 = base + 16;
  g +=
    '<text x="' +
    (pts.length === 1 ? L + (W - L) / 2 : L) +
    '" y="' +
    y2 +
    '"' +
    (pts.length === 1 ? ' text-anchor="middle"' : '') +
    '>' +
    dm(first) +
    (days(first, today) > 300 ? ' ' + first.slice(0, 4) : '') +
    '</text>' +
    (pts.length > 1 ? '<text x="' + W + '" y="' + y2 + '" text-anchor="end">' + dm(pts[pts.length - 1].s.date) + '</text>' : '');
  g += pts
    .map((p, i) => {
      const a = i ? (px(pts[i - 1]) + px(p)) / 2 : L;
      const b = i < pts.length - 1 ? (px(p) + px(pts[i + 1])) / 2 : W;
      return (
        '<rect class="hit" data-act="map-day" data-s="' +
        esc(p.s.id) +
        '" x="' +
        f1(a) +
        '" y="0" width="' +
        f1(Math.max(1, b - a)) +
        '" height="' +
        (y2 + 4) +
        '"><title>' +
        esc(dm(p.s.date) + ': ' + x.text(p) + (EFFORT[p.effort] ? ', ' + EFFORT[p.effort] : '')) +
        '</title></rect>'
      );
    })
    .join('');
  return (
    '<div class="lane"><span>' +
    LANE[x.kind](x) +
    '</span>' +
    (old ? '<button class="mini" data-act="map-all">' + (V.all ? 'Last 16 weeks' : 'All') + '</button>' : '') +
    '</div><svg class="chart" viewBox="0 0 ' +
    W +
    ' ' +
    (y2 + 4) +
    '" role="img" aria-label="' +
    esc(x.name + ' by date') +
    '">' +
    g +
    '</svg>'
  );
}
// The opened exercise: the chart, then the latest sessions in words and numbers.
function detail(m, x, c, times) {
  const t = trend(x);
  const list = x.pts.slice(-5);
  const picked = x.pts.find((p) => p.s.id === V.day);
  if (picked && list.indexOf(picked) < 0) list.unshift(picked);
  const gap = times[x.lift];
  let h = '<div class="open">' + chart(m, x, c.width - 28);
  if (t) h += '<div class="sub"><b>' + t.text + '</b> since ' + dm(t.since) + '</div>';
  h +=
    '<table>' +
    list
      .reverse()
      .map(
        (p) =>
          '<tr' +
          (p === picked ? ' class="on"' : '') +
          '><td>' +
          dm(p.s.date) +
          '</td><td>' +
          esc(x.text(p)) +
          (x.kind === 'pace' ? ' · ' + p.d + ' m' : '') +
          '</td><td>' +
          (p.low ? 'Short' : EFFORT[p.effort] ? dot(p.effort) + EFFORT[p.effort] : '') +
          '</td></tr>'
      )
      .join('') +
    '</table>';
  if (gap && x.kind !== 'pace')
    h += '<div class="sub">About ' + clock(mid(gap.slice(-4).map((g) => g.sec))) + ' between sets</div>';
  return h + '</div>';
}
function line(m, x, c, times) {
  const picked = V.day ? x.pts.find((p) => p.s.id === V.day) : null;
  // A picked day shows its own exercises. With a chart open the others stay, dimmed, so the chart keeps its place.
  if (V.day && !picked && !V.lift) return '';
  const p = picked || x.pts[x.pts.length - 1];
  const t = trend(x);
  const n = x.pts.filter((q) => !q.low).length;
  const side = picked
    ? p.low
      ? 'Short'
      : EFFORT[p.effort] || ''
    : t
      ? '<span class="' + (t.dir > 0 ? 'good' : '') + '">' + t.text + '</span>'
      : pips(n);
  const open = V.lift === x.id;
  return (
    '<div class="ln' +
    (open ? ' is' : '') +
    (V.day && !picked ? ' off' : '') +
    '" id="ln-' +
    esc(x.id) +
    '"><button data-act="map-lift" data-id="' +
    esc(x.id) +
    '" aria-expanded="' +
    open +
    '"><span class="grow"><span class="name">' +
    esc(x.name) +
    '</span><span class="sub">' +
    esc(x.text(p)) +
    '</span></span>' +
    spark(x, picked) +
    '<span class="side">' +
    side +
    '</span></button>' +
    (open ? detail(m, x, c, times) : '') +
    '</div>'
  );
}
const group = (title, rows) =>
  rows
    ? (title ? '<div class="eyebrow pad">' + title + '</div>' : '') + '<section class="card lines">' + rows + '</section>'
    : '';

// ---- the three views ----
const V = {
  view: 'muscles',
  muscle: null,
  day: null,
  lift: null,
  all: false,
  how: false,
  scroll: null,
  jump: null,
  keep: null,
  find: false
};
function musclesView(m, c) {
  const from = addDays(c.today, -6);
  const chosen = m.sessions.find((s) => s.id === V.day);
  const list = chosen ? [chosen] : m.sessions.filter((s) => s.date >= from);
  const sets = load(m, list);
  let h = '<section class="card plate">' + figure(sets, V.muscle);
  h +=
    '<div class="scale" aria-hidden="true"><span>Sets</span>' +
    [0]
      .concat(STEPS)
      .map(
        (n, i) =>
          '<span><i class="sw l' + i + '"></i>' + (i ? (n < 1 ? 'under 5' : i === 3 ? n + '+' : n + ' to 9') : '0') + '</span>'
      )
      .join('') +
    '</div>';
  if (!V.muscle) {
    h +=
      '<div class="index">' +
      Object.keys(NAMES)
        .sort((a, b) => sets[b] - sets[a])
        .map(
          (k) =>
            '<button data-act="map-muscle" data-k="' +
            k +
            '" aria-label="' +
            esc(NAMES[k] + ', ' + half(sets[k]) + ' sets') +
            '"><i class="sw l' +
            level(sets[k]) +
            '"></i><span>' +
            NAMES[k] +
            '</span><b>' +
            half(sets[k]) +
            '</b></button>'
        )
        .join('') +
      '</div>';
    const off = Array.from(new Set([].concat(...list.map((s) => s.lifts.map((l) => l.id))))).filter(
      (id) => !muscles(m, id) && m.kind(id) !== 'cardio'
    );
    if (off.length)
      h += '<div class="note">Not on the figure: ' + esc(off.map((id) => short(c.info(id).name)).join(', ')) + '</div>';
    return h + '</section>' + (chosen ? '' : c.trends);
  }
  const k = V.muscle;
  // Eight weeks, Monday to Sunday, this one last.
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const a = addDays(mondayOf(c.today), -7 * i);
    const b = addDays(a, 6);
    weeks.push({
      a: a,
      n: load(
        m,
        m.sessions.filter((s) => s.date >= a && s.date <= b)
      )[k]
    });
  }
  const most = Math.max(10, ...weeks.map((w) => w.n));
  h +=
    '<div class="row head"><button class="back" data-act="map-muscle" data-k="">‹ All</button><div class="name">' +
    NAMES[k] +
    '</div><div class="num">' +
    half(sets[k]) +
    (sets[k] > 0 && sets[k] <= 1 ? ' set' : ' sets') +
    '</div></div>';
  h +=
    '<div class="weeks" role="img" aria-label="' +
    esc('Sets a week: ' + weeks.map((w) => dm(w.a) + ' ' + w.n).join(', ')) +
    '">' +
    weeks
      .map(
        (w, i) =>
          '<div><b>' +
          (w.n ? half(w.n) : '') +
          '</b><i class="' +
          (i === 7 ? 'now' : '') +
          '" style="height:' +
          Math.round((w.n / most) * 44) +
          'px"></i><span>' +
          (i === 0 || i === 7 ? dm(w.a) : '') +
          '</span></div>'
      )
      .join('') +
    '</div>';
  const rows = m.ids
    .filter((id) => {
      const x = muscles(m, id);
      return x && (x.main.indexOf(k) >= 0 || x.help.indexOf(k) >= 0);
    })
    .map((id) => ({ x: series(m, id), help: muscles(m, id).main.indexOf(k) < 0 }))
    .sort((a, b) => b.x.pts[b.x.pts.length - 1].s.at - a.x.pts[a.x.pts.length - 1].s.at);
  h +=
    '<div class="did">' +
    rows
      .map((r) => {
        const p = r.x.pts[r.x.pts.length - 1];
        const t = trend(r.x);
        return (
          '<button data-act="map-go" data-id="' +
          esc(r.x.id) +
          '" data-to="' +
          (r.x.kind === 'lift' ? 'strength' : 'stamina') +
          '"><span class="grow"><span class="name">' +
          esc(r.x.name) +
          (r.help ? ' <em>½</em>' : '') +
          '</span><span class="sub">' +
          dm(p.s.date) +
          ' · ' +
          esc(r.x.text(p)) +
          '</span></span><span class="side">' +
          (EFFORT[p.effort] ? dot(p.effort) : '') +
          (t
            ? '<span class="' + (t.dir > 0 ? 'good' : '') + '">' + t.text + '</span>'
            : pips(r.x.pts.filter((q) => !q.low).length)) +
          '</span></button>'
        );
      })
      .join('') +
    '</div>' +
    (rows.some((r) => r.help) ? '<div class="note">½ helps here, so its sets count half</div>' : '') +
    (rows.length ? '' : '<div class="sub">No sets yet</div>');
  return h + '</section>';
}
function strengthView(m, c, times) {
  const rows = m.ids
    .filter((id) => m.kind(id) === 'lift')
    .map((id) => line(m, series(m, id), c, times))
    .join('');
  return (
    group('', rows) +
    '<button class="mini how" data-act="map-how" aria-expanded="' +
    V.how +
    '">How weight goes up ' +
    (V.how ? '▴' : '▾') +
    '</button>' +
    (V.how ? c.rules : '')
  );
}
function staminaView(m, c, times) {
  const of = (kind) =>
    m.ids
      .filter((id) => m.kind(id) === kind)
      .map((id) => line(m, series(m, id), c, times))
      .join('');
  const row = series(m, 'pace:' + ROWER);
  const pace = row.pts.length ? line(m, row, c, times) : '';
  let h = group('Holds', of('hold')) + group('Carries', of('carry')) + group('Cardio', of('cardio') + pace);
  // Time between sets: earlier sessions as small dots, the latest (or the picked one) as the large one.
  const rows = Object.keys(times)
    .map((k) => {
      const all = times[k];
      const now = V.day ? all.find((g) => g.s.id === V.day) : all[all.length - 1];
      const ids = k.split('>');
      return { ids: ids, all: all.slice(-SHOWN), now: now, order: m.ids.indexOf(ids[0]) };
    })
    .filter((r) => r.now)
    .sort((a, b) => a.order - b.order);
  if (rows.length) {
    const top = Math.max(180, ...rows.map((r) => Math.max(r.now.sec, ...r.all.map((g) => g.sec))));
    const end = Math.ceil(top / 60) * 60;
    const at = (s) => f1((s / end) * 100) + '%';
    h +=
      '<div class="eyebrow pad">Time between sets</div><section class="card gaps">' +
      rows
        .map(
          (r) =>
            '<div class="gap"><span>' +
            r.ids.map((id) => esc(short(c.info(id).name))).join(' → ') +
            '</span><div class="axis" role="img" aria-label="' +
            esc(r.all.map((g) => dm(g.s.date) + ' ' + clock(g.sec)).join(', ')) +
            '">' +
            r.all
              .filter((g) => g !== r.now)
              .map((g) => '<i style="left:' + at(g.sec) + '"></i>')
              .join('') +
            '<i class="' +
            (V.day ? 'pick' : 'now') +
            '" style="left:' +
            at(r.now.sec) +
            '"></i></div><b>' +
            clock(r.now.sec) +
            '</b></div>'
        )
        .join('') +
      '<div class="gap foot"><span></span><div class="axis"><span>0</span><span>' +
      end / 60 +
      ' min</span></div><b></b></div><div class="note">From tap to tap, so the next set is in it</div></section>';
  }
  return h || '<section class="card"><div class="sub">No holds, carries or cardio yet</div></section>';
}
export function screen(c) {
  const m = model(c);
  if (V.day && !m.sessions.some((s) => s.id === V.day)) V.day = null;
  const n = c.sessions.filter((s) => s.status === 'done').length;
  let h =
    '<header class="top"><h1>Progress</h1><div class="sub">' +
    n +
    (n === 1 ? ' session' : ' sessions') +
    ' logged</div></header>';
  if (!m.sessions.length)
    return (
      '<div class="map">' +
      h +
      (c.top || '') +
      '<section class="card plate">' +
      figure(load(m, []), null) +
      '<div class="sub mid">Finish a workout and it shows here.</div></section>' +
      c.trends +
      '</div>'
    );
  h += (c.top || '') + strip(m); // top: a card app.js may want above the strip
  const s = m.sessions.find((x) => x.id === V.day);
  const p = s && m.bodies.find((b) => b.version === s.row.program_version);
  const day = s && p && (s.low ? lowDay(p.body) : daysOf(p.body).find((d) => d.id === s.row.day_id));
  h +=
    '<div class="when"><div class="name">' +
    (s ? dm(s.date) + (day ? ' · ' + esc(day.name) : '') : V.view === 'muscles' ? 'Last 7 days' : 'All sessions') +
    '</div>' +
    (s ? '<button class="mini" data-act="map-day" data-s="">Clear</button>' : key()) +
    '</div>';
  h +=
    '<div class="seg">' +
    [
      ['muscles', 'Muscles'],
      ['strength', 'Strength'],
      ['stamina', 'Stamina']
    ]
      .map(
        (x) =>
          '<button class="chip' +
          (V.view === x[0] ? ' on' : '') +
          '" data-act="map-view" data-to="' +
          x[0] +
          '" aria-pressed="' +
          (V.view === x[0]) +
          '">' +
          x[1] +
          '</button>'
      )
      .join('') +
    '</div>';
  const times = V.view === 'muscles' ? {} : between(m);
  return (
    '<div class="map">' +
    h +
    (V.view === 'strength' ? strengthView(m, c, times) : V.view === 'stamina' ? staminaView(m, c, times) : musclesView(m, c)) +
    '</div>'
  );
}
export function reset() {
  Object.assign(V, {
    muscle: null,
    day: null,
    lift: null,
    all: false,
    how: false,
    scroll: null,
    jump: null,
    keep: null,
    find: false
  });
}
export function act(a, el) {
  const d = el.dataset;
  // What was tapped stays under the finger when rows above it come or go.
  const at = el.closest ? el.closest('.ln') : null;
  if (at) V.keep = { id: at.id, top: at.getBoundingClientRect().top };
  if (a === 'map-view') {
    V.view = d.to;
    V.lift = null;
    V.all = false;
  } else if (a === 'map-day') {
    V.day = d.s && d.s !== V.day ? d.s : null;
    V.find = !!at;
  } else if (a === 'map-muscle') V.muscle = d.k && d.k !== V.muscle ? d.k : null;
  else if (a === 'map-lift') {
    V.lift = V.lift === d.id ? null : d.id;
    V.all = false;
  } else if (a === 'map-go') {
    V.lift = d.id;
    V.all = false;
    V.day = null;
    V.view = d.to;
    V.jump = d.id;
  } else if (a === 'map-all') V.all = !V.all;
  else if (a === 'map-how') V.how = !V.how;
}

// After every redraw: the strip stays where it was left, at first at the latest session, and a jump lands on its exercise.
export function drawn() {
  const el = document.getElementById('map-strip');
  if (el) {
    el.scrollLeft = V.scroll === null ? el.scrollWidth : V.scroll;
    // A session picked in a chart is brought into view in the strip.
    const tile = V.find && el.querySelector('.tile.on');
    if (tile) V.scroll = el.scrollLeft = tile.offsetLeft - (el.clientWidth - tile.offsetWidth) / 2;
    el.addEventListener(
      'scroll',
      () => {
        V.scroll = el.scrollLeft;
      },
      { passive: true }
    );
  }
  V.find = false;
  const same = V.keep && document.getElementById(V.keep.id);
  if (same) window.scrollBy(0, same.getBoundingClientRect().top - V.keep.top);
  V.keep = null;
  const to = V.jump && document.getElementById('ln-' + V.jump);
  V.jump = null;
  if (to) window.scrollTo(0, to.getBoundingClientRect().top + window.scrollY - 12);
}
// Every rule starts with .map, so nothing here reaches the other screens.
// m1 to m3 are the map's own hue, three steps of one purple: how much. Amber is only what is picked or can be tapped, blue is rest and green is better or done.
const CSS = `
.map{display:flex;flex-direction:column;gap:14px;--dim:#7C8593;--m1:#7A3A80;--m2:#BF67C7;--m3:#EFC3F2}
.map .strip{position:relative;display:flex;gap:4px;overflow-x:auto;margin:0 -20px;padding:2px 20px;scrollbar-width:none;overscroll-behavior-x:contain}
.map .strip::-webkit-scrollbar{display:none}
.map .tile{flex:none;width:62px;padding:10px 0 8px;border:1px solid transparent;border-radius:12px;background:var(--card);display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:1px;font-size:12px;color:var(--mut)}
.map .tile svg{margin-bottom:7px}
.map .tile b{color:var(--ink);font-weight:600}
.map .tile span{min-height:15px}
.map .tile.cut{margin-left:14px;position:relative}
.map .tile.cut::before{content:"";position:absolute;left:-10px;top:8px;bottom:8px;width:1px;background:var(--edge)}
.map .tile.low{background:transparent;border:1px dashed var(--edge)}
.map .tile.on{border:1px solid var(--acc)}
.map .mk{fill:var(--ink)}
.map .mk .ring{fill:none;stroke:var(--ink);stroke-width:1.6}
.map .mk[data-none]{fill:var(--dim)}
.map .spark .mk,.map .chart .mk{fill:var(--mut)}
.map .spark .ring,.map .chart .ring{stroke:var(--mut);fill:var(--card)}
.map .spark .mk.now,.map .chart .mk.now{fill:var(--m3)}
.map .spark .mk.pick,.map .chart .mk.pick{fill:var(--acc)}
.map .spark .now .ring,.map .chart .now .ring{stroke:var(--m3)}
.map .spark .pick .ring,.map .chart .pick .ring{stroke:var(--acc)}
.map .spark polyline,.map .chart polyline{fill:none;stroke:var(--edge);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.map .dot1{flex-shrink:0;vertical-align:-1px;margin-right:5px}
.map .when{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:30px;margin-bottom:-4px}
.map .when .mini{margin:-8px -10px -8px 0;color:var(--acc)}
.map .key{display:flex;gap:10px;font-size:12px;color:var(--mut)}
.map .key span{display:flex;align-items:center}
.map .plate{padding:14px 10px 10px}
.map .fig{display:block;width:100%;height:auto;max-height:430px;-webkit-user-select:none;user-select:none}
.map .fig text{fill:var(--mut);font-size:13px}
.map .fig .skin{fill:#2A2F37;stroke:#2A2F37;stroke-width:.8}
.map .mu{cursor:pointer;stroke:#2A2F37;stroke-width:1.1;stroke-linejoin:round}
.map .mu.l0{fill:#20242A;stroke:var(--edge)}
.map .mu.l1{fill:var(--m1)}
.map .mu.l2{fill:var(--m2)}
.map .mu.l3{fill:var(--m3)}
.map .mu.on{stroke:var(--acc);stroke-width:2.4}
.map .scale{display:flex;justify-content:center;gap:12px;font-size:12px;color:var(--mut);padding:2px 0 8px;white-space:nowrap}
.map .scale span{display:flex;align-items:center;gap:5px}
.map .sw{display:inline-block;width:14px;height:14px;border-radius:4px;border:1px solid var(--edge);flex-shrink:0}
.map .sw.l1{border-color:var(--m1);background:var(--m1)}
.map .sw.l2{border-color:var(--m2);background:var(--m2)}
.map .sw.l3{border-color:var(--m3);background:var(--m3)}
.map .index{display:grid;grid-template-columns:1fr 1fr;gap:0 12px;border-top:1px solid var(--line);padding-top:4px}
.map .index button{display:flex;align-items:center;gap:9px;height:44px;padding:0 4px;border:0;background:none;font-size:14px;text-align:left;min-width:0}
.map .index span{flex:1;min-width:0;white-space:nowrap}
.map .plate .note,.map .gaps .note{padding:6px 4px 2px}
.map .mid{text-align:center;padding:4px 0 8px}
.map .head{border-top:1px solid var(--line);padding:4px 4px 0}
.map .head .name{font-size:17px}
.map .weeks{display:flex;align-items:flex-end;gap:6px;padding:0 4px 6px}
.map .weeks div{flex:1 1 0;display:flex;flex-direction:column;align-items:center;gap:4px;font-size:12px;color:var(--mut)}
.map .weeks b{font-weight:600;color:var(--ink)}
.map .weeks i{display:block;width:100%;max-width:24px;min-height:2px;border-radius:4px 4px 0 0;background:#5A626E}
.map .weeks i.now{background:var(--m3)}
.map .weeks span{height:16px;white-space:nowrap}
.map .did button,.map .ln>button{display:flex;align-items:center;gap:10px;width:100%;padding:10px 4px;border:0;border-top:1px solid var(--line);background:none;text-align:left;min-height:54px}
.map .did .name,.map .did .sub,.map .ln .name,.map .ln>button .sub{display:block}
.map .did em{font-style:normal;color:var(--mut);font-weight:500}
.map .lines{padding:0 10px}
.map .ln:first-child>button{border-top:0}
.map .ln.off>button>*{opacity:.45}
.map .ln .grow .name{overflow-wrap:anywhere}
.map .spark{flex-shrink:0}
.map .side{width:58px;flex-shrink:0;text-align:right;font-size:14px;font-weight:600;color:var(--mut)}
.map .did .side{width:auto;display:flex;align-items:center;gap:4px}
.map .soon{display:inline-flex;gap:3px}
.map .soon i{width:7px;height:7px;border-radius:50%;border:1.5px solid var(--edge)}
.map .soon i.on{background:var(--mut);border-color:var(--mut)}
.map .open{display:flex;flex-direction:column;gap:8px;padding:0 4px 12px}
.map .lane{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--mut);min-height:20px}
.map .lane .mini{margin:-14px -8px -14px 0;color:var(--acc)}
.map .chart{display:block;width:100%;height:auto}
.map .chart text{fill:var(--mut);font-size:12px;font-variant-numeric:tabular-nums}
.map .chart .grid{stroke:var(--line);stroke-width:1}
.map .chart .pick{stroke:var(--mut);stroke-width:1}
.map .chart .rep{fill:#5A626E}
.map .chart .rep.pick{fill:var(--acc)}
.map .chart .hit{fill:transparent;cursor:pointer}
.map .open table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.map .open td{padding:6px 0;border-top:1px solid var(--line);vertical-align:top}
.map .open td:first-child{color:var(--mut);white-space:nowrap;padding-right:12px}
.map .open td:last-child{white-space:nowrap;text-align:right;padding-left:8px}
.map .open tr.on td{color:var(--acc)}
.map .how{align-self:flex-start;padding:0 4px}
.map .gaps{display:flex;flex-direction:column}
.map .gap{display:grid;grid-template-columns:38% 1fr 38px;align-items:center;gap:10px;min-height:34px;font-size:13px;line-height:1.25}
.map .gap b{text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.map .axis{position:relative;height:12px}
.map .axis::before{content:"";position:absolute;left:0;right:0;top:5.5px;height:1px;background:var(--edge)}
.map .axis i{position:absolute;top:2px;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:#5A626E;box-shadow:0 0 0 1.5px var(--card)}
.map .axis i.now,.map .axis i.pick{top:0;width:12px;height:12px;margin-left:-6px;background:var(--m3)}
.map .axis i.pick{background:var(--acc)}
.map .gap.foot{min-height:16px;font-size:12px;color:var(--mut)}
.map .gap.foot .axis{display:flex;justify-content:space-between;height:auto}
.map .gap.foot .axis::before{display:none}
@media (max-width:359px){.map .index{gap:0 8px}.map .index button{gap:6px;padding:0 2px;font-size:13px}.map .spark{width:70px;height:auto}.map .side{width:50px;font-size:13px}.map .ln>button,.map .did button{gap:8px}.map .scale{gap:8px}}
`;
if (typeof document !== 'undefined') {
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}
