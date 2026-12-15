# okos

One King! One Sound~ A mobile setlist and sheet music app for a worship band.

## Run locally

Use Node.js 24 and run `npm ci`. Copy `.env.example` to `.env.local`, configure a dedicated database, and run `npm run dev`. Use `npm run typecheck` and `npm run build` to check a release.

## PostgreSQL

The app uses a server-only PostgreSQL connection with access to the `otos` schema. The initial schema is in [db/001_initial.sql](db/001_initial.sql). For a new database, run the migration once as the migration owner, then grant a separate runtime login schema usage and table-level select, insert, update and delete privileges. Grant only select on `otos.migrations`. Production uses the Rubricheck transaction pooler with certificate verification. The app never needs the Supabase service-role key or access through the Data API.

Better Auth uses a private synthetic identifier derived from the username for its credential adapter. New members enter a name, username and password. Existing members can keep signing in with their username and password. Sessions expire after 30 days and signing out revokes the database session.

## Practice review

Open a song’s practice recordings and choose **Analyze take** on a local or shared recording. The browser decodes a mono preview, estimates a repeating pulse, compares the levels of adjacent two-second blocks and lets you loop a passage. These tools work without an API key. Pulse estimates may reflect a subdivision. Level changes also reflect microphone placement and recording gain.

AI coaching is disabled by default. To enable it, set both `OTOS_AI_REVIEW_ENABLED=true` and `OPENAI_API_KEY` in the server environment, then restart or redeploy. The API project needs access to [GPT-6.3 Astra audio understanding](https://developers.openai.com/api/docs/guides/audio-understanding). Keep the key out of client code. No new database migration is needed for an installation already running migrations 001 through 004.

Only **Analyze with AI** sends audio to OpenAI. Members choose a passage, a focus and English or Korean. Get the band’s permission before sending a recording. The server sends audio inline with `store: false`. The latest report for each recording and member is saved in this browser’s IndexedDB. Members can clear it or copy the practice plan. Reports do not appear in band comments or cloud storage.

The local review accepts 5 seconds to 15 minutes of audio up to 20 MiB, subject to browser codec and memory support. For AI, clips up to 120 seconds use 16 kHz mono PCM. A complete longer recording up to 10 minutes and 4,000,000 bytes uses its original WebM, MP4 or Ogg audio. For larger recordings, use the passage selector. Each request is capped at 4,000,000 bytes to fit [Vercel’s default request limit](https://vercel.com/docs/functions/limitations). Requests reaching the provider count toward hourly limits of six per member and 30 across the app. Review these limits and project spending before enabling AI.

Run `npm test` with Node.js 24 for the audio measurements, clip boundaries, request format and feedback validation. These tests do not call OpenAI.

## Private sheet music

The Production project is `otos`. Configure either `OTOS_AWS_ROLE_ARN` for a Vercel Production OIDC role or the two otos-specific key variables in [the environment example](.env.example). The runtime needs `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` only on `arn:aws:s3:::otos-images-278912422914-us-west-2-an/otos/sheets/*`.

The browser sends a signed multipart form directly to S3. The server verifies the stored image before attaching it. This flow works with Block Public Access enabled and requires no bucket CORS rule. Redeploy after changing Vercel variables.

Each upload grant binds one key, content length, MIME type and SHA-256 checksum for four minutes. The server checks the stored bytes before a page can be attached. JPEG, PNG and WebP files up to 20 MB and 70 megapixels are supported. Public sheet routes check the attachment before issuing a five-minute read URL. Unattached drafts expire after a day and queued S3 deletions are retried on subsequent song or photo changes.
