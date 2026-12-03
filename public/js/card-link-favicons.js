/** Swaps a card link's icon for the generic one when the site has none. */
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
    // Icons that failed before this script ran.
    document.querySelectorAll(SELECTOR).forEach((img) => {
        if (img.complete && img.naturalWidth === 0 && img.currentSrc) showFallback(img);
    });
}
