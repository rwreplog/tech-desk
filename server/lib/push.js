/**
 * Web Push for due-date reminders, so they arrive while the desk is closed.
 * Keys (VAPID) and browser subscriptions live in push.json next to the database (created on first use).
 * Every CHECK_MS the server notifies about open cards due today or overdue — once per card per day.
 * Browsers only allow push on secure origins: localhost or HTTPS (not http://<LAN IP>).
 */
const log = require("./log");
const fs = require("fs");
const { isOpenStatus } = require("./columns");
const path = require("path");
const webpush = require("web-push");
const { DATA_FILE } = require("../paths");
const { cardOps, profileOps } = require("../db");
const { normalizeCardStatus, isSnoozeActiveOnCard } = require("./cards");
const { zonedDateString } = require("./time-zone");

const STORE = path.join(path.dirname(DATA_FILE), "push.json");
const CHECK_MS = 15 * 60 * 1000;
const MAX_SUBSCRIPTIONS = 20;

function readStore() {
    try {
        return JSON.parse(fs.readFileSync(STORE, "utf8"));
    } catch {
        return {};
    }
}

function writeStore(store) {
    const tmp = `${STORE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, STORE);
}

function ensureKeys() {
    const store = readStore();
    if (!store.vapid?.publicKey || !store.vapid?.privateKey) {
        store.vapid = webpush.generateVAPIDKeys();
        store.subscriptions = store.subscriptions || [];
        writeStore(store);
    }
    webpush.setVapidDetails("mailto:desk@localhost", store.vapid.publicKey, store.vapid.privateKey);
    return store;
}

function publicKey() {
    return ensureKeys().vapid.publicKey;
}

function isValidSubscription(sub) {
    return (
        sub &&
        typeof sub.endpoint === "string" &&
        /^https:\/\//.test(sub.endpoint) &&
        typeof sub.keys?.p256dh === "string" &&
        typeof sub.keys?.auth === "string"
    );
}

function addSubscription(sub) {
    if (!isValidSubscription(sub)) throw new Error("Invalid push subscription");
    const store = ensureKeys();
    const subs = (store.subscriptions || []).filter((s) => s.endpoint !== sub.endpoint);
    subs.push({
        endpoint: sub.endpoint,
        keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
        addedAt: new Date().toISOString()
    });
    store.subscriptions = subs.slice(-MAX_SUBSCRIPTIONS);
    writeStore(store);
    return store.subscriptions.length;
}

function removeSubscription(endpoint) {
    const store = readStore();
    const before = (store.subscriptions || []).length;
    store.subscriptions = (store.subscriptions || []).filter((s) => s.endpoint !== endpoint);
    if (store.subscriptions.length !== before) writeStore(store);
}

function hasSubscription(endpoint) {
    return (readStore().subscriptions || []).some((s) => s.endpoint === endpoint);
}

/** Sends to every subscription; drops the ones the push service says are gone. Returns delivered count. */
async function sendToAll(payload) {
    const store = ensureKeys();
    const subs = store.subscriptions || [];
    let delivered = 0;
    const gone = [];
    await Promise.all(
        subs.map(async (s) => {
            try {
                await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 6 * 3600 });
                delivered++;
            } catch (e) {
                if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.endpoint);
            }
        })
    );
    if (gone.length) {
        const fresh = readStore();
        fresh.subscriptions = (fresh.subscriptions || []).filter((s) => !gone.includes(s.endpoint));
        writeStore(fresh);
    }
    return delivered;
}

/** Due-today / overdue open cards not yet notified today. */
function dueCards(today) {
    return cardOps.getAll().filter((r) => {
        const st = normalizeCardStatus(r.Status);
        if (!isOpenStatus(st)) return false;
        if (isSnoozeActiveOnCard(r)) return false;
        const due = String(r.DueDate || "").slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(due) && due <= today;
    });
}

async function runDueReminders() {
    if (profileOps.get().EnableDueReminders != 1) return 0;
    const store = readStore();
    if (!(store.subscriptions || []).length) return 0;
    const today = zonedDateString();
    const sent = new Set(store.sent?.day === today ? store.sent.ids.map(String) : []);
    const due = dueCards(today).filter((r) => !sent.has(String(r.ID)));
    if (!due.length) return 0;

    const messages =
        due.length > 3
            ? [
                  {
                      title: "Cards need attention",
                      body: `${due.length} due today or overdue: ${due
                          .slice(0, 3)
                          .map((r) => r.Title)
                          .join(", ")}…`,
                      tag: `due-summary-${today}`,
                      cardId: due[0].ID
                  }
              ]
            : due.map((r) => ({
                  title: String(r.Title),
                  body: String(r.DueDate).slice(0, 10) < today ? `Overdue since ${String(r.DueDate).slice(0, 10)}` : "Due today",
                  tag: `due-${r.ID}-${today}`,
                  cardId: r.ID
              }));
    let delivered = 0;
    for (const m of messages) delivered += await sendToAll(m);
    if (delivered) {
        const fresh = readStore();
        fresh.sent = { day: today, ids: [...sent, ...due.map((r) => String(r.ID))] };
        writeStore(fresh);
    }
    return delivered;
}

let timer = null;
function scheduleDueReminders() {
    const tick = () => runDueReminders().catch((e) => log.error("Push reminders failed:", e.message));
    tick();
    if (timer) clearInterval(timer);
    timer = setInterval(tick, CHECK_MS);
    timer.unref?.();
}

module.exports = {
    publicKey,
    addSubscription,
    removeSubscription,
    hasSubscription,
    sendToAll,
    runDueReminders,
    scheduleDueReminders
};
