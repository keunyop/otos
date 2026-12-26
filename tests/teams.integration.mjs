// Opt-in integration test. See README for the isolated PostgreSQL cluster.
import { readFile } from "node:fs/promises";
import { hashPassword } from "better-auth/crypto";
import { randomBytes } from "node:crypto";
import { createServer as httpServer } from "node:http";
import { Client } from "pg";
import { createServer } from "node:net";
import { randomUUID as uid } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import sharp from "sharp";
const base = "http://localhost:3249";

const database = process.env.OKOS_TEST_DATABASE;
const port = Number(process.env.OKOS_TEST_PORT);
assert.ok(
  /^okos_test_[a-z0-9_]+$/.test(database ?? "") &&
    Number.isInteger(port) &&
    port > 1024,
  "Set OKOS_TEST_DATABASE to a fresh okos_test_* database and OKOS_TEST_PORT to its loopback port.",
);
const db = new Client({ host: "127.0.0.1", port, user: "postgres", database });
const password = randomBytes(24).toString("hex");
Object.assign(process.env, {
  OTOS_ORIGIN: "http://localhost:3249",
  DATABASE_URL: "postgresql://otos_app@127.0.0.1:" + port + "/" + database,
  OTOS_SMTP_HOST: "127.0.0.1",
  OTOS_SMTP_PORT: "3250",
  OTOS_SMTP_FROM: "okos@example.test",
  OTOS_AWS_ROLE_ARN: "",
  OTOS_SMTP_USER: "",
  OTOS_AWS_ACCESS_KEY_ID: randomBytes(16).toString("hex"),
  OTOS_AWS_SECRET_ACCESS_KEY: randomBytes(30).toString("hex"),
  AWS_ENDPOINT_URL_S3: "http://127.0.0.1:3251",
  AWS_EC2_METADATA_DISABLED: "true",
  BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
  OTOS_AI_REVIEW_ENABLED: "false",
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_ENV: "production",
});

async function migrate() {
  await db.query("begin");
  // 001 creates a new schema and fails on a nonempty installation.
  for (const file of [
    "001_initial",
    "002_listening_url",
    "003_library_recordings",
    "004_shared_library",
  ])
    await db.query(await readFile("db/" + file + ".sql", "utf8"));
  await db.query(
    "grant usage on schema otos to otos_app; grant select,insert,update,delete on all tables in schema otos to otos_app; revoke insert,update,delete on otos.migrations from otos_app",
  );
  const id = uid();
  await db.query(
    `insert into otos."user"(id,name,email,"displayName") values($1,'admin','admin@members.otos.invalid','Test leader')`,
    [id],
  );
  await db.query(
    `insert into otos.account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") values(gen_random_uuid(),$1,'credential',$1,$2,now(),now())`,
    [id, await hashPassword(password)],
  );
  // A previously linked account still has a password row, but opted out
  // of username sign-in under the old account flow.
  await db.query(
    `insert into otos."user"(id,name,email,"emailVerified") values('linked','former','former@example.test',true)`,
  );
  await db.query(
    `insert into otos.account(id,"accountId","providerId","userId",password,"createdAt","updatedAt")
     select gen_random_uuid(),'linked','credential','linked',password,now(),now() from otos.account where "userId"=$1`,
    [id],
  );
  await db.query(
    `insert into otos.setlists(owner,title,service_date) select $1,'Synthetic Service '||n,current_date+n from generate_series(1,3) n`,
    [id],
  );
  const song = uid();
  await db.query(
    `insert into otos.songs(id,setlist,owner,title,position,listening_url,description)
select $1,id,owner,'Morning song',1,'https://example.org/studio','Private cue' from otos.setlists where title='Synthetic Service 1'`,
    [song],
  );
  await db.query(
    `with uploads as (insert into otos.uploads(owner,setlist,object_key,mime,size,checksum,verified,width,height)
select owner,setlist,'synthetic/'||n,'image/png',100,n,true,320,480 from otos.songs cross join generate_series(1,2)n returning *)
insert into otos.pages select id,$1,checksum::int from uploads`,
    [song],
  );
  await db.query("commit");
  await db.query("begin");
  for (const file of [
    "005_teams",
    "006_song_versions",
    "007_usernames",
    "008_private_library",
  ])
    await db.query(await readFile("db/" + file + ".sql", "utf8"));

  assert.equal(
    (
      await db.query(
        "select count(*)::int n from otos.member_sets where team_name='KBCV Bluetyouth'",
      )
    ).rows[0].n,
    3,
  );
  await db.query("commit");
}
let app, server, storage;
const codes = [];
const smtp = createServer((sock) => {
  sock.setEncoding("utf8");
  sock.write("220 localhost ESMTP\r\n");
  let buf = "",
    message = null;
  sock.on("data", (part) => {
    buf += part;
    while (buf.includes("\r\n")) {
      let i = buf.indexOf("\r\n");
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (message !== null) {
        if (line !== ".") {
          message += line + "\n";
          continue;
        }
        const code = message.match(/^([0-9]{6})$/m)?.[1];
        assert.ok(message.includes("Subject: Your OKOS verification code"));
        assert.ok(code && message.includes("expires in 5 minutes"));
        assert.ok(
          message.includes("text/plain") && message.includes("text/html"),
        );
        assert.ok(message.replace(/=\n/g, "").includes(">" + code + "</div>"));
        codes.push(code);
        message = null;
        sock.write("250 OK\r\n");
      } else if (line === "DATA") {
        message = "";
        sock.write("354 Go ahead\r\n");
      } else if (line === "QUIT") sock.end("221 Bye\r\n");
      else sock.write("250 localhost\r\n");
    }
  });
});
let browser;
const user = () => ({ cookie: "" });
const leader = user(),
  band = user(),
  stranger = user(),
  guest = user();
