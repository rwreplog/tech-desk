const DISMISS_PREFIX = "kanban-banner-dismiss:";

function dismissKey(id) {
    return `${DISMISS_PREFIX}${id}`;
}

/** @param {string} id @param {string} fingerprint */
export function shouldShowStatusBanner(id, fingerprint) {
    if (!fingerprint) return false;
    return sessionStorage.getItem(dismissKey(id)) !== fingerprint;
}

/** @param {string} id @param {string} fingerprint */
export function dismissStatusBanner(id, fingerprint) {
    if (fingerprint) sessionStorage.setItem(dismissKey(id), fingerprint);
    const el = bannerElement(id);
    if (el) el.hidden = true;
}

function bannerElement(id) {
    if (id === "wip") return document.getElementById("wipLimitBanner");
    if (id === "snoozed") return document.getElementById("snoozedBanner");
    return null;
}

export function syncStatusBannerDockLayout() {
    const nav = document.querySelector(".navbar");
    const dock = document.getElementById("statusBannerDock");
    if (!nav || !dock) return;
    dock.style.top = `${nav.getBoundingClientRect().height}px`;
}

const bannerFingerprints = new Map();

/** @param {string} id @param {string} fingerprint */
export function registerStatusBannerFingerprint(id, fingerprint) {
    bannerFingerprints.set(id, fingerprint);
}

/** @param {string} id */
export function getStatusBannerFingerprint(id) {
    return bannerFingerprints.get(id) || "";
}

export function initStatusBanners() {
    syncStatusBannerDockLayout();
    window.addEventListener("resize", syncStatusBannerDockLayout, { passive: true });

    document.getElementById("statusBannerDock")?.addEventListener("click", (e) => {
        const btn = e.target instanceof Element ? e.target.closest("[data-dismiss-banner]") : null;
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute("data-dismiss-banner");
        if (!id) return;
        dismissStatusBanner(id, getStatusBannerFingerprint(id));
        syncStatusBannerDockLayout();
    });
}

export function statusBannerDismissButtonHtml(id, label) {
    return `<button type="button" class="status-banner__dismiss" data-dismiss-banner="${id}" aria-label="${label}" title="Dismiss"><i data-lucide="x" class="icon-sm" aria-hidden="true"></i></button>`;
}
