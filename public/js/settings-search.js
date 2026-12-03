/** Settings → Find a setting: shows the matching sections of every tab and marks the matching settings. */
const ITEMS =
    ".toggle-item, .profile-field-label, .profile-field-name-label, .profile-font-scale-label, .profile-subsection-title, summary";

const input = () => document.getElementById("settingsSearch");
const textOf = (el) => `${el.textContent} ${el.dataset.search || ""}`.replace(/\s+/g, " ").toLowerCase();

/** @param {() => void} showCurrentTab puts the normal one-tab view back */
export function initSettingsSearch(showCurrentTab) {
    const modal = document.getElementById("profileModal");
    const none = document.getElementById("settingsSearchNone");
    input()?.addEventListener("input", () => {
        const query = input().value.trim().toLowerCase();
        clearMarks(modal);
        if (!query) return showCurrentTab();
        modal.classList.add("settings-searching");
        let found = false;
        modal.querySelectorAll("[data-settings-panel]").forEach((panel) => {
            let any = false;
            panel.querySelectorAll(".profile-settings-section").forEach((section) => {
                const match = textOf(section).includes(query);
                section.classList.toggle("settings-no-match", !match);
                any ||= match;
                if (match) {
                    section
                        .querySelectorAll(ITEMS)
                        .forEach((el) => el.classList.toggle("settings-hit", textOf(el).includes(query)));
                }
            });
            panel.hidden = !any;
            found ||= any;
        });
        none.hidden = found;
        // Skip section titles: they're already at the top of what's shown
        modal.querySelector(".profile-settings-body").scrollTo(0, 0);
        [...modal.querySelectorAll(".settings-hit:not(summary)")]
            .find((el) => el.getClientRects().length)
            ?.scrollIntoView({ block: "center" });
    });
    input()?.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !input().value) return;
        e.stopPropagation(); // the first Esc clears the search, the next closes Settings
        e.preventDefault();
        input().value = "";
        input().dispatchEvent(new Event("input"));
    });
}

function clearMarks(modal) {
    modal.classList.remove("settings-searching");
    modal
        .querySelectorAll(".settings-no-match, .settings-hit")
        .forEach((el) => el.classList.remove("settings-no-match", "settings-hit"));
    document.getElementById("settingsSearchNone").hidden = true;
}

/** Choosing a tab, or opening Settings, ends the search. */
export function endSettingsSearch() {
    if (!input()) return;
    input().value = "";
    clearMarks(document.getElementById("profileModal"));
}