async function send(u, action, data = {}, status = 200) {
  const res = await fetch(base + "/api/action/" + action, {
    method: "POST",
    headers: {
      origin: base,
      cookie: u.cookie,
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });
  const json = await res.json().catch(() => ({ error: "bad response" }));
  assert.equal(
    res.status,
    status,
    action + " " + res.status + " " + (json.error ?? ""),
  );
  const cookies = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => c.includes("session_token"));
  if (cookies.length) u.cookie = cookies[0];
  return json;
}
const get = (u, path) =>
  fetch(base + path, { headers: { cookie: u.cookie }, redirect: "manual" });
const sql = async (q, v) => (await db.query(q, v)).rows;
const seed = uid().slice(0, 8);
async function enroll(u, displayName) {
  const email = seed + displayName + "@example.test";
  await send(u, "send-code", { email });
  const otp = codes.pop();
  assert.ok(otp, "local mail");
  await send(u, "check-code", { email, otp, displayName });
  assert.ok(u.cookie);
  await send(guest, "check-code", { email, otp }, 400);
}

// At this point the drummer belongs to both teams. The platform admin belongs
// only to the other team, and the singer is the private team's owner.
async function checkPrivateLibrary(team, set, otherSet, owner) {
  const title = "Rehearsal " + seed;
  const song = uid();
  const uploads = await sql(
    `insert into otos.uploads(owner,setlist,object_key,mime,size,checksum,verified,width,height)
     select $1,$2,'private/'||n,'image/png',100,n,true,320,480
     from generate_series(1,2) n returning id`,
    [owner, set],
  );
  const data = {
    title,
    set,
    song,
    visibility: "private",
    listeningUrl: "https://example.org/rehearsal",
    pages: uploads.map((p) => p.id),
  };
  await send(band, "add-song", { ...data, visibility: "typo" }, 400);
  await send(band, "add-song", data);
  const [{ library_id: id }] = await sql(
    "select library_id from otos.songs where id=$1",
    [song],
  );
  const api = "/api/library?id=" + id;
  const detail = "/songs/" + id;
  const matches = "/api/library?q=Rehearsal";
  const library = "/songs?team=" + team;
  const response = await get(stranger, api);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const item = await response.json();
  assert.equal(item.team_id, team);
  assert.equal(item.links[0].url, data.listeningUrl);
  const pages = item.charts[0].pages;
  assert.equal(pages.length, 2);
  const sheet = "/api/sheet/" + pages[0];
  assert.equal((await get(stranger, sheet)).status, 307);
  for (const path of [library, detail, detail + "/versions"])
    assert.ok((await (await get(stranger, path)).text()).includes(title));
  for (const who of [guest, leader]) {
    for (const path of [library, detail, detail + "/versions", "/songs"])
      assert.ok(!(await (await get(who, path)).text()).includes(title));
    assert.equal((await get(who, api)).status, 404);
    assert.equal((await get(who, sheet)).status, 404);
    assert.equal((await get(who, matches + "&set=" + set)).status, 404);
  }
  for (const who of [guest, stranger, band])
    assert.deepEqual(await (await get(who, matches)).json(), []);
  assert.deepEqual(
    await (await get(stranger, matches + "&set=" + otherSet)).json(),
    [],
  );
  const [match] = await (await get(stranger, matches + "&set=" + set)).json();
  assert.equal(match.id, id);
  for (const who of [stranger, leader]) {
    await send(who, "copy-photo", { id: pages[0], set: otherSet }, 404);
    await send(
      who,
      "add-song",
      { title, source: id, song: uid(), set: otherSet, pages: [] },
      404,
    );
  }
  for (const liked of [true, false]) {
    await send(leader, "library-like", { id, liked }, 404);
    await send(stranger, "library-like", { id, liked });
    assert.equal((await (await get(stranger, api)).json()).liked, liked);
  }
  const photo = {
    library: id,
    mime: "image/png",
    size: 100,
    checksum: Buffer.alloc(32).toString("base64"),
  };
  await send(leader, "prepare-version-photo", photo, 404);
  const draft = await send(stranger, "prepare-version-photo", photo);
  assert.equal((await get(stranger, "/api/sheet/" + draft.id)).status, 404);
  const version = {
    library: id,
    label: "Alternate",
    listeningUrl: "https://example.org/alternate",
    pages: [],
  };
  await send(leader, "add-version", version, 404);
  await send(stranger, "add-version", version);

  const next = uid();
  await send(band, "create-setlist", {
    team,
    set: next,
    title: "Later rehearsal",
    date: "2031-03-11",
  });
  const copies = [];
  for (const page of pages)
    copies.push(
      (await send(stranger, "copy-photo", { id: page, set: next })).id,
    );
  const reused = {
    set: next,
    title,
    song: uid(),
    source: id,
    listeningUrl: version.listeningUrl,
    pages: copies,
  };
  await send(stranger, "add-song", reused);
  const path = "/setlists/" + next + "/songs/" + reused.song;
  assert.ok(
    (await (await get(stranger, path + "/edit")).text()).includes(
      version.label,
    ),
  );
  await send(stranger, "edit-song", {
    ...reused,
    pages: [...copies].reverse(),
  });
  for (const [dateSong, expected, url] of [
    [song, data.pages, data.listeningUrl],
    [reused.song, [...copies].reverse(), version.listeningUrl],
  ]) {
    const [saved] = await sql(
      `select listening_url,array(select id from otos.pages where song=s.id order by position) pages
       from otos.songs s where id=$1`,
      [dateSong],
    );
    assert.equal(saved.listening_url, url);
    assert.deepEqual(saved.pages, expected);
  }
  await send(band, "delete-song", { set, song });
  const preserved = await (await get(band, api)).json();
  assert.deepEqual(preserved.charts, item.charts);
  assert.equal(preserved.links[1].url, version.listeningUrl);
  assert.equal((await get(guest, sheet)).status, 404);
  console.log(
    "Team-only search, versions, likes, cross-team denial and dated copies passed",
  );
  return async () => {
    for (const url of [api, sheet, "/api/sheet/" + copies[0]])
      assert.equal((await get(stranger, url)).status, 404);
    await send(stranger, "verify-photo", { id: draft.id }, 404);
    await send(stranger, "add-version", version, 404);
    assert.equal((await get(band, sheet)).status, 307);
  };
}

