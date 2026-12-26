-- Existing songs stay public. A private song keeps its team even if its first
-- setlist is deleted. Links, charts and likes inherit the song's audience.
alter table otos.library_songs add column team_id uuid references otos.teams;
create index library_team_title on otos.library_songs(team_id,lower(title),id);

-- The server supplies the signed-in member ID, or null for a guest.
create function otos.visible_library_songs(viewer text)
returns setof otos.library_songs language sql stable as $$
  select s.* from otos.library_songs s
  where s.team_id is null or exists(
    select 1 from otos.team_members m where m.team_id=s.team_id and m.member=viewer
  )
$$;
revoke all on function otos.visible_library_songs(text) from public;
grant execute on function otos.visible_library_songs(text) to otos_app;

insert into otos.migrations(version) values(8);
