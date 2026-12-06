alter table otos.songs add column listening_url text;
insert into otos.migrations(version) values (2);