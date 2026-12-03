// Board filters that don't fit on the header's line move into a "More" menu: first the ones with no cards,
// then the board modes, then the rest from the right. The filter and mode in use always stay visible.
// Phones keep their row that scrolls sideways.
import { initDropMenu } from "./drop-menu.js";

const phone = window.matchMedia("(max-width: 768px)");
let menu = null;
let home = []; // [element, its parent], in the original order

export function fitBoardFilters() {
    const scroll = document.querySelector(".board-lens-scroll");
    const more = document.getElementById("boardFiltersMore");
    const panel = document.getElementById("boardFiltersMorePanel");
    if (!menu || menu.isOpen() || !scroll.clientWidth) return;
    const focused = document.activeElement;

    for (const [el, parent] of home)
        if (parent === scroll) scroll.insertBefore(el, document.getElementById("boardLensContext"));
        else parent.append(el);
    more.hidden = true;
    const overflows = () => scroll.scrollWidth > scroll.clientWidth + 1;
    if (!phone.matches && overflows()) {
        more.hidden = false;
        const chips = home.map(([el]) => el).filter((el) => el.matches("[data-filter]:not(.active)"));
        const modes = document.getElementById("boardModeGroup");
        const empty = chips.filter((el) => !el.querySelector(".filter-count"));
        const order = [
            ...empty.reverse(),
            ...(modes.querySelector(".active") || modes.classList.contains("hidden") ? [] : [modes]),
            ...chips.filter((el) => !empty.includes(el)).reverse()
        ];
        const moved = [];
        for (const el of order) {
            if (!overflows()) break;
            el.remove();
            moved.push(el);
        }
        for (const [el] of home) if (moved.includes(el)) panel.append(el);
    }
    const modes = document.getElementById("boardModeGroup");
    document.getElementById("boardLensModeSep").hidden = panel.contains(modes);
    if (focused instanceof HTMLElement && focused !== document.activeElement && home.some(([el]) => el.contains(focused))) {
        (panel.contains(focused) ? more.querySelector("button") : focused).focus({ preventScroll: true });
    }
}

export function initFilterOverflow() {
    const scroll = document.querySelector(".board-lens-scroll");
    const more = document.getElementById("boardFiltersMore");
    if (!scroll || !more) return;
    home = [...scroll.querySelectorAll("[data-filter], #boardModeGroup")].map((el) => [el, el.parentElement]);
    menu = initDropMenu(document.getElementById("boardFiltersMoreBtn"), document.getElementById("boardFiltersMorePanel"), {
        onClose: () => requestAnimationFrame(fitBoardFilters)
    });
    new ResizeObserver(() => requestAnimationFrame(fitBoardFilters)).observe(document.getElementById("boardLens"));
    document.addEventListener("kanban-profile-applied", fitBoardFilters);
    void document.fonts?.ready.then(fitBoardFilters);
}
