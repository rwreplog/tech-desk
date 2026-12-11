/**
 * Card label palette (names + hex colors). Source: Settings, synced from window.__labelPalette after load.
 */

const FALLBACK_PALETTE = [
    { name: "Frontend", color: "#5b8def" },
    { name: "Backend", color: "#34c77e" },
    { name: "Design", color: "#a855f7" },
    { name: "Infra", color: "#e8a33e" },
    { name: "Testing", color: "#ec4899" },
    { name: "Docs", color: "#14b8a6" },
    { name: "Spike", color: "#f97316" },
    { name: "Debt", color: "#e05050" }
];

let paletteCache = null;

/** Colors for labels not in the palette: a stable pick per name, all bright enough to read as chips on every theme. */
const AUTO_LABEL_COLORS = [
    "#5b8def",
    "#34c77e",
    "#a855f7",
    "#e8a33e",
    "#ec4899",
    "#14b8a6",
    "#f97316",
    "#e05050",
    "#38bdf8",
    "#84cc16",
    "#eab308",
    "#818cf8"
];

/** Stable hex for labels not in the palette (avoids everything defaulting to the same purple). */
export function fallbackHexFromString(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return AUTO_LABEL_COLORS[(h >>> 0) % AUTO_LABEL_COLORS.length];
}

function normalizeLabelHex(raw) {
    if (raw == null) return null;
    let s = String(raw).trim().replace(/^#/, "");
    if (!s) return null;
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
        s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    }
    if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
    return null;
}

function normalizePalette(p) {
    if (!Array.isArray(p) || p.length === 0) return FALLBACK_PALETTE.map((x) => ({ ...x }));
    const parsed = p
        .map((x) => {
            const name = String(x.name || "").trim();
            const hex = normalizeLabelHex(x.color);
            const def = FALLBACK_PALETTE.find((d) => d.name.toLowerCase() === name.toLowerCase());
            const color = hex || (def ? def.color : fallbackHexFromString(name));
            return { name, color };
        })
        .filter((x) => x.name);
    const seen = new Set(parsed.map((x) => x.name.toLowerCase()));
    for (const d of FALLBACK_PALETTE) {
        if (!seen.has(d.name.toLowerCase())) {
            parsed.push({ name: d.name, color: d.color });
            seen.add(d.name.toLowerCase());
        }
    }
    return parsed;
}

export function setLabelPaletteFromWindow(w) {
    paletteCache = normalizePalette(Array.isArray(w) ? w : []);
}

export function setLabelPalette(p) {
    paletteCache = normalizePalette(p);
    window.__labelPalette = paletteCache;
}

export function getLabelPalette() {
    if (paletteCache && paletteCache.length) return paletteCache;
    if (Array.isArray(window.__labelPalette)) {
        paletteCache = normalizePalette(window.__labelPalette);
        return paletteCache;
    }
    return FALLBACK_PALETTE.map((x) => ({ ...x }));
}

/** Match palette entry case-insensitively (Excel/cards may use "debt" vs "Debt"). */
export function findPaletteEntry(palette, name) {
    const n = String(name || "")
        .trim()
        .toLowerCase();
    if (!n) return null;
    return (
        palette.find(
            (x) =>
                String(x.name || "")
                    .trim()
                    .toLowerCase() === n
        ) || null
    );
}

export function resolveColorForLabelName(palette, name) {
    if (
        String(name || "")
            .trim()
            .toLowerCase() === "unlabeled"
    )
        return "#5c6075";
    const def = findPaletteEntry(palette, name);
    if (def) {
        const m = /^#?([0-9a-fA-F]{6})$/.exec(String(def.color || "").trim());
        if (m) return `#${m[1].toLowerCase()}`;
    }
    return fallbackHexFromString(name);
}

/** Tinted chip style. `outline` is for pickers, where the border shows selection; chips on cards are fill-only. */
export function labelInlineStyle(color, fallbackHex = "#6b7280", { outline = true } = {}) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(color || "").trim());
    const hex = m ? `#${m[1].toLowerCase()}` : fallbackHex;
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    if (!outline) return `--label-color:${hex};background:rgba(${r},${g},${b},0.14);color:${hex}`;
    return `--label-color:${hex};background:rgba(${r},${g},${b},0.16);color:${hex};border:1px solid rgba(${r},${g},${b},0.38)`;
}

