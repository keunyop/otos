# okos

One King! One Sound~ A mobile setlist and sheet music app for a worship band.

## Run locally

Use Node.js 24 and run `npm ci`. Copy `.env.example` to `.env.local`, configure a dedicated database, and run `npm run dev`. Use `npm run typecheck` and `npm run build` to check a release.

## PostgreSQL

The app uses a server-only PostgreSQL connection with access to the `otos` schema. The initial schema is in [db/001_initial.sql](db/001_initial.sql). For a new database, run the migration once as the migration owner, then grant a separate runtime login schema usage and table-level select, insert, update and delete privileges. Grant only select on `otos.migrations`. Production uses the Rubricheck transaction pooler with certificate verification. The app never needs the Supabase service-role key or access through the Data API.

Better Auth uses a private synthetic identifier derived from the username for its credential adapter. New members enter a name, username and password. Existing members can keep signing in with their username and password. Sessions expire after 30 days and signing out revokes the database session.

## Private sheet music

The Production project is `otos`. Configure either `OTOS_AWS_ROLE_ARN` for a Vercel Production OIDC role or the two otos-specific key variables in [the environment example](.env.example). The runtime needs `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` only on `arn:aws:s3:::otos-images-278912422914-us-west-2-an/otos/sheets/*`.

The browser sends a signed multipart form directly to S3. The server verifies the stored image before attaching it. This flow works with Block Public Access enabled and requires no bucket CORS rule. Redeploy after changing Vercel variables.

Each upload grant binds one key, content length, MIME type and SHA-256 checksum for four minutes. The server checks the stored bytes before a page can be attached. JPEG, PNG and WebP files up to 20 MB and 70 megapixels are supported. Public sheet routes check the attachment before issuing a five-minute read URL. Unattached drafts expire after a day and queued S3 deletions are retried on subsequent song or photo changes.