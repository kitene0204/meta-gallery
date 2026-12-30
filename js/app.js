import { api, practice } from './backend.js';
import { createWorld, frameColor, frameKeys } from './world.js';

const $ = (s) => document.querySelector(s);
const FACES = ['🐻', '🐰', '🐱', '🐶', '🦊', '🐼', '🐯', '🐸', '🐧', '🦁', '🐹', '🦄', '🤖', '👻'];
const DECOS = ['', '⭐', '❤️', '🌈', '🌸', '🎀', '👑', '🚀', '🍀'];
const REACTIONS = ['👍', '❤️', '😍', '😮', '👏'];
const DEFAULT_HALLS = [
  { id: 'h1', name: '자연관', color: '#4f9d69' },
  { id: 'h2', name: '상상관', color: '#7b61c9' },
  { id: 'h3', name: '가족관', color: '#e8804c' },
  { id: 'h4', name: '친구관', color: '#4aa3df' },
];
const DEFAULT_SETTINGS = { upload: true, comments: true, approval: false, chat: true, maxWorks: 10, banned: '바보,멍청,짜증' };

let token = null, data = null, world = null, net = null, timer = null, openWork = null, busy = false;

// 사용자가 쓴 글은 항상 textContent 로만 넣습니다.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== false && x !== undefined));
  return el;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  ($('#dlg').open ? $('#dlg') : document.body).append(t);
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
const guard = (fn) => async (...args) => {
  try { await fn(...args); } catch (e) { toast(e.message); }
};

function show(...content) {
  openWork = null;
  $('#dlgBody').replaceChildren(...content.flat().filter(Boolean));
  if (!$('#dlg').open) $('#dlg').showModal();
  $('#dlg').scrollTop = 0;
}
const closeDialog = () => $('#dlg').close();
$('#dlg .close').onclick = closeDialog;
$('#dlg').addEventListener('close', () => { if (!$('#dlg').open) openWork = null; }); // 닫고 바로 다시 연 경우는 그대로 둠

// ── 입장 ─────────────────────────────────────────
$('#practiceNote').hidden = !practice;
for (const b of document.querySelectorAll('.tabs button')) {
  b.onclick = () => {
    for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
    for (const f of document.querySelectorAll('#entry form')) f.hidden = f.id !== b.dataset.tab;
  };
}
const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) for (const i of document.querySelectorAll('#entry input[name=code]')) i.value = roomParam;

const submit = (id, fn, args) => {
  $(id).onsubmit = guard(async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const res = await api.call(fn, args(f));
    await enter(res.token);
    e.target.reset();
  });
};
submit('#join', 'mg_join', (f) => ({ p_code: f.code, p_name: f.name, p_pin: f.pin }));
submit('#teacher', 'mg_teacher_join', (f) => ({ p_code: f.code, p_pw: f.pw }));
submit('#create', 'mg_create_room', (f) => ({ p_code: f.code, p_title: f.title, p_pw: f.pw, p_halls: DEFAULT_HALLS, p_settings: DEFAULT_SETTINGS }));

async function enter(t) {
  token = t;
  data = await api.call('mg_state', { p_token: token });
  sessionStorage.setItem('mg_token', token);
  $('#entry').hidden = true;
  $('#play').hidden = false;
  const face = data.me.avatar.face || (data.me.teacher ? '🧑‍🏫' : FACES[Math.floor(Math.random() * FACES.length)]);
  world = createWorld($('#world'), {
    urlOf: api.url,
    onOpenWork: showWork,
    onHall: (id) => { $('#btnLobby').hidden = !id; $('#place').textContent = data.room.halls.find((x) => x.id === id)?.name || '광장'; },
    onMove: (s) => net?.move(s),
  });
  apply();
  world.start(data.me.name, face);
  net = await api.connect(data.room.channel, data.me.id, (p) => world?.peer(p), () => refresh());
  timer = setInterval(() => refresh(), 20000);
}

function apply() {
  $('#title').textContent = data.room.title;
  $('#btnSettings').hidden = !data.me.teacher;
  $('#sayForm').hidden = data.room.settings.chat === false;
  world.set({ room: data.room, halls: data.room.halls, works: data.works });
}