export function labelChipButtonStyle(def) {
    return labelInlineStyle(def.color, fallbackHexFromString(def.name || "label"));
}

export function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
}

import { buildCardLinksHtml as renderCardLinksHtml } from "./card-links.js";

export {
    collectCardLinkUrls,
    buildCardLinksHtml,
    cardLinksForForm,
    cardLinkPillLabel,
    setLinkRules,
    normalizeLinkRules
} from "./card-links.js";

/** Label chips; with `limit`, a longer list shows `limit` - 1 chips and a "+N" naming the rest on hover. */
/** Board cards: three labels fit the footer line beside a due date; four or more show two and "+N". Matches card-render.js. */
export const CARD_LABEL_LIMIT = 3;

export function buildCardLabelsHtml(labelsCsv, { limit = 0 } = {}) {
    const all = (labelsCsv || "")
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean);
    if (!all.length) return "";
    const list = limit && all.length > limit ? all.slice(0, limit - 1) : all;
    const more = all.slice(list.length);
    const pal = getLabelPalette();
    const chips = list
        .map((name) => {
            const hex = resolveColorForLabelName(pal, name);
            const style = labelInlineStyle(hex, undefined, { outline: false });
            return `<span class="card-label" data-label="${escapeAttr(name)}" style="${style}">${escapeHtml(name)}</span>`;
        })
        .join("");
    const moreHtml = more.length
        ? `<span class="card-label-more" title="${escapeAttr(more.join(", "))}">+${more.length}</span>`
        : "";
    return `<div class="card-labels">${chips}${moreHtml}</div>`;
}

/** True when the card has non-empty private notes (trimmed). */
export function cardHasNotes(notes) {
    return String(notes ?? "").trim().length > 0;
}

function cardSignalMarkup(type, { title, ariaLabel, icon }) {
    return `<span class="card-signal card-signal--${type}" title="${escapeAttr(title)}" aria-label="${escapeAttr(ariaLabel)}"><i data-lucide="${icon}" class="icon-sm" aria-hidden="true"></i></span>`;
}

/** Icon-only status signals (blocker → parked → pin → snooze → notes → linked from notes); card-render.js draws the same. */
export function buildCardSignalsHtml(flags = {}) {
    const parts = [];
    if (flags.isBlocker) {
        parts.push(cardSignalMarkup("blocker", { title: "Blocker", ariaLabel: "Blocker", icon: "construction" }));
    }
    if (flags.isParked) {
        parts.push(
            cardSignalMarkup("parked", {
                title: "Parked — aging paused",
                ariaLabel: "Parked",
                icon: "pause-circle"
            })
        );
    }
    if (flags.isPinned) {
        parts.push(
            cardSignalMarkup("pinned", {
                title: "Pinned to top of column",
                ariaLabel: "Pinned",
                icon: "pin"
            })
        );
    }
    if (flags.isSnoozed) {
        parts.push(
            cardSignalMarkup("snooze", {
                title: "Snoozed until wake date",
                ariaLabel: "Snoozed",
                icon: "moon"
            })
        );
    }
    if (flags.hasNotes) {
        parts.push(
            cardSignalMarkup("notes", {
                title: "Has private notes — open card to read",
                ariaLabel: "Has notes",
                icon: "sticky-note"
            })
        );
    }
    const mentions = Math.max(0, Number(flags.noteMentions) || 0);
    if (mentions) {
        parts.push(
            cardSignalMarkup("mentions", {
                title: `${mentions === 1 ? "A note links here" : `${mentions} notes link here`} — open the card to see them`,
                ariaLabel: mentions === 1 ? "Linked from a note" : `Linked from ${mentions} notes`,
                icon: "file-text"
            })
        );
    }
    return parts.join("");
}

function removeCardSignals(card) {
    card.querySelectorAll(".card-signals").forEach((el) => el.remove());
    const strip = card.querySelector(".card-meta-strip");
    if (strip && strip.children.length === 0) strip.remove();
}

