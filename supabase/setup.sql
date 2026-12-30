-- 메타버스 전시관: Supabase SQL Editor 에 통째로 붙여넣고 Run. 여러 번 실행해도 안전합니다.
-- 표는 직접 열지 않고(RLS, 정책 없음) 함수(RPC)로만 접근합니다. 이름은 모두 mg_ 로 시작합니다.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.mg_rooms (
  code         text primary key,
  title        text not null,
  teacher_hash text not null,
  channel      uuid not null default gen_random_uuid(),
  halls        jsonb not null,
  settings     jsonb not null,
  fails        int not null default 0,
  locked_until timestamptz,
  created_at   timestamptz not null default now()
);

create table if not exists public.mg_members (
  id           uuid primary key default gen_random_uuid(),
  room_code    text not null references public.mg_rooms(code) on delete cascade,
  name         text not null,
  pin_hash     text not null default '',
  token        uuid not null unique default gen_random_uuid(),
  is_teacher   boolean not null default false,
  avatar       jsonb not null default '{}',
  fails        int not null default 0,
  locked_until timestamptz,
  unique (room_code, name, is_teacher)
);

create table if not exists public.mg_works (
  id          uuid primary key default gen_random_uuid(),
  room_code   text not null references public.mg_rooms(code) on delete cascade,
  member_id   uuid not null references public.mg_members(id) on delete cascade,
  hall_id     text not null,
  title       text not null,
  description text not null default '',
  image       text not null,
  deco        jsonb not null default '{}',
  approved    boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.mg_comments (
  id         uuid primary key default gen_random_uuid(),
  work_id    uuid not null references public.mg_works(id) on delete cascade,
  member_id  uuid not null references public.mg_members(id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.mg_stickers (
  work_id   uuid not null references public.mg_works(id) on delete cascade,
  member_id uuid not null references public.mg_members(id) on delete cascade,
  sticker   text not null,
  primary key (work_id, member_id, sticker)
);

alter table public.mg_stickers add column if not exists n int not null default 1;

alter table public.mg_rooms    enable row level security;
alter table public.mg_members  enable row level security;
alter table public.mg_works    enable row level security;
alter table public.mg_comments enable row level security;
alter table public.mg_stickers enable row level security;
revoke all on public.mg_rooms, public.mg_members, public.mg_works, public.mg_comments, public.mg_stickers from anon, authenticated;

-- 열쇠(token)로 사람 찾기 (안쪽에서만 씀)
create or replace function public.mg_me(p_token uuid) returns public.mg_members
language plpgsql security definer set search_path = public as $$
declare m public.mg_members;
begin
  select * into m from mg_members where token = p_token;
  if not found then raise exception '다시 입장해 주세요'; end if;
  return m;
end $$;

create or replace function public.mg_create_room(p_code text, p_title text, p_pw text, p_halls jsonb, p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c text := lower(trim(p_code)); t uuid;
begin
  if c !~ '^[a-z0-9-]{3,20}$' then return jsonb_build_object('error','입장 코드는 영어 소문자·숫자 3~20자예요'); end if;
  if length(coalesce(p_pw,'')) < 4 then return jsonb_build_object('error','선생님 비밀번호는 4자 이상이에요'); end if;
  if exists (select 1 from mg_rooms where code = c) then return jsonb_build_object('error','이미 있는 입장 코드예요'); end if;
  insert into mg_rooms(code, title, teacher_hash, halls, settings)
    values (c, left(coalesce(nullif(trim(p_title),''),'우리 전시관'),40), crypt(p_pw, gen_salt('bf')), p_halls, p_settings);
  insert into mg_members(room_code, name, is_teacher) values (c, '선생님', true) returning token into t;
  return jsonb_build_object('token', t);
end $$;

-- 틀린 횟수를 남겨야 해서 예외 대신 {error} 를 돌려줍니다. 10번 틀리면 5분 잠금.
create or replace function public.mg_teacher_join(p_code text, p_pw text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r mg_rooms; t uuid;
begin
  select * into r from mg_rooms where code = lower(trim(p_code)) for update;
  if not found then return jsonb_build_object('error','없는 입장 코드예요'); end if;
  if r.locked_until > now() then return jsonb_build_object('error','여러 번 틀려서 잠시 잠겼어요. 5분 뒤에 해 주세요'); end if;
  if r.teacher_hash <> crypt(coalesce(p_pw,''), r.teacher_hash) then
    update mg_rooms set fails = case when fails >= 9 then 0 else fails + 1 end,
      locked_until = case when fails >= 9 then now() + interval '5 minutes' end where code = r.code;
    return jsonb_build_object('error','비밀번호가 달라요');
  end if;
  update mg_rooms set fails = 0, locked_until = null where code = r.code;
  select token into t from mg_members where room_code = r.code and is_teacher;
  return jsonb_build_object('token', t);
end $$;

create or replace function public.mg_join(p_code text, p_name text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r mg_rooms; m mg_members; n text := left(trim(coalesce(p_name,'')),12);
begin
  select * into r from mg_rooms where code = lower(trim(p_code));
  if not found then return jsonb_build_object('error','없는 입장 코드예요'); end if;
  if n = '' or coalesce(p_pin,'') !~ '^[0-9]{4}$' then return jsonb_build_object('error','이름과 숫자 4자리를 넣어 주세요'); end if;
  select * into m from mg_members where room_code = r.code and name = n and not is_teacher for update;
  if not found then
    if (select count(*) from mg_members where room_code = r.code) >= 500 then return jsonb_build_object('error','인원이 가득 찼어요'); end if;
    insert into mg_members(room_code, name, pin_hash) values (r.code, n, crypt(p_pin, gen_salt('bf'))) returning * into m;
  elsif m.locked_until > now() then
    return jsonb_build_object('error','여러 번 틀려서 잠시 잠겼어요. 5분 뒤에 해 주세요');
  elsif m.pin_hash <> crypt(p_pin, m.pin_hash) then
    update mg_members set fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '5 minutes' end where id = m.id;
    return jsonb_build_object('error','비밀번호가 달라요. 같은 이름의 친구가 있다면 이름 뒤에 번호를 붙여요');
  else
    update mg_members set fails = 0, locked_until = null where id = m.id;
  end if;
  return jsonb_build_object('token', m.token);
end $$;

create or replace function public.mg_state(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token); r mg_rooms;
begin
  select * into r from mg_rooms where code = me.room_code;
  return jsonb_build_object(
    'room', jsonb_build_object('code', r.code, 'title', r.title, 'halls', r.halls, 'settings', r.settings, 'channel', r.channel),
    'me', jsonb_build_object('id', me.id, 'name', me.name, 'teacher', me.is_teacher, 'avatar', me.avatar),
    'works', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'owner', w.member_id, 'author', a.name, 'hall', w.hall_id, 'title', w.title,
        'description', w.description, 'image', w.image, 'deco', w.deco, 'approved', w.approved,
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'owner', c.member_id, 'author', cm.name, 'body', c.body) order by c.created_at)
                              from mg_comments c join mg_members cm on cm.id = c.member_id where c.work_id = w.id), '[]'::jsonb),
        'stickers', coalesce((select jsonb_agg(jsonb_build_object('who', s.member_id, 'sticker', s.sticker, 'n', s.n))
                              from mg_stickers s where s.work_id = w.id), '[]'::jsonb)
      ) order by w.created_at)
      from mg_works w join mg_members a on a.id = w.member_id
      where w.room_code = r.code and (w.approved or me.is_teacher or w.member_id = me.id)
    ), '[]'::jsonb),
    'members', case when me.is_teacher then coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
      from mg_members where room_code = r.code and not is_teacher), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