async function refresh() {
  if (!token || busy) return;
  busy = true;
  try {
    data = await api.call('mg_state', { p_token: token });
    apply();
    if (openWork) updateTalk(openWork);
  } catch (e) {
    if (e.message.includes('다시 입장')) leave();
  } finally { busy = false; }
}

async function act(fn, args) {
  await api.call(fn, { p_token: token, ...args });
  data = await api.call('mg_state', { p_token: token });
  apply();
  net?.changed();
}

function leave() {
  sessionStorage.removeItem('mg_token');
  clearInterval(timer);
  world?.stop(); net?.close();
  token = data = world = net = null;
  closeDialog();
  $('#play').hidden = true;
  $('#entry').hidden = false;
}
$('#btnOut').onclick = leave;

$('#sayForm').onsubmit = (e) => {
  e.preventDefault();
  const msg = $('#sayInput').value.trim();
  if (!msg) return;
  const banned = (data.room.settings.banned || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (banned.some((b) => msg.includes(b))) return toast('고운 말로 다시 써 주세요');
  world.say(msg);
  $('#sayInput').value = '';
  $('#sayInput').blur();
};

// ── 작품 보기 ─────────────────────────────────────
function framed(src, deco) {
  return h('div', { className: 'frame', style: `border-color:${frameColor(deco.frame)};background:${deco.mat || '#fff'}` },
    h('img', { src, alt: '작품' }),
    deco.sticker ? h('span', { className: 'sticker' }, deco.sticker) : null);
}

function showWork(id) {
  const w = data.works.find((x) => x.id === id);
  if (!w) return toast('작품이 없어졌어요');
  const mine = w.owner === data.me.id || data.me.teacher;
  const input = h('input', { maxLength: 200, placeholder: '따뜻한 한마디를 남겨요' });
  const form = h('form', { className: 'row', onsubmit: guard(async (e) => {
    e.preventDefault();
    await act('mg_comment', { p_work: id, p_body: input.value });
    input.value = ''; updateTalk(id);
  }) }, input, h('button', { className: 'main' }, '남기기'));

  show(
    h('h2', {}, w.title),
    h('p', {}, `${w.author}의 작품`),
    framed(api.url(w.image), w.deco),
    h('p', { className: 'desc' }, w.description),
    h('div', { id: 'talk' }),
    data.room.settings.comments !== false || data.me.teacher ? form : h('p', {}, '지금은 댓글이 닫혀 있어요'),
    h('div', { className: 'row' },
      data.me.teacher && !w.approved ? h('button', { className: 'main', onclick: guard(async () => { await act('mg_approve', { p_id: id, p_ok: true }); showWork(id); }) }, '✅ 전시 허락') : null,
      mine ? h('button', { onclick: () => editWork(w) }, '✏️ 꾸미기·고치기') : null,
      mine ? h('button', { className: 'danger', onclick: guard(async () => {
        if (!confirm(`'${w.title}' 작품을 지울까요? 댓글도 함께 지워지고 되돌릴 수 없어요.`)) return;
        await act('mg_delete_work', { p_id: id }); closeDialog();
      }) }, '🗑️ 지우기') : null),
  );
  openWork = id;
  updateTalk(id);
}

// ── 하트: 누를 때마다 쌓임 ────────────────────────
// 바로 숫자를 올려 보여 주고, 연달아 누른 것은 모아서 한 번에 저장합니다.
const waiting = new Map(); // 작품 id → 아직 저장 안 한 하트 수
const heartsOf = (w) => w.stickers.reduce((sum, s) => sum + (s.sticker === '❤️' ? s.n || 1 : 0), 0) + (waiting.get(w.id) || 0);
function tapHeart(id) {
  const first = !waiting.get(id);
  waiting.set(id, Math.min((waiting.get(id) || 0) + 1, 50));
  updateTalk(id);
  if (!first) return;
  const owner = token;
  setTimeout(guard(async () => {
    const n = waiting.get(id);
    waiting.delete(id);
    if (token !== owner) return;
    try { await act('mg_heart', { p_work: id, p_n: n }); } finally { updateTalk(id); }
  }), 700);
}

// 댓글·스티커 부분만 다시 그려서, 쓰고 있던 글이 지워지지 않게 합니다.
function updateTalk(id) {
  const box = $('#talk'), w = data.works.find((x) => x.id === id);
  if (!box || !w || openWork !== id) return; // 다른 작품 창에 덮어쓰지 않기
  box.replaceChildren(
    h('div', { className: 'row pick' }, REACTIONS.map((r) => {
      if (r === '❤️') return h('button', { className: 'heart', onclick: () => tapHeart(id) }, `❤️ ${heartsOf(w) || ''}`);
      const list = w.stickers.filter((s) => s.sticker === r);
      return h('button', {
        className: list.some((s) => s.who === data.me.id) ? 'on' : '',
        onclick: guard(async () => { await act('mg_sticker', { p_work: id, p_sticker: r }); updateTalk(id); }),
      }, `${r} ${list.length || ''}`);
    })),
    h('ul', { className: 'comments' }, w.comments.map((c) => h('li', {},
      h('span', {}, h('b', {}, c.author), ' ', c.body),
      c.owner === data.me.id || data.me.teacher
        ? h('button', { className: 'danger', onclick: guard(async () => { await act('mg_delete_comment', { p_id: c.id }); updateTalk(id); }) }, '지우기')
        : null))),
  );
}

// ── 올리기 · 꾸미기 ───────────────────────────────
// 큰 사진은 올리기 전에 긴 변 1280px 로 줄입니다. 연습 모드는 저장 공간이 작아 더 줄입니다.
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('이 파일은 그림으로 읽을 수 없어요'); });
  const k = Math.min(1, (practice ? 700 : 1280) / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const toBlob = (type) => new Promise((res) => c.toBlob(res, type, 0.82));
  const webp = await toBlob('image/webp');
  return webp?.type === 'image/webp' ? webp : toBlob('image/jpeg');
}