function ensureCardSignalsEl(card) {
    card.querySelector(".card-status-badges")?.remove();
    const useTitleRow = card.classList.contains("minimized");

    if (useTitleRow) {
        card.querySelector(".card-meta-strip .card-signals")?.remove();
        const titleRow = card.querySelector(".card-title-row");
        if (!titleRow) return null;
        let el = titleRow.querySelector(".card-signals");
        if (!el) {
            el = document.createElement("div");
            el.className = "card-signals";
            el.setAttribute("aria-label", "Card status");
            const badges = titleRow.querySelector(".card-title-badges");
            if (badges) titleRow.insertBefore(el, badges);
            else titleRow.appendChild(el);
        }
        return el;
    }

    card.querySelector(".card-title-row .card-signals")?.remove();
    let strip = card.querySelector(".card-meta-strip");
    if (!strip) {
        const content = card.querySelector(".card-content");
        if (!content) return null;
        strip = document.createElement("div");
        strip.className = "card-meta-strip";
        content.appendChild(strip);
    }
    let el = strip.querySelector(":scope > .card-signals");
    if (!el) {
        el = document.createElement("div");
        el.className = "card-signals";
        el.setAttribute("aria-label", "Card status");
        strip.insertBefore(el, strip.firstChild);
    }
    return el;
}

/** Rebuild status signals from card dataset / classes. */
export function syncCardStatusBadges(card) {
    if (!(card instanceof HTMLElement)) return;
    const hasNotes = cardHasNotes(card.dataset.notes);
    card.classList.toggle("card--has-notes", hasNotes);
    const html = buildCardSignalsHtml({
        isBlocker: card.dataset.blocker === "1",
        isParked: card.dataset.parked === "1",
        hasNotes,
        isSnoozed: card.classList.contains("card--snoozed"),
        isPinned: card.dataset.pinned === "1",
        noteMentions: card.dataset.noteMentions
    });
    card.querySelector(".card-status-badges")?.remove();
    if (!html) {
        removeCardSignals(card);
        return;
    }
    const el = ensureCardSignalsEl(card);
    if (!el) return;
    el.innerHTML = html;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: el });
}

export function fillLabelPickers() {
    const pal = getLabelPalette();
    ["addLabelPicker", "editLabelPicker"].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = pal
            .map(
                (def) =>
                    `<button type="button" class="label-chip" data-label="${escapeAttr(def.name)}" style="${labelChipButtonStyle(def)}">${escapeHtml(def.name)}</button>`
            )
            .join("");
    });
}

/** Re-apply palette colors to SSR card chips (fixes drift after /profile sync or empty __labelPalette). */
/** Re-render link pills on board cards (after link shortcuts change in Settings). */
export function refreshBoardCardLinks() {
    document.querySelectorAll(".card[data-links]").forEach((card) => {
        const attachments = card.querySelector(".card-attachments");
        const old = card.querySelector(".card-links-list");
        const html = renderCardLinksHtml(card.dataset.links || "");
        if (!html) {
            old?.remove();
            return;
        }
        const tpl = document.createElement("template");
        tpl.innerHTML = html.trim();
        const next = tpl.content.firstElementChild;
        if (!next) return;
        if (old) old.replaceWith(next);
        else attachments?.appendChild(next);
    });
}

export function refreshBoardCardLabels() {
    document.querySelectorAll(".card[data-labels]").forEach((card) => {
        const csv = card.dataset.labels || "";
        const attachments = card.querySelector(".card-attachments");
        const oldLabels = card.querySelector(".card-labels");
        if (!attachments) return;

        const html = buildCardLabelsHtml(csv, { limit: CARD_LABEL_LIMIT });
        if (!html) {
            oldLabels?.remove();
            return;
        }
        const tpl = document.createElement("template");
        tpl.innerHTML = html.trim();
        const next = tpl.content.firstElementChild;
        if (!next) return;

        if (oldLabels) oldLabels.replaceWith(next);
        else {
            const links = attachments.querySelector(".card-links-list");
            if (links) attachments.insertBefore(next, links);
            else attachments.appendChild(next);
        }
    });
}

export function initLabelsFromPage() {
    setLabelPaletteFromWindow(window.__labelPalette);
    fillLabelPickers();
    refreshBoardCardLabels();
}