create or replace function public.mg_save_work(p_token uuid, p_work jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token); r mg_rooms; old mg_works; ok boolean;
begin
  select * into r from mg_rooms where code = me.room_code;
  if not me.is_teacher and not coalesce((r.settings->>'upload')::boolean, true) then raise exception '지금은 작품을 올리거나 고칠 수 없어요'; end if;
  if coalesce(trim(p_work->>'title'),'') = '' then raise exception '작품 제목을 적어 주세요'; end if;
  if not exists (select 1 from jsonb_array_elements(r.halls) h where h->>'id' = p_work->>'hall') then raise exception '전시관을 골라 주세요'; end if;
  ok := me.is_teacher or not coalesce((r.settings->>'approval')::boolean, false);
  if p_work->>'id' is null then
    if coalesce(p_work->>'image','') !~ ('^' || r.code || '/[a-z0-9-]+\.(webp|jpg|png)$') then raise exception '그림을 골라 주세요'; end if;
    if (select count(*) from mg_works where member_id = me.id) >= coalesce((r.settings->>'maxWorks')::int, 10) and not me.is_teacher then
      raise exception '올릴 수 있는 작품 수를 다 채웠어요';
    end if;
    insert into mg_works(room_code, member_id, hall_id, title, description, image, deco, approved)
      values (r.code, me.id, p_work->>'hall', left(p_work->>'title',40), left(coalesce(p_work->>'description',''),500),
              p_work->>'image', coalesce(p_work->'deco','{}'), ok);
  else
    select * into old from mg_works where id = (p_work->>'id')::uuid and room_code = r.code;
    if not found or (old.member_id <> me.id and not me.is_teacher) then raise exception '내 작품만 고칠 수 있어요'; end if;
    update mg_works set hall_id = p_work->>'hall', title = left(p_work->>'title',40),
      description = left(coalesce(p_work->>'description',''),500), deco = coalesce(p_work->'deco','{}'),
      approved = case when me.is_teacher then approved else ok end
      where id = old.id;
  end if;
