/** First-run setup: name, theme and optional example content, offered once on an empty desk. */
import { applyTheme, userProfile } from "./profile.js";
import { showToast } from "./ui.js";

const DONE_KEY = "desk-setup-done";
const $ = (id) => document.getElementById(id);

function close() {
    localStorage.setItem(DONE_KEY, "1");
    $("setupModal").classList.remove("open");
}

async function postJson(url, body) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not save");
}

async function save(e) {
    e.preventDefault();
    try {
        await postJson("/profile", { ...userProfile, name: $("setupName").value.trim(), theme: $("setupTheme").value });
        if ($("setupSample").checked) await postJson("/setup/sample", {});
        close();
        window.location.reload();
    } catch (err) {
        showToast(err.message, "error");
    }
}

/** Resolves true when setup is showing, so the morning briefing can wait for another day. */
export async function maybeRunSetup() {
    if (localStorage.getItem(DONE_KEY)) return false;
    try {
        const { needed } = await (await fetch("/setup/status", { cache: "no-store" })).json();
        if (!needed) return false;
    } catch {
        return false;
    }
    $("setupTheme").value = document.documentElement.getAttribute("data-theme") || "midnight";
    $("setupTheme").addEventListener("change", (e) => applyTheme(e.target.value));
    $("setupSkip").addEventListener("click", close);
    $("setupForm").addEventListener("submit", save);
    $("setupModal").classList.add("open");
    $("setupName").focus();
    return true;
}
