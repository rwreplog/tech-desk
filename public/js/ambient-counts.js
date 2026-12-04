const prefersReducedMotion = () =>
    typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** @type {Map<string, string>} */
const lastCounts = new Map();

/**
 * Bump a numeric badge when its value changes.
 * @param {Element|null|undefined} el
 * @param {string|number} nextValue
 * @param {string} [key] stable key for tracking; defaults to element id or random
 */
export function bumpCountIfChanged(el, nextValue, key) {
    if (!el) return;
    const next = String(nextValue);
    const trackKey = key || el.id || el.className;
    const prev = lastCounts.get(trackKey);
    lastCounts.set(trackKey, next);

    if (el.textContent !== next) el.textContent = next;

    if (prev === undefined || prev === next || prefersReducedMotion()) return;

    el.classList.remove("count-bump");
    void el.offsetWidth;
    el.classList.add("count-bump");
    el.addEventListener(
        "animationend",
        () => {
            el.classList.remove("count-bump");
        },
        { once: true }
    );
}
