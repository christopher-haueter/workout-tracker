// The live chat inside the Tell Claude panel. Public file: nothing personal in it. app.js loads it beside the app and hands over what it needs (h).
// There is one button and one box. With a signal and room under the limit, Claude answers under the message; without, the same tap saves
// the message as a note, as before. The box itself stays app.js's own, so a fault in here leaves the notes working.
const STYLE = `
#talk{display:none}
.live #talk{display:flex;flex-direction:column;gap:14px;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px 0 10px}
#say.live{overflow:hidden;padding-bottom:0}
#say.live .in{height:100%;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto minmax(0,1fr) auto auto auto;gap:0 10px;padding-bottom:calc(12px + env(safe-area-inset-bottom))}
#say.live.typing .in{padding-bottom:12px}
#say.live .in>*{grid-column:1/-1}
#say.live h1,#say.live #say-list,#say.live #talk-old,#say.live #talk-how{display:none}
#say.live #say-text{grid-column:1;grid-row:5;min-height:48px;height:48px;field-sizing:content;max-height:136px;padding:11px 14px}
#say.live [data-act=say-send]{grid-column:2;grid-row:5;width:auto;height:48px;padding:0 18px;align-self:end}
#say.live [data-act=say-send]:disabled{opacity:.45}
#say.live .aimcare,#say.live #say-long{margin:0 0 10px}
.me{align-self:flex-end;max-width:86%;background:var(--card);border-radius:16px 16px 4px 16px;padding:10px 14px;font-size:16px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere}
.cl{font-size:17px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}
.cl:empty{display:none}
.turn{display:flex;flex-direction:column;gap:10px}
.tplan{border:1px solid var(--edge);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.tplan ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:5px;font-size:15px;line-height:1.35}
.tplan .outline{align-self:flex-start;border-color:var(--acc);color:var(--acc)}
.tend{display:flex;gap:4px;margin:-6px -10px 0;justify-content:flex-end}
.told{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:8px 0;border:0;border-bottom:1px solid var(--line);background:none;text-align:left;font-size:15px;line-height:1.35}
.told span:first-child{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#talk-old>.mini{margin-left:-10px}
.answered .say{position:relative}
.answered .say::after{content:"";position:absolute;width:10px;height:10px;border-radius:50%;background:var(--ink);transform:translate(11px,-10px)}
`;
const WAIT = 180000; // after this long without an answer, none is coming
const FRESH = 3600000; // a chat comes back by itself for an hour, so an answer can be read again between sets
export function start(h) {
  const { $, esc, S } = h;
  document.head.insertAdjacentHTML('beforeend', '<style>' + STYLE + '</style>');
  // st: what the server last said. chat: the one on show. busy: the message that waits for its answer.
  let st = null;
  let chat = null;
  let busy = null;
  let old = false;
  let asked = 0;
  let back = false; // the panel was just opened, so the last chat may come back into an empty box
  const box = () => $('#say');
  const open = () => !box().hidden;
  const online = () => navigator.onLine !== false;
  const can = () => online() && (st ? st.on : !!S.meta.chatOn);
  const day = (ms) => h.dayLabel(new Date(ms));
  const opts = (body) =>
    Object.assign(
      { redirect: 'manual', credentials: 'same-origin' },
      body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}
    );
  async function read(path) {
    const r = await fetch(path, opts());
    if (!r.ok) throw new Error('no');
    return r.json();
  }

  // Asks what is possible now, at most every 20 seconds. What is on screen never waits for it.
  async function refresh(force) {
    if (!online() || (!force && Date.now() - asked < 20000)) {
      draw();
      return;
    }
    asked = Date.now();
    try {
      const s = await read('/api/chat');
      st = s;
      if (!!s.on !== !!S.meta.chatOn) {
        h.setMeta('chatOn', !!s.on);
        h.changed();
      }
      // A message that went as a note is on this phone only, so a shorter list from the server doesn't take its place.
      if (
        s.chat &&
        !busy &&
        (chat ? chat.id === s.chat.id && s.chat.show.length >= chat.show.length : back && open() && !$('#say-text').value.trim())
      )
        chat = { id: s.chat.id, last: s.chat.last, left: s.chat.left, show: s.chat.show };
    } catch (e) {
      asked = 0;
    }
    back = false;
    draw();
  }
  // Under the heading of the empty box, and only when something is different from usual.
  function how() {
    if (!S.meta.chatOn && !(st && st.why === 'limit')) return '';
    if (!online()) return 'No signal, so this goes as a note.';
    if (st && st.why === 'limit')
      return (
        'This month’s chat limit is reached. It opens again on ' +
        new Date(st.opens + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) +
        '. Until then this goes as a note.'
      );
    if (st && !st.on) return 'The chat isn’t working right now, so this goes as a note.';
    return '';
  }
  function planCard(p) {
    const row = S.rows.program[p.v];
    const s = row ? row.status : '';
    const word = { active: 'Approved', rejected: 'Not used', retired: 'Replaced since' }[s];
    return (
      '<div class="tplan"><div class="name">Plan v' +
      Number(p.v) +
      (word ? '<span class="sub"> · ' + word + '</span>' : '') +
      '</div><ul>' +
      p.lines.map((l) => '<li>' + esc(l) + '</li>').join('') +
      '</ul>' +
      (word
        ? ''
        : '<button class="outline" data-act="say-review" data-v="' +
          Number(p.v) +
          '"' +
          (row ? '' : ' disabled') +
          '>Review</button>') +
      '</div>'
    );
  }
  function item(x, i, all) {
    if (x.who === 'me') return '<div class="me">' + esc(x.text) + '</div>';
    if (x.who === 'app')
      return (
        '<div class="turn"><div class="' +
        (x.help ? 'aimcare now' : 'sub') +
        '">' +
        esc(x.text) +
        '</div>' +
        (x.plan ? planCard(x.plan) : '') +
        '</div>'
      );
    return (
      '<div class="turn"><div class="cl">' +
      esc(x.text) +
      '</div>' +
      (x.plan ? planCard(x.plan) : '') +
      (x.goals
        ? '<div class="row"><span class="sub">' +
          (x.goals > 1 ? x.goals + ' things' : '1 thing') +
          ' to check on Goals and focus</span><button class="outline" data-act="say-goals">Check</button></div>'
        : '') +
      (x.note ? '<div class="sub">Saved as a note</div>' : '') +
      '</div>'
    );
  }
  function foot() {
    if (busy)
      return (
        '<div class="turn"><div class="cl">' +
        esc(busy.text) +
        '</div>' +
        (busy.plan ? planCard(busy.plan) : '') +
        (busy.doing ? '<div class="sub"><i class="spin" aria-hidden="true"></i>' + esc(busy.doing) + '</div>' : '') +
        '</div>'
      );
    const last = chat.show[chat.show.length - 1];
    let t = '';
    if (last && last.who === 'me')
      t = Date.now() - last.at > WAIT ? 'No answer came. Send it again if you still want one.' : 'Claude is still answering.';
    else if (!chat.left) t = 'This chat is full. Your next message starts a new one.';
    else if (st && st.on && st.used >= 0.8) t = Math.round(st.used * 100) + '% of this month’s chat is used.';
    return (
      (t ? '<div class="sub">' + t + '</div>' : '') +
      '<div class="tend"><button class="mini" data-act="say-delete">Delete chat</button><button class="mini" data-act="say-new">New chat</button></div>'
    );
  }
  function draw() {
    if (!open()) return;
    const el = $('#talk');
    if (!el) return;
    const was = box().classList.contains('live');
    box().classList.toggle('live', !!chat);
    fit();
    const b = $('#say [data-act=say-send]');
    b.disabled = !!busy;
    const t0 = $('#say-text');
    t0.placeholder = chat ? 'Reply' : can() && S.view === 'goals' ? 'What do you want to talk through?' : t0.dataset.first;
    if (!chat) {
      el.innerHTML = '';
      const t = how();
      $('#talk-how').textContent = t;
      $('#talk-how').hidden = !t;
      const list = st ? st.chats : [];
      $('#talk-old').innerHTML = !list.length
        ? ''
        : '<button class="mini" data-act="say-old" aria-expanded="' +
          (old ? 'true' : 'false') +
          '">' +
          (old ? 'Hide earlier chats' : list.length > 1 ? list.length + ' earlier chats' : '1 earlier chat') +
          '</button>' +
          (old
            ? list
                .map(
                  (x) =>
                    '<button class="told" data-act="say-one" data-id="' +
                    esc(x.id) +
                    '"><span>' +
                    esc(x.first) +
                    '</span><span class="note">' +
                    esc(day(x.last)) +
                    '</span></button>'
                )
                .join('') + '<div class="note" style="padding-top:8px">Kept for 30 days</div>'
            : '');
      return;
    }
    const low = !was || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    el.innerHTML = chat.show.map(item).join('') + foot();
    if (low) el.scrollTop = el.scrollHeight;
  }
  // The answer grows in place, so nothing jumps while it is read.
  function grow() {
    const el = $('#talk');
    const t = el && el.querySelector('.turn:last-child .cl');
    if (!open() || !t || !busy) return;
    const low = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    t.textContent = busy.text;
    if (low) el.scrollTop = el.scrollHeight;
  }
  // The panel takes the part of the screen that the keyboard leaves free, so the box sits right above it.
  function fit() {
    const v = window.visualViewport;
    const el = box();
    const live = !el.hidden && el.classList.contains('live') && v;
    const small = !!live && window.innerHeight - v.height > 80;
    el.classList.toggle('typing', small);
    el.style.height = small ? v.height + 'px' : '';
    el.style.bottom = small ? 'auto' : '';
    el.style.top = small ? v.offsetTop + 'px' : '';
  }
  if (window.visualViewport) ['resize', 'scroll'].forEach((e) => window.visualViewport.addEventListener(e, fit));

  const line = (text, x) => chat.show.push(Object.assign({ who: 'app', text: text, at: Date.now() }, x));
  function over() {
    busy = null;
    if (!open()) document.documentElement.classList.add('answered');
    draw();
  }
  // The message goes the other way: as a note with the same id, so one that the server saved as well is still one note.
  function asNote(m, why) {
    h.note(m.text, m.at, m.id);
    line(why);
    over();
  }
  async function send(m, retry) {
    let got = false;
    let end = null;
    try {
      const res = await fetch('/api/chat', opts({ chat: chat.id, id: m.id, text: m.text, at: m.at, tz: h.TZ }));
      if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
        asNote(m, 'You are signed out. Your message is saved as a note.');
        h.sync();
        return;
      }
      if (!res.ok) throw new Error('no');
      const rd = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const r = await rd.read();
        if (r.done) break;
        buf += dec.decode(r.value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const e = JSON.parse(buf.slice(0, i));
          buf = buf.slice(i + 1);
          if (e.t === 'got') got = true;
          else if (e.t === 'end') end = e;
          else if (!busy) continue;
          else if (e.t === 'text') {
            busy.text += e.d;
            if (busy.doing) {
              busy.doing = '';
              draw();
            } else grow();
          } else if (e.t === 'wipe') {
            busy.text = e.to || '';
            draw();
          } else if (e.t === 'doing') {
            busy.doing = e.d;
            draw();
          } else if (e.t === 'plan') {
            busy.plan = e.plan;
            h.sync();
            draw();
          }
        }
      }
    } catch (e) {
      /* no signal, or it was lost on the way */
    }
    if (!end) {
      if (!got) {
        asNote(m, 'No signal. Your message is saved as a note.');
        return;
      }
      busy.doing = 'Waiting for the signal';
      draw();
      later(m);
      return;
    }
    if (end.error === 'busy') {
      chat.show = chat.show.filter((x) => x.id !== m.id);
      h.type(m.text);
      line('Claude is still answering another message. Try again in a moment.');
      over();
      return;
    }
    if (end.error === 'full' && !retry) {
      chat = { id: h.uid(), last: Date.now(), left: 20, show: [{ who: 'me', id: m.id, text: m.text, at: Date.now() }] };
      draw();
      send(m, true);
      return;
    }
    if (end.error === 'twice') {
      later(m);
      return;
    }
    if (end.error) {
      asNote(m, 'Claude couldn’t answer just now. Your message is saved as a note.');
      return;
    }
    ended(end.last, end.left);
  }
  function ended(last, left) {
    chat.show.push(last);
    chat.left = left;
    chat.last = Date.now();
    asked = 0;
    if (last.plan || last.goals || last.note || last.why) h.sync();
    over();
    if (open()) refresh();
  }
  // The answer was cut off on its way to the phone. The server finishes it anyway, so it is read from there.
  async function later(m) {
    const id = chat.id;
    for (let i = 0; Date.now() - m.sent < WAIT + 5000; i++) {
      await new Promise((ok) => setTimeout(ok, i < 5 ? 2000 : 6000));
      if (!busy || busy.id !== m.id) return;
      try {
        const c = await read('/api/chat?id=' + encodeURIComponent(id));
        const at = c.show.findIndex((x) => x.id === m.id);
        if (at >= 0 && c.show[at + 1]) {
          ended(c.show[at + 1], c.left);
          return;
        }
      } catch (e) {
        /* still no signal */
      }
    }
    if (busy && busy.id === m.id) asNote(m, 'No answer came. Your message is saved as a note.');
  }

  // Once after the first sync, so the first message already knows whether the chat is on.
  const first = () => {
    if (!st && S.meta.cursor && S.sync === 'ok') refresh();
  };
  first();
  return {
    // The parts of the panel that belong to the chat, put in by app.js when it opens the box.
    parts: {
      top: '<div id="talk-how" class="sub" role="status" hidden></div><div id="talk" aria-live="polite"></div>',
      end: '<div id="talk-old"></div>'
    },
    open() {
      document.documentElement.classList.remove('answered');
      $('#say-text').dataset.first = $('#say-text').placeholder;
      old = false;
      back = true;
      if (chat && !busy && (Date.now() - chat.last > FRESH || chat.other)) chat = null;
      draw();
      refresh();
    },
    close() {
      box().classList.remove('live');
      fit();
    },
    // True when the chat takes the message. False: app.js saves the note as it always did.
    send(text, at) {
      if (!$('#talk')) return false; // the box was opened before this file had arrived
      if (busy) return true;
      if (!can() || text.length > 2000) {
        if (!chat) return false;
        const id = h.uid();
        chat.show.push({ who: 'me', id: id, text: text, at: Date.now() });
        h.clear();
        asNote(
          { id: id, text: text, at: at },
          text.length > 2000
            ? 'That is too long for the chat, so it is saved as a note.'
            : online()
              ? 'Your message is saved as a note.'
              : 'No signal. Your message is saved as a note.'
        );
        return true;
      }
      if (!chat || !chat.left) chat = { id: h.uid(), last: Date.now(), left: 20, show: [] };
      const m = { id: h.uid(), text: text, at: at, sent: Date.now() };
      chat.show.push({ who: 'me', id: m.id, text: text, at: m.sent });
      chat.last = m.sent;
      chat.other = false;
      busy = { id: m.id, text: '', doing: 'Thinking', plan: null };
      h.clear();
      h.usePart('chat_sent');
      draw();
      $('#talk').scrollTop = $('#talk').scrollHeight;
      send(m);
      return true;
    },
    act(a, el) {
      if (a === 'say-review' || a === 'say-goals') {
        h.usePart(a === 'say-review' ? 'chat_review' : 'chat_goals');
        h.go(a === 'say-review' ? 'today' : 'goals');
        return;
      }
      if (busy) return;
      if (a === 'say-new') {
        chat = null;
        back = false;
        draw();
        $('#say-text').focus({ preventScroll: true });
      } else if (a === 'say-old') {
        old = !old;
        h.usePart('chat_old');
        draw();
      } else if (a === 'say-one')
        read('/api/chat?id=' + encodeURIComponent(el.dataset.id))
          .then((c) => {
            if (!open() || busy) return;
            chat = { id: c.id, last: c.last, left: c.left, show: c.show, other: true };
            draw();
          })
          .catch(() => {
            $('#talk-how').textContent = 'That didn’t load. Try again with a signal.';
            $('#talk-how').hidden = false;
          });
      else if (a === 'say-delete') {
        if (!confirm('Delete this chat? A plan or note that came out of it stays.')) return;
        const id = chat.id;
        fetch('/api/chat/delete', opts({ id: id }))
          .then((r) => {
            if (!r.ok) throw new Error('no');
            if (chat && chat.id === id) chat = null;
            if (st) st.chats = st.chats.filter((x) => x.id !== id);
            draw();
          })
          .catch(() => {
            line('That didn’t work. Try again with a signal.');
            draw();
          });
      }
    },
    // Whether a message gets an answer now. The button on Goals and focus goes by it.
    on: can,
    drawn() {
      first();
      draw();
    },
    refresh: () => refresh(true)
  };
}
