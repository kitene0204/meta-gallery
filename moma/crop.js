// 작품을 들고 찍은 사진에서 종이만 잘라 반듯하게 폅니다. 모두 이 기기 안에서 처리합니다.

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

export async function load(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    .catch(() => { throw new Error(file.name + ' 파일을 열 수 없어요. JPG나 PNG 사진을 골라 주세요'); });
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

export const whole = (c) => [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]];

// 밝고 색이 옅은 가장 큰 사각형 덩어리 = 종이. 못 찾으면 사진 전체.
export function detect(src) {
  const k = Math.min(1, 500 / Math.max(src.width, src.height));
  const w = Math.round(src.width * k), h = Math.round(src.height * k);
  const small = canvas(w, h).getContext('2d', { willReadFrequently: true });
  small.drawImage(src, 0, 0, w, h);
  const d = small.getImageData(0, 0, w, h).data;
  let best = null;
  for (const level of [185, 160, 135]) {
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      mask[i] = (r * 3 + g * 6 + b) / 10 > level && Math.max(r, g, b) - Math.min(r, g, b) < 48 ? 1 : 0;
    }
    const stack = [];
    for (let start = 0; start < w * h; start++) {
      if (mask[start] !== 1) continue;
      let area = 0, edge = 0;
      const ext = [[1e9], [-1e9], [-1e9], [1e9]]; // 왼위, 오위, 오아래, 왼아래
      stack.push(start); mask[start] = 2;
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p / w) | 0;
        area++;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge++;
        if (x + y < ext[0][0]) ext[0] = [x + y, x, y];
        if (x - y > ext[1][0]) ext[1] = [x - y, x, y];
        if (x + y > ext[2][0]) ext[2] = [x + y, x, y];
        if (x - y < ext[3][0]) ext[3] = [x - y, x, y];
        for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < w - 1], [p - w, y > 0], [p + w, y < h - 1]])
          if (ok && mask[q] === 1) { mask[q] = 2; stack.push(q); }
      }
      if (area < w * h * 0.06) continue;
      const q = ext.map((e) => [e[1], e[2]]);
      const quad = Math.abs(q.reduce((s, a, i) => s + a[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * a[1], 0)) / 2;
      const fill = area / Math.max(quad, 1);
      if (fill < 0.6 || fill > 1.25) continue;
      const score = area * Math.min(fill, 1) * (edge > (w + h) * 0.08 ? 0.25 : 1);
      if (!best || score > best.score) best = { score, q };
    }
    if (best) break;
  }
  if (!best) return whole(src);
  const mid = [0, 1].map((j) => best.q.reduce((s, p) => s + p[j], 0) / 4);
  return best.q.map((p) => p.map((v, j) => (v + (mid[j] - v) * 0.012) / k));
}

// 네 모서리(왼위→시계방향) 안쪽을 직사각형으로 폅니다.
export function warp(src, pts) {
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = (len(pts[0], pts[1]) + len(pts[3], pts[2])) / 2, h = (len(pts[0], pts[3]) + len(pts[1], pts[2])) / 2;
  const k = Math.min(1, 1400 / Math.max(w, h));
  w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = pts;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, q = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + q * x3, d = y1 - y0 + g * y1, e = y3 - y0 + q * y3;
  const s = src.getContext('2d').getImageData(0, 0, src.width, src.height).data;
  const out = canvas(w, h), ctx = out.getContext('2d', { willReadFrequently: true }), img = ctx.createImageData(w, h);
  const W = src.width, H = src.height;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / (w - 1), v = y / (h - 1), z = g * u + q * v + 1;
    const sx = Math.min(W - 1.001, Math.max(0, (a * u + b * v + x0) / z));
    const sy = Math.min(H - 1.001, Math.max(0, (d * u + e * v + y0) / z));
    const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = (iy * W + ix) * 4, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++)
      img.data[o + c] = (s[p + c] * (1 - fx) + s[p + 4 + c] * fx) * (1 - fy) + (s[p + W * 4 + c] * (1 - fx) + s[p + W * 4 + 4 + c] * fx) * fy;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

