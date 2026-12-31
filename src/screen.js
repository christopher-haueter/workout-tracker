// A drawn rower's screen, dot by dot, as a slightly crooked photo with a reflection across one row. The demo shows this picture,
// and the same dots went to the three readers whose answers it shows. Nothing here is a real machine's or a person's.
export const LCD = {
  top: '02:04',
  bar: 'Pause',
  rows: [
    ['2910m', '12:02'],
    ['186w', '26spm'],
    ['313', '189 cal']
  ]
};
const G = {
  0: '01110 10001 10011 10101 11001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11111 00010 00100 00010 00001 10001 01110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100',
  ':': '00000 01100 01100 00000 01100 01100 00000',
  m: '00000 00000 11010 10101 10101 10001 10001',
  w: '00000 00000 10001 10001 10101 10101 01010',
  s: '00000 00000 01110 10000 01110 00001 11110',
  p: '00000 00000 11110 10001 11110 10000 10000',
  c: '00000 00000 01110 10000 10000 10001 01110',
  a: '00000 00000 01110 00001 01111 10001 01111',
  l: '01100 00100 00100 00100 00100 00100 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  u: '00000 00000 10001 10001 10001 10011 01101',
  e: '00000 00000 01110 10001 11111 10000 01110',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
  '|': '11011 11011 11011 11011 11011 11011 11011'
};
const LW = 152,
  LH = 196; // dots on the screen
function dots() {
  const on = new Uint8Array(LW * LH);
  const put = (x, y, v) => {
    if (x >= 0 && y >= 0 && x < LW && y < LH) on[y * LW + x] = v;
  };
  const text = (t, x, y, k, v) => {
    for (const ch of t) {
      G[ch].split(' ').forEach((r, j) => {
        for (let i = 0; i < 5; i++)
          if (r[i] === '1') for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) put(x + i * k + a, y + j * k + b, v);
      });
      x += 6 * k;
    }
  };
  const wide = (t, k) => t.length * 6 * k - k;
  text(LCD.top, Math.round((LW - wide(LCD.top, 4)) / 2), 14, 4, 1);
  for (let y = 54; y < 78; y++) for (let x = 6; x < LW - 6; x++) put(x, y, 1);
  text('| ' + LCD.bar, 14, 59, 2, 0);
  LCD.rows.forEach((r, i) => {
    const y = 92 + i * 34;
    text(r[0], 10, y, 2, 1);
    text(r[1], LW - 10 - wide(r[1], 2), y, 2, 1);
    if (i < 2) for (let x = 6; x < LW - 6; x++) put(x, y + 23, 1);
  });
  return on;
}
// The photo: 480 by 640. Each point is traced back through the camera's angle to a dot on the screen, four times over for soft edges.
export function photo(o) {
  const W = 480,
    H = 640,
    S = Object.assign({ glare: 1, x: 28, y: 133, wide: 24, high: 16, lean: -0.32 }, o);
  const on = dots();
  const out = new Uint8ClampedArray(W * H * 4);
  const c = Math.cos(0.052),
    s = Math.sin(0.052);
  const mix = (a, b, t) => a + (b - a) * t;
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      let R = 0,
        Gn = 0,
        B = 0;
      for (let q = 0; q < 4; q++) {
        const dx = px + 0.25 + (q & 1) * 0.5 - W / 2,
          dy = py + 0.25 + (q >> 1) * 0.5 - H / 2;
        const z = 1 + dx * 0.00014 - dy * 0.0001;
        const u = (dx * c + dy * s) / z / 2.56 + LW / 2,
          v = (-dx * s + dy * c) / z / 2.56 + LH / 2;
        const edge = Math.max(-u, u - LW, -v, v - LH); // how far outside the lit area, in dots
        let r, g, b;
        if (edge < 0) {
          const i = Math.floor(u),
            j = Math.floor(v),
            fu = u - i,
            fv = v - j;
          const gap = fu > 0.86 || fv > 0.86 ? 0.8 : 1;
          const lit = 1 - 0.1 * Math.hypot((u - 60) / LW, (v - 50) / LH);
          r = 196 * lit;
          g = 214 * lit;
          b = 200 * lit;
          if (on[j * LW + i]) {
            r = mix(r, 30, 0.93 * gap);
            g = mix(g, 44, 0.93 * gap);
            b = mix(b, 52, 0.93 * gap);
          }
          const du = u - S.x,
            dv = v - S.y,
            a = du * Math.cos(S.lean) + dv * Math.sin(S.lean),
            d = -du * Math.sin(S.lean) + dv * Math.cos(S.lean);
          const w = S.glare * Math.exp(-Math.pow(Math.abs(a) / S.wide, 3) - Math.pow(Math.abs(d) / S.high, 2.4));
          r = mix(r, 250, w);
          g = mix(g, 252, w);
          b = mix(b, 247, w);
        } else if (edge < 5) {
          r = 14;
          g = 16;
          b = 18;
        } else {
          const k = Math.max(0, 1 - (edge - 5) / 60);
          r = 30 + 14 * k;
          g = 32 + 15 * k;
          b = 36 + 16 * k;
        }
        R += r;
        Gn += g;
        B += b;
      }
      const n = (py * W + px) * 4;
      out[n] = R / 4;
      out[n + 1] = Gn / 4;
      out[n + 2] = B / 4;
      out[n + 3] = 255;
    }
  return { w: W, h: H, data: out };
}
