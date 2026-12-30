-- 하트 누적 (setup.sql 다음에 한 번 실행. 여러 번 실행해도 안전합니다.)
alter table public.mg_stickers add column if not exists n int not null default 1;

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