end $$;

create or replace function public.mg_delete_work(p_token uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token);
begin
  delete from mg_works where id = p_id and room_code = me.room_code and (member_id = me.id or me.is_teacher);
end $$;

create or replace function public.mg_approve(p_token uuid, p_id uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token);
begin
  if not me.is_teacher then raise exception '선생님만 할 수 있어요'; end if;
  update mg_works set approved = p_ok where id = p_id and room_code = me.room_code;
end $$;

create or replace function public.mg_comment(p_token uuid, p_work uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token); r mg_rooms; word text;
begin
  select * into r from mg_rooms where code = me.room_code;
  if not me.is_teacher and not coalesce((r.settings->>'comments')::boolean, true) then raise exception '지금은 댓글을 쓸 수 없어요'; end if;
  if coalesce(trim(p_body),'') = '' then return; end if;
  for word in select trim(x) from unnest(string_to_array(coalesce(r.settings->>'banned',''), ',')) x loop
    if word <> '' and position(lower(word) in lower(p_body)) > 0 then raise exception '고운 말로 다시 써 주세요'; end if;
  end loop;
  if not exists (select 1 from mg_works where id = p_work and room_code = r.code and (approved or member_id = me.id or me.is_teacher)) then
    raise exception '작품을 찾을 수 없어요';
  end if;
  insert into mg_comments(work_id, member_id, body) values (p_work, me.id, left(trim(p_body),200));
end $$;

create or replace function public.mg_delete_comment(p_token uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token);
begin
  delete from mg_comments c using mg_works w
   where c.id = p_id and w.id = c.work_id and w.room_code = me.room_code
     and (c.member_id = me.id or me.is_teacher);
end $$;

