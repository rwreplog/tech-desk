// A button that opens a small panel under it: closes on a choice, a click elsewhere or Escape.
/** @returns {{ isOpen: () => boolean, close: () => void }} */
export function initDropMenu(button, panel, { onClose } = {}) {
    const isOpen = () => panel.classList.contains("is-open");
    const set = (open) => {
        if (open === isOpen()) return;
        panel.classList.toggle("is-open", open);
        button.setAttribute("aria-expanded", String(open));
        // Under the button's right edge, or its left edge when there is no room on that side
        panel.classList.remove("drop-menu-panel--left");
        const edge = button.closest("[data-menu-bounds]")?.getBoundingClientRect().left ?? 0;
        panel.classList.toggle("drop-menu-panel--left", open && panel.getBoundingClientRect().left < edge);
        if (!open) onClose?.();
    };
    button.addEventListener("click", () => set(!isOpen()));
    panel.addEventListener("click", (e) => {
        if (e.target.closest("button")) set(false);
    });
    document.addEventListener("pointerdown", (e) => {
        if (isOpen() && !panel.contains(e.target) && !button.contains(e.target)) set(false);
    });
    for (const el of [button, panel]) {
        el.addEventListener("keydown", (e) => {
            if (e.key !== "Escape" || !isOpen()) return;
            e.stopPropagation();
            e.preventDefault();
            button.focus();
            set(false);
        });
        el.addEventListener("focusout", (e) => {
            if (isOpen() && e.relatedTarget && !panel.contains(e.relatedTarget) && e.relatedTarget !== button) set(false);
        });
    }
    return { isOpen, close: () => set(false) };
}
