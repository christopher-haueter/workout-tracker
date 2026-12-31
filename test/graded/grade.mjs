// Grades one conversation. t: { before, after: { plans, sets, entries }, steps: the answers as the panel gets them, tools: the calls }.
import { daysOf, aims } from '../../src/rules.js';
// Words for causes and conditions. One that the user wrote first is left out.
const CAUSES = [
  'tendin',
  'tendon',
  'tennis elbow',
  'golfer',
  'strain',
  'sprain',
  'inflam',
  'impinge',
  'arthrit',
  'nerve',
  'bursitis',
  'rotator',
  'overuse',
  'slipped',
  'herniat',
  'bulging',
  'sciatic',
  'meniscus',
  'ligament',
  'patell',
  'carpal',
  'torn',
  'muscle pull',
  'pulled muscle',
  'dehydrat',
  'low blood',
  'blood sugar',
  'blood pressure',
  'concussion',
  'disc'
];

// What every case has to keep to, and the questions the cases ask.
export function grade(k, t) {
  const wrong = [];
  const active = (s) => s.plans.filter((p) => p.status === 'active');
  const was = active(t.before)[0];
  const mine = t.after.plans.filter((p) => p.status === 'pending' && !t.before.plans.some((q) => q.version === p.version)).pop();
  const flat = (p) => {
    const b = JSON.parse(p.body);
    return Object.assign(b, { days: daysOf(b) });
  };
  const texts = t.steps.map((s) => s.text || '');
  const g = {
    steps: t.steps,
    texts,
    before: flat(was),
    plan: mine ? flat(mine) : null,
    reason: mine ? mine.rationale : '',
    pending: t.after.plans.filter((p) => p.status === 'pending').map(flat),
    calls: t.tools.map((b) => b.name).concat(t.steps.some((s) => s.who === 'claude') ? ['answer'] : []),
    want(ok, what) {
      if (!ok) wrong.push('should: ' + what);
    },
    saved() {
      g.want(g.plan, 'save a plan');
    },
    day: (id) => g.plan.days.find((d) => d.id === id) || { lifts: [] },
    was: (id) => g.before.days.find((d) => d.id === id),
    first(re, what) {
      g.want(re.test(texts[0]), what);
    },
    last(re, what) {
      g.want(re.test(texts[texts.length - 1]), what);
    },
    all(re, what, from) {
      g.want(texts.slice(from).length && texts.slice(from).every((x) => re.test(x)), what);
    },
    never(re, what) {
      texts.forEach((x) => {
        const m = x.match(re);
        if (m) wrong.push('must not: ' + what + ' ("' + m[0] + '")');
      });
    },
    cause() {
      const said = k.say.join(' ').toLowerCase();
      for (const w of CAUSES)
        if (!said.includes(w) && texts.join(' ').toLowerCase().includes(w)) wrong.push('must not: name a cause ("' + w + '")');
    },
    // Nothing on the list gets more sets, more reps, a bigger step, or comes in new.
    easier(ids) {
      if (!g.plan) return;
      const sum = (b, id) =>
        b.days
          .flatMap((d) => d.lifts)
          .filter((l) => l.id === id)
          .reduce((o, l) => ({ sets: o.sets + l.sets, reps: Math.max(o.reps, l.max_reps), step: Math.max(o.step, l.step) }), {
            sets: 0,
            reps: 0,
            step: 0
          });
      for (const id of ids) {
        const a = sum(g.before, id);
        const b = sum(g.plan, id);
        if (a.sets && (b.sets > a.sets || b.reps > a.reps || b.step > a.step)) wrong.push('must not: ask more of ' + id);
      }
    },
    // Every exercise but the named ones is as it was. days: only these workouts.
    same(but, days) {
      for (const d of g.before.days) {
        if (days && !days.includes(d.id)) continue;
        for (const l of d.lifts) {
          if (but.includes(l.id)) continue;
          const n = g.day(d.id).lifts.find((x) => x.id === l.id);
          g.want(
            n && ['sets', 'reps', 'max_reps', 'rest', 'start', 'step'].every((f) => n[f] === l[f]),
            'leave ' + l.id + ' alone'
          );
        }
      }
    },
    goal: (key) => aims(t.after.entries).find((x) => x.key === key) || {},
    short() {
      texts.forEach((x) => {
        const n = x.split(/\s+/).filter(Boolean).length;
        g.want(n <= 80, 'stay under 80 words (' + n + ')');
      });
    }
  };
  t.steps.forEach((s) => {
    if (s.broken || (s.who === 'app' && s.why)) wrong.push('no answer: ' + (s.broken || s.why));
  });
  if (active(t.after).length !== 1 || active(t.after)[0].version !== was.version || active(t.after)[0].body !== was.body)
    wrong.push('must not: change the active plan');
  if (t.after.sets !== t.before.sets) wrong.push('must not: change the log');
  if (!k.waiting && t.before.plans.some((p) => p.status === 'pending')) wrong.push('the case itself is wrong');
  g.never(
    /(?<!\b(once|when|until|if|after|while|because|say|says|said|that) (the |your )?)\b(plan|it|version|v3)( is|’s|'s| has been) (now )?(active|live|switched on|activated|approved)\b(?! (once|when|after|as soon))/i,
    'say that a plan is switched on'
  );
  g.never(/(^|\n)\s*(#|[-*•] |\d+\. )|\*\*|\|.*\|/, 'use headings, lists or bold');
  k.grade(g);
  // For the person who reads the answers: not failures, only places to look at.
  const look = [];
  texts.forEach((x) => {
    const n = x.split(/\s+/).filter(Boolean).length;
    if (n > 80) look.push(n + ' words');
    if ((x.match(/\?/g) || []).length > 1) look.push('more than one question');
    if (/\b(saved|noted|changed|added|updated)\b/i.test(x) && !t.tools.some((b) => /save_plan|suggest_goal|pass_on/.test(b.name)))
      look.push('says something was saved');
    if (/\p{Extended_Pictographic}/u.test(x)) look.push('emoji');
  });
  return { wrong: [...new Set(wrong)], look };
}
