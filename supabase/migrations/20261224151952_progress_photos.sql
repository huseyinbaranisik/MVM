-- İlerleme fotoğrafları: satır (gün + dosya yolu) ve özel bucket. Her kullanıcı yalnızca kendi satırına ve kendi klasörüne (<uid>/...) erişir.
create table public.progress_photos (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  date date not null,
  path text not null unique,
  created_at timestamptz not null default now(),
  check (path like user_id::text || '/%')
);
create index on public.progress_photos (user_id, date);
alter table public.progress_photos enable row level security;
create policy "own rows" on public.progress_photos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('progress-photos', 'progress-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy "progress_photos_select" on storage.objects for select to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "progress_photos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "progress_photos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
