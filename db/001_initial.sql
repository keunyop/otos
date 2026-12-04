create schema otos;
revoke all on schema otos from public;
create table otos.migrations (version integer primary key, applied_at timestamptz not null default now());
create table otos."user" (
 id text primary key, name text not null, email text not null unique, "emailVerified" boolean not null default false, image text,
 "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create unique index user_name_unique on otos."user" (lower(name));
create table otos.session (
 id text primary key, token text not null unique, "userId" text not null references otos."user" on delete cascade,
 "expiresAt" timestamptz not null, "ipAddress" text, "userAgent" text, "createdAt" timestamptz not null, "updatedAt" timestamptz not null
);
create index sessions_by_user on otos.session ("userId");
create table otos.account (
 id text primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references otos."user" on delete cascade,
 password text, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, scope text,
 "createdAt" timestamptz not null, "updatedAt" timestamptz not null, unique ("providerId","accountId")
);
create table otos.verification (id text primary key, identifier text not null, value text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz not null, "updatedAt" timestamptz not null);
create table otos.attempts (key text primary key, hits int not null, until_at timestamptz not null);
create table otos.setlists (
 id uuid primary key default gen_random_uuid(), owner text not null references otos."user", title text not null check(length(title) between 1 and 160),
 service_date date not null, created_at timestamptz not null default now()
);
create index setlists_date on otos.setlists(service_date,created_at);
create table otos.songs (
 id uuid primary key, setlist uuid not null references otos.setlists on delete cascade, owner text not null references otos."user",
 title text not null check(length(title) between 1 and 160), description text not null default '', position int not null,
 unique(setlist,position) deferrable initially deferred
);
create table otos.uploads (
 id uuid primary key default gen_random_uuid(), owner text not null references otos."user", setlist uuid not null references otos.setlists on delete cascade,
 object_key text not null unique, mime text not null, size int not null, checksum text not null, verified boolean not null default false,
 created_at timestamptz not null default now(), width int, height int
);
create table otos.pages (
 id uuid primary key references otos.uploads on delete cascade, song uuid not null references otos.songs on delete cascade,
 position int not null, unique(song,position)
);
create table otos.likes (song uuid not null references otos.songs on delete cascade, member text not null references otos."user" on delete cascade, primary key(song,member));
create table otos.comments (id uuid primary key default gen_random_uuid(), song uuid not null references otos.songs on delete cascade, author text not null references otos."user", body text not null check(length(body) between 1 and 2000), created_at timestamptz not null default now());
create index comment_order on otos.comments(song,created_at);
create table otos.object_cleanup (object_key text primary key, after_at timestamptz not null default now());
create function otos.queue_deleted_upload() returns trigger language plpgsql set search_path = '' as $$
begin
 insert into otos.object_cleanup(object_key,after_at) values(old.object_key,case when old.verified then now() else greatest(now(),old.created_at + interval '6 minutes') end) on conflict do nothing;
 return old;
end $$;
create trigger queue_deleted_upload after delete on otos.uploads for each row execute function otos.queue_deleted_upload();
insert into otos.migrations(version) values (1);
