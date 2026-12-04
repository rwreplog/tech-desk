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
    // Saves answer with the card alone; keep the count of notes that link to it
    if (row && row.NoteMentions == null && card.dataset.noteMentions)
        row = { ...row, NoteMentions: Number(card.dataset.noteMentions) };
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

/**
 * Moves a card in the DOM (via `mutate`) and glides it from its old position to the new one.
 * No animation for reduced motion or when the card wasn't visible before.
 * @param {HTMLElement} card
 * @param {() => void} mutate
 */
export function animateCardMove(card, mutate) {
    const before = card.getBoundingClientRect();
    mutate();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !before.width || typeof card.animate !== "function") return;
    const after = card.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (!dx && !dy) return;
    card.animate(
        [
            { transform: `translate(${dx}px, ${dy}px)`, opacity: 0.85 },
            { transform: "none", opacity: 1 }
        ],
        { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
    );
}
