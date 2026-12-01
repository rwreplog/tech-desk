import { setPrimaryView } from "./desk-files.js";
import { diffLines } from "./utils.js";
import { escapeHtml } from "./labels.js";

let leftInput;
let rightInput;
let compareBtn;
let swapBtn;
let diffOut;
let metaEl;
let workspaceEl;

function renderDiff(hunks) {
    if (!diffOut || !metaEl) return;
    let ins = 0;
    let dels = 0;
    let eq = 0;
    for (const h of hunks) {
        if (h.type === "insert") ins++;
        else if (h.type === "delete") dels++;
        else eq++;
    }
    metaEl.textContent = `+${ins} lines · −${dels} lines · ${eq} unchanged`;

    if (hunks.length === 0) {
        diffOut.innerHTML =
            '<p class="note-compare-empty">Nothing to show. Paste or type in both sides, then Compare.</p>';
        return;
    }

    diffOut.innerHTML = hunks
        .map((h) => {
            const safe = escapeHtml(h.line);
            if (h.type === "equal") {
                return `<div class="note-compare-row note-compare-row--eq"><span class="note-compare-gutter" aria-hidden="true"> </span><pre class="note-compare-line">${safe}</pre></div>`;
            }
            if (h.type === "insert") {
                return `<div class="note-compare-row note-compare-row--ins"><span class="note-compare-gutter" aria-hidden="true">+</span><pre class="note-compare-line">${safe}</pre></div>`;
            }
            return `<div class="note-compare-row note-compare-row--del"><span class="note-compare-gutter" aria-hidden="true">−</span><pre class="note-compare-line">${safe}</pre></div>`;
        })
        .join("");
}

function runCompare() {
    if (!leftInput || !rightInput || !metaEl || !diffOut) return;
    const lb = leftInput.value ?? "";
    const rb = rightInput.value ?? "";
    if (!lb.trim() && !rb.trim()) {
        metaEl.textContent = "";
        diffOut.innerHTML =
            '<p class="note-compare-empty">Paste or type in both sides, then Compare.</p>';
        return;
    }
    const hunks = diffLines(lb, rb);
    renderDiff(hunks);
}

export function openNoteCompare() {
    setPrimaryView("note-compare");
    if (typeof lucide !== "undefined" && workspaceEl) {
        lucide.createIcons({ node: workspaceEl });
    }
}

export function initNoteCompare() {
    workspaceEl = document.getElementById("noteCompareWorkspace");
    leftInput = document.getElementById("noteCompareLeftText");
    rightInput = document.getElementById("noteCompareRightText");
    compareBtn = document.getElementById("noteCompareRunBtn");
    swapBtn = document.getElementById("noteCompareSwapBtn");
    diffOut = document.getElementById("noteCompareDiff");
    metaEl = document.getElementById("noteCompareMeta");

    document.getElementById("noteCompareBtn")?.addEventListener("click", () => openNoteCompare());
    compareBtn?.addEventListener("click", () => runCompare());
    swapBtn?.addEventListener("click", () => {
        if (!leftInput || !rightInput) return;
        const a = leftInput.value;
        const b = rightInput.value;
        leftInput.value = b;
        rightInput.value = a;
        runCompare();
    });

    const primary = document.body?.dataset?.primaryView || "board";
    if (primary === "note-compare") {
        if (typeof lucide !== "undefined" && workspaceEl) lucide.createIcons({ node: workspaceEl });
        runCompare();
    }
}
