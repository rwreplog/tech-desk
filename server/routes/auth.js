/** Sign in and out, and the password itself (Settings → Data → Password). */
const express = require("express");
const auth = require("../lib/auth");
const log = require("../lib/log");
const { COOKIE, sessionToken } = require("../middleware/auth");

const router = express.Router();

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
/** address → { count, until } */
const failures = new Map();

function tooManyFailures(ip) {
    const f = failures.get(ip);
    if (f && f.until < Date.now()) failures.delete(ip);
    return (failures.get(ip)?.count || 0) >= MAX_FAILURES;
}

/** Counted before the (slow) check, so parallel guesses can't slip past the limit; a right password clears it. */
async function checkPassword(ip, password) {
    if (failures.size > 1000) failures.clear();
    const f = failures.get(ip) || { count: 0, until: Date.now() + WINDOW_MS };
    f.count++;
    failures.set(ip, f);
    const ok = await auth.verifyPassword(password);
    if (ok) failures.delete(ip);
    else log.warn(`Wrong password from ${ip}`);
    return ok;
}

function startSession(req, res) {
    const { token, maxAge } = auth.createSession();
    const secure = req.secure || req.headers["x-forwarded-proto"] === "https";
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge, secure });
}

router.get("/login", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!auth.hasPassword() || auth.isValidSession(sessionToken(req))) return res.redirect("/");
    res.render("login", { needsSetup: false, error: "" });
});

router.post("/auth/login", express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
    const ip = req.socket.remoteAddress;
    const fail = (status, error) => res.status(status).render("login", { needsSetup: false, error });
    if (!auth.hasPassword()) return res.redirect("/");
    if (tooManyFailures(ip)) return fail(429, "Too many tries. Wait 15 minutes and try again.");
    if (!(await checkPassword(ip, req.body?.password))) return fail(401, "That password isn't right.");
    startSession(req, res);
    res.redirect(303, "/");
});

router.post("/auth/logout", (req, res) => {
    auth.endSession(sessionToken(req));
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ success: true });
});

router.get("/auth/status", (req, res) => {
    res.json({ hasPassword: auth.hasPassword(), managedByEnv: Boolean(process.env.DESK_PASSWORD) });
});

/** { current, next } — an empty `next` removes the password. Signs out every other device. */
router.post("/auth/password", async (req, res) => {
    const { current, next } = req.body || {};
    const ip = req.socket.remoteAddress;
    if (process.env.DESK_PASSWORD) {
        return res.status(400).json({ error: "The password comes from DESK_PASSWORD. Change it there and restart." });
    }
    if (auth.hasPassword()) {
        if (tooManyFailures(ip)) return res.status(429).json({ error: "Too many tries. Wait 15 minutes and try again." });
        if (!(await checkPassword(ip, current))) return res.status(400).json({ error: "The current password isn't right." });
    }
    if (!next) {
        auth.removePassword();
        res.clearCookie(COOKIE, { path: "/" });
        return res.json({ hasPassword: false });
    }
    try {
        await auth.setPassword(next);
    } catch (e) {
        if (!e.userFacing) throw e;
        return res.status(400).json({ error: e.message });
    }
    startSession(req, res);
    res.json({ hasPassword: true });
});

module.exports = router;
