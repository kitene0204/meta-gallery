// 화면은 api.call / api.upload / api.url / api.connect 만 씁니다.
// 연습 모드는 setup.sql 의 함수들을 이 컴퓨터(localStorage) 위에서 똑같이 흉내 냅니다.
import { PRACTICE, SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const practice = PRACTICE || new URLSearchParams(location.search).has('practice');

const KEY = 'mg_practice_v1';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const load = () => JSON.parse(localStorage.getItem(KEY) || '{"rooms":{},"members":[],"works":[]}');
const store = (db) => {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { throw new Error('연습 모드 저장 공간이 가득 찼어요. 작품을 몇 개 지워 주세요'); }
};
const fail = (m) => { throw new Error(m); };

function who(db, token) {
  const me = db.members.find((m) => m.token === token);
  if (!me) fail('다시 입장해 주세요');
  return me;
}
const teacherOnly = (me) => me.teacher || fail('선생님만 할 수 있어요');

const local = {
  mg_create_room(db, a) {
    const code = a.p_code.trim().toLowerCase();
    if (!/^[a-z0-9-]{3,20}$/.test(code)) fail('입장 코드는 영어 소문자·숫자 3~20자예요');
    if (a.p_pw.length < 4) fail('선생님 비밀번호는 4자 이상이에요');
    if (db.rooms[code]) fail('이미 있는 입장 코드예요');
    db.rooms[code] = { code, title: a.p_title.trim() || '우리 전시관', pw: a.p_pw, channel: uid(), halls: a.p_halls, settings: a.p_settings };
    const token = uid();
    db.members.push({ id: uid(), room: code, name: '선생님', teacher: true, token, avatar: {} });
    return { token };
  },
  mg_teacher_join(db, a) {
    const r = db.rooms[a.p_code.trim().toLowerCase()] || fail('없는 입장 코드예요');
    if (r.pw !== a.p_pw) fail('비밀번호가 달라요');
    return { token: db.members.find((m) => m.room === r.code && m.teacher).token };
  },
  mg_join(db, a) {
    const r = db.rooms[a.p_code.trim().toLowerCase()] || fail('없는 입장 코드예요');
    const name = a.p_name.trim().slice(0, 12);
    if (!name || !/^\d{4}$/.test(a.p_pin)) fail('이름과 숫자 4자리를 넣어 주세요');
    let m = db.members.find((x) => x.room === r.code && x.name === name && !x.teacher);
    if (!m) db.members.push((m = { id: uid(), room: r.code, name, pin: a.p_pin, teacher: false, token: uid(), avatar: {} }));
    else if (m.pin !== a.p_pin) fail('비밀번호가 달라요. 같은 이름의 친구가 있다면 이름 뒤에 번호를 붙여요');
    return { token: m.token };
  },
  mg_state(db, a) {
    const me = who(db, a.p_token);
    const r = db.rooms[me.room];
    const nameOf = (id) => db.members.find((m) => m.id === id)?.name || '?';
    return {
      room: { code: r.code, title: r.title, halls: r.halls, settings: r.settings, channel: r.channel },
      me: { id: me.id, name: me.name, teacher: me.teacher, avatar: me.avatar },
      works: db.works
        .filter((w) => w.room === r.code && (w.approved || me.teacher || w.owner === me.id))
        .map((w) => ({ ...w, author: nameOf(w.owner), comments: w.comments.map((c) => ({ ...c, author: nameOf(c.owner) })) })),
      members: me.teacher ? db.members.filter((m) => m.room === r.code && !m.teacher).map(({ id, name }) => ({ id, name })) : [],
    };
  },
  mg_save_work(db, a) {
    const me = who(db, a.p_token), r = db.rooms[me.room], p = a.p_work;
    if (!me.teacher && r.settings.upload === false) fail('지금은 작품을 올리거나 고칠 수 없어요');
    if (!p.title?.trim()) fail('작품 제목을 적어 주세요');
    if (!r.halls.some((h) => h.id === p.hall)) fail('전시관을 골라 주세요');
    const ok = me.teacher || !r.settings.approval;
    const fields = { hall: p.hall, title: p.title.slice(0, 40), description: (p.description || '').slice(0, 500), deco: p.deco || {} };
    if (!p.id) {
      if (!p.image) fail('그림을 골라 주세요');
      if (!me.teacher && db.works.filter((w) => w.owner === me.id).length >= (r.settings.maxWorks ?? 10)) fail('올릴 수 있는 작품 수를 다 채웠어요');
      db.works.push({ ...fields, id: uid(), room: r.code, owner: me.id, image: p.image, approved: ok, comments: [], stickers: [] });
    } else {
      const w = db.works.find((x) => x.id === p.id && x.room === r.code);
      if (!w || (w.owner !== me.id && !me.teacher)) fail('내 작품만 고칠 수 있어요');
      Object.assign(w, fields, me.teacher ? {} : { approved: ok });
    }
  },
  mg_delete_work(db, a) {
    const me = who(db, a.p_token);
    db.works = db.works.filter((w) => !(w.id === a.p_id && w.room === me.room && (w.owner === me.id || me.teacher)));
  },
  mg_approve(db, a) {
    const me = who(db, a.p_token); teacherOnly(me);
    const w = db.works.find((x) => x.id === a.p_id && x.room === me.room);
    if (w) w.approved = a.p_ok;
  },
  mg_comment(db, a) {
    const me = who(db, a.p_token), r = db.rooms[me.room], body = a.p_body.trim();
    if (!me.teacher && r.settings.comments === false) fail('지금은 댓글을 쓸 수 없어요');
    if (!body) return;
    const banned = (r.settings.banned || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (banned.some((b) => body.toLowerCase().includes(b))) fail('고운 말로 다시 써 주세요');
    const w = db.works.find((x) => x.id === a.p_work && x.room === me.room) || fail('작품을 찾을 수 없어요');
    w.comments.push({ id: uid(), owner: me.id, body: body.slice(0, 200) });
  },
  mg_delete_comment(db, a) {
    const me = who(db, a.p_token);
    for (const w of db.works.filter((x) => x.room === me.room))
      w.comments = w.comments.filter((c) => !(c.id === a.p_id && (c.owner === me.id || me.teacher)));
  },
  mg_sticker(db, a) {
    const me = who(db, a.p_token);
    const w = db.works.find((x) => x.id === a.p_work && x.room === me.room);
    if (!w) return;
    const i = w.stickers.findIndex((s) => s.who === me.id && s.sticker === a.p_sticker);
    if (i >= 0) w.stickers.splice(i, 1); else w.stickers.push({ who: me.id, sticker: a.p_sticker });
  },
  mg_heart(db, a) {
    const me = who(db, a.p_token);
    const w = db.works.find((x) => x.id === a.p_work && x.room === me.room);
    if (!w) return;
    const n = Math.min(Math.max(a.p_n || 1, 1), 50);
    const mine = w.stickers.find((s) => s.who === me.id && s.sticker === '❤️');
    if (mine) mine.n = Math.min((mine.n || 1) + n, 999); else w.stickers.push({ who: me.id, sticker: '❤️', n });
  },
  mg_set_avatar(db, a) { who(db, a.p_token).avatar = a.p_avatar; },
  mg_save_settings(db, a) {
    const me = who(db, a.p_token); teacherOnly(me);
    const r = db.rooms[me.room];
    if (a.p_halls.length < 1 || a.p_halls.length > 12) fail('전시관은 1~12개예요');
    if (db.works.some((w) => w.room === r.code && !a.p_halls.some((h) => h.id === w.hall))) fail('작품이 있는 전시관은 지울 수 없어요');
    Object.assign(r, { title: a.p_title.trim() || r.title, halls: a.p_halls, settings: a.p_settings });
    if (a.p_new_pw?.length >= 4) r.pw = a.p_new_pw;
  },
  mg_reset_pin(db, a) {
    const me = who(db, a.p_token); teacherOnly(me);
    if (!/^\d{4}$/.test(a.p_pin)) fail('숫자 4자리를 넣어 주세요');
    const m = db.members.find((x) => x.id === a.p_member && x.room === me.room && !x.teacher);
    if (m) Object.assign(m, { pin: a.p_pin, token: uid() });
  },
};

let sb;
async function client() {
  if (!sb) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  }
  return sb;
}

export const api = {
  async call(fn, args) {
    if (practice) {
      const db = load();
      const out = local[fn](db, args);
      if (fn !== 'mg_state') store(db);
      return out ?? null;
    }
    const { data, error } = await (await client()).rpc(fn, args);
    if (error) throw new Error(error.code === 'PGRST202' ? 'Supabase 준비가 아직 안 됐어요 (setup.sql 실행 필요)' : error.message);
    if (data?.error) throw new Error(data.error);
    return data;
  },

  async upload(room, blob) {
    if (practice) {
      return new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(blob); });
    }
    const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
    const path = `${room}/${uid()}.${ext}`;
    const { error } = await (await client()).storage.from('mg-art').upload(path, blob, { contentType: blob.type });
    if (error) throw new Error('그림을 올리지 못했어요: ' + error.message);
    return path;
  },

  url(image) {
    return image.startsWith('data:') ? image : `${SUPABASE_URL}/storage/v1/object/public/mg-art/${image}`;
  },

  // 다른 친구들의 위치와 "바뀌었어요" 알림. 돌려주는 값: move(상태), changed(), close()
  async connect(channel, myId, onPeer, onChanged) {
    const receive = (type, p) => {
      if (p.id === myId) return;
      if (type === 'move') onPeer(p); else onChanged();
    };
    let send, close;
    if (practice) {
      const bc = new BroadcastChannel('mg-' + channel);
      bc.onmessage = (e) => receive(e.data.type, e.data.payload);
      send = (type, payload) => bc.postMessage({ type, payload });
      close = () => bc.close();
    } else {
      const c = await client();
      const ch = c.channel('mg-' + channel);
      for (const type of ['move', 'changed']) ch.on('broadcast', { event: type }, (m) => receive(type, m.payload));
      ch.subscribe();
      send = (type, payload) => ch.send({ type: 'broadcast', event: type, payload });
      close = () => c.removeChannel(ch);
    }
    return { move: (s) => send('move', { ...s, id: myId }), changed: () => send('changed', { id: myId }), close };
  },
};