create or replace function public.mg_sticker(p_token uuid, p_work uuid, p_sticker text)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token);
begin
  if not exists (select 1 from mg_works where id = p_work and room_code = me.room_code) then return; end if;
  delete from mg_stickers where work_id = p_work and member_id = me.id and sticker = p_sticker;
  if not found then insert into mg_stickers values (p_work, me.id, left(p_sticker,8)); end if;
end $$;

create or replace function public.mg_set_avatar(p_token uuid, p_avatar jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token);
begin
  update mg_members set avatar = p_avatar where id = me.id;
end $$;

create or replace function public.mg_save_settings(p_token uuid, p_title text, p_halls jsonb, p_settings jsonb, p_new_pw text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare me mg_members := mg_me(p_token);
begin
  if not me.is_teacher then raise exception '선생님만 할 수 있어요'; end if;
  if jsonb_array_length(p_halls) not between 1 and 12 then raise exception '전시관은 1~12개예요'; end if;
  if exists (select 1 from mg_works w where w.room_code = me.room_code
             and not exists (select 1 from jsonb_array_elements(p_halls) h where h->>'id' = w.hall_id)) then
    raise exception '작품이 있는 전시관은 지울 수 없어요';
  end if;
  update mg_rooms set title = left(coalesce(nullif(trim(p_title),''), title),40), halls = p_halls, settings = p_settings,
    teacher_hash = case when length(coalesce(p_new_pw,'')) >= 4 then crypt(p_new_pw, gen_salt('bf')) else teacher_hash end
    where code = me.room_code;
end $$;

-- 비밀번호를 잊은 학생: 선생님이 새 숫자 4자리를 정해 줌
create or replace function public.mg_reset_pin(p_token uuid, p_member uuid, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare me mg_members := mg_me(p_token);
begin
  if not me.is_teacher or p_pin !~ '^[0-9]{4}$' then raise exception '숫자 4자리를 넣어 주세요'; end if;
  update mg_members set pin_hash = crypt(p_pin, gen_salt('bf')), token = gen_random_uuid(), fails = 0, locked_until = null
   where id = p_member and room_code = me.room_code and not is_teacher;
end $$;

-- 하트는 누를 때마다 쌓입니다(한 사람이 한 작품에 999개까지). 화면이 모아서 한 번에 보냅니다.
create or replace function public.mg_heart(p_token uuid, p_work uuid, p_n int)
returns void language plpgsql security definer set search_path = public as $$
declare me mg_members := mg_me(p_token); add_n int := least(greatest(coalesce(p_n, 1), 1), 50);
begin
  if not exists (select 1 from mg_works where id = p_work and room_code = me.room_code and (approved or member_id = me.id or me.is_teacher)) then return; end if;
  insert into mg_stickers(work_id, member_id, sticker, n) values (p_work, me.id, '❤️', add_n)
  on conflict (work_id, member_id, sticker) do update set n = least(mg_stickers.n + add_n, 999);
end $$;
grant execute on function public.mg_heart(uuid, uuid, int) to anon, authenticated;

revoke all on function public.mg_me(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'mg_create_room(text,text,text,jsonb,jsonb)','mg_teacher_join(text,text)','mg_join(text,text,text)','mg_state(uuid)',
    'mg_save_work(uuid,jsonb)','mg_delete_work(uuid,uuid)','mg_approve(uuid,uuid,boolean)','mg_comment(uuid,uuid,text)',
    'mg_delete_comment(uuid,uuid)','mg_sticker(uuid,uuid,text)','mg_set_avatar(uuid,jsonb)',
    'mg_save_settings(uuid,text,jsonb,jsonb,text)','mg_reset_pin(uuid,uuid,text)'] loop
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

-- 작품 그림 보관함: 새 그림 올리기만 가능(덮어쓰기·지우기 불가), 5MB 까지
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mg-art', 'mg-art', true, 5242880, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;
drop policy if exists "mg art upload" on storage.objects;
create policy "mg art upload" on storage.objects for insert to anon, authenticated with check (bucket_id = 'mg-art');
