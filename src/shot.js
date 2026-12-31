// The rower's screen from a photo: fit a box to the screen, let the server read it, check the numbers beside the photo, save.
// app.js loads this file when a photo is taken. Without it, or offline, the numbers are typed in. The photo is never stored:
// only what is inside the box leaves the phone, redrawn, so the place and time a camera adds are gone.
const CSS =
  '#shot{position:fixed;inset:0;z-index:5;overflow-y:auto;overscroll-behavior:contain;background:var(--bg);padding:env(safe-area-inset-top) 0 calc(24px + env(safe-area-inset-bottom))}' +
  '#shot .in{max-width:480px;margin:0 auto;padding:6px 20px;display:flex;flex-direction:column;gap:14px}' +
  '#shot h1{text-wrap:balance}' +
  '.sh-pic{position:relative;margin:0 auto;overflow:hidden;border-radius:14px;touch-action:none;-webkit-user-select:none;user-select:none}' +
  '.sh-pic canvas,.sh-crop canvas{display:block}' +
  '.sh-box{position:absolute;box-shadow:0 0 0 3000px rgba(8,9,11,.72)}' +
  '.sh-box i{position:absolute;width:52px;height:52px;margin:-14px;touch-action:none}' +
  '.sh-box i::before{content:"";position:absolute;inset:12px;border:0 solid var(--acc)}' +
  '.sh-box .a{left:0;top:0}.sh-box .a::before{border-width:4px 0 0 4px}' +
  '.sh-box .b{right:0;top:0}.sh-box .b::before{border-width:4px 4px 0 0}' +
  '.sh-box .c{left:0;bottom:0}.sh-box .c::before{border-width:0 0 4px 4px}' +
  '.sh-box .d{right:0;bottom:0}.sh-box .d::before{border-width:0 4px 4px 0}' +
  '.sh-crop{display:flex;justify-content:center}.sh-crop canvas{border-radius:10px;max-width:100%}' +
  '.sh-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));background:var(--card);border-radius:14px;overflow:hidden}' +
  '.sh-grid label{display:flex;flex-direction:column;gap:2px;padding:10px 14px;min-width:0;border-bottom:1px solid var(--line)}' +
  '.sh-grid label:nth-child(odd){border-right:1px solid var(--line)}.sh-grid label:nth-child(n+3){border-bottom:0}' +
  '.sh-grid input{width:100%;height:44px;border:0;border-bottom:2px solid transparent;background:none;color:var(--ink);font:inherit;font-size:30px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.01em;padding:0;border-radius:0}' +
  '.sh-grid input:focus{outline:0;border-bottom:2px solid var(--acc)}.sh-grid .gap input{border-bottom:2px dashed var(--acc)}.sh-grid .bad input{color:var(--acc)}' +
  '.sh-grid input::placeholder{color:var(--edge)}' +
  '.sh-line{font-size:15px;line-height:1.4;color:var(--mut);min-height:21px}.sh-line.ask{color:var(--ink)}' +
  '#shot .outline{height:52px;border-radius:14px}';
