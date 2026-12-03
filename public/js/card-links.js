/**
 * Card link pills — shared by SSR (server/lib/cards.js import) and client modules.
 */

export function escapeHtml(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

export function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
}

/**
 * Link rules turn tracker URLs into short pill labels (PRD-123, ABC-42, repo#7).
 * `host` is matched as a substring of the URL hostname; `pattern` is a case-insensitive regex run on the
 * full URL; `label` is a template where {0} is the whole match and {1}, {2}… are capture groups.
 */
export const DEFAULT_LINK_RULES = [
    { name: "ClickUp", host: "clickup.com", pattern: "\\b(PRD-\\d+)\\b", label: "{1}", upper: true },
    { name: "Jira", host: "atlassian.net", pattern: "/browse/([A-Z][A-Z0-9]+-\\d+)", label: "{1}", upper: true },
    { name: "GitHub", host: "github.com", pattern: "github\\.com/[^/]+/([^/]+)/(?:issues|pull)/(\\d+)", label: "{1}#{2}" }
];

const MAX_LINK_RULES = 20;

/** Accepts an array or JSON string; drops rules with missing fields or invalid regexes. Empty/absent → defaults. */
export function normalizeLinkRules(raw) {
    let list = raw;
    if (typeof raw === "string") {
        if (!raw.trim()) return DEFAULT_LINK_RULES.map((r) => ({ ...r }));
        try {
            list = JSON.parse(raw);
        } catch {
            return DEFAULT_LINK_RULES.map((r) => ({ ...r }));
        }
    }
    if (!Array.isArray(list)) return DEFAULT_LINK_RULES.map((r) => ({ ...r }));
    const out = [];
    for (const r of list.slice(0, MAX_LINK_RULES)) {
        const name = String(r?.name ?? "")
            .trim()
            .slice(0, 40);
        const host = String(r?.host ?? "")
            .trim()
            .toLowerCase()
            .slice(0, 100);
        const pattern = String(r?.pattern ?? "")
            .trim()
            .slice(0, 300);
        const label =
            String(r?.label ?? "")
                .trim()
                .slice(0, 60) || "{1}";
        if (!name || !host || !pattern) continue;
        try {
            new RegExp(pattern, "i");
        } catch {
            continue;
        }
        out.push({ name, host, pattern, label, upper: Boolean(r?.upper) });
    }
    return out;
}

let compiledLinkRules = [];

/** Install the active rules (server: per render; browser: from window.__linkRules / Settings). */
export function setLinkRules(rules) {
    compiledLinkRules = normalizeLinkRules(rules).map((r) => ({ ...r, re: new RegExp(r.pattern, "i") }));
}

setLinkRules(DEFAULT_LINK_RULES);

/** @returns {{ name: string, label: string } | null} */
export function matchLinkRule(url) {
    const u = String(url ?? "").trim();
    let host = "";
    try {
        host = new URL(u).hostname.toLowerCase();
    } catch {
        return null;
    }
    for (const rule of compiledLinkRules) {
        if (!host.includes(rule.host)) continue;
        const m = u.match(rule.re);
        if (!m) continue;
        const label = rule.label.replace(/\{(\d)\}/g, (_, i) => m[Number(i)] ?? "").trim();
        if (label) return { name: rule.name, label: rule.upper ? label.toUpperCase() : label };
    }
    return null;
}

export function cardLinkPillLabel(url) {
    const u = String(url ?? "").trim();
    if (!u) return "";
    const rule = matchLinkRule(u);
    if (rule) return rule.label;
    try {
        const host = new URL(u).hostname.replace(/^www\./i, "");
        return host || u;
    } catch {
        return u;
    }
}

/** Merge pipe-separated Links; optional legacy clickUpLink for undo snapshots only. */
const FAVICON_IMG_ONERROR =
    "this.style.display='none';this.nextElementSibling&&this.nextElementSibling.classList.add('is-visible')";

const FAVICON_FALLBACK_SVG =
    '<svg class="card-link-favicon-fallback-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';

function cardLinkFaviconMarkup(favDomain) {
    if (!favDomain) {
        return `<span class="card-link-favicon-fallback is-visible" aria-hidden="true">${FAVICON_FALLBACK_SVG}</span>`;
    }
    return `<img src="/favicon/${favDomain}" alt="" class="card-link-favicon" loading="lazy" decoding="async" onerror="${FAVICON_IMG_ONERROR}" /><span class="card-link-favicon-fallback" aria-hidden="true">${FAVICON_FALLBACK_SVG}</span>`;
}

export function collectCardLinkUrls(linksField, clickUpLink = "") {
    const seen = new Set();
    const urls = [];
    const add = (raw) => {
        const u = String(raw ?? "").trim();
        if (!u || seen.has(u)) return;
        seen.add(u);
        urls.push(u);
    };
    add(clickUpLink);
    if (linksField) {
        String(linksField)
            .split("|")
            .forEach((part) => add(part));
    }
    return urls;
}

/** Favicon (via /favicon/:domain, with the link-icon fallback) and the bare host name for any URL. */
export function linkFaviconAndHost(url) {
    let host = "";
    try {
        host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).hostname;
    } catch {
        /* not a URL */
    }
    return { faviconHtml: cardLinkFaviconMarkup(escapeAttr(host)), host: host.replace(/^www\./, "") };
}

export function buildCardLinksHtml(linksField, clickUpLink = "") {
    const urls = collectCardLinkUrls(linksField, clickUpLink);
    if (urls.length === 0) return "";
    const pills = urls
        .map((link) => {
            let domain = "";
            try {
                domain = new URL(link).hostname;
            } catch {
                /* ignore */
            }
            const href = escapeAttr(link);
            const favDomain = escapeAttr(domain);
            const rule = matchLinkRule(link);
            const label = escapeHtml(rule ? rule.label : cardLinkPillLabel(link));
            const pillClass = rule ? "card-link-pill card-link-pill--tracked" : "card-link-pill";
            const title = rule ? ` title="${escapeAttr(`Open ${rule.label} in ${rule.name}`)}"` : "";
            return `<a href="${href}" target="_blank" rel="noopener" class="${pillClass}"${title}>${cardLinkFaviconMarkup(favDomain)}<span>${label}</span></a>`;
        })
        .join("");
    return `<div class="card-links-list">${pills}</div>`;
}

export function cardLinksForForm(linksField, clickUpLink = "") {
    return collectCardLinkUrls(linksField, clickUpLink).join("\n");
}
