/**
 * Weekly focus (Review → This week): the few cards you choose for a week. Shows this week's focus with
 * how many are done, a note about next week's plan, and a picker to plan this week or next.
 * Cards in this week's focus get a target marker on the board (Focus flag from the server).
 */
import { escapeHtml, getLabelPalette, labelInlineStyle, resolveColorForLabelName } from "./labels.js";
import { productivityItemHtml } from "./productivity.js";
import { showToast } from "./ui.js";
import { formatDisplayDate } from "./utils.js";

let plan = null; // last GET /week-plan
let pickerWeek = "next";
let picked = new Set();
let wired = false;

function weekLabel(ymd) {
    const [y, m, d] = String(ymd || "")
        .split("-")
        .map(Number);
    return y ? `from ${formatDisplayDate(new Date(y, m - 1, d))}` : "";
}

function itemHtml(card) {
    return productivityItemHtml({
        id: card.status === "Archive" ? null : card.id,
        text: card.title,
        meta: card.done ? "Done" : card.status === "To Do" ? "To Do" : `In ${card.status}`,
        variant: card.done ? "done" : "focus",
        icon: card.done ? "check-circle-2" : "target"
    });
}

function renderFocus() {
    const list = document.getElementById("reviewFocusList");
    const progress = document.getElementById("reviewFocusProgress");
    if (!list || !plan) return;
    const cards = plan.thisWeek.cards;
    const done = cards.filter((c) => c.done).length;
    if (progress) progress.textContent = cards.length ? `${done} of ${cards.length} done` : "Nothing chosen yet";
    list.hidden = !cards.length; // empty: one slim line, not a box
    const editLabel = document.getElementById("reviewPlanThisLabel");
    if (editLabel) editLabel.textContent = cards.length ? "Edit" : "Choose cards";
    list.innerHTML = cards.map(itemHtml).join("");
    // Next week's focus sits at the top of Review → This week's "Next week"
    const nextList = document.getElementById("reviewNextFocus");
    const nextLabel = document.getElementById("reviewPlanNextLabel");
    if (nextList) {
        const nextCards = plan.nextWeek.cards;
        nextList.hidden = !nextCards.length;
        nextList.innerHTML = nextCards.map(itemHtml).join("");
        if (typeof lucide !== "undefined") lucide.createIcons({ node: nextList });
    }
    if (nextLabel) nextLabel.textContent = plan.nextWeek.cards.length ? "Edit focus" : "Choose focus";
    if (typeof lucide !== "undefined") lucide.createIcons({ node: list.closest(".review-focus") || list });
}

export async function loadWeekFocus() {
    try {
        const res = await fetch("/week-plan", { cache: "no-store" });
        if (!res.ok) throw new Error();
        plan = await res.json();
        renderFocus();
    } catch {
        /* the rest of the weekly review still works */
    }
}

/** Priority (High and Low only, as on cards) and up to two labels, so similar cards are easy to tell apart */
function rowTagsHtml(c) {
    const pr =
        c.priority === "High"
            ? '<span class="week-plan-row-priority week-plan-row-priority--high" title="High priority"><i data-lucide="flame" aria-hidden="true"></i><span class="visually-hidden">High priority</span></span>'
            : c.priority === "Low"
              ? '<span class="week-plan-row-priority week-plan-row-priority--low" title="Low priority"><i data-lucide="arrow-down" aria-hidden="true"></i><span class="visually-hidden">Low priority</span></span>'
              : "";
    const palette = getLabelPalette();
    const labels = (c.labels || [])
        .slice(0, 2)
        .map(
            (l) =>
                `<span class="card-label" data-label="${escapeHtml(l)}" style="${labelInlineStyle(resolveColorForLabelName(palette, l), undefined, { outline: false })}">${escapeHtml(l)}</span>`
        )
        .join("");
    const more = (c.labels || []).length > 2 ? `<span class="week-plan-row-more">+${c.labels.length - 2}</span>` : "";
    return pr || labels ? `<span class="week-plan-row-tags">${pr}${labels}${more}</span>` : "";
}

