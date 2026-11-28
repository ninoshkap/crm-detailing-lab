-- The Detailing Lab CRM · esquema de Supabase
-- 1) Tablas
create table if not exists public.perfiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nombre  text,
  correo  text,
  is_owner boolean not null default false,
  creado  timestamptz not null default now()
);
create table if not exists public.docs (
  path text primary key,
  col  text not null,
  id   text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists docs_col_idx on public.docs(col);

-- 2) Funciones de apoyo
create or replace function public.es_owner() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.perfiles where user_id = auth.uid() and is_owner) $$;

create or replace function public.rol_actual() returns text
language sql stable security definer set search_path = public as
$$ select data->>'rol' from public.docs
   where path = 'roles/' || auth.uid()::text and coalesce(data->>'estado','') <> 'inactivo' $$;

create or replace function public.es_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select public.es_owner() or public.rol_actual() is not null $$;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select public.es_owner() or public.rol_actual() = 'admin' $$;

-- 3) La primera persona que crea cuenta queda como propietaria
create or replace function public.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles(user_id, nombre, correo, is_owner)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'nombre',''), split_part(new.email,'@',1)),
          new.email,
          not exists(select 1 from public.perfiles));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.nuevo_usuario();

-- 4) Seguridad (RLS)
alter table public.perfiles enable row level security;
alter table public.docs enable row level security;

drop policy if exists perfiles_select on public.perfiles;
create policy perfiles_select on public.perfiles for select to authenticated
  using (user_id = auth.uid() or public.es_staff());

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select to authenticated using (
  public.es_staff()
  or path = 'solicitudes/' || auth.uid()::text
  or path = 'roles/' || auth.uid()::text
  or col = 'data/users/' || auth.uid()::text
);

-- Colecciones que solo administran propietario o administradores
-- (salvo la propia solicitud de acceso, la propia presencia y las preferencias propias)
drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (
  path in ('solicitudes/' || auth.uid()::text, 'presencia/' || auth.uid()::text)
  or col = 'data/users/' || auth.uid()::text
  or (col in ('roles','config','invitaciones','solicitudes','presencia') and public.es_admin())
  or (col not in ('roles','config','invitaciones','solicitudes','presencia') and col not like 'data/users/%' and public.es_staff())
);
drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated using (
  path in ('solicitudes/' || auth.uid()::text, 'presencia/' || auth.uid()::text)
  or col = 'data/users/' || auth.uid()::text
  or (col in ('roles','config','invitaciones','solicitudes','presencia') and public.es_admin())
  or (col not in ('roles','config','invitaciones','solicitudes','presencia') and col not like 'data/users/%' and public.es_staff())
) with check (
  path in ('solicitudes/' || auth.uid()::text, 'presencia/' || auth.uid()::text)
  or col = 'data/users/' || auth.uid()::text
  or (col in ('roles','config','invitaciones','solicitudes','presencia') and public.es_admin())
  or (col not in ('roles','config','invitaciones','solicitudes','presencia') and col not like 'data/users/%' and public.es_staff())
);
drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated using (
  path in ('solicitudes/' || auth.uid()::text, 'presencia/' || auth.uid()::text)
  or col = 'data/users/' || auth.uid()::text
  or (col in ('roles','config','invitaciones','solicitudes','presencia') and public.es_admin())
  or (col not in ('roles','config','invitaciones','solicitudes','presencia') and col not like 'data/users/%' and public.es_staff())
);

-- 5) Tiempo real
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- 6) Fotos
insert into storage.buckets (id, name, public) values ('fotos','fotos', true) on conflict (id) do nothing;
drop policy if exists fotos_insert on storage.objects;
create policy fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.es_staff());
drop policy if exists fotos_delete on storage.objects;
create policy fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.es_staff());
