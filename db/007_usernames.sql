-- A null username means email-only sign-in. Keep display names independent.
alter table otos."user" add column username text unique
  check (username ~ '^[a-z0-9_]{3,28}$');

-- Only migrate working username logins. Accounts that previously replaced
-- their login with email must explicitly choose a new password.
update otos."user" u set username=split_part(u.email,'@',1)
where u.email ~ '^[a-z0-9_]{3,28}@members[.]otos[.]invalid$'
  and exists (select 1 from otos.account a where a."userId"=u.id
    and a."accountId"=u.id and a."providerId"='credential' and a.password is not null);

insert into otos.migrations(version) values(7);
