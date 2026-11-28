-- Hybridlab ↔ MergeSport hesap bağlantısı (ayrı auth, bağlanabilir kimlik).
-- athletes.mergesport_user_id koç alanı olarak kalır; kullanıcı kendi bağını bu tabloda tutar.

create table if not exists public.user_mergesport_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mergesport_user_id bigint not null,
  mergesport_email text,
  linked_at timestamptz not null default now(),
  unique (mergesport_user_id)
);

create index if not exists user_mergesport_links_ms_idx
  on public.user_mergesport_links (mergesport_user_id);

alter table public.user_mergesport_links enable row level security;

create policy uml_select on public.user_mergesport_links
  for select to authenticated
  using (user_id = (select auth.uid()) or app.is_platform_admin());

create policy uml_insert on public.user_mergesport_links
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy uml_update on public.user_mergesport_links
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy uml_delete on public.user_mergesport_links
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Bridge sonrası kendi satırını yazar (ms_uid tekil: başka kullanıcıya aitse hata).
create or replace function public.claim_mergesport_link(p_ms_uid bigint, p_email text default null)
returns public.user_mergesport_links
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row public.user_mergesport_links;
begin
  if uid is null then
    raise exception 'Oturum gerekli';
  end if;
  if p_ms_uid is null or p_ms_uid <= 0 then
    raise exception 'Geçersiz MergeSport kullanıcı kimliği';
  end if;
  if exists (
    select 1 from public.user_mergesport_links l
    where l.mergesport_user_id = p_ms_uid and l.user_id <> uid
  ) then
    raise exception 'Bu MergeSport hesabı başka bir Hybridlab kullanıcısına bağlı';
  end if;

  insert into public.user_mergesport_links (user_id, mergesport_user_id, mergesport_email, linked_at)
  values (uid, p_ms_uid, nullif(btrim(coalesce(p_email, '')), ''), now())
  on conflict (user_id) do update
    set mergesport_user_id = excluded.mergesport_user_id,
        mergesport_email = coalesce(excluded.mergesport_email, public.user_mergesport_links.mergesport_email),
        linked_at = now()
  returning * into row;

  -- athletes.mergesport_user_id koç alanıdır (athletes_guard); burada dokunulmaz.
  return row;
end;
$$;

create or replace function public.unlink_mergesport_link()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Oturum gerekli';
  end if;
  delete from public.user_mergesport_links where user_id = uid;
end;
$$;

revoke all on function public.claim_mergesport_link(bigint, text) from public;
revoke all on function public.unlink_mergesport_link() from public;
grant execute on function public.claim_mergesport_link(bigint, text) to authenticated;
grant execute on function public.unlink_mergesport_link() to authenticated;
