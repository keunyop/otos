alter table otos.songs add column library_id uuid;
update otos.songs set library_id=id;
create index songs_library on otos.songs(library_id);
create table otos.recordings(
 id uuid primary key, song uuid not null references otos.songs on delete cascade,
 owner text not null references otos."user" on delete cascade, object_key text not null unique,
 mime text not null, size int not null, checksum text not null, verified boolean not null default false,
 created_at timestamptz not null default now()
);
create index recordings_owner_song on otos.recordings(owner,song);
grant select,insert,update,delete on otos.recordings to otos_app;
create trigger queue_deleted_recording after delete on otos.recordings for each row execute function otos.queue_deleted_upload();
insert into otos.migrations(version) values(3);