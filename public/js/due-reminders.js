/**
 * Due-date reminders (Settings → Due-date reminders): a browser notification for each open card that is due
 * today or overdue, at most once per card per day, while the desk is open in a tab or installed as an app.
 */
import { userProfile } from "./profile.js";
import { isDoingStatus } from "./utils.js";

const LS_SENT = "kanban-due-reminders-sent";
const CHECK_MS = 5 * 60 * 1000;
const FIRST_CHECK_MS = 8000;

let timer = null;
/** True once this browser has a server push subscription; the server then sends reminders itself. */
let pushActive = false;

function pushSupported() {
    return typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window;
}

function urlBase64ToUint8Array(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Subscribes this browser for server push (reminders with the desk closed). Falls back to in-tab reminders. */
async function syncPushSubscription(enabled) {
    pushActive = false;
    if (!pushSupported()) return;
    try {
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!enabled || Notification.permission !== "granted") {
            if (sub) {
                await fetch("/push/unsubscribe", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ endpoint: sub.endpoint })
                });
                await sub.unsubscribe();
            }
            return;
        }
        if (!sub) {
            const { publicKey } = await (await fetch("/push/key")).json();
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey)
            });
        }
        const res = await fetch("/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription: sub.toJSON() })
        });
        pushActive = res.ok;
    } catch (e) {
        console.warn("Push subscription unavailable; using in-tab reminders.", e);
    }
    syncPermissionHint();
}

function supported() {
    return typeof window !== "undefined" && "Notification" in window;
}

function localYmd(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function readSent(today) {
    try {
        const raw = JSON.parse(localStorage.getItem(LS_SENT) || "{}");
        return new Set(raw.day === today && Array.isArray(raw.ids) ? raw.ids.map(String) : []);
    } catch {
        return new Set();
    }
}

function writeSent(today, ids) {
    try {
        localStorage.setItem(LS_SENT, JSON.stringify({ day: today, ids: [...ids] }));
    } catch {
        /* ignore */
    }
}

/** Asks for permission (must run from a click). Resolves to the resulting permission string. */
export async function requestReminderPermission() {
    if (!supported()) return "unsupported";
    if (Notification.permission !== "default") return Notification.permission;
    try {
        return await Notification.requestPermission();
    } catch {
        return Notification.permission;
    }
}

async function notify(title, body, tag, cardId) {
    const options = { body, tag, icon: "/icon.svg", data: { cardId } };
    try {
        const reg = await navigator.serviceWorker?.getRegistration?.();
        if (reg?.showNotification) {
            await reg.showNotification(title, options);
            return;
        }
    } catch {
        /* fall back to a page notification */
    }
    const n = new Notification(title, options);
    n.onclick = () => {
        window.focus();
        focusCard(cardId);
        n.close();
    };
}

function focusCard(cardId) {
    const card = document.querySelector(`.board .card[data-id="${CSS.escape(String(cardId))}"]`);
    if (!card) return;
    void import("./desk-files.js").then(async (m) => {
        await m.ensureBoardPrimaryView();
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.add("card--banner-highlight");
        window.setTimeout(() => card.classList.remove("card--banner-highlight"), 2200);
    });
}

export async function checkDueReminders() {
    if (!userProfile.enableDueReminders || !supported() || Notification.permission !== "granted") return;
    if (pushActive) return; // the server sends these (works with the desk closed)
    let cards;
    try {
        const res = await fetch("/board-sync", { cache: "no-store" });
        if (!res.ok) return;
        cards = (await res.json()).cards || [];
    } catch {
        return;
    }
    const today = localYmd();
    const sent = readSent(today);
    const due = cards.filter(
        (c) =>
            (c.status === "To Do" || isDoingStatus(c.status)) &&
            !c.snoozed &&
            /^\d{4}-\d{2}-\d{2}/.test(c.dueDate || "") &&
            c.dueDate.slice(0, 10) <= today &&
            !sent.has(String(c.id))
    );
    if (!due.length) return;

    // More than three at once becomes one summary instead of a burst of notifications.
    if (due.length > 3) {
        const overdue = due.filter((c) => c.dueDate.slice(0, 10) < today).length;
        const parts = [];
        if (due.length - overdue) parts.push(`${due.length - overdue} due today`);
        if (overdue) parts.push(`${overdue} overdue`);
        await notify(
            "Cards need attention",
            `${parts.join(", ")}: ${due
                .slice(0, 3)
                .map((c) => c.title)
                .join(", ")}…`,
            `due-summary-${today}`,
            due[0].id
        );
    } else {
        for (const c of due) {
            const when = c.dueDate.slice(0, 10) < today ? `Overdue since ${c.dueDate.slice(0, 10)}` : "Due today";
            await notify(c.title, when, `due-${c.id}-${today}`, c.id);
        }
    }
    for (const c of due) sent.add(String(c.id));
    writeSent(today, sent);
}

function syncPermissionHint() {
    const hint = document.getElementById("dueRemindersPermissionHint");
    if (!hint) return;
    if (!supported()) hint.textContent = "This browser doesn't support notifications.";
    else if (Notification.permission === "denied")
        hint.textContent = "Notifications are blocked for this site — allow them in the browser's site settings.";
    else if (Notification.permission === "default") hint.textContent = "Turning this on will ask the browser for permission.";
    else if (pushActive) hint.textContent = "Reminders arrive even when the desk is closed.";
    else if (!pushSupported())
        hint.textContent = "Reminders show while the desk is open. (Closed-desk reminders need localhost or HTTPS.)";
    else hint.textContent = "";
}

export function initDueReminders() {
    const start = () => {
        syncPermissionHint();
        if (timer) clearInterval(timer);
        timer = null;
        void syncPushSubscription(userProfile.enableDueReminders === true);
        if (!userProfile.enableDueReminders) return;
        window.setTimeout(() => void checkDueReminders(), FIRST_CHECK_MS);
        timer = setInterval(() => void checkDueReminders(), CHECK_MS);
    };
    document.addEventListener("kanban-profile-applied", start);
    document.getElementById("profileBtn")?.addEventListener("click", syncPermissionHint);
    navigator.serviceWorker?.addEventListener?.("message", (e) => {
        if (e.data?.type === "focus-card") focusCard(e.data.cardId);
    });
}
