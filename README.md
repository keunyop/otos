# okos

One King! One Sound~ A mobile setlist and sheet music app for a worship band.

## Run locally

Use Node.js 24 and run `npm ci`. Copy `.env.example` to `.env.local`, configure a dedicated database, and run `npm run dev`. Use `npm run typecheck` and `npm run build` to check a release.

## PostgreSQL

The app uses a server-only PostgreSQL connection with access to the `otos` schema. For a **new isolated database**, prepare the separate `otos_app` runtime role first (003 and 004 grant it privileges). As the migration owner, apply [001](db/001_initial.sql), [002](db/002_listening_url.sql), [003](db/003_library_recordings.sql), [004](db/004_shared_library.sql), [005](db/005_teams.sql), [006](db/006_song_versions.sql), [007](db/007_usernames.sql) and [008](db/008_private_library.sql) once, in order. Run each file in a transaction. Migration 004 uses an `ON COMMIT DROP` temporary table. On existing installations check `otos.migrations` first. Never replay applied migrations. After 004, grant the runtime login schema usage and table-level select, insert, update and delete privileges on application tables, but **select only** on `otos.migrations`. Preserve the narrower grants in 005 and 006. Never give the app role permission to write `platform_admins`. Production uses the Rubricheck transaction pooler with certificate verification. The app never needs the Supabase service-role key or access through the Data API.

For upgrades from 007, apply [008](db/008_private_library.sql) in a transaction before starting this build. Existing songs remain public. Retire older builds connected to this database before accepting private songs. Those builds treat every library entry and chart as public.

## Teams and accounts

Back up the database and pause writes during the upgrade. Install [007](db/007_usernames.sql) in a transaction before starting this version on a database already at 006. It adds an optional unique username and preserves working username logins. Accounts that switched to email-only sign-in in a previous version stay email-only until the member chooses a new password.

For installations predating teams, apply 005 and 006 together in a transaction first. Old pre-team builds allow public setlist reads and must be taken out of service. Migration 005 binds the existing `admin` account ID to platform administration and moves the three existing setlists into **KBCV Bluetyouth**. It stops if the ownership or count changed. On an empty database it creates no default account or team. A database owner can provision a platform admin by inserting an approved user ID into `otos.platform_admins`.

