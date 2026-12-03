/**
 * Link-pill icons without a third party: fetch https://<domain>/favicon.ico ourselves and cache it
 * (memory + disk, 7 days; misses cached for a day). Only public hostnames are fetched.
 */
const fs = require("fs");
const path = require("path");
const net = require("net");
const { DATA_FILE } = require("../paths");

const CACHE_DIR = path.join(path.dirname(DATA_FILE), ".favicon-cache");
const HIT_TTL_MS = 7 * 24 * 3600 * 1000;
const MISS_TTL_MS = 24 * 3600 * 1000;
const MAX_BYTES = 200 * 1024;
const TIMEOUT_MS = 5000;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** @type {Map<string, { at: number, type: string | null, body: Buffer | null }>} */
const memory = new Map();
/** @type {Map<string, Promise<any>>} */
const inflight = new Map();

function normalizeDomain(raw) {
    const d = String(raw || "")
        .trim()
        .toLowerCase()
        .replace(/^www\./, "");
    if (!HOST_RE.test(d) || net.isIP(d) || d === "localhost" || d.endsWith(".local") || d.endsWith(".internal")) return null;
    return d;
}

function diskPaths(domain) {
    const base = path.join(CACHE_DIR, domain.replace(/[^a-z0-9.-]/g, "_"));
    return { body: `${base}.bin`, meta: `${base}.json` };
}

function readDisk(domain) {
    try {
        const p = diskPaths(domain);
        const meta = JSON.parse(fs.readFileSync(p.meta, "utf8"));
        const body = meta.type ? fs.readFileSync(p.body) : null;
        return { at: meta.at, type: meta.type, body };
    } catch {
        return null;
    }
}

function writeDisk(domain, entry) {
    try {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        const p = diskPaths(domain);
        if (entry.body) fs.writeFileSync(p.body, entry.body);
        fs.writeFileSync(p.meta, JSON.stringify({ at: entry.at, type: entry.type }));
    } catch {
        /* cache is best-effort */
    }
}

function fresh(entry) {
    return entry && Date.now() - entry.at < (entry.body ? HIT_TTL_MS : MISS_TTL_MS);
}

async function download(domain) {
    for (const host of [domain, `www.${domain}`]) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        try {
            const res = await fetch(`https://${host}/favicon.ico`, { signal: ctrl.signal, redirect: "follow" });
            const type = (res.headers.get("content-type") || "").split(";")[0].trim();
            // Raster images only: an SVG served from our origin could carry script.
            if (!res.ok || !/^image\/(x-icon|vnd\.microsoft\.icon|png|gif|jpeg|webp|bmp)$/.test(type)) continue;
            const body = Buffer.from(await res.arrayBuffer());
            if (body.length === 0 || body.length > MAX_BYTES) continue;
            return { type, body };
        } catch {
            /* try the next host */
        } finally {
            clearTimeout(t);
        }
    }
    return null;
}

/** @returns {Promise<{ type: string, body: Buffer } | null>} */
async function getFavicon(rawDomain) {
    const domain = normalizeDomain(rawDomain);
    if (!domain) return null;
    let entry = memory.get(domain) || readDisk(domain);
    if (!fresh(entry)) {
        if (!inflight.has(domain)) {
            inflight.set(
                domain,
                download(domain)
                    .then((got) => {
                        const e = { at: Date.now(), type: got?.type || null, body: got?.body || null };
                        memory.set(domain, e);
                        writeDisk(domain, e);
                        return e;
                    })
                    .finally(() => inflight.delete(domain))
            );
        }
        entry = await inflight.get(domain);
    } else {
        memory.set(domain, entry);
    }
    return entry.body ? { type: entry.type, body: entry.body } : null;
}

module.exports = { getFavicon, normalizeDomain };