function choices(values, current, label, onPick, style) {
  const row = h('div', { className: 'row pick' });
  for (const v of values) {
    const b = h('button', { type: 'button', className: v === current ? 'on' : '', style: style ? style(v) : '', onclick: () => {
      for (const x of row.children) x.classList.remove('on');
      b.classList.add('on'); onPick(v);
    } }, label(v));
    row.append(b);
  }
  return row;
}

function editWork(work) {
  if (!data.me.teacher && data.room.settings.upload === false) return toast('지금은 작품을 올리거나 고칠 수 없어요');
  const here = $('#place').textContent;
  const deco = { frame: 'wood', mat: '#ffffff', sticker: '', stand: false, ...(work?.deco || {}) };
  let blob = null, preview = work ? api.url(work.image) : '';
  const previewBox = h('div');
  const redraw = () => previewBox.replaceChildren(preview ? framed(preview, deco) : '');
  const title = h('input', { maxLength: 40, value: work?.title || '', required: true });
  const desc = h('textarea', { rows: 4, maxLength: 500, value: work?.description || '', placeholder: '무엇을 그렸는지, 어떤 점이 마음에 드는지 알려 주세요' });
  const hall = h('select', {}, data.room.halls.map((x) => h('option', { value: x.id, selected: work ? work.hall === x.id : x.name === here }, x.name)));
  const file = work ? null : h('input', { type: 'file', accept: 'image/*', onchange: guard(async () => {
    if (!file.files[0]) return;
    blob = await shrink(file.files[0]);
    preview = URL.createObjectURL(blob); redraw();
  }) });
  const save = h('button', { className: 'big' }, work ? '저장하기' : '전시하기');

  show(h('h2', {}, work ? '작품 꾸미기' : '작품 올리기'),
    h('form', { onsubmit: guard(async (e) => {
      e.preventDefault();
      if (!work && !blob) throw new Error('그림을 골라 주세요');
      save.disabled = true;
      try {
        const image = work ? work.image : await api.upload(data.room.code, blob);
        await act('mg_save_work', { p_work: { id: work?.id, hall: hall.value, title: title.value, description: desc.value, image, deco } });
        closeDialog();
        world.goHall(hall.value);
        toast(data.room.settings.approval && !data.me.teacher ? '선생님이 확인하면 친구들에게 보여요' : '전시했어요! 🎉');
      } finally { save.disabled = false; }
    }) },
      file ? h('label', {}, '내 작품 사진', file) : null,
      previewBox,
      h('label', {}, '어느 전시관에 걸까요?', hall),
      h('label', {}, '작품 제목', title),
      h('label', {}, '작품 설명', desc),
      h('p', {}, '어떻게 전시할까요?'),
      choices([false, true], !!deco.stand, (v) => (v ? '🗿 좌대에 올리기 (만들기)' : '🖼️ 벽에 걸기 (그림)'), (v) => { deco.stand = v; }),
      h('p', {}, '액자 색'),
      choices(frameKeys, deco.frame, () => '', (v) => { deco.frame = v; redraw(); }, (v) => `background:${frameColor(v)};height:44px`),
      h('p', {}, '바탕 색'),
      choices(['#ffffff', '#fff4c2', '#dff3ff', '#ffe3ec', '#e6f5dc', '#2f2a4a'], deco.mat, () => '', (v) => { deco.mat = v; redraw(); }, (v) => `background:${v};height:44px`),
      h('p', {}, '스티커'),
      choices(DECOS, deco.sticker, (v) => v || '없음', (v) => { deco.sticker = v; redraw(); }),
      h('div', { className: 'row' }, save)));
  redraw();
}
$('#btnUpload').onclick = () => editWork(null);
// 누른 뒤 초점을 풀어야 스페이스바가 버튼을 다시 누르지 않습니다.
$('#btnJump').onpointerdown = (e) => { e.preventDefault(); world?.jump(); };
$('#btnLobby').onclick = (e) => { world?.goHall(null); e.currentTarget.blur(); };
$('#btnView').onclick = (e) => { world?.view(); e.currentTarget.blur(); };
addEventListener('click', (e) => { if (!$('#dlg').open) e.target.closest?.('header button')?.blur(); });

