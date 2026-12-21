-- Run once in a transaction. Dated songs are snapshots, including the first use.
drop trigger catalog_page on otos.pages;
drop trigger catalog_song on otos.songs;
drop function otos.catalog_page();
drop function otos.catalog_song();

create table otos.library_links (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references otos.library_songs on delete cascade,
  label text not null check(length(label) between 1 and 80),
  url text not null,
  created_at timestamptz not null default now(),
  unique(library_id,id), unique(library_id,url)
);
create unique index link_names on otos.library_links(library_id,lower(label));
create table otos.library_charts (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references otos.library_songs on delete cascade,
  label text not null check(length(label) between 1 and 80),
  created_at timestamptz not null default now(),
  unique(library_id,id)
);
create unique index chart_names on otos.library_charts(library_id,lower(label));

insert into otos.library_links(library_id,label,url)
  select id,'Original',listening_url from otos.library_songs where listening_url is not null;
insert into otos.library_charts(library_id,label)
  select distinct library_id,'Original' from otos.library_pages;
alter table otos.library_pages add column chart_id uuid;
-- Public catalog identifiers and private page identifiers must be independent.
update otos.library_pages p set chart_id=c.id,id=gen_random_uuid()
  from otos.library_charts c where p.library_id=c.library_id;
alter table otos.library_pages alter column chart_id set not null,
  add foreign key(library_id,chart_id) references otos.library_charts(library_id,id) on delete cascade,
  add unique(chart_id,position);
alter table otos.library_songs drop column listening_url;

alter table otos.songs alter column library_id set not null,
  add column link_id uuid, add column chart_id uuid,
  add foreign key(library_id,link_id) references otos.library_links(library_id,id),
  add foreign key(library_id,chart_id) references otos.library_charts(library_id,id);
update otos.songs s set link_id=l.id from otos.library_links l
  where l.library_id=s.library_id and l.url=s.listening_url;
update otos.songs s set chart_id=c.id from otos.library_charts c
  where c.library_id=s.library_id and
    array(select p.checksum from otos.library_pages p where p.chart_id=c.id order by position) =
    array(select u.checksum from otos.pages p join otos.uploads u on u.id=p.id where p.song=s.id order by position);

-- A draft belongs either to a dated set or to a library contribution.
alter table otos.uploads alter column setlist drop not null,
  drop constraint uploads_object_key_key,
  add column library_draft uuid references otos.library_songs on delete cascade,
  add check(num_nonnulls(setlist,library_draft)=1);
-- Copies reference the same verified bytes. Only positions and attachment IDs change.
create index upload_key on otos.uploads(object_key);
create or replace function otos.queue_deleted_upload() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from otos.library_pages where object_key=old.object_key)
     and not exists(select 1 from otos.uploads where object_key=old.object_key) then
    insert into otos.object_cleanup(object_key,after_at)
      values(old.object_key,case when old.verified then now() else greatest(now(),old.created_at + interval '6 minutes') end)
      on conflict do nothing;
  end if;
  return old;
end $$;

grant select,insert on otos.library_links,otos.library_charts to otos_app;
revoke update,delete on otos.library_songs,otos.library_pages,otos.library_links,otos.library_charts from otos_app;
insert into otos.migrations(version) values(6);
