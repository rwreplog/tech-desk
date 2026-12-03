/** Who may use the desk: anyone on this computer until a password is set, then only signed-in browsers. */
const net = require("net");
const auth = require("../lib/auth");
const { hostName } = require("./security");

const COOKIE = "desk_session";
const OPEN_PATHS = new Set(["/login", "/auth/login", "/health"]);

function sessionToken(req) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie || "");
    return m ? m[1] : null;
}

const loopback = new net.BlockList();
loopback.addSubnet("127.0.0.0", 8, "ipv4");
loopback.addAddress("::1", "ipv6");

function isLoopback(ip) {
    const plain = String(ip || "").replace(/^::ffff:/, "");
    const family = net.isIP(plain);
    return family !== 0 && loopback.check(plain, family === 6 ? "ipv6" : "ipv4");
}

/** On this computer, and not relayed here by a proxy for someone else. */
function isLocalRequest(req) {
    const name = hostName(req.headers.host);
    const proxied = req.headers["x-forwarded-for"] || req.headers.forwarded;
    return isLoopback(req.socket.remoteAddress) && (name === "localhost" || isLoopback(name)) && !proxied;
}

function requireAuth(req, res, next) {
    if (OPEN_PATHS.has(req.path)) return next();
    const wantsPage = req.method === "GET" && req.accepts(["json", "html"]) === "html";
    if (!auth.hasPassword()) {
        if (isLocalRequest(req) || process.env.DESK_ALLOW_NO_PASSWORD === "1") return next();
        const error = "Set a password on the computer running the desk first (Settings → Data → Password), then sign in here.";
        return wantsPage ? res.status(403).render("login", { needsSetup: true, error }) : res.status(403).json({ error });
    }
    if (auth.isValidSession(sessionToken(req))) return next();
    return wantsPage ? res.redirect("/login") : res.status(401).json({ error: "Sign in first" });
}

module.exports = { COOKIE, sessionToken, requireAuth };