$('#btnList').onclick = () => {
  const grid = h('div', { className: 'grid' });
  const search = h('input', { placeholder: '친구 이름이나 작품 제목', oninput: () => fill() });
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    const list = data.works.filter((w) => !q || `${w.author} ${w.title}`.toLowerCase().includes(q));
    grid.replaceChildren(...(list.length ? list.map((w) => h('button', { onclick: () => { closeDialog(); world.goWork(w.id); showWork(w.id); } },
      h('img', { src: api.url(w.image), alt: '' }), h('b', {}, w.title), h('span', {}, w.author))) : [h('p', {}, '작품이 없어요')]));
  };
  show(h('h2', {}, '작품 찾아가기'), search,
    h('div', { className: 'row' }, data.room.halls.map((x) => h('button', { onclick: () => { closeDialog(); world.goHall(x.id); } }, x.name))),
    grid);
  fill();
};

$('#btnMe').onclick = () => {
  show(h('h2', {}, '내 모습 고르기'), choices(FACES, data.me.avatar.face, (v) => v, guard(async (v) => {
    world.face(v);
    await act('mg_set_avatar', { p_avatar: { face: v } });
    closeDialog();
  })));
};

// ── 조작법 안내 (F 키) ────────────────────────────
function toggleHelp() {
  if ($('#dlg').open && $('#dlgBody .help')) return closeDialog();
  if ($('#dlg').open || $('#play').hidden) return; // 다른 창이 열려 있으면 그대로 둡니다.
  const line = (key, what) => h('li', {}, h('b', {}, key), h('span', {}, what));
  show(h('h2', {}, '❓ 조작법'),
    h('ul', { className: 'comments help' },
      line('W A S D · 방향키', '걷기'),
      line('Space', '점프 (누르고 있으면 콩콩)'),
      line('Shift', '달리기'),
      line('V · 👀', '1인칭 보기 바꾸기'),
      line('Q E · 화면 끌기', '둘러보기'),
      line('누르기(터치)', '그곳으로 걷기, 문은 들어가기, 작품은 보기'),
      line('F', '이 안내 열고 닫기')),
    h('p', {}, '광장 오른쪽 점프 놀이터에서 ⭐까지 올라가 보세요!'),
    h('p', {}, '친구 작품에는 고운 말로 한마디 남겨요.'));
}
$('#btnHelp').onclick = (e) => { e.currentTarget.blur(); toggleHelp(); };
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  e.preventDefault();
  toggleHelp();
});