async function checkPrivateLibraryUI(page, checkWidth, png, team) {
  const [set] = await sql(
    "select id from otos.setlists where title='Synthetic Service 3'",
  );
  const add = "/setlists/" + set.id + "/add";
  const title = "Evening " + seed;
  await page.goto(add);
  const privateChoice = page.getByRole("radio", { name: "Private library" });
  const publicChoice = page.getByRole("radio", { name: "Public library" });
  assert.ok(await publicChoice.isChecked());
  await publicChoice.press("ArrowRight");
  assert.ok(await privateChoice.isChecked());
  await page.getByText(/Only members of KBCV Bluetyouth/).waitFor();
  await page.getByLabel("Song title").fill(title);
  await page.getByLabel("Listening link").fill("https://example.org/evening");
  await page.getByLabel("Choose photos").setInputFiles({
    name: "chart.png",
    mimeType: "image/png",
    buffer: png,
  });
  await checkWidth("private song form");
  await page.getByRole("button", { name: "Save & add another" }).click();
  await page.getByText(/Added “Evening/).waitFor({ timeout: 15000 });
  assert.ok(await privateChoice.isChecked());
  await page.getByLabel("Song title").fill(title);
  await page.getByRole("button", { name: /Evening .*Private/ }).click();
  await page.getByText("Private library · " + title).waitFor();
  assert.equal(await publicChoice.count(), 0);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  assert.ok(await privateChoice.isChecked());

  await page.goto("/songs");
  assert.equal(await page.getByText(title, { exact: true }).count(), 0);
  await page.getByRole("link", { name: "Private library" }).click();
  const entry = page.getByRole("link", { name: new RegExp(title) });
  await entry.waitFor();
  await checkWidth("private library");
  await page
    .getByRole("searchbox", { name: "Search by song title" })
    .fill(title);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("link", { name: "Clear search" }).click();
  await page.waitForURL("/songs?team=" + team);
  await entry.click();
  await page.getByText("Private to KBCV Bluetyouth").waitFor();
  const id = new URL(page.url()).pathname.split("/").at(-1);
  await page.getByRole("button", { name: "Add version" }).click();
  await page.getByLabel("Version name").fill("Choir chart");
  await page.getByLabel("Choose photos").setInputFiles({
    name: "choir.png",
    mimeType: "image/png",
    buffer: png,
  });
  await page.getByRole("button", { name: "Save team version" }).click();
  await page.getByLabel("Chart version").waitFor({ timeout: 15000 });
  const saved = await (await get(leader, "/api/library?id=" + id)).json();
  assert.equal(saved.team_id, team);
  assert.equal(saved.charts[1].label, "Choir chart");
  for (const chart of saved.charts) {
    const url = "/api/sheet/" + chart.pages[0];
    assert.equal((await get(leader, url)).status, 307);
    assert.equal((await get(guest, url)).status, 404);
    assert.equal((await get(band, url)).status, 404);
  }
  assert.equal((await get(guest, "/api/library?id=" + id)).status, 404);
  console.log(
    "Mobile private registration, search, reuse and team chart upload passed",
  );
}

