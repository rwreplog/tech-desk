/**
 * Keeps other websites out of the desk.
 * - Host check: a malicious domain that resolves to this machine (DNS rebinding) is refused.
 * - Origin check: other sites can't send changes using your browser.
 * - Headers: the page only runs its own scripts (plus YouTube's player for Music) and can't be framed.
 */
const crypto = require("crypto");
const net = require("net");
const os = require("os");

const extraHosts = new Set(
    String(process.env.ALLOWED_HOSTS || "")
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean)
);

/** "example.com:3000" → "example.com", "[::1]:3000" → "::1" */
function hostName(header) {
    const h = String(header || "").toLowerCase();
    if (h.startsWith("[")) return h.slice(1, h.indexOf("]"));
    return h.split(":")[0];
}

/** Rebinding needs a domain name the attacker controls, so plain IPs and this machine's own names are fine. */
function isAllowedHost(header) {
    const name = hostName(header);
    if (!name) return false;
    const self = os.hostname().toLowerCase();
    return name === "localhost" || net.isIP(name) !== 0 || name === self || name === `${self}.local` || extraHosts.has(name);
}

function checkHost(req, res, next) {
    if (isAllowedHost(req.headers.host)) return next();
    res.status(403).json({ error: "This address isn't allowed. Add the host name to ALLOWED_HOSTS to use it." });
}

function checkOrigin(req, res, next) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const { origin, host } = req.headers;
    let sameOrigin = true;
    if (origin) {
        try {
            sameOrigin = new URL(origin).host === String(host).toLowerCase();
        } catch {
            sameOrigin = false; // "null" (sandboxed frames, local files)
        }
    }
    if (!sameOrigin || req.headers["sec-fetch-site"] === "cross-site") {
        return res.status(403).json({ error: "Requests from other sites aren't allowed." });
    }
    next();
}

function headers(req, res, next) {
    const nonce = crypto.randomBytes(16).toString("base64");
    res.locals.cspNonce = nonce;
    res.set({
        "Content-Security-Policy": [
            "default-src 'self'",
            `script-src 'self' 'nonce-${nonce}' https://www.youtube.com`,
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob: https: http:", // notes can show images from anywhere
            "font-src 'self' data:",
            "connect-src 'self' https://www.youtube.com https://noembed.com",
            "frame-src https://www.youtube.com",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'self'",
            "frame-ancestors 'none'"
        ].join("; "),
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin"
    });
    next();
}

module.exports = { checkHost, checkOrigin, headers, hostName, isAllowedHost };
