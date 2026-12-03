/** Help → What's new, plus one quiet notice after an update. The content is CHANGELOG.md. */
import { escapeHtml } from "./labels.js";
import { showToast, showToastWithAction } from "./ui.js";

const SEEN_KEY = "desk-seen-version";

function releaseHtml(r) {
    const groups = r.groups.map(
        (g) => `<h5>${escapeHtml(g.name)}</h5><ul>${g.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`
    );
    return `<section><h4>${escapeHtml(r.version)}${r.date ? ` · ${escapeHtml(r.date)}` : ""}</h4>${groups.join("")}</section>`;
}

async function openWhatsNew() {
    try {
        const { releases } = await (await fetch("/whats-new")).json();
        document.getElementById("whatsNewBody").innerHTML = releases.map(releaseHtml).join("");
    } catch {
        return showToast("Could not load the release notes", "error");
    }
    document.getElementById("kbdModalOverlay")?.classList.remove("open");
    document.getElementById("whatsNewModal").classList.add("open");
}

export function initWhatsNew() {
    document.getElementById("whatsNewBtn")?.addEventListener("click", () => void openWhatsNew());
    const version = window.__appVersion;
    const seen = localStorage.getItem(SEEN_KEY);
    if (!version || seen === version) return;
    localStorage.setItem(SEEN_KEY, version);
    // Nothing is "new" on a brand-new desk.
    if (!seen && !document.querySelector(".board .card")) return;
    showToastWithAction(`Updated to Tech Desk ${version}.`, "info", {
        actionLabel: "What's new",
        duration: 12000,
        onAction: () => void openWhatsNew()
    });
}
