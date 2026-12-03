// Password, sessions, and the checks that keep other sites and devices out.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { startServer } = require("./support/start-server");

/** Raw request: fetch can't send a chosen Host header. */
function raw(base, { method = "GET", url = "/board-sync", headers = {}, body = "" } = {}) {
    const { hostname, port } = new URL(base);
    return new Promise((resolve, reject) => {
        const req = http.request({ hostname, port, path: url, method, headers }, (res) => {
            let text = "";
            res.on("data", (d) => (text += d));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
        });
        req.on("error", reject);
        req.end(body);
    });
}

const json = (headers = {}) => ({ "Content-Type": "application/json", ...headers });
const REMOTE = { "X-Forwarded-For": "203.0.113.9" };

async function signIn(base, password) {
    const r = await raw(base, {
        method: "POST",
        url: "/auth/login",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ password }).toString()
    });
    const set = r.headers["set-cookie"]?.[0] || "";
    return { status: r.status, set, cookie: set.split(";")[0] };
}

test("other sites are refused: unknown host names, foreign origins; security headers are set", async (t) => {
    const { base, stop } = await startServer();
    t.after(stop);
    assert.equal((await raw(base, { headers: { Host: "evil.example" } })).status, 403);
    assert.equal((await raw(base, { headers: { Host: "localhost:1234" } })).status, 200);
    const create = (headers) =>
        raw(base, {
            method: "POST",
            url: "/create",
            headers: json(headers),
            body: JSON.stringify({ title: "X", status: "To Do" })
        });
    assert.equal((await create({ Origin: "https://evil.example" })).status, 403);
    assert.equal((await create({ Origin: "null" })).status, 403);
    assert.equal((await create({ "Sec-Fetch-Site": "cross-site" })).status, 403);
    assert.equal((await create({ Origin: base })).status, 200);
    const page = await raw(base, { url: "/" });
    assert.match(page.headers["content-security-policy"], /script-src 'self' 'nonce-[^']+' https:\/\/www\.youtube\.com;/);
    assert.equal(page.headers["x-frame-options"], "DENY");
    assert.equal(page.headers["x-powered-by"], undefined);
});

test("errors are JSON without internals", async (t) => {
    const { base, stop } = await startServer();
    t.after(stop);
    const missing = await raw(base, { url: "/no-such-thing" });
    assert.deepEqual([missing.status, JSON.parse(missing.text)], [404, { error: "Not found" }]);
    const broken = await raw(base, { method: "POST", url: "/create", headers: json(), body: "{nope" });
    assert.equal(broken.status, 400);
    assert.deepEqual(Object.keys(JSON.parse(broken.text)), ["error"]);
});

test("without a password, only this computer gets in", async (t) => {
    const { base, stop } = await startServer();
    t.after(stop);
    assert.equal((await raw(base)).status, 200);
    assert.equal((await raw(base, { headers: REMOTE })).status, 403);
    assert.equal(
        (await raw(base, { url: "/auth/password", method: "POST", headers: json(REMOTE), body: '{"next":"taken over"}' })).status,
        403
    );
    assert.equal((await raw(base, { url: "/health", headers: REMOTE })).status, 200);
});

test("password: set, sign in, sign out, change, remove", async (t) => {
    const { base, stop, dataDir } = await startServer();
    t.after(stop);
    const change = (body, cookie = "") =>
        raw(base, {
            method: "POST",
            url: "/auth/password",
            headers: json(cookie ? { Cookie: cookie } : {}),
            body: JSON.stringify(body)
        });
    assert.equal((await change({ next: "short" })).status, 400);
    const set = await change({ next: "correct horse" });
    assert.equal(set.status, 200);
    const first = set.headers["set-cookie"][0].split(";")[0];
    assert.equal((await raw(base, { headers: { Cookie: first } })).status, 200, "setting it keeps you signed in");

    assert.equal((await raw(base)).status, 401);
    assert.equal((await raw(base, { url: "/backup" })).status, 401);
    const page = await raw(base, { url: "/", headers: { Accept: "text/html" } });
    assert.deepEqual([page.status, page.headers.location], [302, "/login"]);
    assert.equal((await signIn(base, "wrong")).status, 401);
    const ok = await signIn(base, "correct horse");
    assert.equal(ok.status, 303);
    assert.match(ok.set, /HttpOnly/);
    assert.match(ok.set, /SameSite=Lax/);
    assert.equal((await raw(base, { headers: { Cookie: ok.cookie, ...REMOTE } })).status, 200, "other devices can sign in");

    const stored = fs.readFileSync(path.join(dataDir, "auth.json"), "utf8");
    assert.ok(!stored.includes("correct horse") && !stored.includes(ok.cookie.split("=")[1]));
    const exported = (await raw(base, { url: "/export.json", headers: { Cookie: ok.cookie } })).text;
    assert.ok(!exported.includes(JSON.parse(stored).hash));

    await raw(base, { method: "POST", url: "/auth/logout", headers: { Cookie: ok.cookie } });
    assert.equal((await raw(base, { headers: { Cookie: ok.cookie } })).status, 401);

    assert.equal((await change({ current: "wrong", next: "battery staple" }, first)).status, 400);
    const changed = await change({ current: "correct horse", next: "battery staple" }, first);
    assert.equal(changed.status, 200);
    assert.equal((await raw(base, { headers: { Cookie: first } })).status, 401, "old sessions end");
    const now = changed.headers["set-cookie"][0].split(";")[0];
    assert.equal((await change({ current: "battery staple", next: "" }, now)).status, 200);
    assert.equal((await raw(base)).status, 200);
});

test("password guesses are limited, even in parallel; DESK_PASSWORD sets the password", async (t) => {
    const { base, stop } = await startServer({ DESK_PASSWORD: "from the environment" });
    t.after(stop);
    assert.equal((await signIn(base, "from the environment")).status, 303);
    const tries = await Promise.all(Array.from({ length: 14 }, () => signIn(base, "guess")));
    assert.deepEqual([tries.filter((r) => r.status === 401).length, tries.filter((r) => r.status === 429).length], [10, 4]);
    assert.equal((await signIn(base, "from the environment")).status, 429);
});

test("stops cleanly on SIGTERM", async (t) => {
    const { stop, child } = await startServer();
    t.after(stop);
    const code = new Promise((resolve) => child.once("exit", (c) => resolve(c)));
    child.kill("SIGTERM");
    assert.equal(await code, 0);
});