async function checkPractice(page, checkWidth, url, account) {
  const practice = page.locator("#practice");
  const dialog = page.getByRole("dialog");
  const review = practice.getByRole("button", { name: "Review", exact: true });
  const endpoint = "/api/recording/review?language=Korean&focus=band";
  const request = async (who, bytes, differences, focus = "band") =>
    (
      await fetch(base + endpoint.replace("focus=band", "focus=" + focus), {
        method: "POST",
        headers: {
          origin: base,
          cookie: who.cookie,
          "Content-Type": "audio/pcm",
          ...(differences
            ? { "X-Practice-Differences": JSON.stringify(differences) }
            : {}),
        },
        body: Buffer.alloc(bytes),
      })
    ).status;
  assert.equal(await request(account, 16), 404);
  // The fake Chromium microphone supplies a tone. No device or provider is used.
  await practice.getByRole("button", { name: "Record", exact: true }).click();
  const stop = practice.getByRole("button", { name: /Stop recording/ });
  await practice
    .getByText(/Stop recording · 0:0[6-9]/)
    .waitFor({ timeout: 15000 });
  await stop.click();
  await practice.getByText("Device only").waitFor();
  await checkWidth("recording");
  await review.click();
  await dialog.getByText("Tempo & volume").waitFor();
  assert.equal(await dialog.getByText("AI feedback").count(), 0);
  await dialog.getByRole("button", { name: "Loop", exact: true }).click();
  await dialog.getByRole("button", { name: /Stop loop/ }).click();
  await checkWidth("local review");
  await page.keyboard.press("Escape");

  // Exercise the real server guards on loopback with synthetic bytes. No
  // request can go upstream with the member and global budgets exhausted.
  process.env.OPENAI_API_KEY = "test-only";
  process.env.OTOS_AI_REVIEW_ENABLED = "true";
  const [{ id }] = await sql(
    "select id from otos.\"user\" where username='admin'",
  );
  const key = "practice/user/" + id;
  try {
    await sql(
      "insert into otos.attempts(key,hits,until_at) values($1,6,now()+interval '1 hour'),('practice/total',30,now()+interval '1 hour')",
      [key],
    );
    assert.equal(await request(guest, 160000), 401);
    assert.equal(await request(account, 16), 400);
    assert.equal(await request(account, 4000001), 413);
    const timing = {
      kind: "timing",
      second: 1,
      until: 4,
      count: 3,
      delta: 180,
    };
    assert.equal(
      await request(account, 160000, [{ ...timing, until: 9 }]),
      400,
    );
    assert.equal(await request(account, 160000, [timing]), 429);
    const solo = [{ ...timing, withinTake: true }];
    const mix = [
      { ...solo[0], basis: "pulse", part: "voice" },
      { ...solo[0], kind: "pitch", basis: "chord", delta: -1, part: "guitar" },
    ];
    assert.equal(
      await request(account, 160000, [{ ...mix[0], part: "name" }]),
      400,
    );
    const rhythm = ["bass", "keys", "drums"].flatMap((part) => [
      { ...solo[0], basis: "ensemble", part },
      {
        ...solo[0],
        kind: "pitch",
        delta: 1,
        basis: part === "drums" ? "resonance" : "harmony",
        part,
      },
    ]);
    assert.equal(await request(account, 160000, rhythm), 429);
    assert.equal(await request(guest, 160000, rhythm), 401);
    assert.equal(
      await request(account, 160000, [{ ...rhythm[5], basis: "harmony" }]),
      400,
    );
    assert.equal(await request(account, 160000, rhythm, "groove"), 400);
    assert.equal(await request(account, 160000, mix), 429);
    assert.equal(await request(guest, 160000, mix), 401);
    assert.equal(await request(account, 160000, mix, "groove"), 400);
    assert.equal(await request(account, 160000, [{ ...mix[1], peer: 0 }]), 400);
    assert.equal(await request(account, 160000, solo), 429);
    assert.equal(await request(account, 160000, solo, "groove"), 429);
    assert.equal(await request(account, 160000, [timing], "groove"), 400);
    assert.equal(await request(account, 160000, solo, "balance"), 400);
    assert.equal(await request(guest, 160000, solo), 401);
    assert.equal(await request(account, 160000), 429);
    await sql("delete from otos.attempts where key=$1", [key]);
    assert.equal(await request(account, 160000), 429);

    let calls = 0;
    const route = "**/api/recording/review?*";
    await page.route(route, async (r) => {
      calls++;
      await r.fulfill({
        json: {
          strength: "박이 일정해요.",
          limitation: "",
          moments: [
            {
              second: 3,
              heard: "기타가 드럼보다 늦게 들어와요.",
              tryNext: "첫 박을 킥과 맞춰 보세요.",
            },
          ],
          drill: "두 마디를 세 번 반복하세요.",
          check: "첫 음이 한 번에 들리는지 확인하세요.",
        },
      });
    });
    await page.goto(url);
    await review.click();
    await dialog.getByLabel("Language").selectOption("Korean");
    await checkWidth("review options");
    assert.equal(calls, 0);
    await dialog.getByRole("button", { name: /Analyze with AI/ }).click();
    const cue = dialog.getByRole("button", { name: "0:03 구간 반복" });
    await cue.click();
    await dialog.getByRole("button", { name: /Stop loop/ }).click();
    await checkWidth("feedback");
    await page.keyboard.press("Escape");
    await page.reload();
    await review.click();
    await cue.waitFor();
    assert.equal(calls, 1);
    await page.keyboard.press("Escape");
    await page.unroute(route);
    console.log(
      "Local recording, AI guards, fixture feedback, loops and saved review passed",
    );
  } finally {
    process.env.OTOS_AI_REVIEW_ENABLED = "false";
    delete process.env.OPENAI_API_KEY;
    await sql("delete from otos.attempts where key in ($1,'practice/total')", [
      key,
    ]);
  }
}
async function checkUsernameAccess() {
  // Simulate a separate ten-minute window on the disposable test server.
  await sql("truncate otos.attempts");
  const old = user(),
    newUser = user(),
    returning = user();
  const email = seed + "new@example.test";
  const username = "guitar_" + seed;
  const credentials = { email, username, password };
  await send(newUser, "send-code", { email });
  const otp = codes.pop();
  const verify = { email, otp, intent: "sign-in" };
  const missing = await send(newUser, "check-code", verify);
  assert.ok(missing.needsAccount && !newUser.cookie);
  assert.equal(
    (await sql('select 1 from otos."user" where email=$1', [email])).length,
    0,
  );
  await send(newUser, "check-code", {
    ...verify,
    intent: "create",
    displayName: "Guitar",
  });
  await send(
    newUser,
    "setup-username",
    { ...credentials, password: "short" },
    400,
  );
  await send(
    newUser,
    "setup-username",
    { ...credentials, username: "bad/name" },
    400,
  );
  await send(
    newUser,
    "setup-username",
    { ...credentials, email: "former@example.test" },
    403,
  );
  await send(
    newUser,
    "setup-username",
    { ...credentials, username: "ADMIN" },
    409,
  );
  await send(
    newUser,
    "setup-username",
    { ...credentials, username: "former" },
    409,
  );
  await sql(
    `update otos.session set "createdAt"=now()-interval '11 minutes'
    where "userId"=(select id from otos."user" where email=$1)`,
    [email],
  );
  await send(newUser, "setup-username", credentials, 403);
  await send(returning, "send-code", { email });
  await send(returning, "check-code", { ...verify, otp: codes.pop() });
  await send(returning, "setup-username", credentials);
  await send(
    returning,
    "setup-username",
    { ...credentials, username: "overwrite" },
    409,
  );
  await send(guest, "sign-in", { username, password: "wrong" }, 401);
  await send(returning, "send-reset-code");
  const reset = { otp: codes.pop(), password: randomBytes(24).toString("hex") };
  await send(guest, "reset-password", reset, 403);
  await send(returning, "reset-password", reset);
  await send(returning, "update-name", { displayName: "stale" }, 401);
  await send(newUser, "update-name", { displayName: "stale" }, 401);
  await send(guest, "sign-in", credentials, 401);
  await send(returning, "sign-in", { username, password: reset.password });
  await send(returning, "reset-password", reset, 400);

  const former = {
    email: "former@example.test",
    username: "former",
    password: reset.password,
  };
  await send(old, "send-code", { email: former.email });
  await send(old, "check-code", {
    email: former.email,
    otp: codes.pop(),
    intent: "sign-in",
  });
  await send(old, "setup-username", former);
  await send(guest, "sign-in", { username: former.username, password }, 401);
  await send(old, "sign-in", former);
  await sql("truncate otos.attempts");
  console.log(
    "Verified enrollment, username conflicts, fresh sessions, password recovery and revocation passed",
  );
}
try {
  await db.connect();
  await migrate();
  await new Promise((r) => smtp.listen(3250, "127.0.0.1", r));
  const next = (await import("next")).default;
  app = next({ dev: false, hostname: "localhost", port: 3249 });
  const handle = app.getRequestHandler();
  await app.prepare();
  server = httpServer((req, res) => handle(req, res));
  await new Promise((r) => server.listen(3249, "127.0.0.1", r));
  await send(leader, "sign-in", { username: "admin", password: password });
  await send(guest, "sign-in", { username: "former", password }, 401);
  await send(guest, "setup-username", {}, 401);
  await send(leader, "setup-username", {}, 403);
  await enroll(band, "Singer");
  await enroll(stranger, "Drummer");
  console.log("Legacy, email OTP and replay denial passed");
  const [origin] = await sql(
    "select id,team_id from otos.setlists where title='Synthetic Service 1'",
  );
  const [original] = await sql(
    "select id,library_id from otos.songs where setlist=$1 and title='Morning song'",
    [origin.id],
  );
  const link = "/setlists/" + origin.id;
  const origPage = (
    await sql("select id from otos.pages where song=$1 order by position", [
      original.id,
    ])
  )[0].id;
  const originalUrl = link + "/songs/" + original.id;
  assert.ok(
    !(await (await get(guest, originalUrl)).text()).includes("Private cue"),
  );
  const { id: team } = await send(band, "create-team", {
    name: "Choir " + seed,
  });
  await send(leader, "select-team", { team }, 403);
  assert.ok(
    !(await (await get(stranger, "/teams?team=" + team)).text()).includes(
      "Choir " + seed,
    ),
  );
  const set = uid(),
    song = uid(),
    details = { set, date: "2031-03-04", title: "Choir private " + seed, team };
  await send(band, "create-setlist", details);
  await send(stranger, "create-setlist", { ...details, set: uid() }, 403);
  await send(stranger, "edit-setlist", details, 404);
  await send(stranger, "invite-team", { team }, 404);
  await send(band, "add-song", { set: origin.id, song, title: "no" }, 404);
  assert.ok(
    !(await (await get(band, link)).text()).includes("Synthetic Service 1"),
  );
  assert.ok(
    !(await (await get(leader, "/setlists/" + set)).text()).includes(
      details.title,
    ),
  );
  assert.ok(
    (await (await get(leader, "/teams")).text()).includes("Choir " + seed),
  );
  const { code } = await send(leader, "invite-team", { team });
  await send(stranger, "join-team", { team: origin.team_id, code }, 400);
  await send(stranger, "join-team", { code });
  await send(stranger, "invite-team", { team }, 403);
  await send(leader, "join-team", { code }, 400);
  await send(stranger, "edit-setlist", details, 403);
  const invite2 = await send(leader, "invite-team", { team: origin.team_id });
  await send(stranger, "join-team", { code: invite2.code });
  assert.ok(
    (await (await get(stranger, "/?team=" + team)).text()).includes(
      details.title,
    ),
  );
  assert.ok(
    !(await (await get(stranger, "/?team=" + origin.team_id)).text()).includes(
      details.title,
    ),
  );
  await send(stranger, "select-team", { team: origin.team_id });
  const [u] = await sql('select id from otos."user" where email=$1', [
    seed + "singer@example.test",
  ]);
  const checkRevocation = await checkPrivateLibrary(team, set, origin.id, u.id);
  await send(stranger, "leave-team", { team: origin.team_id });
  await send(stranger, "select-team", { team: origin.team_id }, 404);
  const cancelled = await send(band, "invite-team", { team });
  await send(band, "revoke-team", { team });
  await send(leader, "join-team", { code: cancelled.code }, 400);
  console.log("Teams, admin management, private routes, one-use invite passed");
  const lib = original.library_id;
  const [item] = await (await get(guest, "/api/library?q=Morning")).json();
  const [draft] = await sql(
    `insert into otos.uploads(owner,library_draft,object_key,mime,size,checksum,verified,width,height)
 values($1,$2,$3,'image/png',100,'3',true,320,480) returning id`,
    [u.id, lib, "fixture/" + seed],
  );
  assert.equal((await get(band, "/api/sheet/" + draft.id)).status, 404);
  const version = {
    library: lib,
    label: "Live " + seed,
    listeningUrl: "https://example.org/" + seed,
    pages: [draft.id],
  };
  await send(stranger, "add-version", version, 400);
  const added = await send(band, "add-version", version);
  const [updated] = await (await get(guest, "/api/library?q=Morning")).json();
  assert.ok(updated.charts.some((c) => c.id === added.chart));
  assert.ok(updated.links.some((l) => l.id === added.link));
  const pages = [];
  for (const id of item.charts[0].pages) {
    await send(leader, "copy-photo", { set, id }, 404);
    pages.push((await send(band, "copy-photo", { set, id })).id);
  }
  const songData = {
    set,
    song,
    title: "Morning song",
    description: "choir only",
    source: lib,
    listeningUrl: version.listeningUrl,
    pages,
  };
  await send(band, "add-song", songData);
  const newLink = "/setlists/" + set + "/songs/" + song;
  const html = await (await get(stranger, newLink)).text();
  assert.ok(html.includes("choir only") && html.includes(version.label));
  assert.equal((await get(band, "/api/sheet/" + pages[0])).status, 307);
  assert.equal((await get(leader, "/api/sheet/" + pages[0])).status, 404);
  assert.equal((await get(guest, "/api/sheet/" + origPage)).status, 404);
  assert.equal(
    (await get(guest, "/api/sheet/" + item.charts[0].pages[0])).status,
    307,
  );
  await send(stranger, "edit-song", songData, 403);
  await send(stranger, "comment", { set, song, id: uid(), body: "Choir note" });
  const [audio] = await sql(
    `insert into otos.recordings(id,song,owner,object_key,mime,size,checksum,verified)
 values(gen_random_uuid(),$1,$2,$3,'audio/ogg',100,'fake',true) returning id`,
    [song, u.id, "audio/" + seed],
  );
  assert.equal((await get(stranger, "/api/recording/" + audio.id)).status, 307);
  assert.equal(
    (await get(leader, "/api/recording/" + audio.id + "?review=1")).status,
    404,
  );
  assert.equal((await get(guest, "/api/recording/" + audio.id)).status, 401);
  console.log(
    "Private charts, drafts, recordings and version combinations passed",
  );
  const [singer] = await sql('select id from otos."user" where email=$1', [
    seed + "drummer@example.test",
  ]);
  await send(leader, "remove-team", { team, member: singer.id });
  await checkRevocation();
  assert.equal((await get(stranger, "/api/recording/" + audio.id)).status, 404);
  await send(
    stranger,
    "comment",
    { set, song, id: uid(), body: "forbidden" },
    404,
  );
  await send(stranger, "prepare-audio", { id: uid(), song }, 404);
  await send(band, "edit-song", {
    ...songData,
    pages: [...pages].reverse(),
    listeningUrl: "https://example.org/private",
  });
  assert.deepEqual(
    (
      await sql("select id from otos.pages where song=$1 order by position", [
        song,
      ])
    ).map((p) => p.id),
    [...pages].reverse(),
  );
  assert.deepEqual(
    (await (await get(guest, "/api/library?q=Morning")).json())[0],
    updated,
  );
  console.log("Revocation, saved order, immutable shared library passed");
  const independent = uid();
  await send(band, "add-song", {
    set,
    song: independent,
    title: "Second " + seed,
    pages: [],
    listeningUrl: "https://example.org/test",
  });
  await send(band, "edit-song", {
    set,
    song: independent,
    title: "Private " + seed,
    pages: [],
    listeningUrl: "https://example.org/dated",
  });
  const saved = await (await get(guest, "/api/library?q=" + seed)).json();
  assert.equal(saved[0].title, "Second " + seed);
  assert.equal(saved[0].links[0].url, "https://example.org/test");
  const legacy = user(),
    email = seed + "legacy@example.test";
  await sql(
    `insert into otos."user"(id,name,username,email) values($1,$1,$1,$2)`,
    [seed, seed + "@members.otos.invalid"],
  );
  await sql(
    `insert into otos.account(id,"accountId","userId","providerId",password,"createdAt","updatedAt")
 select gen_random_uuid(),$1,$1,'credential',a.password,now(),now() from otos.account a
 join otos."user" u on u.id=a."userId" where u.username='admin'`,
    [seed],
  );
  await send(legacy, "sign-in", { username: seed, password: password });
  await send(legacy, "send-link-code", { email, password: "wrong" }, 403);
  await send(legacy, "send-link-code", { email, password: password });
  await send(legacy, "link-email", { email, otp: codes.pop() });
  await send(legacy, "sign-out");
  await send(legacy, "sign-in", { username: seed, password });
  await send(legacy, "sign-out");
  await send(legacy, "send-code", { email });
  const linked = await send(legacy, "check-code", {
    email,
    otp: codes.pop(),
    intent: "sign-in",
  });
  assert.ok(linked.hasUsername && !linked.created && legacy.cookie);
  assert.equal(
    (await sql('select id from otos."user" where email=$1', [email]))[0].id,
    seed,
  );
  console.log("First use and existing account upgrade passed");
  await checkUsernameAccess();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.OKOS_TEST_CHROMIUM,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const ctx = await browser.newContext({
    baseURL: base,
    viewport: { width: 390, height: 844 },
  });
  const png = await sharp({
    create: { width: 320, height: 480, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  // Stand in for S3 on loopback. The application still checks dimensions and checksum.
  storage = httpServer((req, res) => {
    if (req.method === "POST") {
      req.resume();
      req.on("end", () => {
        res.writeHead(204);
        res.end();
      });
    } else {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": png.length,
      });
      res.end(png);
    }
  });
  await new Promise((r) => storage.listen(3251, "127.0.0.1", r));
  await ctx.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.startsWith("/api/sheet/"))
      return r.fulfill({ contentType: "image/png", body: png });
    return [base, "http://127.0.0.1:3251"].includes(url.origin)
      ? r.continue()
      : r.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => console.log("Browser error", e.name));
  const checkWidth = async (label) => {
    for (const width of [320, 375, 390, 601, 760, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll("dialog[open]")].every(
              (d) => d.scrollWidth <= d.clientWidth,
            ),
        ),
        label + " overflow " + width,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
  };
  await page.goto(link);
  await page.getByText("Sign in to open this setlist").waitFor();
  await checkWidth("guest");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  assert.ok(
    await page
      .getByLabel("Username", { exact: true })
      .evaluate((el) => document.activeElement === el),
  );
  await page.keyboard.press("Escape");
  assert.ok(
    await page
      .getByRole("main")
      .getByRole("button", { name: "Sign in", exact: true })
      .evaluate((el) => document.activeElement === el),
  );
  await page.keyboard.press("Enter");
  await checkWidth("sign-in");
  await page.getByLabel("Username", { exact: true }).fill("admin");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await page.getByText("Synthetic Service 1").first().waitFor();
  // Only the signed-in team can render the combined print job.
  await page.evaluate(() => {
    window.print = () => {
      window.printed = Array.from(
        document.querySelectorAll("body > .printSheets img"),
        (img) =>
          img.complete && img.naturalWidth
            ? img.getAttribute("src")
            : "unloaded",
      );
    };
  });
  await page.getByRole("button", { name: "Print all sheets" }).click();
  await page.waitForFunction(() => window.printed);
  const expectedPrint = await sql(
    "select p.id from otos.pages p join otos.songs s on s.id=p.song where s.setlist=$1 order by s.position,p.position",
    [origin.id],
  );
  assert.deepEqual(
    await page.evaluate(() => window.printed),
    expectedPrint.map((p) => "/api/sheet/" + p.id),
  );
  const printPDF = await page.pdf({ format: "Letter" });
  assert.equal(
    printPDF.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length,
    expectedPrint.length,
  );
  await page.goto(originalUrl);
  await page.getByText("Private cue").first().waitFor();
  const likeButton = page.getByRole("button", { name: /^(Like|Unlike) ·/ });
  assert.equal(await likeButton.count(), 0);
  await page.goto("/songs/" + lib);
  await likeButton.click();
  await page.getByRole("button", { name: /Unlike ·/ }).waitFor();
  await page.goto(link);
  assert.equal(await page.getByText(/likes$/).count(), 0);
  await page.goto(originalUrl);
  assert.equal(await likeButton.count(), 0);

  await checkPractice(page, checkWidth, originalUrl, leader);
  await page.goto("/");
  await checkWidth("home");
  await page.goto("/teams?team=" + team);
  await page.getByRole("heading", { name: "Choir " + seed }).waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Open setlists" }).count(),
    0,
  );
  await checkWidth("teams");
  await page.getByRole("link", { name: "All teams" }).click();
  await page.getByRole("heading", { name: "All teams" }).waitFor();
  await checkWidth("directory");
  await page.getByRole("link", { name: /KBCV Bluetyouth/ }).click();
  await page.getByRole("heading", { name: "KBCV Bluetyouth" }).waitFor();
  await checkWidth("members");
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByRole("button", { name: "Create invite code" }).click();
  await page.getByLabel("Invite code to share").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Manage invite" }).click();
  await page.getByRole("button", { name: "Cancel invite" }).click();
  await page.getByRole("button", { name: "Cancel invite" }).click();
  await page.getByRole("button", { name: "Invite member" }).waitFor();
  const longTeam = "Ensemble" + "m".repeat(72);
  for (const name of ["Gospel Choir", "Sunday Band", longTeam])
    await send(band, "create-team", { name });
  await page.goto("/teams");
  const search = page.getByRole("searchbox", { name: "Search teams" });
  await search.fill("no such team");
  await page.getByText("No matching teams.").waitFor();
  await search.fill("ENSEMBLE");
  await page.getByRole("link", { name: /Ensemble/ }).click();
  await page.getByRole("heading", { name: longTeam }).waitFor();
  await checkWidth("long team name");
  await page.getByRole("button", { name: "Rename team" }).click();
  await page.getByLabel("Team name").fill("Acoustic ensemble");
  await page.getByRole("button", { name: "Save name" }).click();
  await page.getByRole("heading", { name: "Acoustic ensemble" }).waitFor();
  console.log(
    "Team directory, search, admin rename, invite status and cancellation passed",
  );
  await page.goto("/songs/" + lib);
  await checkWidth("versions");
  await page.goto(
    "/setlists/" +
      (
        await sql(
          "select id from otos.setlists where title='Synthetic Service 2'",
        )
      )[0].id +
      "/add",
  );
  await page.getByLabel("Song title").fill("Morning");
  await page.getByRole("button", { name: /Morning song/ }).click();
  await page.getByLabel("Music version").selectOption(added.link);
  await page.getByLabel("Chart version").selectOption(added.chart);
  await checkWidth("editor");
  await page.getByRole("button", { name: "Save song", exact: true }).click();
  await page.getByRole("heading", { name: "Synthetic Service 2" }).waitFor();
  await page.locator("a.songLink").filter({ hasText: version.label }).click();
  await page.locator("a[href='" + version.listeningUrl + "']").waitFor();
  assert.equal(await page.locator('img[src^="/api/sheet/"]').count(), 1);
  await page.goto(originalUrl);
  assert.equal(await page.locator('img[src^="/api/sheet/"]').count(), 2);
  await page.locator('a[href="https://example.org/studio"]').waitFor();
  console.log(
    "Mobile guest → login, original and reused song, editor and responsive layouts passed",
  );
  await page.goto("/songs/" + lib + "/versions");
  await page.getByLabel("Version name").fill("Piano in D");
  await page
    .getByLabel("Choose photos")
    .setInputFiles({ name: "score.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Publish version" }).click();
  await page.getByLabel("Chart version").waitFor({ timeout: 15000 });
  assert.ok(
    (await page.locator("select option:checked").allTextContents()).some((x) =>
      x.includes("Piano in D"),
    ),
  );
  const catalog = await (await get(guest, "/api/library?id=" + lib)).json();
  assert.equal(catalog.links.length, 2);
  assert.equal(catalog.charts.length, 3);
  assert.equal(catalog.charts.at(-1).pages.length, 1);
  console.log(
    "Chart-only publication and version selection passed using local storage fixture",
  );
  await checkPrivateLibraryUI(page, checkWidth, png, origin.team_id);
  await ctx.clearCookies();
  await page.goto("/");
  await page.getByRole("button", { name: "Create account" }).click();
  await checkWidth("registration");
  await page.getByLabel("Display name").fill("Keys");
  await page
    .getByLabel("Email", { exact: true })
    .fill(seed + "keys@example.test");
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Six-digit code").waitFor();
  await checkWidth("verify");
  await page.getByLabel("Six-digit code").fill(codes.pop());
  await page.getByRole("button", { name: "Verify and create account" }).click();
  await page.getByRole("heading", { name: "Set up username" }).waitFor();
  await checkWidth("username setup");
  const keys = "keys_" + seed;
  await page.getByLabel("Username", { exact: true }).fill(keys);
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByRole("button", { name: "Create a team" }).click();
  await page.getByLabel("Team name").fill("Evening band");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("button", { name: "New setlist" }).waitFor();
  await ctx.clearCookies();
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await page.getByLabel("Username", { exact: true }).fill(keys.toUpperCase());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Account settings for Keys" })
    .waitFor();
  assert.equal(
    await page.getByLabel("Current team").locator("option:checked").innerText(),
    "Evening band",
  );
  console.log(
    "Email registration, first team and username sign-in passed on mobile",
  );
  await page.getByRole("button", { name: "Account settings for Keys" }).click();
  await page.getByText(keys, { exact: true }).waitFor();
  await checkWidth("account");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Teams", exact: true }).click();
  await page.getByRole("heading", { name: "Your teams" }).waitFor();
  await page.getByRole("button", { name: "Join with code" }).click();
  await page.getByLabel("Invite code").fill("expired");
  await page.getByRole("button", { name: "Join team" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: /invalid or expired/i })
    .waitFor();
  const join = await send(band, "invite-team", { team });
  await page.getByLabel("Invite code").fill(join.code);
  await page.getByRole("button", { name: "Join team" }).click();
  await page.getByText(details.title).first().waitFor();
  await page.getByRole("link", { name: "Song library" }).click();
  await page.getByRole("link", { name: "Private library" }).click();
  const rehearsal = page.getByText("Rehearsal " + seed, { exact: true });
  await rehearsal.waitFor();
  const picker = page.getByLabel("Current team");
  await picker.selectOption({ label: "Evening band" });
  await page.getByText(/Choose Private library when adding/).waitFor();
  assert.equal(await rehearsal.count(), 0);
  await picker.selectOption(team);
  await rehearsal.waitFor();
  await page.getByRole("link", { name: "Manage", exact: true }).click();
  await page.getByRole("button", { name: "Leave team" }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Invite member" }).count(),
    0,
  );
  await page.getByRole("button", { name: "Leave team" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Leave team" })
    .click();
  await page.getByRole("button", { name: "New setlist" }).waitFor();
  assert.equal(
    await page.getByLabel("Current team").locator("option").count(),
    1,
  );
  console.log(
    "Invalid invite recovery, joining, member controls and leaving passed",
  );
  await ctx.clearCookies();
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await page.getByRole("button", { name: "Email code" }).click();
  await checkWidth("email-login");
  await page
    .getByLabel("Email", { exact: true })
    .fill(seed + "singer@example.test");
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Six-digit code").waitFor();
  const firstCode = codes.pop();
  await page.getByRole("button", { name: "Resend code" }).click();
  await page.getByText(/New code sent/).waitFor();
  const newest = codes.pop();
  assert.ok(newest);
  if (firstCode !== newest) {
    await page.getByLabel("Six-digit code").fill(firstCode);
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await page.getByRole("alert").filter({ hasText: /code/i }).waitFor();
  }
  await page.getByLabel("Six-digit code").fill(newest);
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await page
    .getByRole("button", { name: "Account settings for Singer" })
    .click();
  await page.getByRole("button", { name: "Set up username" }).click();
  await page.getByLabel("Username", { exact: true }).fill(keys);
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByText(/username is taken/).waitFor();
  await page.getByLabel("Username", { exact: true }).fill("singer_" + seed);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await send(user(), "sign-in", { username: "singer_" + seed, password });
  console.log(
    "Existing email-only account, resend and username conflict recovery passed",
  );
  const rejoin = await send(band, "invite-team", { team });
  await send(stranger, "join-team", { code: rejoin.code });
  await page.goto("/teams?team=" + team);
  await page.getByRole("button", { name: "Manage Drummer" }).click();
  await page.getByRole("button", { name: "Make owner" }).click();
  await page.getByRole("button", { name: "Transfer ownership" }).click();
  await page.getByText("Ownership transferred.").waitFor();
  await send(band, "rename-team", { team, name: "Denied" }, 403);
  await send(stranger, "rename-team", { team, name: "New choir" });

  process.env.OTOS_SMTP_HOST = "";
  await ctx.clearCookies();
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await page.getByText(/new accounts are temporarily unavailable/).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Create account" }).count(),
    0,
  );
  await send(guest, "send-code", { email: "offline@example.test" }, 503);
  await send(user(), "sign-in", { username: keys, password });
  console.log(
    "Ownership transfer and sign-in without mail configuration passed",
  );
} catch (error) {
  process.exitCode = 1;
  throw error;
} finally {
  await browser?.close();
  smtp.close();
  storage?.close();
  server?.close();
  await app?.close();
  await db.end();
}