Set the SMTP values in [the environment example](.env.example) for email delivery. Use implicit TLS on port 465 or STARTTLS on port 587. For Gmail, use `smtp.gmail.com` on port 465 and store the dedicated sender address and app password as `OTOS_SMTP_USER` and `OTOS_SMTP_PASSWORD` in Production. The sender defaults to the SMTP user. Without mail configuration, new accounts and email login are unavailable. [Better Auth email codes](https://better-auth.com/docs/plugins/email-otp) last five minutes with three attempts. Sessions last up to 30 days between renewals.

- **Create account** verifies your email before offering a username and password. You can continue with email only. Your display name is what your band sees.
- **Sign in** accepts a username and password or an email code. Email-only members can choose **Account settings → Set up username**. After ten minutes, this requires a fresh code. Usernames use 3–28 letters (A–Z), digits or underscores and are case-insensitive. New passwords use 15–128 characters.
- If you only have a username, sign in first and choose **Account settings → Connect email sign-in**. This keeps your username and teams and signs out other sessions. Use an address you haven’t registered separately.
- If you forget your password, sign in with **Email code** and choose **Account settings → Reset password**. A separate code confirms the reset and signs you out on all devices.

Use **Teams** to create or join a band. An owner or platform admin can rename a team, issue or cancel one single-use invite at a time (expires after 24 hours), remove members and transfer ownership. A platform admin manages every team. Even admins need membership to open setlists, comments, private charts and shared recordings. Members can create sets and add songs. The team owner and set creator manage the set. Song contributors can edit their own entries.

## Song libraries

In **Add song**, choose where to save the new song's title, listening link and ordered chart. **Public library** is the default and anyone can read it. Choose **Private library** to share the song only with current members of the setlist's team. **Save & add another** keeps your selection. Band notes, dates and practice recordings stay in the setlist.

Open **Song library → Private library** and select a team to browse its songs. A setlist's title suggestions include public songs and that team's private songs. Choosing a match reuses it without changing who can see it. **Add version** shares a new link, chart or both with the same audience. Select the music and chart independently for each date. Editing or removing a dated copy leaves the library original and other dates unchanged.

The team picker follows [BandHelper’s project selection](https://www.bandhelper.com/tutorials/projects.html). Independent music and chart options adapt [Planning Center’s arrangement files](https://help.planningcenter.com/en/139434-add-files-to-a-song.html). Date-specific copies follow [WorshipTools’ independent editing](https://www.worshiptools.com/en-us/docs/168-song-cloning) while retaining one catalog entry.

### Local access checks

Run `npm run build` first. Use a fresh, disposable PostgreSQL cluster listening only on loopback with local test logins for `postgres` and `otos_app`, an empty database named `okos_test_*`, and Chromium installed for Playwright. Set `OKOS_TEST_CHROMIUM` if you use a separate Chromium binary. Set `OKOS_TEST_DATABASE` to that name and `OKOS_TEST_PORT` to the cluster port, then run `npm run test:teams` once per empty database. It installs the schema and seeds synthetic data. It uses local HTTP and SMTP on ports 3249 and 3250 and a storage fixture on 3251, checks sheet and recording access without following storage redirects, and substitutes synthetic chart images in Chromium. It does not test a real mail provider or bucket.

## Practice review

In **Practice recordings**, choose **Record** or **Import file**. Recordings stay on this device until you choose **Share with band**. Open **Review** to loop a passage. **Tempo & volume** shows an estimated pulse and a volume change or peak. These tools work without an API key. The pulse may reflect a subdivision. Microphone placement and recording gain affect volume readings.

AI coaching is disabled by default. To enable it, set both `OTOS_AI_REVIEW_ENABLED=true` and `OPENAI_API_KEY` in the server environment, then restart or redeploy. The API project needs access to [GPT-6.3 Astra audio understanding](https://developers.openai.com/api/docs/guides/audio-understanding). Keep the key out of client code. Practice review uses the same database as the rest of the app.

Only **Analyze with AI** sends audio to OpenAI. Members choose a passage, a focus and English or Korean. Get the band’s permission before sending a recording. The server sends audio inline with `store: false`. The latest report for each recording and member is saved in this browser’s IndexedDB. Members can clear it or copy the practice plan. Reports do not appear in band comments or cloud storage.

The local review accepts 5 seconds to 15 minutes of audio up to 20 MiB, subject to browser codec and memory support. For AI, clips up to 120 seconds use 16 kHz mono PCM. A complete longer recording up to 10 minutes and 4,000,000 bytes uses its original WebM, MP4 or Ogg audio. For larger recordings, use the passage selector. Each request is capped at 4,000,000 bytes to fit [Vercel’s default request limit](https://vercel.com/docs/functions/limitations). Requests reaching the provider count toward hourly limits of six per member and 30 across the app. Review these limits and project spending before enabling AI.

Run `npm test` with Node.js 24 for the audio measurements, clip boundaries, request format and feedback validation. These tests do not call OpenAI.

## Private sheet music

The Vercel Production project is `okos`. The repository and database schema remain `otos`. Configure either `OTOS_AWS_ROLE_ARN` for a Vercel Production OIDC role or the two otos-specific key variables in [the environment example](.env.example). The runtime needs `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` only on `arn:aws:s3:::otos-images-278912422914-us-west-2-an/otos/sheets/*`.

The browser sends a signed multipart form directly to S3. The server verifies the stored image before attaching it. This flow works with Block Public Access enabled and requires no bucket CORS rule. Redeploy after changing Vercel variables.

Each upload grant binds one key, content length, MIME type and SHA-256 checksum for four minutes. The server checks the stored bytes before a page can be attached. JPEG, PNG and WebP files up to 20 MB and 70 megapixels are supported. Before issuing a five-minute read URL, the sheet route checks that the page belongs to a public library song or that the viewer is a current member of the team owning the private song or dated attachment. Previously issued URLs remain usable until expiry (up to 15 minutes for audio). Unattached drafts expire after a day and queued S3 deletions are retried on subsequent song or photo changes.
