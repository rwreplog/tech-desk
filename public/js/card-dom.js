/** DOM side of the shared card template (card-render.js): create, re-render in place, markdown. */
import { renderCardHtml } from "./card-render.js";
import { getLabelPalette } from "./labels.js";
import { parseMarkdown } from "./utils.js";

/** Per-session UI state kept across re-renders. */
const KEEP_CLASSES = ["minimized", "card--checklist-open", "kb-selected", "card--banner-highlight", "filtered-out"];

function renderToElement(row, column) {
    const tpl = document.createElement("template");
    tpl.innerHTML = renderCardHtml(row, {
        column,
        columnLabels: window.__columnLabels || {},
        palette: getLabelPalette()
    }).trim();
    return tpl.content.firstElementChild;
}

/** Inline markdown in the description (the template writes escaped text; parseMarkdown escapes too). */
export function renderCardDescription(card) {
    const p = card?.querySelector(".card-description");
    if (!p) return;
    const original = p.textContent;
    if (/[*`[]/.test(original)) p.innerHTML = parseMarkdown(original);
}

export function createCardElement(row, column) {
    const card = renderToElement(row, column);
    renderCardDescription(card);
    return card;
}

/**
 * Replaces a card's markup and data from a fresh row, keeping the same element (so references,
 * focus bookkeeping and Sortable stay valid) and its per-session UI state.
 */
export function rerenderCardInPlace(card, row, column) {
    const fresh = createCardElement(row, column);
    const kept = KEEP_CLASSES.filter((c) => card.classList.contains(c));
    for (const attr of [...card.attributes]) if (attr.name !== "class") card.removeAttribute(attr.name);
    for (const attr of [...fresh.attributes]) card.setAttribute(attr.name, attr.value);
    card.className = fresh.className;
    // Done cards render minimized by default; otherwise keep whatever the user had.
    card.classList.remove("minimized");
    kept.forEach((c) => card.classList.add(c));
    card.innerHTML = fresh.innerHTML;
    return card;
}