// ── 선생님 설정 ───────────────────────────────────
function showSettings() {
  const s = { ...DEFAULT_SETTINGS, ...data.room.settings };
  let halls = data.room.halls.map((x) => ({ ...x }));
  const title = h('input', { value: data.room.title, maxLength: 40 });
  const hallBox = h('div');
  const drawHalls = () => hallBox.replaceChildren(...halls.map((x, i) => h('div', {}, h('div', { className: 'row' },
    h('input', { value: x.name, maxLength: 12, oninput: (e) => { x.name = e.target.value; } }),
    h('input', { type: 'color', value: x.color, oninput: (e) => { x.color = e.target.value; } }),
    h('button', { type: 'button', disabled: i === 0, onclick: () => { [halls[i - 1], halls[i]] = [halls[i], halls[i - 1]]; drawHalls(); } }, '▲'),
    h('button', { type: 'button', className: 'danger', onclick: () => {
      if (data.works.some((w) => w.hall === x.id)) return toast('작품이 있는 전시관은 지울 수 없어요');
      halls.splice(i, 1); drawHalls();
    } }, '삭제')),
    h('textarea', { rows: 2, maxLength: 200, value: x.desc || '', placeholder: `${x.name} 소개글 (전시실 벽에 크게 붙어요)`, oninput: (e) => { x.desc = e.target.value; } }))));
  drawHalls();

  const check = (key, label) => h('label', { className: 'check' },
    h('input', { type: 'checkbox', checked: !!s[key], onchange: (e) => { s[key] = e.target.checked; } }), label);
  const max = h('input', { type: 'number', min: 1, max: 100, value: s.maxWorks });
  const banned = h('input', { value: s.banned });
  const pw = h('input', { type: 'password', placeholder: '바꿀 때만 4자 이상', autocomplete: 'new-password' });
  const link = `${location.origin}${location.pathname}?room=${data.room.code}`;
  const waiting = data.works.filter((w) => !w.approved);

  show(h('h2', {}, '⚙️ 설정'),
    h('div', { className: 'row' }, h('input', { value: link, readOnly: true }),
      h('button', { onclick: guard(async () => { await navigator.clipboard.writeText(link); toast('주소를 복사했어요'); }) }, '입장 주소 복사')),
    waiting.length ? h('div', {}, h('h3', {}, `확인 기다리는 작품 ${waiting.length}`),
      waiting.map((w) => h('div', { className: 'row' }, h('button', { onclick: () => showWork(w.id) }, `${w.author} - ${w.title}`)))) : null,
    h('form', { onsubmit: guard(async (e) => {
      e.preventDefault();
      if (halls.some((x) => !x.name.trim())) throw new Error('전시관 이름을 모두 적어 주세요');
      await act('mg_save_settings', {
        p_title: title.value, p_halls: halls, p_new_pw: pw.value || null,
        p_settings: { ...s, maxWorks: Math.max(1, Math.min(100, Number(max.value) || 10)), banned: banned.value },
      });
      closeDialog(); toast('설정을 저장했어요');
    }) },
      h('label', {}, '전시관 이름', title),
      h('h3', {}, '주제별 관'), hallBox,
      h('button', { type: 'button', onclick: () => {
        if (halls.length >= 12) return toast('전시관은 12개까지예요');
        halls.push({ id: 'h' + Date.now().toString(36), name: '새 관', color: '#c98a2b' }); drawHalls();
      } }, '＋ 관 추가'),
      h('h3', {}, '활동'),
      check('upload', '친구들이 작품 올리기·고치기'),
      check('comments', '댓글 쓰기'),
      check('approval', '선생님이 확인한 작품만 전시하기'),
      check('chat', '말풍선 인사'),
      h('label', {}, '한 사람이 올릴 수 있는 작품 수', max),
      h('label', {}, '쓰면 안 되는 말 (쉼표로 구분)', banned),
      h('label', {}, '선생님 비밀번호 바꾸기', pw),
      h('div', { className: 'row' }, h('button', { className: 'big' }, '저장하기'))),
    h('h3', {}, `친구 ${data.members.length}명`),
    data.members.map((m) => h('div', { className: 'row' }, h('span', {}, m.name),
      h('button', { onclick: guard(async () => {
        const pin = prompt(`${m.name}의 새 비밀번호 숫자 4자리`);
        if (pin === null) return;
        await act('mg_reset_pin', { p_member: m.id, p_pin: pin }); toast('바꿨어요');
      }) }, '비밀번호 새로 정하기'))));
}
$('#btnSettings').onclick = showSettings;

const saved = sessionStorage.getItem('mg_token');
if (saved) enter(saved).catch(() => sessionStorage.removeItem('mg_token'));
