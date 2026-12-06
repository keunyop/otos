alter table otos."user" add column "displayName" text check (length("displayName") between 1 and 80);

create table otos.library_songs (
  id uuid primary key,
  title text not null check (length(title) between 1 and 160),
  listening_url text
);
create table otos.library_pages (
  id uuid primary key,
  library_id uuid not null references otos.library_songs on delete cascade,
  position integer not null,
  object_key text not null unique,
  mime text not null, size integer not null, checksum text not null,
  width integer not null, height integer not null
);
create index library_page_order on otos.library_pages(library_id,position);
create index recordings_song_date on otos.recordings(song,created_at desc) where verified;

-- Keep the same representative as the previous library search.
create temporary table library_sources on commit drop as
select distinct on (coalesce(s.library_id,s.id)) coalesce(s.library_id,s.id) library_id,s.id,s.title,s.listening_url
from otos.songs s join otos.setlists l on l.id=s.setlist
order by coalesce(s.library_id,s.id),(s.id=s.library_id) desc,l.service_date desc,s.id;
insert into otos.library_songs select library_id,title,listening_url from library_sources;
insert into otos.library_pages
select u.id,r.library_id,p.position,u.object_key,u.mime,u.size,u.checksum,u.width,u.height
from library_sources r join otos.pages p on p.song=r.id join otos.uploads u on u.id=p.id where u.verified;

alter table otos.likes drop constraint likes_song_fkey;
insert into otos.likes(song,member)
select coalesce(s.library_id,s.id),v.member from otos.likes v join otos.songs s on s.id=v.song
on conflict do nothing;
delete from otos.likes v where not exists (select 1 from otos.library_songs l where l.id=v.song);
alter table otos.likes add foreign key(song) references otos.library_songs(id) on delete cascade;

create function otos.catalog_song() returns trigger language plpgsql set search_path='' as $$
begin
  new.library_id := coalesce(new.library_id,new.id);
  if new.library_id=new.id then
    if tg_op='INSERT' then
      insert into otos.library_songs(id,title,listening_url) values(new.id,new.title,new.listening_url);
    else
      update otos.library_songs set title=new.title,listening_url=new.listening_url where id=new.id;
    end if;
  end if;
  return new;
end $$;
create trigger catalog_song before insert or update of title,listening_url on otos.songs
for each row execute function otos.catalog_song();
alter table otos.songs add foreign key(library_id) references otos.library_songs(id);

create function otos.catalog_page() returns trigger language plpgsql set search_path='' as $$
begin
  insert into otos.library_pages(id,library_id,position,object_key,mime,size,checksum,width,height)
  select u.id,s.library_id,new.position,u.object_key,u.mime,u.size,u.checksum,u.width,u.height
  from otos.songs s join otos.uploads u on u.id=new.id where s.id=new.song and s.library_id=s.id and u.verified
  on conflict(id) do update set position=excluded.position;
  return new;
end $$;
create trigger catalog_page after insert on otos.pages for each row execute function otos.catalog_page();

create or replace function otos.queue_deleted_upload() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from otos.library_pages where object_key=old.object_key) then
    insert into otos.object_cleanup(object_key,after_at) values(old.object_key,case when old.verified then now() else greatest(now(),old.created_at + interval '6 minutes') end) on conflict do nothing;
  end if;
  return old;
end $$;
create function otos.release_library_page() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from otos.uploads where object_key=old.object_key) then
    insert into otos.object_cleanup(object_key) values(old.object_key) on conflict do nothing;
  end if;
  return old;
end $$;
create trigger release_library_page after delete on otos.library_pages for each row execute function otos.release_library_page();
grant select,insert,update,delete on otos.library_songs,otos.library_pages to otos_app;
insert into otos.migrations(version) values(4);