// In the order the machine shows them: metres and time, then watts and strokes a minute.
const PARTS = [
  ['m', 'Metres', 30000],
  ['t', 'Time', 14400],
  ['w', 'Watts', 1500],
  ['spm', 'Strokes a minute', 99]
];
const SAY = {
  unclear: 'I couldn’t read this one. Type it in, or get closer.',
  offline: 'No connection. Type it in.',
  signin: 'You’re signed out. Type it in.',
  used_up: 'No photo readings left today. Type it in.',
  failed: 'Reading didn’t work. Type it in.'
};
const two = (n) => (n < 10 ? '0' : '') + n;
export const asTime = (s) => (s > 0 ? Math.floor(s / 60) + ':' + two(s % 60) : '');
// 9:30 and 930 both mean nine minutes thirty: the iPhone's number pad has no colon.
export function toSeconds(v) {
  const t = String(v)
    .trim()
    .match(/^(?:(\d{1,3})[:.,])?(\d{1,5})$/);
  if (!t) return NaN;
  if (t[1] !== undefined) return t[2].length === 2 && Number(t[2]) < 60 ? Number(t[1]) * 60 + Number(t[2]) : NaN;
  const s = Number(t[2].slice(-2));
  return t[2].length > 2 && s < 60 ? Number(t[2].slice(0, -2)) * 60 + s : NaN;
}
// The lit screen is a bright block with the dark housing around it. Looks for the best filled upright one; no find gives a box in the middle.
export function findScreen(px, w, h) {
  const lum = new Uint8Array(w * h);
  let top = 0;
  for (let i = 0; i < w * h; i++) {
    lum[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
    if (lum[i] > top) top = lum[i];
  }
  let best = null;
  for (const cut of [0.45, 0.55, 0.65, 0.75, 0.85]) {
    const seen = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || lum[s] < top * cut) continue;
      const todo = [s];
      seen[s] = 1;
      let n = 0,
        x0 = w,
        x1 = 0,
        y0 = h,
        y1 = 0;
      while (todo.length) {
        const i = todo.pop(),
          x = i % w,
          y = (i - x) / w;
        n++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
          if (j >= 0 && j < w * h && !seen[j] && lum[j] >= top * cut) {
            seen[j] = 1;
            todo.push(j);
          }
      }
      const bw = x1 - x0 + 1,
        bh = y1 - y0 + 1,
        area = (bw * bh) / (w * h),
        fill = n / (bw * bh),
        shape = bw / bh;
      if (area < 0.03 || area > 0.85 || fill < 0.6 || shape < 0.35 || shape > 1.15) continue;
      const edges = (x0 === 0) + (y0 === 0) + (x1 === w - 1) + (y1 === h - 1);
      const score = fill * Math.sqrt(area) * (edges ? 0.3 : 1);
      if (!best || score > best.score) best = { score: score, x: x0 / w, y: y0 / h, w: bw / w, h: bh / h };
    }
  }
  if (!best) return { x: 0.15, y: 0.12, w: 0.7, h: 0.76 };
  const mx = best.w * 0.04,
    my = best.h * 0.03,
    x = Math.max(0, best.x - mx),
    y = Math.max(0, best.y - my);
  return { x: x, y: y, w: Math.min(1 - x, best.w + 2 * mx), h: Math.min(1 - y, best.h + 2 * my) };
}
async function load(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
const scaled = (src, b, max) => {
  const k = Math.min(max / Math.max(b.w, b.h), 1.5);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(b.w * k));
  c.height = Math.max(1, Math.round(b.h * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
  return c;
};
// file: the photo, or null to change the numbers by hand. o: saved values, send(image), save(values), again(), closed().
export async function open(file, o) {
  if (document.getElementById('shot')) return;
  if (!document.getElementById('shot-css'))
    document.head.insertAdjacentHTML('beforeend', '<style id="shot-css">' + CSS + '</style>');
  document.body.insertAdjacentHTML(
    'beforeend',
    '<section id="shot" role="dialog" aria-modal="true" aria-label="Rowing numbers"><div class="in"><button class="back">‹ Workout</button><h1 class="small" tabindex="-1"></h1><div class="sh-body"></div></div></section>'
  );
  const el = document.getElementById('shot');
  const q = (s) => el.querySelector(s);
  const body = q('.sh-body');
  body.style.cssText = 'display:flex;flex-direction:column;gap:14px';
  let pic = null,
    on = true;
  const close = () => {
    if (!on) return;
    on = false;
    if (pic) pic.width = pic.height = 0;
    pic = null;
    document.removeEventListener('keydown', key);
    el.remove();
    o.closed();
  };
  const key = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', key);
  q('.back').onclick = close;
  const title = (t) => {
    q('h1').textContent = t;
  };

  function form(crop, vals, line, reading) {
    title(reading ? 'Reading the screen' : crop ? 'Check the numbers' : 'Rowing numbers');
    body.innerHTML =
      (crop ? '<div class="sh-crop"></div>' : '') +
      '<div class="sh-grid">' +
      PARTS.map(
        (p) =>
          '<label data-k="' +
          p[0] +
          '"><span class="sub">' +
          p[1] +
          '</span><input inputmode="numeric" autocomplete="off" maxlength="6" placeholder="–"></label>'
      ).join('') +
      '</div><div class="sh-line" role="status"></div><button class="primary">Save</button>' +
      (crop ? '<button class="outline">New photo</button>' : '');
    if (crop) {
      const k = Math.min(
        1,
        (Math.min(480, window.innerWidth) - 40) / crop.width,
        Math.max(200, window.innerHeight * 0.42) / crop.height
      );
      crop.style.width = Math.round(crop.width * k) + 'px';
      q('.sh-crop').append(crop);
    }
    const box = (k) => q('[data-k="' + k + '"]');
    PARTS.forEach((p) => {
      const l = box(p[0]),
        i = l.querySelector('input');
      i.value = p[0] === 't' ? asTime(vals.t) : vals[p[0]] || '';
      i.disabled = !!reading;
      if (reading) i.placeholder = '…';
      const mark = () => {
        l.classList.toggle('gap', !!crop && !reading && !i.value);
        l.classList.remove('bad');
      };
      mark();
      i.oninput = mark;
      if (p[0] === 't')
        i.onblur = () => {
          const s = toSeconds(i.value);
          if (s > 0) i.value = asTime(s);
        };
    });
    const l = q('.sh-line');
    l.textContent = line || '';
    l.classList.toggle('ask', !!line && !reading);
    const b = q('.primary');
    b.disabled = !!reading;
    if (reading) b.innerHTML = '<span class="spin"></span>Reading';
    b.onclick = () => {
      const out = {};
      let wrong = null;
      PARTS.forEach((p) => {
        const i = box(p[0]).querySelector('input'),
          v = i.value.trim();
        if (!v) return;
        const n = p[0] === 't' ? toSeconds(v) : /^\d+$/.test(v) ? Number(v) : NaN;
        if (n > 0 && n <= p[2]) out[p[0]] = n;
        else {
          box(p[0]).classList.add('bad');
          wrong = wrong || [i, p];
        }
      });
      if (wrong) {
        l.textContent =
          wrong[1][0] === 't' ? 'Time is minutes and seconds, like 9:30.' : wrong[1][1] + ' can’t be ' + wrong[0].value + '.';
        l.classList.add('ask');
        wrong[0].focus();
        return;
      }
      o.save(out);
      close();
    };
    if (crop)
      q('.outline').onclick = () => {
        close();
        o.again();
      };
  }

  if (!file) {
    form(null, o.saved, '');
    q('h1').focus();
    return;
  }
  title('Fit the box to the screen');
  try {
    pic = await load(file);
  } catch (e) {
    pic = null;
  }
  if (!on) return;
  if (!pic) {
    form(null, o.saved, 'That photo didn’t open. Type it in.');
    return;
  }
  const small = scaled(pic, { x: 0, y: 0, w: pic.width, h: pic.height }, 140);
  let b = findScreen(
    small.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, small.width, small.height).data,
    small.width,
    small.height
  );
  const W = Math.min(480, window.innerWidth) - 40,
    k = Math.min(W / pic.width, Math.max(240, window.innerHeight - 230) / pic.height),
    w = Math.round(pic.width * k),
    h = Math.round(pic.height * k);
  body.innerHTML =
    '<div class="sh-pic" style="width:' +
    w +
    'px;height:' +
    h +
    'px"><div class="sh-box"><i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i></div></div><button class="primary">Read the numbers</button>';
  const view = document.createElement('canvas'),
    d = Math.min(3, window.devicePixelRatio || 1);
  view.width = w * d;
  view.height = h * d;
  view.style.width = w + 'px';
  view.style.height = h + 'px';
  view.getContext('2d').drawImage(pic, 0, 0, view.width, view.height);
  q('.sh-pic').prepend(view);
  const draw = () => {
    q('.sh-box').style.cssText = 'left:' + b.x * w + 'px;top:' + b.y * h + 'px;width:' + b.w * w + 'px;height:' + b.h * h + 'px';
  };
  draw();
  let drag = null;
  q('.sh-box').onpointerdown = (e) => {
    if (e.target.tagName !== 'I') return;
    e.preventDefault();
    e.target.setPointerCapture(e.pointerId);
    drag = { c: e.target.className, x: e.clientX, y: e.clientY, b: Object.assign({}, b) };
  };
  q('.sh-box').onpointermove = (e) => {
    if (!drag) return;
    const min = 0.08,
      s = drag.b,
      dx = (e.clientX - drag.x) / w,
      dy = (e.clientY - drag.y) / h,
      fit = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const left = drag.c === 'a' || drag.c === 'c',
      up = drag.c === 'a' || drag.c === 'b';
    const x0 = left ? fit(s.x + dx, 0, s.x + s.w - min) : s.x,
      x1 = left ? s.x + s.w : fit(s.x + s.w + dx, s.x + min, 1);
    const y0 = up ? fit(s.y + dy, 0, s.y + s.h - min) : s.y,
      y1 = up ? s.y + s.h : fit(s.y + s.h + dy, s.y + min, 1);
    b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    draw();
  };
  q('.sh-box').onpointerup = q('.sh-box').onpointercancel = () => {
    drag = null;
  };
  q('.primary').onclick = async () => {
    const crop = scaled(pic, { x: b.x * pic.width, y: b.y * pic.height, w: b.w * pic.width, h: b.h * pic.height }, 900);
    pic.width = pic.height = 0; // the rest of the photo is not needed any more
    let data = '';
    for (const n of [0.85, 0.7, 0.5, 0.3]) {
      data = crop.toDataURL('image/jpeg', n);
      if (data.length <= 390000) break;
    }
    form(crop, {}, '', true);
    const r = navigator.onLine === false ? { error: 'offline' } : await o.send(data);
    if (!on) return;
    const v = r.values || {},
      n = PARTS.filter((p) => v[p[0]] > 0).length;
    form(
      crop,
      v,
      r.error
        ? SAY[r.error] || SAY.failed
        : !n
          ? SAY.unclear
          : n < PARTS.length
            ? 'Fill in what I couldn’t read.'
            : 'Same as in the photo?'
    );
  };
}
