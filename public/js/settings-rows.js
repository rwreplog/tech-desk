/** Settings → Link shortcuts and Calendar feeds: a row of fields per item, with Add and Remove. */
import { DEFAULT_LINK_RULES, escapeAttr } from "./card-links.js";

const cleanHost = (s) =>
    s
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "")
        .trim();

function isPattern(s) {
    try {
        new RegExp(s, "i");
        return true;
    } catch {
        return false;
    }
}

const EDITORS = {
    linkRules: {
        list: "linkRulesEditor",
        add: "addLinkRuleBtn",
        max: 20,
        fields: [
            { key: "name", label: "Name", placeholder: "Jira" },
            { key: "host", label: "Site", placeholder: "atlassian.net" },
            { key: "pattern", label: "Pattern", placeholder: "/browse/([A-Z]+-\\d+)" },
            { key: "label", label: "Label", placeholder: "{1}" }
        ],
        problem: (r) => {
            if (!r.host) return ["host", "Add a site to save this shortcut."];
            if (!r.pattern) return ["pattern", "Add a pattern to save this shortcut."];
            if (!isPattern(r.pattern)) return ["pattern", "This pattern isn't a valid regular expression, so it isn't saved."];
            return null;
        },
        read: (r, row) => ({
            name: r.name || cleanHost(r.host),
            host: cleanHost(r.host),
            pattern: r.pattern,
            label: r.label || "{1}",
            upper: row.dataset.upper === "true"
        })
    },
    calendarFeeds: {
        list: "calendarFeedsEditor",
        add: "addCalendarFeedBtn",
        max: 5,
        fields: [
            { key: "name", label: "Name", placeholder: "Work" },
            { key: "url", label: "Link", placeholder: "https://…/calendar.ics" }
        ],
        problem: (r) =>
            /^(https?|webcals?):\/\/[^\s/]/i.test(r.url) ? null : ["url", "Add a link starting with https:// to save this feed."],
        read: (r) => ({ name: r.name, url: r.url })
    }
};

const listOf = (kind) => document.getElementById(EDITORS[kind].list);

function values(row) {
    return Object.fromEntries([...row.querySelectorAll("[data-field]")].map((i) => [i.dataset.field, i.value.trim()]));
}

function addRow(kind, item = {}) {
    const row = document.createElement("li");
    row.className = "settings-row";
    row.dataset.upper = String(Boolean(item.upper));
    row.innerHTML = `${EDITORS[kind].fields
        .map(
            (f) =>
                `<input type="text" class="profile-text-input" data-field="${f.key}" aria-label="${f.label}" placeholder="${escapeAttr(f.placeholder)}" value="${escapeAttr(item[f.key])}" autocomplete="off" spellcheck="false" />`
        )
        .join(
            ""
        )}<button type="button" class="icon-btn settings-row-remove" title="Remove" aria-label="Remove"><i data-lucide="x" class="icon-sm"></i></button><p class="settings-row-problem" role="status" hidden></p>`;
    listOf(kind).append(row);
    return row;
}

function refresh(kind) {
    const list = listOf(kind);
    document.getElementById(EDITORS[kind].add).disabled = list.children.length >= EDITORS[kind].max;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: list });
}

export function renderSettingsRows(kind, items) {
    const list = listOf(kind);
    if (!list) return;
    list.replaceChildren();
    (Array.isArray(items) ? items : []).forEach((item) => addRow(kind, item));
    refresh(kind);
}

/** The filled-in rows. Blank and unfinished rows are left out; the row itself says what's missing. */
export function readSettingsRows(kind) {
    const { problem, read } = EDITORS[kind];
    return [...(listOf(kind)?.children || [])]
        .map((row) => [values(row), row])
        .filter(([r]) => !problem(r))
        .map(([r, row]) => read(r, row));
}

function checkRow(kind, row) {
    const r = values(row);
    const found = Object.values(r).some(Boolean) ? EDITORS[kind].problem(r) : null;
    row.querySelectorAll("[data-field]").forEach((i) => {
        if (found?.[0] === i.dataset.field) i.setAttribute("aria-invalid", "true");
        else i.removeAttribute("aria-invalid");
    });
    const note = row.querySelector(".settings-row-problem");
    note.hidden = !found;
    note.textContent = found?.[1] || "";
}

/** @param {() => void} onChange called after a row is removed or the defaults return (typing already saves by itself) */
export function initSettingsRows(onChange) {
    for (const kind of Object.keys(EDITORS)) {
        const list = listOf(kind);
        if (!list) continue;
        list.addEventListener("change", (e) => checkRow(kind, e.target.closest(".settings-row")));
        list.addEventListener("click", (e) => {
            const btn = e.target.closest(".settings-row-remove");
            if (!btn) return;
            btn.closest(".settings-row").remove();
            refresh(kind);
            document.getElementById(EDITORS[kind].add).focus();
            onChange();
        });
        document.getElementById(EDITORS[kind].add).addEventListener("click", () => {
            const row = addRow(kind);
            refresh(kind);
            row.querySelector("input").focus();
        });
    }
    document.getElementById("restoreLinkRulesBtn")?.addEventListener("click", () => {
        const have = readSettingsRows("linkRules").map((r) => r.name.toLowerCase());
        DEFAULT_LINK_RULES.filter((r) => !have.includes(r.name.toLowerCase())).forEach((r) => addRow("linkRules", r));
        refresh("linkRules");
        onChange();
    });
}
