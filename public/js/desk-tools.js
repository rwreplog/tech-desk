/**
 * Small IT tools for the command palette: timestamps, Base64, JSON and UUIDs.
 * `toolResults(query)` reads what was typed and returns answers to copy; nothing leaves the browser.
 *
 *   uuid, guid, uuid 5          new UUIDs
 *   now, ts, epoch, unix        the time now as Unix seconds / ms / ISO
 *   1764806400, ts 1764806400   a Unix time (seconds or ms) as a date
 *   ts 2026-12-03 14:30         a date as Unix seconds / ms
 *   b64 text, base64 text       Base64 of the text; and the decoded text, if it is Base64
 *   json {"a":1}, {"a":1}       formatted and minified JSON (or where it's broken)
 */

/** @typedef {{ kind: string, label: string, value: string, multiline?: boolean, error?: boolean }} ToolResult */

const TS_WORDS = /^(ts|timestamp|epoch|unix)\b\s*/i;
const B64_WORDS = /^(b64|base64)\b\s*/i;
const UUID_WORDS = /^(uuid|guid)s?\b\s*(\d+)?\s*$/i;

function encodeBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
}

/** Decoded text when `s` is Base64 (or base64url) of readable UTF-8; otherwise null. */
export function decodeBase64(s) {
    const t = String(s).trim().replace(/-/g, "+").replace(/_/g, "/");
    if (t.length < 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return null;
    const padded = t + "=".repeat((4 - (t.length % 4)) % 4);
    if (padded.length % 4 !== 0) return null;
    let bin;
    try {
        bin = atob(padded);
    } catch {
        return null;
    }
    let text;
    try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
        return null;
    }
    // Readable text only: no control characters other than tabs and line breaks
    // eslint-disable-next-line no-control-regex
    if (!text || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F�]/.test(text)) return null;
    return text;
}

function pad(n) {
    return String(n).padStart(2, "0");
}

function localStamp(d) {
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? "+" : "-";
    const zone = `UTC${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} (${zone})`;
}

/** @returns {ToolResult[]} */
function fromDate(d, { withUnix = true } = {}) {
    const out = [];
    if (withUnix) {
        out.push({ kind: "timestamp", label: "Unix seconds", value: String(Math.floor(d.getTime() / 1000)) });
        out.push({ kind: "timestamp", label: "Unix milliseconds", value: String(d.getTime()) });
    }
    out.push({ kind: "timestamp", label: "ISO 8601 (UTC)", value: d.toISOString() });
    out.push({ kind: "timestamp", label: "Local time", value: localStamp(d) });
    return out;
}

/** @returns {ToolResult[] | null} */
function timestampResults(raw) {
    const q = raw.trim();
    if (!q || /^now$/i.test(q)) return fromDate(new Date());
    if (/^-?\d{1,16}$/.test(q)) {
        const n = Number(q);
        // 13+ digits are milliseconds; shorter numbers are seconds
        const ms = q.replace("-", "").length >= 12 ? n : n * 1000;
        const d = new Date(ms);
        if (Number.isNaN(d.getTime())) return null;
        const unit = ms === n ? "milliseconds" : "seconds";
        return [
            { kind: "timestamp", label: `Read as Unix ${unit}`, value: d.toISOString() },
            ...fromDate(d, { withUnix: false }).slice(1)
        ];
    }
    // A date: "2026-12-03", "2026-12-03 14:30", ISO with a zone, "Dec 3 2026 2:30 pm"
    const iso = /^\d{4}-\d{2}-\d{2}( \d{1,2}:\d{2}(:\d{2})?)?$/.test(q) ? q.replace(" ", "T") : q;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return fromDate(d);
}

/** @returns {ToolResult[]} */
function jsonResults(text) {
    try {
        const v = JSON.parse(text);
        const pretty = JSON.stringify(v, null, 2);
        return [
            { kind: "json", label: `Formatted JSON · ${pretty.split("\n").length} lines`, value: pretty, multiline: true },
            { kind: "json", label: "Minified JSON", value: JSON.stringify(v) }
        ];
    } catch (e) {
        return [{ kind: "json", label: "Not valid JSON", value: String(e.message || e), error: true }];
    }
}

function newUuid() {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** @returns {ToolResult[]} */
export function toolResults(query) {
    const q = String(query || "").trim();
    if (!q) return [];

    const uuid = UUID_WORDS.exec(q);
    if (uuid) {
        const n = Math.min(20, Math.max(1, Number(uuid[2]) || 1));
        const ids = Array.from({ length: n }, newUuid);
        return [{ kind: "uuid", label: n === 1 ? "New UUID (v4)" : `${n} new UUIDs`, value: ids.join("\n"), multiline: n > 1 }];
    }

    if (/^now$/i.test(q) || TS_WORDS.test(q)) {
        return (
            timestampResults(q.replace(TS_WORDS, "")) || [
                { kind: "timestamp", label: "Not a date or Unix time", value: q, error: true }
            ]
        );
    }
    if (/^\d{10}$|^\d{13}$/.test(q)) return timestampResults(q) || [];

    if (B64_WORDS.test(q)) {
        const text = q.replace(B64_WORDS, "");
        if (!text) return [];
        const out = [{ kind: "base64", label: "Base64 encoded", value: encodeBase64(text) }];
        const decoded = decodeBase64(text);
        if (decoded != null)
            out.unshift({ kind: "base64", label: "Base64 decoded", value: decoded, multiline: decoded.includes("\n") });
        return out;
    }

    if (/^json\b/i.test(q)) return jsonResults(q.replace(/^json\b\s*/i, "") || "");
    if (/^[[{]/.test(q)) return jsonResults(q);

    // Pasted Base64 on its own (long enough that ordinary words don't trigger it)
    if (q.length >= 16 && !/\s/.test(q)) {
        const decoded = decodeBase64(q);
        if (decoded != null)
            return [{ kind: "base64", label: "Base64 decoded", value: decoded, multiline: decoded.includes("\n") }];
    }
    return [];
}