// 양옆·아래 가장자리에 걸친 손가락을 종이색으로 덮습니다. 가장자리와 이어진 살색만 지웁니다.
export function cleanFingers(c) {
  const ctx = c.getContext('2d'), { width: w, height: h } = c, img = ctx.getImageData(0, 0, w, h), d = img.data;
  const skin = (p) => {
    const r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2];
    return r > 60 && r - g > 12 && r - g < 90 && g - b > -6 && g - b < 60 && r - b > 24;
  };
  const deep = Math.round(w * 0.12), low = Math.round(h * 0.12);
  const near = (x, y) => x < deep || x >= w - deep || y >= h - low;
  const hit = new Uint8Array(w * h), stack = [];
  const seed = (x, y) => { const p = y * w + x; if (!hit[p] && skin(p)) { hit[p] = 1; stack.push(p); } };
  const rim = Math.max(2, Math.round(w * 0.012));
  for (let y = 0; y < h; y++) for (let i = 0; i < rim; i++) { seed(i, y); seed(w - 1 - i, y); }
  for (let x = 0; x < w; x++) for (let i = 0; i < rim; i++) seed(x, h - 1 - i);
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p / w) | 0;
    if (x > 0 && near(x - 1, y)) seed(x - 1, y);
    if (x < w - 1 && near(x + 1, y)) seed(x + 1, y);
    if (y > 0 && near(x, y - 1)) seed(x, y - 1);
    if (y < h - 1 && near(x, y + 1)) seed(x, y + 1);
  }
  const found = [];
  for (let p = 0; p < w * h; p++) if (hit[p]) found.push(p);
  if (!found.length) return c;
  // 종이색: 밝은 점들의 중간값
  const light = [];
  for (let p = 0; p < w * h; p += 37) if (d[p * 4] + d[p * 4 + 1] + d[p * 4 + 2] > 480) light.push([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
  light.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  const paper = light[light.length >> 1] || [245, 245, 242];
  // 손가락은 가장자리에서 뻗어 나오므로, 가장자리부터 닿은 깊이까지 덮습니다(손톱·그림자까지 넉넉히).
  // 색은 줄마다 바로 안쪽 종이에서 가져와야 조명 차이가 티 나지 않습니다.
  const pad = Math.round(w * 0.055), tall = Math.round(h * 0.045), soft = Math.round(w * 0.02);
  const L = new Int32Array(h), R = new Int32Array(h), B = new Int32Array(w);
  for (const p of found) {
    const x = p % w, y = (p / w) | 0;
    const mark = (A, i, v) => { for (let j = Math.max(0, i - tall); j <= Math.min(A.length - 1, i + tall); j++) A[j] = Math.max(A[j], v); };
    if (x < deep) mark(L, y, x + 1 + pad);
    else if (x >= w - deep) mark(R, y, w - x + pad);
    else if (y >= h - low) mark(B, x, h - y + pad);
  }
  const src = d.slice();
  const tone = (at) => { // 안쪽 12~40점 가운데 밝은 색의 평균
    const sum = [0, 0, 0]; let n = 0;
    for (let i = 2; i < 30; i++) {
      const p = at(i) * 4;
      if (src[p] + src[p + 1] + src[p + 2] > 450 && Math.max(src[p], src[p + 1], src[p + 2]) - Math.min(src[p], src[p + 1], src[p + 2]) < 40) {
        for (let c = 0; c < 3; c++) sum[c] += src[p + c];
        n++;
      }
    }
    return n ? sum.map((v) => v / n) : paper;
  };
  // 덮을 길이만큼 칠하되 안쪽 끝은 서서히 섞음
  const paint = (len, at, t) => {
    for (let i = 0; i < len; i++) {
      const p = at(i) * 4, k = Math.min(1, (len - i) / soft);
      for (let c = 0; c < 3; c++) d[p + c] = d[p + c] * (1 - k) + t[c] * k;
    }
  };
  // 줄무늬가 생기지 않게 이웃한 줄의 색을 평균 냄
  const side = (A, size, at) => {
    const tones = [...A].map((len, j) => len && tone((i) => at(j, len + i)));
    const span = Math.round(size * 0.04);
    A.forEach((len, j) => {
      if (!len) return;
      const near = tones.slice(Math.max(0, j - span), j + span + 1).filter(Boolean);
      paint(len, (i) => at(j, i), [0, 1, 2].map((c) => near.reduce((s, t) => s + t[c], 0) / near.length));
    });
  };
  side(L, h, (y, i) => y * w + Math.min(w - 1, i));
  side(R, h, (y, i) => y * w + Math.max(0, w - 1 - i));
  side(B, w, (x, i) => Math.max(0, h - 1 - i) * w + x);
  ctx.putImageData(img, 0, 0);
  return c;
}

// 형광등 아래에서 어둡게 찍힌 종이를 하얗게
function brighten(c) {
  const ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, c.width, c.height), d = img.data, hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) hist[(d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 | 0]++;
  let v = 255, n = 0;
  while (v > 0 && (n += hist[v]) < d.length / 4 * 0.25) v--;
  const k = Math.max(1, Math.min(1.25, 246 / Math.max(v, 1)));
  for (let i = 0; i < d.length; i += 4) { d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function cut(src, pts, fingers) {
  const out = warp(src, pts);
  return brighten(fingers ? cleanFingers(out) : out);
}

// 모서리 네 개를 끌어 맞추는 화면. 확인하면 새 좌표, 취소하면 null.
export function adjust(src, pts) {
  return new Promise((done) => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:20;background:rgba(10,10,10,.95);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:14px';
    const k = Math.min((innerWidth - 40) / src.width, (innerHeight - 130) / src.height);
    const view = canvas(src.width * k, src.height * k), ctx = view.getContext('2d'), m = 0;
    view.style.touchAction = 'none';
    let now = pts.map((p) => [...p]), grab = -1;
    const draw = () => {
      ctx.drawImage(src, m, m, view.width, view.height);
      ctx.beginPath(); now.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x * k, y * k)); ctx.closePath();
      ctx.strokeStyle = '#ffd400'; ctx.lineWidth = 3; ctx.stroke();
      now.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x * k, y * k, 11, 0, 7); ctx.fillStyle = '#ffd400'; ctx.fill(); });
    };
    const at = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) * view.width / r.width / k, (e.clientY - r.top) * view.height / r.height / k]; };
    view.onpointerdown = (e) => {
      const [x, y] = at(e);
      const far = now.map((p) => Math.hypot(p[0] - x, p[1] - y));
      grab = far.indexOf(Math.min(...far)); view.setPointerCapture(e.pointerId);
    };
    view.onpointermove = (e) => {
      if (grab < 0) return;
      const [x, y] = at(e);
      now[grab] = [Math.max(0, Math.min(src.width, x)), Math.max(0, Math.min(src.height, y))];
      draw();
    };
    view.onpointerup = () => { grab = -1; };
    const help = document.createElement('p');
    help.textContent = '노란 점을 작품 모서리에 맞춰 주세요';
    help.style.cssText = 'color:#fff;font-size:14px';
    const row = document.createElement('div');
    const button = (text, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text; b.onclick = fn;
      b.style.cssText = 'background:#fff;padding:10px 16px;margin:0 4px;font-weight:700';
      row.append(b);
    };
    const end = (v) => { box.remove(); done(v); };
    button('자동', () => { now = detect(src); draw(); });
    button('사진 전체', () => { now = whole(src); draw(); });
    button('취소', () => end(null));
    button('확인', () => end(now));
    box.append(help, view, row);
    document.body.append(box);
    draw();
  });
}
