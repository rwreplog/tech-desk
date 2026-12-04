// Board filters and modes live in one Filter menu, so the header stays calm. The filter and mode in use
// show on the header's line (choose one again there to clear it). Phones keep their row that scrolls sideways.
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
    if (!phone.matches) {
        more.hidden = false;
        const modes = document.getElementById("boardModeGroup");
        const moved = home
            .map(([el]) => el)
            .filter((el) =>
                el === modes ? !modes.querySelector(".active") && !modes.classList.contains("hidden") : !el.matches(".active")
            );
        for (const el of moved) el.remove();
        // Menu order is the header's order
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
