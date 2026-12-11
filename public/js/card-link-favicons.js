/**
 * Link icons: the generic icon shows until the site's own one has loaded (marked .is-loaded), and stays
 * when the site has none, so a slow or missing icon never leaves a blank gap.
 */
const SELECTOR = "img.card-link-favicon";

function showFallback(img) {
    img.style.display = "none";
    img.nextElementSibling?.classList.add("is-visible");
}

export function initCardLinkFavicons() {
    // "error" doesn't bubble, so listen on the way down.
    document.addEventListener(
        "error",
        (e) => e.target instanceof Element && e.target.matches(SELECTOR) && showFallback(e.target),
        true
    );
    document.addEventListener(
        "load",
        (e) => e.target instanceof Element && e.target.matches(SELECTOR) && e.target.classList.add("is-loaded"),
        true
    );
    // Icons that loaded or failed before this script ran.
    document.querySelectorAll(SELECTOR).forEach((img) => {
        if (!(img instanceof HTMLImageElement) || !img.complete) return;
        if (img.naturalWidth > 0) img.classList.add("is-loaded");
        else if (img.currentSrc) showFallback(img);
    });
}
