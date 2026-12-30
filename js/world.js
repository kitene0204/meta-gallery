// 블록으로 만든 3D 전시관 세상. 광장에는 주제별 블록 집, 안에는 작품이 걸린 블록 벽이 있습니다.
// 모양과 질감은 모두 여기서 직접 그립니다.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

const SPEED = 7; // 1초에 블록 7칸 (Shift 를 누르면 달리기)
const JUMP = 8, GRAVITY = 22; // 한 번 뛰면 블록 약 1.4칸 높이
const FRAMES = { wood: '#8b5a2b', gold: '#d4a017', sky: '#4aa3df', pink: '#e86a92', leaf: '#4f9d69', night: '#2f2a4a' };
export const frameColor = (k) => FRAMES[k] || FRAMES.wood;
export const frameKeys = Object.keys(FRAMES);

// 캐릭터: [털색, 코·입 주변색, 귀 모양]
const LOOKS = {
  '🐻': ['#8a5a36', '#d9b38c', 'round'], '🐰': ['#f2eee8', '#ffd1dc', 'long'], '🐱': ['#e8a154', '#fff3e0', 'point'],
  '🐶': ['#c79a63', '#f6e3c8', 'flop'], '🦊': ['#e8702a', '#fff5ea', 'point'], '🐼': ['#f4f4f4', '#ffffff', 'dark'],
  '🐯': ['#f0a020', '#fff0d0', 'round'], '🐸': ['#5cb85c', '#b9e6a0', 'top'], '🐧': ['#2f3b52', '#f4f4f4', 'none'],
  '🦁': ['#e0a840', '#f8e2a8', 'mane'], '🐹': ['#e9b872', '#fff6e6', 'round'], '🦄': ['#f6eefc', '#ffd6ef', 'horn'],
  '🤖': ['#9aa7b5', '#d5dde6', 'antenna'], '👻': ['#eef2ff', '#ffffff', 'none'], '🧑‍🏫': ['#f1c7a0', '#f1c7a0', 'hair'],
};