function renderPicker() {
    const modal = document.getElementById("weekPlanModal");
    const list = document.getElementById("weekPlanList");
    if (!modal || !list || !plan) return;
    const q = (document.getElementById("weekPlanSearch")?.value || "").toLowerCase().trim();
    modal
        .querySelectorAll(".week-plan-tab")
        .forEach((t) => t.setAttribute("aria-selected", t.dataset.week === pickerWeek ? "true" : "false"));
    modal.querySelectorAll("[data-week-label]").forEach((el) => {
        el.textContent = weekLabel(plan[el.dataset.weekLabel === "this" ? "thisWeek" : "nextWeek"].weekStart);
    });
    modal.querySelectorAll("[data-week-max]").forEach((el) => (el.textContent = String(plan.max)));
    // Cards already planned but now done still show, so they can be removed
    const plannedCards = plan[pickerWeek === "this" ? "thisWeek" : "nextWeek"].cards;
    const byId = new Map(plan.candidates.map((c) => [c.id, c]));
    plannedCards.forEach((c) => byId.has(c.id) || byId.set(c.id, c));
    const rows = [...byId.values()]
        .filter((c) => !q || c.title.toLowerCase().includes(q))
        .sort((a, b) => Number(picked.has(b.id)) - Number(picked.has(a.id)));
    const full = picked.size >= plan.max;
    list.innerHTML = rows.length
        ? rows
              .map((c) => {
                  const on = picked.has(c.id);
                  return `<li class="week-plan-row${on ? " is-picked" : ""}">
            <label>
                <input type="checkbox" value="${c.id}" ${on ? "checked" : ""} ${!on && full ? "disabled" : ""} />
                <span class="week-plan-row-main"><span class="week-plan-row-title">${escapeHtml(c.title)}</span>${rowTagsHtml(c)}</span>
                <span class="week-plan-row-meta">${escapeHtml(c.status)}${c.dueDate ? ` · due ${escapeHtml(formatDisplayDate(c.dueDate + "T00:00:00"))}` : ""}</span>
            </label>
        </li>`;
              })
              .join("")
        : `<li class="week-plan-empty">${q ? "No cards match." : "No open cards to choose from."}</li>`;
    if (typeof lucide !== "undefined") lucide.createIcons({ node: list });
    const count = document.getElementById("weekPlanCount");
    if (count) count.textContent = `${picked.size} of ${plan.max} chosen`;
}

function setPickerWeek(week) {
    pickerWeek = week;
    picked = new Set(plan[week === "this" ? "thisWeek" : "nextWeek"].cards.map((c) => c.id));
    renderPicker();
}

export async function openWeekPlanner(week = "next") {
    wireOnce();
    if (!plan) await loadWeekFocus();
    if (!plan) return showToast("Could not load your cards", "error");
    const search = document.getElementById("weekPlanSearch");
    if (search) search.value = "";
    setPickerWeek(week);
    document.getElementById("weekPlanModal")?.classList.add("open");
    if (typeof lucide !== "undefined") lucide.createIcons({ node: document.getElementById("weekPlanModal") });
    requestAnimationFrame(() => search?.focus());
}

function closePlanner() {
    document.getElementById("weekPlanModal")?.classList.remove("open");
}

async function savePlanner() {
    try {
        const res = await fetch("/week-plan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ week: pickerWeek, cardIds: [...picked] })
        });
        if (!res.ok) throw new Error();
        closePlanner();
        showToast(pickerWeek === "this" ? "This week's focus saved" : "Next week planned", "success");
        await loadWeekFocus();
        // Board markers follow the plan on the next sync
        void import("./live-board.js").then((m) => m.syncBoardNow({ force: true }));
    } catch {
        showToast("Could not save the plan", "error");
    }
}

function wireOnce() {
    if (wired) return;
    wired = true;
    const modal = document.getElementById("weekPlanModal");
    document.getElementById("reviewPlanThisBtn")?.addEventListener("click", () => void openWeekPlanner("this"));
    document.getElementById("reviewPlanNextBtn")?.addEventListener("click", () => void openWeekPlanner("next"));
    document.getElementById("weekPlanClose")?.addEventListener("click", closePlanner);
    document.getElementById("weekPlanCancel")?.addEventListener("click", closePlanner);
    document.getElementById("weekPlanSave")?.addEventListener("click", () => void savePlanner());
    document.getElementById("weekPlanSearch")?.addEventListener("input", renderPicker);
    modal?.addEventListener("click", (e) => {
        if (e.target === modal) closePlanner();
        const tab = e.target.closest(".week-plan-tab");
        if (tab) setPickerWeek(tab.dataset.week);
    });
    document.getElementById("weekPlanList")?.addEventListener("change", (e) => {
        const box = e.target.closest('input[type="checkbox"]');
        if (!box) return;
        const id = Number(box.value);
        if (box.checked) picked.add(id);
        else picked.delete(id);
        renderPicker();
    });
    modal?.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            e.stopPropagation();
            closePlanner();
        }
    });
}

export function initWeekPlan() {
    wireOnce();
}
