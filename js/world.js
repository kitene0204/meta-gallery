// 위에서 내려다보는 전시관 세상. 광장에는 전시관 문, 전시관 안에는 작품이 걸려 있습니다.
const SPEED = 260;
const FRAMES = { wood: '#8b5a2b', gold: '#d4a017', sky: '#4aa3df', pink: '#e86a92', leaf: '#4f9d69', night: '#2f2a4a' };
export const frameColor = (k) => FRAMES[k] || FRAMES.wood;
export const frameKeys = Object.keys(FRAMES);

export function createWorld(canvas, { urlOf, onOpenWork, onHall, onMove }) {
  const ctx = canvas.getContext('2d');
  const images = new Map();
  const peers = new Map();
  const keys = new Set();
  const me = { x: 0, y: 0, name: '', face: '🐻', say: '', sayUntil: 0 };
  let data = { halls: [], works: [] };
  let hall = null; // null = 광장
  let target = null, pending = null, size = { w: 900, h: 700 }, spots = [], last = 0, sent = 0, alive = true;

  function image(src) {
    let im = images.get(src);
    if (!im) { im = new Image(); im.src = src; images.set(src, im); }
    return im.complete && im.naturalWidth ? im : null;
  }

  function layout() {
    spots = [];
    if (!hall) {
      const cols = Math.min(4, Math.max(1, data.halls.length));
      const rows = Math.ceil(data.halls.length / cols);
      size = { w: Math.max(900, cols * 260 + 80), h: rows * 250 + 320 };
      const left = (size.w - cols * 260) / 2;
      data.halls.forEach((h, i) => spots.push({
        kind: 'door', hall: h, x: left + (i % cols) * 260 + 40, y: 60 + Math.floor(i / cols) * 250, w: 180, h: 160,
        count: data.works.filter((w) => w.hall === h.id && w.approved).length,
      }));
    } else {
      const works = data.works.filter((w) => w.hall === hall);
      const cols = Math.max(3, Math.min(5, Math.ceil(Math.sqrt(works.length * 2))));
      size = { w: cols * 240 + 80, h: Math.max(700, Math.ceil(works.length / cols) * 270 + 240) };
      works.forEach((w, i) => spots.push({ kind: 'work', work: w, x: 60 + (i % cols) * 240, y: 60 + Math.floor(i / cols) * 270, w: 200, h: 170 }));
      spots.push({ kind: 'exit', x: size.w / 2 - 80, y: size.h - 170, w: 160, h: 60 });
    }
  }

  function enter(id, at) {
    hall = id; layout(); target = pending = null;
    me.x = at?.x ?? size.w / 2 + (Math.random() - 0.5) * 240; // 친구끼리 겹치지 않게
    me.y = at?.y ?? size.h - 240;
    onHall(hall);
    onMove(state()); sent = last;
  }
  const state = () => ({ name: me.name, face: me.face, x: Math.round(me.x), y: Math.round(me.y), hall, say: performance.now() < me.sayUntil ? me.say : '' });

  function camera() {
    const vw = canvas.clientWidth, vh = canvas.clientHeight;
    const s = Math.min(1, Math.max(0.55, vw / 800));
    const fit = (pos, view, world) => (world <= view ? (world - view) / 2 : Math.max(0, Math.min(world - view, pos - view / 2)));
    return { s, x: fit(me.x, vw / s, size.w), y: fit(me.y, vh / s, size.h) };
  }

  function step(t) {
    if (!alive) return;
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    let dx = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0);
    let dy = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') ? 1 : 0);
    if (dx || dy) target = pending = null;
    else if (target) {
      const gx = target.x - me.x, gy = target.y - me.y, d = Math.hypot(gx, gy);
      if (d < 6) {
        target = null;
        const p = pending; pending = null;
        if (p?.kind === 'door') enter(p.hall.id);
        else if (p?.kind === 'exit') enter(null);
        else if (p?.kind === 'work') onOpenWork(p.work.id);
      } else { dx = gx / d; dy = gy / d; }
    }
    if (dx || dy) {
      const n = Math.hypot(dx, dy);
      const step = target ? Math.min(SPEED * dt, Math.hypot(target.x - me.x, target.y - me.y)) : SPEED * dt;
      me.x = Math.max(30, Math.min(size.w - 30, me.x + (dx / n) * step));
      me.y = Math.max(40, Math.min(size.h - 30, me.y + (dy / n) * step));
      if (t - sent > 150) { onMove(state()); sent = t; }
    } else if (t - sent > 2000) { onMove(state()); sent = t; }
    draw(t);
    requestAnimationFrame(step);
  }

  function box(x, y, w, h, r, fill) {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  }
  function text(str, x, y, font, color = '#2d2a26') {
    ctx.font = `${font} "Jua", "Malgun Gothic", sans-serif`; ctx.fillStyle = color;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(str, x, y);
  }
  const short = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

  function avatar(p, t) {
    const bob = Math.sin(t / 250 + p.x) * 2;
    ctx.fillStyle = '#0002'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 20, 20, 7, 0, 0, 7); ctx.fill();
    text(p.face, p.x, p.y - 4 + bob, '40px');
    ctx.font = '14px "Jua", "Malgun Gothic", sans-serif';
    const nw = ctx.measureText(p.name).width + 14;
    box(p.x - nw / 2, p.y + 28, nw, 20, 10, '#fffd');
    text(p.name, p.x, p.y + 39, '14px');
    if (p.say) {
      ctx.font = '16px "Jua", "Malgun Gothic", sans-serif';
      const w = ctx.measureText(p.say).width + 24;
      box(p.x - w / 2, p.y - 66, w, 32, 16, '#fff');
      text(p.say, p.x, p.y - 50, '16px');
    }
  }

  function draw(t) {
    const dpr = window.devicePixelRatio || 1, vw = canvas.clientWidth, vh = canvas.clientHeight;
    if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
      canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    }
    const cam = camera(), theme = data.halls.find((h) => h.id === hall);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme ? '#d9cfc0' : '#9fd68a'; ctx.fillRect(0, 0, vw, vh);
    ctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, -cam.x * cam.s * dpr, -cam.y * cam.s * dpr);
    box(0, 0, size.w, size.h, 30, theme ? '#f7efe2' : '#b9e6a3');
    if (theme) box(0, 0, size.w, 36, 0, theme.color);
    else for (let i = 0; i < 40; i++) text(i % 3 ? '🌱' : '🌼', (i * 233) % size.w, size.h - 40 - ((i * 97) % 220), '18px');

    for (const s of spots) {
      const cx = s.x + s.w / 2;
      if (s.kind === 'door') {
        box(s.x, s.y + 30, s.w, s.h - 30, 14, '#fff8ec');
        ctx.fillStyle = s.hall.color; ctx.beginPath();
        ctx.moveTo(s.x - 14, s.y + 44); ctx.lineTo(cx, s.y - 16); ctx.lineTo(s.x + s.w + 14, s.y + 44); ctx.fill();
        box(cx - 30, s.y + 90, 60, 70, 28, s.hall.color);
        text(short(s.hall.name, 9), cx, s.y + 66, '22px');
        text(`작품 ${s.count}`, cx, s.y + s.h + 18, '16px');
      } else if (s.kind === 'work') {
        const w = s.work, frame = frameColor(w.deco?.frame);
        box(s.x, s.y, s.w, s.h, 10, frame);
        box(s.x + 10, s.y + 10, s.w - 20, s.h - 20, 4, w.deco?.mat || '#fff');
        const im = image(urlOf(w.image));
        if (im) {
          const k = Math.min((s.w - 32) / im.width, (s.h - 32) / im.height);
          ctx.drawImage(im, cx - (im.width * k) / 2, s.y + s.h / 2 - (im.height * k) / 2, im.width * k, im.height * k);
        }
        if (w.deco?.sticker) text(w.deco.sticker, s.x + s.w - 6, s.y + 6, '34px');
        text(short(w.title, 12), cx, s.y + s.h + 20, '18px');
        text(w.approved ? `${w.author} · 💬${w.comments.length}` : `${w.author} · 확인 기다리는 중`, cx, s.y + s.h + 44, '14px', '#6b6358');
      } else {
        box(s.x, s.y, s.w, s.h, 30, '#5b4b8a');
        text('🚪 광장으로', cx, s.y + s.h / 2, '20px', '#fff');
      }
    }
    if (hall && spots.length === 1) text('아직 작품이 없어요. 첫 작품을 걸어 보세요!', size.w / 2, size.h / 2 - 80, '22px', '#6b6358');

    const now = performance.now();
    const people = [...peers.values()].filter((p) => p.hall === hall && now - p.seen < 8000);
    people.push({ ...me, say: now < me.sayUntil ? me.say : '' });
    people.sort((a, b) => a.y - b.y).forEach((p) => avatar(p, t));
  }

  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect(), c = camera();
    const x = (e.clientX - r.left) / c.s + c.x, y = (e.clientY - r.top) / c.s + c.y;
    const hit = spots.find((s) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h + (s.kind === 'work' ? 55 : 0));
    pending = hit || null;
    target = hit ? { x: hit.x + hit.w / 2, y: Math.min(size.h - 30, hit.kind === 'exit' ? hit.y + 30 : hit.y + hit.h + (hit.kind === 'work' ? 85 : 25)) } : { x, y };
    target.x = Math.max(30, Math.min(size.w - 30, target.x));
    target.y = Math.max(40, Math.min(size.h - 30, target.y));
  });
  const down = (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (/^(Arrow\w+|w|a|s|d)$/.test(k)) { keys.add(k); e.preventDefault(); }
  };
  const up = (e) => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  const blur = () => keys.clear();
  addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur);

  return {
    set(next) {
      data = next;
      if (hall && !data.halls.some((h) => h.id === hall)) enter(null); else layout();
    },
    start(name, face) {
      me.name = name; me.face = face;
      enter(null);
      requestAnimationFrame(step);
    },
    face(f) { me.face = f; },
    say(msg) { me.say = msg; me.sayUntil = performance.now() + 4000; onMove(state()); },
    peer(p) { peers.set(p.id, { ...p, seen: performance.now() }); },
    goHall: (id) => enter(id),
    goWork(id) {
      const w = data.works.find((x) => x.id === id);
      if (!w) return;
      enter(w.hall);
      const s = spots.find((x) => x.work?.id === id);
      me.x = s.x + s.w / 2; me.y = s.y + s.h + 85;
      onMove(state());
    },
    stop() {
      alive = false;
      removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur);
    },
  };
}