export function createWorld(canvas, { urlOf, onOpenWork, onHall, onMove }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7a66', 2.2));
  const sun = new THREE.DirectionalLight('#fff4d6', 1.2);
  sun.position.set(6, 14, 8);
  scene.add(sun);

  const cube = new THREE.BoxGeometry(1, 1, 1);
  const plane = new THREE.PlaneGeometry(1, 1);
  const cache = new Map(); // 재료·질감은 한 번만 만들어 다시 씁니다.
  const keep = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

  function canvasTexture(w, h, paint, pixel) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (pixel) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter; }
    return t;
  }
  // 16x16 픽셀 무늬. 같은 색은 언제나 같은 무늬가 나옵니다.
  function pixels(color, kind) {
    return canvasTexture(16, 16, (g) => {
      let seed = [...(color + kind)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 100003, 7);
      const rnd = () => (seed = (seed * 75 + 74) % 65537) / 65537;
      g.fillStyle = color; g.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const n = rnd();
        g.fillStyle = n < 0.22 ? 'rgba(0,0,0,.13)' : n > 0.82 ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,0)';
        g.fillRect(x, y, 1, 1);
      }
      g.fillStyle = 'rgba(0,0,0,.22)';
      if (kind === 'plank') for (let y = 3; y < 16; y += 4) { g.fillRect(0, y, 16, 1); g.fillRect((y * 5) % 16, y - 3, 1, 3); }
      if (kind === 'brick') for (let y = 0; y < 16; y += 4) { g.fillRect(0, y + 3, 16, 1); g.fillRect((y / 4) % 2 ? 4 : 12, y, 1, 3); }
      if (kind === 'log') for (let x = 2; x < 16; x += 4) g.fillRect(x, 0, 1, 16);
    }, true);
  }
  const mat = (color, kind = 'plain') => keep(`m:${color}:${kind}`, () =>
    new THREE.MeshLambertMaterial(kind === 'plain' ? { color } : { map: pixels(color, kind) }));
  const tiled = (color, kind, rx, ry) => keep(`t:${color}:${kind}:${rx}x${ry}`, () => {
    const map = pixels(color, kind);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(rx, ry);
    return new THREE.MeshLambertMaterial({ map });
  });

  function block(parent, material, x, y, z, w = 1, h = 1, d = 1, spot) {
    const m = new THREE.Mesh(cube, material);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    if (spot) m.userData.spot = spot;
    parent.add(m);
    return m;
  }

  // 글씨는 그림으로 그려서 붙입니다(사용자가 쓴 글도 그림이라 안전합니다).
  function label(str, { size = 0.6, color = '#2d2a26', bg = '#ffffffee' } = {}) {
    const material = keep(`l:${str}:${color}:${bg}`, () => {
      const font = '48px "Jua", "Malgun Gothic", sans-serif';
      const probe = document.createElement('canvas').getContext('2d');
      probe.font = font;
      const w = Math.ceil(probe.measureText(str).width) + 40;
      const map = canvasTexture(w, 72, (g) => {
        g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, 72, 16); g.fill();
        g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(str, w / 2, 38);
      });
      const m = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
      m.userData.ratio = w / 72;
      return m;
    });
    const s = new THREE.Sprite(material);
    s.scale.set(size * material.userData.ratio, size, 1);
    return s;
  }
  const hearts = (w) => w.stickers.reduce((sum, s) => sum + (s.sticker === '❤️' ? s.n || 1 : 0), 0);
  const short = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

  // ── 블록 캐릭터 ────────────────────────────────
  function makeAvatar(face, name) {
    const [skin, muzzle, ears] = LOOKS[face] || LOOKS['🐻'];
    const g = new THREE.Group(), body = new THREE.Group();
    g.add(body);
    let hue = 0;
    for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
    const shirt = `#${new THREE.Color().setHSL(hue / 360, 0.6, 0.55).getHexString()}`;
    const fur = mat(skin), dark = mat('#2d2a26');
    const legs = [-0.17, 0.17].map((x) => block(body, mat('#3f4a6b'), x, 0.25, 0, 0.28, 0.5, 0.3));
    block(body, mat(shirt, 'noise'), 0, 0.82, 0, 0.68, 0.66, 0.38);
    const arms = [-0.45, 0.45].map((x) => block(body, fur, x, 0.83, 0, 0.2, 0.62, 0.26));
    block(body, fur, 0, 1.52, 0, 0.74, 0.72, 0.7); // 머리
    for (const x of [-0.17, 0.17]) block(body, dark, x, 1.6, 0.36, 0.11, 0.12, 0.03);
    block(body, mat(muzzle), 0, 1.38, 0.37, 0.36, 0.22, 0.05);
    block(body, face === '🐧' ? mat('#f0a020') : dark, 0, 1.45, 0.41, 0.13, 0.08, 0.05);
    const pair = (m, x, y, w, h, d) => [-x, x].forEach((px) => block(body, m, px, y, 0, w, h, d));
    if (ears === 'round') pair(fur, 0.3, 1.94, 0.22, 0.2, 0.18);
    if (ears === 'dark') { pair(dark, 0.3, 1.94, 0.22, 0.2, 0.18); [-0.17, 0.17].forEach((x) => block(body, dark, x, 1.6, 0.35, 0.22, 0.22, 0.01)); }
    if (ears === 'long') pair(fur, 0.2, 2.16, 0.18, 0.62, 0.14);
    if (ears === 'point') { pair(fur, 0.27, 1.94, 0.24, 0.18, 0.16); pair(fur, 0.3, 2.07, 0.12, 0.12, 0.14); }
    if (ears === 'flop') pair(mat('#8a5a36'), 0.45, 1.56, 0.16, 0.46, 0.34);
    if (ears === 'top') [-0.22, 0.22].forEach((x) => { block(body, fur, x, 1.96, 0.18, 0.26, 0.2, 0.26); block(body, dark, x, 1.98, 0.32, 0.1, 0.1, 0.03); });
    if (ears === 'mane') block(body, mat('#a8641c', 'noise'), 0, 1.54, -0.08, 0.98, 0.98, 0.42);
    if (ears === 'horn') { pair(fur, 0.28, 1.94, 0.16, 0.2, 0.14); block(body, mat('#ffd43b'), 0, 2.04, 0.2, 0.13, 0.36, 0.13); }
    if (ears === 'antenna') { block(body, dark, 0, 2.0, 0, 0.06, 0.3, 0.06); block(body, mat('#ff6b6b'), 0, 2.2, 0, 0.16, 0.16, 0.16); }
    if (ears === 'hair') block(body, mat('#4a3426', 'noise'), 0, 1.86, -0.04, 0.8, 0.2, 0.78);
    const tag = label(name, { size: 0.42 });
    tag.position.y = 2.65;
    g.add(tag);
    g.userData = { body, legs, arms, face, say: '', bubble: null };
    return g;
  }
  function animate(g, moving, t, say) {
    const swing = moving ? Math.sin(t / 90) * 0.6 : 0;
    g.userData.legs.forEach((m, i) => { m.rotation.x = i ? -swing : swing; });
    g.userData.arms.forEach((m, i) => { m.rotation.x = i ? swing : -swing; });
    if (say !== g.userData.say) {
      g.userData.say = say;
      if (g.userData.bubble) g.remove(g.userData.bubble);
      g.userData.bubble = say ? label(say, { size: 0.55 }) : null;
      if (say) { g.userData.bubble.position.y = 3.25; g.add(g.userData.bubble); }
    }
  }

  // ── 장소 만들기 ────────────────────────────────
  const me = { x: 0, z: 0, y: 0, vy: 0, name: '', face: '🐻', say: '', sayUntil: 0 };
  const peers = new Map();
  const keys = new Set();
  let data = { halls: [], works: [] };
  let hall = null; // null = 광장
  let stage = null, spots = [], bounds = { x: 12, z0: -12, z1: 12 }, signature = '';
  let solids = [], firstPerson = false;
  let target = null, pending = null, mine = null, yaw = 0, last = 0, sent = 0, alive = true;
  const look = new THREE.Vector3();

  function ground(g, color, kind) {
    const w = bounds.x * 2 + 2, d = bounds.z1 - bounds.z0 + 2;
    const floor = new THREE.Mesh(plane, tiled(color, kind, w, d));
    floor.rotation.x = -Math.PI / 2;
    floor.scale.set(w, d, 1);
    floor.position.z = (bounds.z0 + bounds.z1) / 2;
    g.add(floor);
    const earth = new THREE.Mesh(plane, tiled('#579b3d', 'noise', 200, 200));
    earth.rotation.x = -Math.PI / 2;
    earth.scale.set(200, 200, 1);
    earth.position.y = -0.05;
    scene.fog = new THREE.Fog(scene.background, 40, 90); // 먼 곳은 하늘로 흐려지게
    g.add(earth);
  }
  // 올라탈 수 있는 블록: 윗면에 설 수 있고, 옆으로는 뚫고 지나가지 못합니다.
  function solid(g, material, x, z, size, height) {
    block(g, material, x, height / 2, z, size, height, size);
    solids.push({ x, z, half: size / 2 + 0.25, top: height });
  }
  const floorAt = (x, z, y) => solids.reduce((top, s) =>
    (Math.abs(x - s.x) < s.half && Math.abs(z - s.z) < s.half && s.top <= y + 0.05 ? Math.max(top, s.top) : top), 0);
  const blocked = (x, z, y) => solids.some((s) => Math.abs(x - s.x) < s.half && Math.abs(z - s.z) < s.half && s.top > y + 0.05);

  function tree(g, x, z, h) {
    block(g, mat('#7a5230', 'log'), x, h / 2, z, 0.8, h, 0.8);
    block(g, mat('#3f8f46', 'noise'), x, h + 0.6, z, 3, 1.4, 3);
    block(g, mat('#4aa352', 'noise'), x, h + 1.8, z, 1.8, 1, 1.8);
  }

  function house(g, h, x, z, count) {
    const spot = { kind: 'door', hall: h, x, z: z + 2.6 };
    const wall = tiled(h.color, 'brick', 2, 1), add = (...a) => block(g, ...a, spot);
    add(wall, x - 2, 1.5, z, 2, 3, 3);
    add(wall, x + 2, 1.5, z, 2, 3, 3);
    add(wall, x, 2.75, z, 2, 0.5, 3);
    add(mat('#2b2118'), x, 1.25, z - 0.2, 2, 2.5, 2.4);
    [[7, 3.25], [5, 3.75], [3, 4.25]].forEach(([w, y]) => add(tiled('#a8743f', 'plank', w, 1), x, y, z, w, 0.5, 3.6));
    for (const dx of [-2, 2]) add(mat('#bfe7ff'), x + dx, 1.7, z + 1.51, 0.9, 0.9, 0.05);
    const name = label(short(h.name, 10), { size: 0.85 });
    name.position.set(x, 5.4, z + 0.5);
    const n = label(`작품 ${count}`, { size: 0.45 });
    n.position.set(x, 0.35, z + 2.2);
    g.add(name, n);
    spots.push(spot);
  }

  const loader = new THREE.TextureLoader();
  function picture(g, work, x, y, z, spot) {
    const holder = new THREE.Mesh(plane, keep('p:blank', () => new THREE.MeshBasicMaterial({ color: '#eeeeee' })));
    holder.position.set(x, y, z);
    holder.scale.set(2.6, 2, 1);
    holder.userData.spot = spot;
    g.add(holder);
    const src = urlOf(work.image);
    const entry = keep(`i:${src}`, () => {
      const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const ready = new Promise((res) => loader.load(src, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        material.map = t; material.needsUpdate = true;
        res(t.image);
      }, undefined, () => res(null)));
      return { material, ready };
    });
    entry.ready.then((im) => {
      if (!im) return;
      const k = Math.min(2.7 / im.width, 2.1 / im.height);
      holder.material = entry.material;
      holder.scale.set(im.width * k, im.height * k, 1);
    });
  }

  function build() {
    if (stage) scene.remove(stage);
    const g = new THREE.Group();
    stage = g;
    spots = [];
    solids = [];
    const theme = data.halls.find((h) => h.id === hall);
    scene.background = new THREE.Color(theme ? '#cfe8ff' : '#8fccff');
    if (!theme) {
      const cols = Math.min(4, Math.max(1, data.halls.length));
      const rows = Math.ceil(data.halls.length / cols);
      bounds = { x: Math.max(14, cols * 4.5 + 3), z0: -(rows * 9) - 2, z1: 10 };
      ground(g, '#62ad45', 'noise');
      data.halls.forEach((h, i) => house(g, h, (i % cols - (cols - 1) / 2) * 9, -4 - Math.floor(i / cols) * 9,
        data.works.filter((w) => w.hall === h.id && w.approved).length));
      for (let z = 6; z > bounds.z0; z -= 6) { tree(g, -bounds.x - 0.5, z, 2 + (Math.abs(z) % 3)); tree(g, bounds.x + 0.5, z - 2, 2 + (Math.abs(z + 1) % 3)); }
      for (let i = 0; i < 40; i++) {
        const x = ((i * 137) % (bounds.x * 20)) / 10 - bounds.x, z = ((i * 71) % 60) / 10 + 3;
        block(g, mat('#3f8f46'), x, 0.15, z, 0.12, 0.3, 0.12);
        block(g, mat(['#ff6b6b', '#ffd43b', '#ffffff', '#cc5de8'][i % 4]), x, 0.38, z, 0.28, 0.2, 0.28);
      }
      // 점프 놀이터: 블록 계단을 올라가 꼭대기의 별을 만나요.
      const steps = [['#b08050', 'plank'], ['#9a9a9a', 'brick'], ['#c96f4a', 'brick'], ['#d4a017', 'noise']];
      steps.forEach(([color, kind], i) => solid(g, mat(color, kind), bounds.x - 8 + i * 1.7, 6, 1.6, i + 1));
      const star = label('⭐', { size: 1.1, bg: '#ffffff00' });
      star.position.set(bounds.x - 8 + 3 * 1.7, 7, 6);
      g.add(star);
      for (let i = 0; i < 8; i++) block(g, mat('#ffffff'), (i * 17) % 60 - 30, 14 + (i % 3), -20 - (i * 11) % 30, 6, 1, 3);
    } else {
      const works = data.works.filter((w) => w.hall === hall);
      const cols = Math.max(3, Math.min(5, Math.ceil(Math.sqrt(works.length * 2))));
      const rows = Math.max(1, Math.ceil(works.length / cols));
      bounds = { x: cols * 2.75 + 2, z0: -(rows * 7) - 2, z1: 8 };
      ground(g, '#c9995c', 'plank');
      const depth = bounds.z1 - bounds.z0, mid = (bounds.z0 + bounds.z1) / 2, trim = mat(theme.color, 'brick');
      const back = tiled(theme.color, 'brick', Math.round(bounds.x), 3);
      block(g, back, 0, 2.5, bounds.z0 - 1.5, bounds.x * 2 + 4, 5, 1);
      for (const s of [-1, 1]) {
        block(g, tiled(theme.color, 'brick', Math.round(depth / 2), 1), s * (bounds.x + 1.5), 0.75, mid, 1, 1.5, depth + 2);
        for (let z = bounds.z0; z <= bounds.z1; z += 6) { block(g, trim, s * (bounds.x + 1.5), 2.25, z, 1, 1.5, 1); block(g, mat('#ffd966'), s * (bounds.x + 1.5), 3.25, z, 0.5, 0.5, 0.5); }
      }
      works.forEach((w, i) => {
        const x = (i % cols - (cols - 1) / 2) * 5.5, z = -3 - Math.floor(i / cols) * 7;
        const spot = { kind: 'work', id: w.id, x, z: z + 2.2 };
        const frame = mat(frameColor(w.deco?.frame), 'plank');
        block(g, mat('#9a9a9a', 'brick'), x, 0.35, z, 4, 0.7, 1, spot);
        block(g, mat(w.deco?.mat || '#ffffff'), x, 2.2, z, 3, 2.4, 0.3, spot);
        block(g, frame, x, 3.6, z, 3.8, 0.4, 0.6, spot);
        block(g, frame, x, 0.85, z, 3.8, 0.3, 0.6, spot);
        for (const s of [-1.7, 1.7]) block(g, frame, x + s, 2.2, z, 0.4, 2.4, 0.6, spot);
        picture(g, w, x, 2.2, z + 0.17, spot);
        if (w.deco?.sticker) {
          const st = label(w.deco.sticker, { size: 0.9, bg: '#ffffff00' });
          st.position.set(x + 1.7, 3.8, z + 0.5);
          g.add(st);
        }
        const title = label(short(w.title, 12), { size: 0.5 });
        title.position.set(x, 4.3, z + 0.3);
        const by = label(w.approved ? `${w.author} · ❤️${hearts(w)} 💬${w.comments.length}` : `${w.author} · 확인 기다리는 중`, { size: 0.36 });
        by.position.set(x, 0.4, z + 0.8);
        g.add(title, by);
        spots.push(spot);
      });
      if (!works.length) {
        const empty = label('아직 작품이 없어요. 첫 작품을 걸어 보세요!', { size: 0.8 });
        empty.position.set(0, 3, -4);
        g.add(empty);
      }
      const exit = { kind: 'exit', x: 0, z: bounds.z1 - 1 };
      for (const s of [-1.3, 1.3]) block(g, mat('#5b4b8a', 'brick'), s, 1.5, bounds.z1, 0.6, 3, 0.6, exit);
      block(g, mat('#5b4b8a', 'brick'), 0, 3.2, bounds.z1, 3.2, 0.5, 0.7, exit);
      block(g, mat('#2b2118'), 0, 0.03, exit.z, 2, 0.06, 1.6, exit);
      const sign = label('🚪 광장으로', { size: 0.6, color: '#ffffff', bg: '#5b4b8a' });
      sign.position.set(0, 3.9, bounds.z1);
      g.add(sign);
      spots.push(exit);
    }
    scene.add(g);
  }

  // 화면에 보이는 것이 바뀌었을 때만 다시 만듭니다.
  const describe = () => JSON.stringify([hall, data.halls, data.works.map((w) =>
    [w.id, w.hall, w.title, w.author, w.approved, w.deco, w.image.length, w.comments.length, hearts(w)])]);
  function rebuild() {
    const next = describe();
    if (next === signature) return;
    signature = next;
    build();
  }

  const state = () => ({ name: me.name, face: me.face, x: +me.x.toFixed(2), y: +me.z.toFixed(2), j: +me.y.toFixed(2), hall, say: performance.now() < me.sayUntil ? me.say : '' });
  const report = () => { sent = performance.now(); onMove(state()); };

  function enter(id) {
    hall = id;
    rebuild();
    target = pending = null;
    yaw = 0;
    me.y = me.vy = 0;
    me.x = (Math.random() - 0.5) * 6; // 친구끼리 겹치지 않게
    me.z = hall ? bounds.z1 - 3.5 : 3;
    look.set(me.x, 1.5, me.z);
    onHall(hall);
    report();
  }

  function arrive(spot) {
    if (spot.kind === 'door') enter(spot.hall.id);
    else if (spot.kind === 'exit') enter(null);
    else onOpenWork(spot.id);
  }

  function jump() {
    if (!alive || me.y > floorAt(me.x, me.z, me.y) + 0.01) return; // 공중에서는 다시 뛰지 않아요
    me.vy = JUMP;
    report();
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight, size = renderer.getSize(new THREE.Vector2());
    if (!w || !h || (size.x === w && size.y === h)) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 66 : 50; // 세로 화면은 넓게
    camera.updateProjectionMatrix();
  }

  function step(t) {
    if (!alive) return;
    const dt = Math.min(0.1, (t - last) / 1000 || 0);
    last = t;
    const right = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
    const forward = (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0);
    yaw += ((keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0)) * dt * 1.8;
    let dx = right * Math.cos(yaw) - forward * Math.sin(yaw);
    let dz = -right * Math.sin(yaw) - forward * Math.cos(yaw);
    const manual = right || forward;
    let distance = SPEED * dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.7 : 1);
    if (keys.has('Space')) jump(); // 누르고 있으면 계속 콩콩
    if (manual) target = pending = null;
    else if (target) {
      const gx = target.x - me.x, gz = target.z - me.z, d = Math.hypot(gx, gz);
      if (d < 0.15) {
        target = null;
        const p = pending;
        pending = null;
        if (p) arrive(p);
      } else { dx = gx; dz = gz; distance = Math.min(distance, d); }
    }
    const n = Math.hypot(dx, dz), moving = n > 0;
    if (moving) {
      const nx = Math.max(-bounds.x, Math.min(bounds.x, me.x + (dx / n) * distance));
      const nz = Math.max(bounds.z0, Math.min(bounds.z1, me.z + (dz / n) * distance));
      // 가로·세로를 따로 옮겨서 블록에 닿아도 옆으로 미끄러집니다.
      const bumpX = blocked(nx, me.z, me.y);
      if (!bumpX) me.x = nx;
      const bumpZ = blocked(me.x, nz, me.y);
      if (!bumpZ) me.z = nz;
      if (target && (bumpX || bumpZ)) jump(); // 눌러서 걸을 때 블록을 만나면 알아서 뛰기
      mine.rotation.y = Math.atan2(dx, dz);
      // 방향키로 문 앞에 가면 바로 드나듭니다.
      if (manual) {
        const door = spots.find((s) => s.kind !== 'work' && Math.hypot(s.x - me.x, s.z - me.z) < 0.9);
        if (door) arrive(door);
      }
    }
    me.vy -= GRAVITY * dt;
    me.y += me.vy * dt;
    const floor = floorAt(me.x, me.z, me.y - me.vy * dt);
    if (me.y <= floor) { me.y = floor; me.vy = 0; }
    const airborne = me.y > floor + 0.01;
    if (t - sent > (moving || airborne ? 150 : 2000)) report();

    const now = performance.now();
    mine.position.set(me.x, me.y, me.z);
    mine.visible = !firstPerson;
    animate(mine, moving || airborne, t, now < me.sayUntil ? me.say : '');
    for (const [id, p] of peers) {
      if (now - p.seen > 8000) { scene.remove(p.model); peers.delete(id); continue; }
      p.model.visible = p.hall === hall;
      const gx = p.x - p.model.position.x, gz = p.y - p.model.position.z, far = Math.hypot(gx, gz);
      p.model.position.y += ((Number(p.j) || 0) - p.model.position.y) * Math.min(1, dt * 14);
      if (far > 8) p.model.position.set(p.x, 0, p.y);
      else if (far > 0.05) {
        const k = Math.min(1, dt * 8);
        p.model.position.x += gx * k; p.model.position.z += gz * k;
        p.model.rotation.y = Math.atan2(gx, gz);
      }
      animate(p.model, far > 0.1, t, p.say || '');
    }

    resize();
    look.lerp(new THREE.Vector3(me.x, me.y + 1.5, me.z), Math.min(1, dt * 8));
    if (firstPerson) {
      camera.position.set(me.x, me.y + 1.75, me.z);
      camera.lookAt(me.x - Math.sin(yaw), me.y + 1.75, me.z - Math.cos(yaw));
    } else {
      camera.position.set(look.x + Math.sin(yaw) * 10, look.y + 6, look.z + Math.cos(yaw) * 10);
      camera.lookAt(look.x, look.y + 0.3, look.z - 0.001);
    }
    renderer.render(scene, camera);
    requestAnimationFrame(step);
  }

  // ── 누르기: 걷기 / 끌기: 둘러보기 ──────────────
  const ray = new THREE.Raycaster();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let drag = null;
  function tap(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(stage.children, false).find((h) => h.object.userData.spot);
    const spot = hit?.object.userData.spot || null;
    const point = spot || ray.ray.intersectPlane(floorPlane, new THREE.Vector3());
    if (!point) return;
    pending = spot;
    target = { x: Math.max(-bounds.x, Math.min(bounds.x, point.x)), z: Math.max(bounds.z0, Math.min(bounds.z1, point.z)) };
  }
  const press = (e) => { drag = { x: e.clientX, y: e.clientY, yaw, moved: false }; canvas.setPointerCapture?.(e.pointerId); };
  const move = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.hypot(dx, e.clientY - drag.y) > 8) drag.moved = true;
    if (drag.moved) yaw = drag.yaw - dx * 0.006;
  };
  const release = (e) => { if (drag && !drag.moved) tap(e); drag = null; };
  const cancel = () => { drag = null; };
  const down = (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
    if (e.code === 'KeyV' && !e.repeat) firstPerson = !firstPerson;
    if (/^(Arrow\w+|Key[WASDQE]|Shift\w+|Space)$/.test(e.code)) {
      if (e.code === 'Space' && !e.repeat) jump();
      keys.add(e.code);
      e.preventDefault();
    }
  };
  const up = (e) => keys.delete(e.code);
  const blur = () => keys.clear();
  const listeners = [[canvas, 'pointerdown', press], [canvas, 'pointermove', move], [canvas, 'pointerup', release],
    [canvas, 'pointercancel', cancel], [window, 'keydown', down], [window, 'keyup', up], [window, 'blur', blur]];
  for (const [el, type, fn] of listeners) el.addEventListener(type, fn);

  function dress() {
    if (mine) scene.remove(mine);
    mine = makeAvatar(me.face, me.name);
    mine.position.set(me.x, 0, me.z);
    scene.add(mine);
  }

  return {
    set(next) {
      data = next;
      if (hall && !data.halls.some((h) => h.id === hall)) enter(null); else rebuild();
    },
    start(name, face) {
      me.name = name; me.face = face;
      dress();
      // 글꼴이 늦게 오면 글씨를 다시 그립니다.
      document.fonts?.load('48px Jua').then(() => {
        if (!alive) return;
        for (const key of [...cache.keys()]) if (key.startsWith('l:')) cache.delete(key);
        signature = ''; rebuild(); dress();
      }).catch(() => {});
      enter(null);
      requestAnimationFrame(step);
    },
    jump,
    view() { firstPerson = !firstPerson; },
    face(f) { me.face = f; dress(); report(); },
    say(msg) { me.say = msg; me.sayUntil = performance.now() + 4000; report(); },
    peer(p) {
      let known = peers.get(p.id);
      if (!known || known.model.userData.face !== p.face) {
        if (known) scene.remove(known.model);
        known = { model: makeAvatar(p.face, String(p.name).slice(0, 12)) };
        known.model.position.set(p.x, 0, p.y);
        scene.add(known.model);
      }
      peers.set(p.id, { ...p, model: known.model, seen: performance.now() });
    },
    goHall: (id) => enter(id),
    goWork(id) {
      const w = data.works.find((x) => x.id === id);
      if (!w) return;
      enter(w.hall);
      const s = spots.find((x) => x.id === id);
      if (!s) return;
      me.x = s.x; me.z = s.z + 1;
      me.y = me.vy = 0;
      look.set(me.x, 1.5, me.z);
      mine.rotation.y = Math.PI;
      report();
    },
    stop() {
      alive = false;
      for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
      for (const v of cache.values()) {
        const m = v.material || v;
        m.map?.dispose(); m.dispose?.();
      }
      cube.dispose(); plane.dispose(); renderer.dispose();
    },
  };
}
