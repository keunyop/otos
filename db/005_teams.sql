-- Run in one transaction. Never infer team membership from open registration.
create table otos.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(name) between 1 and 80),
  owner text not null references otos."user",
  invite_hash text unique, invite_until timestamptz
);
create table otos.team_members (
  team_id uuid not null references otos.teams on delete cascade,
  member text not null references otos."user" on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(team_id,member)
);
create index memberships_by_user on otos.team_members(member,joined_at);
-- Bind platform access once, by account ID. No name-based grants at runtime.
create table otos.platform_admins (
  member text primary key references otos."user" on delete cascade
);
insert into otos.platform_admins select id from otos."user" where name='admin';
revoke all on otos.platform_admins from otos_app;
grant select on otos.platform_admins to otos_app;
alter table otos.teams add foreign key(id,owner) references otos.team_members(team_id,member)
  deferrable initially deferred;
alter table otos.setlists add column team_id uuid references otos.teams;
do $$
declare
  original_owner text;
  original_team uuid;
begin
  if exists(select from otos.setlists) then
    select member into original_owner from otos.platform_admins;
    if original_owner is null or (select count(*) from otos.setlists)<>3
        or exists(select from otos.setlists where owner<>original_owner) then
      raise exception 'Review the original three setlists and their owner before migrating';
    end if;
    insert into otos.teams(name,owner) values('KBCV Bluetyouth',original_owner) returning id into original_team;
    insert into otos.team_members(team_id,member) values(original_team,original_owner);
    update otos.setlists set team_id=original_team;
  end if;
end $$;
alter table otos.setlists alter column team_id set not null;
create index team_set_order on otos.setlists(team_id,service_date,created_at);
create view otos.member_sets with (security_invoker=true) as
  select s.*,m.member,t.name as team_name,t.owner as team_owner
  from otos.setlists s join otos.teams t on t.id=s.team_id
  join otos.team_members m on m.team_id=t.id;
create unique index verification_identifier on otos.verification(identifier);
grant select,insert,update,delete on otos.teams,otos.team_members to otos_app;
grant select on otos.member_sets to otos_app;
insert into otos.migrations(version) values(5);
