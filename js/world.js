// 3D 전시관 세상. 광장에는 주제별 블록 집, 안에는 진짜 미술관 같은 전시실이 있습니다.
// 모양과 질감은 모두 여기서 직접 그립니다.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

const SPEED = 7; // 1초에 블록 7칸 (Shift 를 누르면 달리기)
const JUMP = 8, GRAVITY = 22; // 한 번 뛰면 블록 약 1.4칸 높이
const FRAMES = { wood: '#8b5a2b', gold: '#d4a017', sky: '#4aa3df', pink: '#e86a92', leaf: '#4f9d69', night: '#2f2a4a' };
export const frameColor = (k) => FRAMES[k] || FRAMES.wood;
export const frameKeys = Object.keys(FRAMES);
const HALL_FONT = '"Noto Sans KR", "Malgun Gothic", sans-serif'; // 미술관 설명글 같은 고딕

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
  function label(str, { size = 0.6, color = '#2d2a26', bg = '#ffffffee', gallery = false } = {}) {
    const material = keep(`l:${str}:${color}:${bg}:${gallery}`, () => {
      const font = gallery ? `bold 42px ${HALL_FONT}` : '48px "Jua", "Malgun Gothic", sans-serif';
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
  // ── 사람 (전시실 관람객) ─────────────────────────
  const shapes = {
    head: new THREE.SphereGeometry(0.27, 24, 18),
    hair: new THREE.SphereGeometry(0.29, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    bun: new THREE.SphereGeometry(0.13, 16, 12),
    eye: new THREE.SphereGeometry(0.028, 10, 8),
    torso: new THREE.CapsuleGeometry(0.25, 0.36, 6, 16),
    leg: new THREE.CapsuleGeometry(0.095, 0.52, 4, 10),
    arm: new THREE.CapsuleGeometry(0.072, 0.48, 4, 10),
    shoe: new THREE.SphereGeometry(0.11, 12, 8),
    skirt: new THREE.CylinderGeometry(0.24, 0.38, 0.36, 18),
  };
  const hash = (str) => [...String(str)].reduce((a, ch) => (a * 31 + ch.codePointAt(0)) % 100003, 17);
  const pick = (list, n) => list[n % list.length];
  function part(parent, shape, color, x, y, z) {
    const m = new THREE.Mesh(shapes[shape], mat(color));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  function makePerson(face, name, { tag = true, adult = face === '🧑‍🏫' } = {}) {
    const n = hash(name + face), g = new THREE.Group(), body = new THREE.Group();
    g.add(body);
    const skin = pick(['#f4cfae', '#eebf98', '#f7d8bd', '#dfa97f'], n);
    const hair = pick(['#2b1d16', '#3d2a1e', '#17151a', '#5a3b25'], n >> 2);
    const shirt = pick(['#e0574f', '#3f7fbf', '#f2b134', '#4f9d69', '#8e6cc0', '#e98ab0', '#f3f0ea', '#35495e', '#e8752f'], n >> 4);
    const pants = pick(['#2f3b55', '#4a4a4e', '#6b7f99', '#c2a878'], n >> 6);
    const style = (n >> 3) % 3; // 0 짧은 머리, 1 단발(치마), 2 묶은 머리
    const limb = (shape, color, x, y, down) => {
      const joint = new THREE.Group();
      joint.position.set(x, y, 0);
      part(joint, shape, color, 0, -down, 0);
      body.add(joint);
      return joint;
    };
    const legs = [-0.13, 0.13].map((x) => {
      const joint = limb('leg', style === 1 ? skin : pants, x, 0.74, 0.36);
      part(joint, 'shoe', '#3a2f2a', 0, -0.69, 0.05).scale.set(1, 0.6, 1.5);
      return joint;
    });
    part(body, 'torso', shirt, 0, 1.12, 0).scale.set(1.05, 1, 0.75);
    if (style === 1) part(body, 'skirt', pants, 0, 0.77, 0).scale.z = 0.75;
    const arms = [-0.34, 0.34].map((x) => {
      const joint = limb('arm', shirt, x, 1.37, 0.27);
      joint.rotation.z = x < 0 ? -0.09 : 0.09;
      part(joint, 'eye', skin, 0, -0.6, 0).scale.setScalar(2.6); // 손
      return joint;
    });
    part(body, 'head', skin, 0, 1.73, 0);
    part(body, 'hair', hair, 0, 1.75, -0.02).rotation.x = -0.35;
    if (style === 1) part(body, 'head', hair, 0, 1.67, -0.09).scale.set(1.1, 1.05, 0.85);
    if (style === 2) part(body, 'bun', hair, 0, 1.82, -0.29);
    for (const x of [-0.09, 0.09]) part(body, 'eye', '#2b211d', x, 1.73, 0.255);
    body.scale.setScalar(adult ? 1.15 : 1);
    if (tag) {
      const t = label(name, { size: 0.32, gallery: true });
      t.position.y = adult ? 2.55 : 2.3;
      g.add(t);
    }
    g.userData = { body, legs, arms, face, say: '', bubble: null, person: true };
    return g;
  }
  const figure = (inHall, face, name) => (inHall ? makePerson(face, name) : makeAvatar(face, name));

  // 둘러보는 관람객: 몇 사람은 작품 앞에 서 있고, 몇 사람은 천천히 옮겨 다닙니다.
  let crowd = null, crowdKey = '', visitors = [];
  function gather(viewpoints) {
    const next = hall ? JSON.stringify([hall, viewpoints]) : '';
    if (next === crowdKey) return;
    crowdKey = next;
    if (crowd) scene.remove(crowd);
    crowd = null;
    visitors = [];
    if (!hall || !viewpoints.length) return;
    crowd = new THREE.Group();
    scene.add(crowd);
    const count = Math.min(6, Math.max(3, viewpoints.length));
    for (let i = 0; i < count; i++) {
      const spot = viewpoints[(i * 2 + 1) % viewpoints.length];
      const model = makePerson(`👤${i}`, `관람객${i * 7 + 3}`, { tag: false, adult: i % 3 === 0 });
      const at = { x: spot.x + ((i % 2) - 0.5) * 0.9, z: spot.z + ((i % 3) - 1) * 0.3 };
      model.position.set(at.x, 0, at.z);
      model.rotation.y = spot.ry + Math.PI;
      crowd.add(model);
      visitors.push({ model, goal: null, look: spot.ry + Math.PI, walker: i % 2 === 0, wait: 3 + i * 1.7, spots: viewpoints, n: i });
    }
  }
  function stroll(dt, t) {
    for (const v of visitors) {
      let moving = false;
      if (v.walker && !v.goal && (v.wait -= dt) <= 0) {
        v.n += 3;
        const s = v.spots[v.n % v.spots.length];
        v.goal = { x: s.x + (Math.random() - 0.5), z: s.z + (Math.random() - 0.5) * 0.6, ry: s.ry + Math.PI };
      }
      if (v.goal) {
        const gx = v.goal.x - v.model.position.x, gz = v.goal.z - v.model.position.z, d = Math.hypot(gx, gz);
        if (d < 0.1) { v.look = v.goal.ry; v.goal = null; v.wait = 5 + Math.random() * 7; }
        else {
          const k = Math.min(d, 1.3 * dt) / d;
          v.model.position.x += gx * k; v.model.position.z += gz * k;
          v.model.rotation.y = Math.atan2(gx, gz);
          moving = true;
        }
      } else v.model.rotation.y = v.look;
      animate(v.model, moving, t * 0.6, '');
    }
  }

  function animate(g, moving, t, say) {
    const swing = moving ? Math.sin(t / 90) * 0.6 : 0;
    g.userData.legs.forEach((m, i) => { m.rotation.x = i ? -swing : swing; });
    g.userData.arms.forEach((m, i) => { m.rotation.x = i ? swing : -swing; });
    if (say !== g.userData.say) {
      g.userData.say = say;
      if (g.userData.bubble) g.remove(g.userData.bubble);
      g.userData.bubble = say ? label(say, { size: g.userData.person ? 0.45 : 0.55, gallery: g.userData.person }) : null;
      if (say) { g.userData.bubble.position.y = g.userData.person ? 2.9 : 3.25; g.add(g.userData.bubble); }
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

  // ── 미술관 전시실 ──────────────────────────────
  // 흰 벽, 짙은 회색 타일 바닥, 천장 레일 조명, 벽에 붙은 검정 글씨 설명.
  const flat = (color, opts = {}) => keep(`f:${color}:${JSON.stringify(opts)}`, () => new THREE.MeshBasicMaterial({ color, ...opts }));
  const lampShape = new THREE.CylinderGeometry(0.2, 0.2, 0.55, 16);
  function panel(g, material, x, y, z, w, h, rx = 0, ry = 0) {
    const m = new THREE.Mesh(plane, material);
    m.position.set(x, y, z);
    m.scale.set(w, h, 1);
    m.rotation.set(rx, ry, 0, 'YXZ');
    g.add(m);
    return m;
  }
  const tiles = (rx, ry) => keep(`floor:${rx}x${ry}`, () => {
    const map = canvasTexture(256, 256, (c) => {
      let seed = 11;
      const rnd = () => (seed = (seed * 75 + 74) % 65537) / 65537;
      c.fillStyle = '#55575a'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) {
        c.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.05)';
        c.fillRect(rnd() * 256, rnd() * 256, 2 + rnd() * 5, 2 + rnd() * 5);
      }
      c.strokeStyle = '#3d3f42'; c.lineWidth = 3; c.strokeRect(0, 0, 256, 256);
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(rx, ry);
    return new THREE.MeshBasicMaterial({ map });
  });
  const glow = () => keep('glow', () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTexture(128, 128, (c) => {
    const r = c.createRadialGradient(64, 50, 4, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,253,246,.95)'); r.addColorStop(1, 'rgba(255,253,246,0)');
    c.fillStyle = r; c.fillRect(0, 0, 128, 128);
  }) }));

  // 벽에 직접 붙인 것 같은 검정 글씨. lines: [글, 글자 크기, 굵게, 색]
  function wallText(g, lines, width, height, x, y, z) {
    const material = keep(`c:${width}x${height}:${JSON.stringify(lines)}`, () => {
      const paint = (c, cw, ch) => {
        c.clearRect(0, 0, cw, ch);
        let top = 4;
        c.textBaseline = 'top';
        for (const [str, size, bold, color = '#141414'] of lines) {
          c.font = `${bold ? '900 ' : '400 '}${size}px ${HALL_FONT}`;
          c.fillStyle = color;
          for (const paragraph of String(str).split('\n')) {
            let row = '';
            for (const letter of paragraph) {
              if (row && c.measureText(row + letter).width > cw - 8) {
                if (top < ch - size) c.fillText(row, 4, top);
                top += size * 1.4; row = letter.trimStart();
              } else row += letter;
            }
            if (top < ch - size) c.fillText(row, 4, top);
            top += size * 1.4;
          }
          top += size * 0.45;
        }
      };
      const map = canvasTexture(Math.round(width * 256), Math.round(height * 256), paint);
      // 글꼴이 늦게 도착하면 같은 자리에 다시 그립니다.
      const all = lines.map((l) => String(l[0])).join('');
      Promise.all(['400', '900'].map((weight) => document.fonts.load(`${weight} 32px "Noto Sans KR"`, all))).then(() => {
        paint(map.image.getContext('2d'), map.image.width, map.image.height);
        map.needsUpdate = true;
      }).catch(() => {});
      return new THREE.MeshBasicMaterial({ transparent: true, map });
    });
    return panel(g, material, x, y, z, width, height);
  }

  // 천장 조명 하나: 흰 원통이 벽 쪽으로 기울어 빛을 비춥니다.
  function lamp(g, x, z, ry) {
    const holder = new THREE.Group();
    holder.position.set(x, 5.55, z);
    holder.rotation.y = ry;
    block(holder, flat('#d9d9d6'), 0, 0.25, 0, 0.08, 0.4, 0.08);
    const body = new THREE.Mesh(lampShape, flat('#f6f6f3'));
    body.rotation.x = 0.7;
    const light = new THREE.Mesh(lampShape, flat('#fffbe0'));
    light.scale.set(0.82, 0.05, 0.82);
    light.position.y = -0.29;
    body.add(light);
    holder.add(body);
    g.add(holder);
  }

  const loader = new THREE.TextureLoader();
  function entryFor(work) {
    const src = urlOf(work.image);
    return keep(`i:${src}`, () => {
      const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const ready = new Promise((res) => loader.load(src, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        material.map = t; material.needsUpdate = true;
        res(t.image);
      }, undefined, () => res(null)));
      return { material, ready };
    });
  }
  // 액자: 그림 비율에 맞춰 얇은 틀과 바탕을 둘러 줍니다.
  function picture(g, work, spot) {
    const part = (material, z, depth) => block(g, material, -0.85, 2.45, z, 1, 1, depth, spot);
    const frame = part(flat(frameColor(work.deco?.frame)), 0.06, 0.12);
    const mount = part(flat(work.deco?.mat || '#ffffff'), 0.08, 0.12);
    const art = part(flat('#eeeeee'), 0.15, 0.02);
    const fit = (w, h) => {
      frame.scale.set(w + 0.46, h + 0.46, 0.12);
      mount.scale.set(w + 0.3, h + 0.3, 0.12);
      art.scale.set(w, h, 0.02);
    };
    fit(2.8, 2.1);
    const entry = entryFor(work);
    entry.ready.then((im) => {
      if (!im) return;
      const k = Math.min(2.9 / im.width, 2.4 / im.height);
      art.material = entry.material;
      fit(im.width * k, im.height * k);
    });
  }

  function museum(g, theme) {
    const all = data.works.filter((w) => w.hall === hall);
    const works = all.filter((w) => !w.deco?.stand); // 벽에 거는 작품
    const stands = all.filter((w) => w.deco?.stand); // 좌대에 올리는 입체 작품
    const BACK = 3, GAP = 6, front = 8, half = 10;
    const rest = Math.max(0, works.length - BACK);
    const leftCount = Math.ceil(rest / 2), rightCount = rest - leftCount;
    const depth = Math.max(20, 9 + Math.max(leftCount, rightCount + 1) * GAP, 14 + Math.ceil(stands.length / 3) * 4.5);
    const back = front - depth, mid = (front + back) / 2;
    bounds = { x: half - 0.8, z0: back + 0.8, z1: front };
    scene.background = new THREE.Color('#b9b9b6');
    scene.fog = null;

    panel(g, tiles(Math.round(half), Math.round((depth + 8) / 2)), 0, 0, mid + 4, half * 2, depth + 8, -Math.PI / 2);
    // 벽과 천장은 안쪽에서만 보여서, 뒤에서 따라오는 화면을 가리지 않습니다.
    panel(g, flat('#e6e6e3'), 0, 3, back, half * 2, 6);
    panel(g, flat('#dcdcd9'), -half, 3, mid, depth, 6, 0, Math.PI / 2);
    panel(g, flat('#dfdfdc'), half, 3, mid, depth, 6, 0, -Math.PI / 2);
    panel(g, flat('#cbcbc8'), 0, 6, mid, half * 2, depth, Math.PI / 2);
    for (const [x, ry, w] of [[0, 0, half * 2]]) panel(g, flat('#a9a9a6'), x, 0.07, back + 0.01, w, 0.14, 0, ry);
    for (const s of [-1, 1]) {
      panel(g, flat('#a9a9a6'), s * (half - 0.01), 0.07, mid, depth, 0.14, 0, -s * Math.PI / 2);
      block(g, flat('#8d8d8a'), s * (half - 2.6), 5.95, mid, 0.14, 0.08, depth);
    }
    block(g, flat('#8d8d8a'), 0, 5.95, back + 2.6, half * 2 - 5.2, 0.08, 0.14);
    for (let z = back + 6; z < front; z += 6) block(g, flat('#8d8d8a'), 0, 5.96, z, half * 2 - 5.2, 0.06, 0.08);
    block(g, flat('#dededb'), 0, 5.72, back + 7.5, half * 2, 0.56, 0.6); // 천장 보
    for (const x of [-5.6, 0, 5.6]) lamp(g, x, back + 2.6, 0);
    for (let z = back + 4.5; z < front; z += GAP) { lamp(g, -half + 2.6, z, Math.PI / 2); lamp(g, half - 2.6, z, -Math.PI / 2); }

    // 작품 자리: 뒷벽 3점 → 양쪽 벽을 번갈아
    const places = [];
    works.forEach((w, i) => {
      if (i < BACK) places.push({ x: (i - 1) * 5.9, z: back + 0.02, ry: 0 });
      else {
        const j = i - BACK, left = j % 2 === 0, n = Math.floor(j / 2);
        places.push({ x: (left ? -1 : 1) * (half - 0.02), z: back + 4.2 + n * GAP, ry: left ? Math.PI / 2 : -Math.PI / 2 });
      }
    });
    works.forEach((w, i) => {
      const p = places[i], nx = Math.sin(p.ry), nz = Math.cos(p.ry); // 벽에서 방 안쪽을 향하는 방향
      const at = (side, out) => ({ x: p.x + nz * side + nx * out, z: p.z - nx * side + nz * out });
      const spot = { kind: 'work', id: w.id, ry: p.ry, ...at(0, 2.5) };
      const wall = new THREE.Group();
      wall.position.set(p.x, 0, p.z);
      wall.rotation.y = p.ry;
      g.add(wall);
      panel(wall, glow(), -0.85, 2.7, 0.01, 5, 5);
      picture(wall, w, spot);
      const card = wallText(wall, [
        [short(w.title, 24), 46, true],
        [w.author, 32, false, '#333333'],
        [short(w.description || '', 90), 28, false, '#222222'],
        [w.approved ? `❤️ ${hearts(w)}   💬 ${w.comments.length}` : '선생님 확인을 기다리는 중', 28, false, '#444444'],
      ], 1.7, 2.3, 1.85, 2.1, 0.03);
      card.userData.spot = spot;
      if (w.deco?.sticker) {
        const st = label(w.deco.sticker, { size: 0.6, bg: '#ffffff00' });
        st.position.set(0.55, 3.75, 0.3);
        wall.add(st);
      }
      // 작품 앞 안전선
      for (const side of [-2.4, 0.7]) {
        block(wall, flat('#9aa0a6'), side, 0.45, 1.25, 0.07, 0.9, 0.07);
        block(wall, flat('#7d838a'), side, 0.03, 1.25, 0.34, 0.06, 0.34);
      }
      block(wall, flat('#b7bcc2'), -0.85, 0.85, 1.25, 3.1, 0.025, 0.025);
      spots.push(spot);
    });

    // 옆벽의 큰 소개글
    const intro = new THREE.Group();
    intro.position.set(half - 0.03, 0, back + 4.2 + rightCount * GAP);
    intro.rotation.y = -Math.PI / 2;
    g.add(intro);
    wallText(intro, [
      [data.room.title || '', 34, false, '#333333'],
      [theme.name, 110, true],
      [theme.desc?.trim() || '천천히 걸으며 친구들의 작품을 감상해 보세요.\n마음에 드는 작품에는 하트와 따뜻한 한마디를 남겨요.', 34, false, '#222222'],
    ], 4.6, 3.4, 0, 2.7, 0);
    block(intro, flat(theme.color), -1.7, 4.55, 0.01, 1.2, 0.09, 0.02);

    // 방 가운데의 흰 좌대: 입체 작품 사진을 세워 놓습니다.
    stands.forEach((w, i) => {
      const x = (i % 3 - 1) * 4.2, z = back + 6.5 + Math.floor(i / 3) * 4.5;
      const spot = { kind: 'work', id: w.id, ry: 0, x, z: z + 2 };
      const stand = new THREE.Group();
      stand.position.set(x, 0, z);
      g.add(stand);
      block(stand, flat('#d2d2cf'), 0, 0.6, 0, 1.5, 1.2, 1.2, spot); // 옆면
      block(stand, flat('#f4f4f1'), 0, 1.22, 0, 1.52, 0.05, 1.22, spot); // 윗면
      block(stand, flat('#e9e9e6'), 0, 0.6, 0.6, 1.5, 1.2, 0.02, spot); // 앞면
      block(stand, flat(frameColor(w.deco?.frame)), 0, 1.3, 0, 1.1, 0.1, 0.45, spot); // 받침
      const art = block(stand, flat('#eeeeee'), 0, 2.05, 0, 1.4, 1.4, 0.08, spot);
      entryFor(w).ready.then((im) => {
        if (!im) return;
        const k = Math.min(1.7 / im.width, 1.7 / im.height);
        art.material = entryFor(w).material;
        art.scale.set(im.width * k, im.height * k, 0.08);
        art.position.y = 1.35 + (im.height * k) / 2;
      });
      const card = wallText(stand, [
        [short(w.title, 14), 40, true],
        [w.author, 28, false, '#333333'],
        [w.approved ? `❤️ ${hearts(w)}  💬 ${w.comments.length}` : '선생님 확인 중', 26, false, '#444444'],
      ], 1.35, 0.75, 0, 0.65, 0.62);
      card.userData.spot = spot;
      if (w.deco?.sticker) {
        const st = label(w.deco.sticker, { size: 0.5, bg: '#ffffff00' });
        st.position.set(0.75, 3.1, 0.1);
        stand.add(st);
      }
      spots.push(spot);
    });

    if (!all.length) wallText(g, [['아직 작품이 없어요.', 60, true], ['첫 작품을 걸어 보세요!', 44, false]], 3.6, 1.2, 0, 2.6, back + 0.04);

    // 광장으로 나가는 문 (왼쪽 벽 앞쪽)
    const exit = { kind: 'exit', x: -half + 1.2, z: front - 1.6 };
    const door = new THREE.Group();
    door.position.set(-half + 0.03, 0, front - 1.6);
    door.rotation.y = Math.PI / 2;
    g.add(door);
    block(door, flat('#3a3c3f'), 0, 1.65, 0.02, 2.3, 3.3, 0.04, exit);
    block(door, flat('#6d7074'), 0, 1.6, 0.05, 1.9, 3.1, 0.04, exit);
    wallText(door, [['나가기 → 광장', 56, true]], 2.2, 0.4, 0, 3.6, 0.03);
    spots.push(exit);
    // 안전선 바깥, 설명판 쪽에 서서 감상합니다.
    gather(places.map((p) => {
      const nx = Math.sin(p.ry), nz = Math.cos(p.ry);
      return { x: p.x + nz * 1.1 + nx * 2.2, z: p.z - nx * 1.1 + nz * 2.2, ry: p.ry };
    }));
  }

  function build() {
    if (stage) scene.remove(stage);
    const g = new THREE.Group();
    stage = g;
    spots = [];
    solids = [];
    const theme = data.halls.find((h) => h.id === hall);
    scene.background = new THREE.Color('#8fccff');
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
    } else museum(g, theme);
    if (!theme) gather([]);
    scene.add(g);
  }

  // 화면에 보이는 것이 바뀌었을 때만 다시 만듭니다.
  const describe = () => JSON.stringify([hall, data.room?.title, data.halls, data.works.map((w) =>
    [w.id, w.hall, w.title, w.author, w.approved, w.deco, w.image.length, w.comments.length, hearts(w), w.description])]);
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
    me.z = hall ? Math.min(bounds.z1 - 3.5, bounds.z0 + 9) : 3;
    look.set(me.x, 1.5, me.z);
    dress();
    mine.rotation.y = hall ? Math.PI : 0;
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
    camera.updateProjectionMatrix();
    aspectFov = w < h ? 16 : 0; // 세로 화면은 넓게
  }
  let aspectFov = 0;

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

    stroll(dt, t);
    resize();
    look.lerp(new THREE.Vector3(me.x, me.y + 1.5, me.z), Math.min(1, dt * 8));
    if (firstPerson) {
      camera.position.set(me.x, me.y + 1.75, me.z);
      camera.lookAt(me.x - Math.sin(yaw), me.y + 1.75, me.z - Math.cos(yaw));
    } else if (hall) {
      // 전시실 안: 천장 아래 눈높이에서 따라가고, 옆벽 밖으로 나가지 않습니다.
      const cx = Math.max(-bounds.x, Math.min(bounds.x, look.x + Math.sin(yaw) * 7));
      const cz = Math.max(bounds.z0, Math.min(bounds.z1 + 2, look.z + Math.cos(yaw) * 7));
      camera.position.set(cx, look.y + 2.1, cz);
      camera.lookAt(look.x, look.y + 0.7, look.z - 0.001);
    } else {
      camera.position.set(look.x + Math.sin(yaw) * 10, look.y + 6, look.z + Math.cos(yaw) * 10);
      camera.lookAt(look.x, look.y + 0.3, look.z - 0.001);
    }
    const fov = (hall ? 58 : 50) + aspectFov;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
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
    const hit = ray.intersectObjects(stage.children, true).find((h) => h.object.userData.spot);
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
    mine = figure(hall, me.face, me.name);
    mine.position.set(me.x, me.y, me.z);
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
      document.fonts?.load('48px Jua', '선생님 관').then(() => {
        if (!alive) return;
        for (const key of [...cache.keys()]) if (key.startsWith('l:') || key.startsWith('c:')) cache.delete(key);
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
      if (!known || known.model.userData.face !== p.face || !!known.model.userData.person !== !!p.hall) {
        if (known) scene.remove(known.model);
        known = { model: figure(p.hall, p.face, String(p.name).slice(0, 12)) };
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
      me.x = s.x; me.z = s.z;
      me.y = me.vy = 0;
      yaw = s.ry; // 작품이 정면에 보이게
      look.set(me.x, 1.5, me.z);
      mine.rotation.y = s.ry + Math.PI;
      report();
    },
    stop() {
      alive = false;
      for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
      for (const v of cache.values()) {
        const m = v.material || v;
        m.map?.dispose(); m.dispose?.();
      }
      cube.dispose(); plane.dispose(); lampShape.dispose(); Object.values(shapes).forEach((s) => s.dispose()); renderer.dispose();
    },
  };
}
