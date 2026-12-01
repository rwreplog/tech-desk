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

export function isClickUpUrl(url) {
    try {
        return new URL(String(url).trim()).hostname.toLowerCase().includes("clickup.com");
    } catch {
        return false;
    }
}

/** Custom task id from ClickUp URLs, e.g. PRD-12345. */
export function extractClickUpPrdId(url) {
    const m = String(url ?? "").match(/\b(PRD-\d+)\b/i);
    return m ? m[1].toUpperCase() : "";
}

export function cardLinkPillLabel(url) {
    const u = String(url ?? "").trim();
    if (!u) return "";
    if (isClickUpUrl(u)) {
        const prd = extractClickUpPrdId(u);
        if (prd) return prd;
    }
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
    return `<img src="https://www.google.com/s2/favicons?domain=${favDomain}&sz=16" alt="" class="card-link-favicon" loading="lazy" decoding="async" onerror="${FAVICON_IMG_ONERROR}" /><span class="card-link-favicon-fallback" aria-hidden="true">${FAVICON_FALLBACK_SVG}</span>`;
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
            const label = escapeHtml(cardLinkPillLabel(link));
            const clickUp = isClickUpUrl(link);
            const pillClass = clickUp ? "card-link-pill card-link-pill--clickup" : "card-link-pill";
            const title = clickUp && extractClickUpPrdId(link)
                ? ` title="${escapeAttr(`Open ${extractClickUpPrdId(link)} in ClickUp`)}"`
                : "";
            return `<a href="${href}" target="_blank" rel="noopener" class="${pillClass}"${title}>${cardLinkFaviconMarkup(favDomain)}<span>${label}</span></a>`;
        })
        .join("");
    return `<div class="card-links-list">${pills}</div>`;
}

export function cardLinksForForm(linksField, clickUpLink = "") {
    return collectCardLinkUrls(linksField, clickUpLink).join("\n");
}
