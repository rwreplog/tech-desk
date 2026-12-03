/** Signing in and out: sends the page to /login when the session has ended, and runs Settings → Data → Password. */
import { askConfirm } from "./ask-dialog.js";
import { showToast } from "./ui.js";

/** Every request in the app goes through fetch, so one wrapper covers them all. */
const plainFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
    const res = await plainFetch(...args);
    if (res.status === 401 && new URL(res.url).origin === window.location.origin) window.location.assign("/login");
    return res;
};

const $ = (id) => document.getElementById(id);

async function refreshPasswordSection() {
    const { hasPassword, managedByEnv } = await (await fetch("/auth/status", { cache: "no-store" })).json();
    $("deskPasswordStatus").textContent = managedByEnv
        ? "The password is set by DESK_PASSWORD on the server."
        : hasPassword
          ? "A password is set. Leave the new password empty to remove it."
          : "No password: anyone using this computer can open the desk, and other devices are refused.";
    $("deskPasswordFields").hidden = managedByEnv;
    $("deskPasswordCurrentRow").hidden = !hasPassword;
    $("deskPasswordSave").textContent = hasPassword ? "Change password" : "Set password";
    $("deskSignOut").hidden = !hasPassword;
}

async function savePassword() {
    const next = $("deskPasswordNext").value;
    const removing = !next && !$("deskPasswordCurrentRow").hidden;
    if (!next && !removing) return showToast("Enter a password of at least 8 characters", "warning");
    if (removing) {
        const ok = await askConfirm({
            title: "Remove the password?",
            message: "Other devices won't be able to open the desk.",
            confirmLabel: "Remove password",
            danger: true
        });
        if (!ok) return;
    }
    const res = await fetch("/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current: $("deskPasswordCurrent").value, next })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(data.error || "Could not save the password", "error", 5000);
    $("deskPasswordCurrent").value = "";
    $("deskPasswordNext").value = "";
    showToast(data.hasPassword ? "Password saved. Other devices were signed out." : "Password removed", "success");
    await refreshPasswordSection();
}

export function initSession() {
    const section = $("deskPasswordSection");
    if (!section) return;
    // These fields sit inside the auto-saving settings form; keep them out of it.
    for (const type of ["input", "change"]) section.addEventListener(type, (e) => e.stopPropagation());
    section.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        void savePassword();
    });
    $("deskPasswordSave").addEventListener("click", () => void savePassword());
    $("deskSignOut").addEventListener("click", async () => {
        await fetch("/auth/logout", { method: "POST" });
        window.location.assign("/login");
    });
    $("profileBtn")?.addEventListener("click", () => void refreshPasswordSection());
    void refreshPasswordSection();
}
