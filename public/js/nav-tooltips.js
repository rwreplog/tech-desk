/** Custom tooltips for collapsed side rail (native title tooltips are slow and clip inside overflow:hidden). */

const SHOW_DELAY_MS = 350;
const HIDE_DELAY_MS = 80;

let tipEl = null;
let showTimer = null;
let hideTimer = null;
let activeAnchor = null;

function storeTip(el) {
    const label = el.querySelector(".side-nav-label")?.textContent?.trim();
    const titleOnEl = el.getAttribute("title") || "";
    if (titleOnEl) el.dataset.navTipFull = titleOnEl;
    if (label) el.dataset.navTipShort = label;

    const full = el.dataset.navTipFull || titleOnEl || label || el.getAttribute("aria-label") || "";
    const short = el.dataset.navTipShort || label || full;
    return { full, short };
}

function syncSideNavTipAttrs() {
    const sideNav = document.getElementById("sideNav");
    if (!sideNav) return;

    const collapsed = sideNav.classList.contains("collapsed");
    const selectors = [
        ".side-nav-item",
        ".side-nav-toggle--head",
        "#musicMiniDock .music-mini-btn:not(:disabled)"
    ];

    sideNav.querySelectorAll(selectors.join(",")).forEach((el) => {
        const { full, short } = storeTip(el);
        const tip = short || full;
        if (!tip) return;
        if (collapsed) {
            el.setAttribute("data-nav-tip", tip);
            el.removeAttribute("title");
        } else {
            el.removeAttribute("data-nav-tip");
            if (full) el.setAttribute("title", full);
        }
    });

    if (!collapsed) hideTip(true);
}

function positionTip(anchor) {
    if (!tipEl || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const gap = 10;

    const applyPosition = () => {
        if (!tipEl || !anchor) return;
        const tipRect = tipEl.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let left = rect.right + gap;
        let flip = false;

        if (tipRect.right > vw - 8) {
            left = rect.left - gap - tipRect.width;
            flip = true;
        }
        left = Math.max(8, Math.min(left, vw - tipRect.width - 8));

        tipEl.classList.toggle("nav-tooltip--flip", flip);

        let top = rect.top + rect.height / 2;
        if (tipRect.top < 8) top += 8 - tipRect.top;
        else if (tipRect.bottom > vh - 8) top -= tipRect.bottom - (vh - 8);

        tipEl.style.top = `${top}px`;
        tipEl.style.left = `${left}px`;
        tipEl.style.transform = "translateY(-50%)";
    };

    applyPosition();
    requestAnimationFrame(() => {
        applyPosition();
    });
}

function showTip(anchor) {
    const sideNav = document.getElementById("sideNav");
    if (!tipEl || !anchor || !sideNav?.classList.contains("collapsed")) return;

    const { short, full } = storeTip(anchor);
    const text = anchor.getAttribute("data-nav-tip") || short || full;
    if (!text) return;

    clearTimeout(hideTimer);
    hideTimer = null;
    activeAnchor = anchor;

    tipEl.textContent = text;
    tipEl.hidden = false;
    tipEl.classList.add("is-visible");
    positionTip(anchor);

    const tipId = tipEl.id;
    if (tipId) anchor.setAttribute("aria-describedby", tipId);
}

function hideTip(immediate = false) {
    clearTimeout(showTimer);
    showTimer = null;

    const run = () => {
        if (activeAnchor) activeAnchor.removeAttribute("aria-describedby");
        activeAnchor = null;
        if (!tipEl) return;
        tipEl.classList.remove("is-visible", "nav-tooltip--flip");
        tipEl.hidden = true;
        tipEl.textContent = "";
    };

    if (immediate) {
        clearTimeout(hideTimer);
        hideTimer = null;
        run();
        return;
    }

    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(run, HIDE_DELAY_MS);
}

function scheduleShow(anchor) {
    if (!anchor?.hasAttribute("data-nav-tip")) return;
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    hideTimer = null;
    showTimer = window.setTimeout(() => showTip(anchor), SHOW_DELAY_MS);
}

function onSideNavPointerOver(e) {
    const sideNav = document.getElementById("sideNav");
    if (!sideNav?.classList.contains("collapsed")) return;
    const anchor = e.target.closest("[data-nav-tip]");
    if (anchor && sideNav.contains(anchor)) scheduleShow(anchor);
}

function onSideNavPointerOut(e) {
    const anchor = e.target.closest("[data-nav-tip]");
    if (!anchor) return;
    const related = e.relatedTarget;
    if (related && anchor.contains(related)) return;
    clearTimeout(showTimer);
    showTimer = null;
    if (activeAnchor === anchor) hideTip();
}

function onSideNavFocusIn(e) {
    const sideNav = document.getElementById("sideNav");
    if (!sideNav?.classList.contains("collapsed")) return;
    const anchor = e.target.closest("[data-nav-tip]");
    if (anchor && sideNav.contains(anchor)) showTip(anchor);
}

function onSideNavFocusOut(e) {
    const anchor = e.target.closest("[data-nav-tip]");
    if (!anchor) return;
    const related = e.relatedTarget;
    if (related && anchor.contains(related)) return;
    hideTip();
}

export function initNavTooltips() {
    const sideNav = document.getElementById("sideNav");
    if (!sideNav) return;

    tipEl = document.createElement("div");
    tipEl.id = "navTooltip";
    tipEl.className = "nav-tooltip";
    tipEl.setAttribute("role", "tooltip");
    tipEl.hidden = true;
    document.body.appendChild(tipEl);

    syncSideNavTipAttrs();

    sideNav.addEventListener("mouseover", onSideNavPointerOver);
    sideNav.addEventListener("mouseout", onSideNavPointerOut);
    sideNav.addEventListener("focusin", onSideNavFocusIn);
    sideNav.addEventListener("focusout", onSideNavFocusOut);
    sideNav.addEventListener("scroll", () => hideTip(true), true);

    document.addEventListener("kanban:side-nav-changed", syncSideNavTipAttrs);
    window.addEventListener("resize", () => {
        if (activeAnchor) positionTip(activeAnchor);
    });
    window.addEventListener(
        "scroll",
        () => {
            if (activeAnchor) hideTip(true);
        },
        true
    );

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        tipEl.classList.add("nav-tooltip--instant");
    }
}
