import { showToast, showSaving, showSaved, dismissSaveIndicator } from "./ui.js";
import { loadStats } from "./stats.js";

/** @type {(() => void) | null} */
let openStarterPacksModal = null;

export function openBoardStarterPacksModal() {
    openStarterPacksModal?.();
}

/**
 * Built-in board starter packs: several cards at once (columns are fixed To Do / Doing / Done).
 * Titles include a unique run suffix when applied to avoid duplicate-title bugs on /move.
 */
export const BOARD_STARTER_PACKS = [
    {
        id: "sprint-kickoff",
        name: "Sprint kickoff",
        description: "Backlog grooming, goal, risks, and demo prep — all in To Do.",
        cards: [
            { title: "Sprint goal & scope", description: "One sentence goal; what is in / out.", status: "To Do", priority: "High", labels: "Spike" },
            { title: "Backlog grooming", description: "Refine top stories; acceptance criteria.", status: "To Do", priority: "Medium", labels: "Docs" },
            { title: "Capacity & commitments", description: "PTO, holidays, dependencies.", status: "To Do", priority: "Medium", labels: "" },
            { title: "Risks & dependencies", description: "Blockers, owners, dates.", status: "To Do", priority: "High", labels: "Debt" },
            { title: "Demo plan", description: "Audience, script, environment.", status: "To Do", priority: "Low", labels: "Design" }
        ]
    },
    {
        id: "weekly-review",
        name: "Weekly review",
        description: "Clear the week: inbox, calendar, and priorities.",
        cards: [
            { title: "Inbox zero (work)", description: "Email / chat triage.", status: "To Do", priority: "Medium", labels: "" },
            { title: "Calendar cleanup", description: "Next week blocks and conflicts.", status: "To Do", priority: "Medium", labels: "" },
            { title: "Update task board", description: "Archive done; move stuck items.", status: "Doing", priority: "High", labels: "Docs" },
            { title: "Top 3 for next week", description: "Pick three outcomes only.", status: "To Do", priority: "High", labels: "Spike" }
        ]
    },
    {
        id: "bug-triage",
        name: "Bug triage",
        description: "Reproduce, prioritize, and assign.",
        cards: [
            { title: "Reproduce reported issues", description: "Steps, build, environment.", status: "Doing", priority: "High", labels: "Testing" },
            { title: "Severity / impact matrix", description: "P0–P3 and user reach.", status: "To Do", priority: "High", labels: "Docs" },
            { title: "Assign owners & due dates", description: "", status: "To Do", priority: "Medium", labels: "Backend" }
        ]
    },
    {
        id: "desk-plus-weekly",
        name: "Weekly retro + notebook note",
        description: "Adds review cards and creates a dated weekly retro note in Notebook.",
        cards: [
            { title: "Ship last week’s carryover", description: "Close or reschedule.", status: "Doing", priority: "High", labels: "Debt" },
            { title: "Fill weekly retro note", description: "Open Notebook → use Weekly retro template.", status: "To Do", priority: "Medium", labels: "Docs" }
        ],
        deskNote: {
            title: "Weekly retro",
            folder: "",
            body: `# Weekly retro

## Went well
- 

## Hard / learn
- 

## Next week
- 

## Shout-outs
- 
`
        }
    }
];

/**
 * @param {(fields: object, options?: object) => Promise<{ ok: boolean }>} createCardOnBoard
 */
export function wireStarterPackModal(createCardOnBoard) {
    const overlay = document.getElementById("boardStarterPacksModal");
    const closeX = document.getElementById("boardStarterPacksCloseX");
    const cancel = document.getElementById("boardStarterPacksCancel");
    const listEl = document.getElementById("boardStarterPacksList");
    const applyBtn = document.getElementById("boardStarterPacksApply");
    if (!overlay || !listEl || !applyBtn) return;

    let selectedId = BOARD_STARTER_PACKS[0]?.id || "";

    function renderList() {
        listEl.innerHTML = BOARD_STARTER_PACKS.map((p) => {
            const checked = p.id === selectedId ? "checked" : "";
            const desk = p.deskNote ? " · + desk note" : "";
            return `
<label class="board-starter-pack-option">
  <input type="radio" name="starterPack" value="${p.id}" ${checked} />
  <span class="board-starter-pack-option-body">
    <span class="board-starter-pack-name">${p.name}${desk}</span>
    <span class="board-starter-pack-desc">${p.description}</span>
    <span class="board-starter-pack-meta">${p.cards.length} card(s)</span>
  </span>
</label>`;
        }).join("");

        listEl.querySelectorAll('input[name="starterPack"]').forEach((input) => {
            input.addEventListener("change", () => {
                selectedId = input.value;
            });
        });
        if (typeof lucide !== "undefined") lucide.createIcons({ node: listEl });
    }

    function open() {
        renderList();
        overlay.classList.add("open");
        overlay.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";
        if (typeof lucide !== "undefined") lucide.createIcons({ node: overlay });
    }

    function close() {
        overlay.classList.remove("open");
        overlay.setAttribute("aria-hidden", "true");
        document.body.style.overflow = "";
    }

    openStarterPacksModal = open;
    document.getElementById("boardStarterPacksBtn")?.addEventListener("click", open);
    closeX?.addEventListener("click", close);
    cancel?.addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close();
    });

    applyBtn.addEventListener("click", async () => {
        const pack = BOARD_STARTER_PACKS.find((p) => p.id === selectedId);
        if (!pack) return;

        const runId = Math.random().toString(36).slice(2, 7);
        applyBtn.disabled = true;
        let okCount = 0;
        showSaving();
        try {
            for (let i = 0; i < pack.cards.length; i++) {
                const c = pack.cards[i];
                const title = `${c.title} ·${runId}`;
                const last = i === pack.cards.length - 1;
                const r = await createCardOnBoard(
                    {
                        title,
                        description: c.description || "",
                        priority: c.priority || "Medium",
                        dueDate: "",
                        clickUpLink: "",
                        notes: "",
                        subtasks: "",
                        labels: c.labels || "",
                        links: "",
                        status: c.status || "To Do"
                    },
                    { closeAddModal: false, scrollToCard: last, quiet: true }
                );
                if (r.ok) okCount += 1;
            }

            if (pack.deskNote) {
                const noteTitle = `${pack.deskNote.title} ·${runId}`;
                const res = await fetch("/desk-files/create", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        title: noteTitle,
                        body: pack.deskNote.body || "",
                        folder: pack.deskNote.folder != null ? pack.deskNote.folder : ""
                    })
                });
                if (!res.ok) {
                    showToast("Cards added; desk note failed to create.", "warning");
                }
            }

            await loadStats();

            if (okCount === pack.cards.length) {
                showToast(`Added ${okCount} card(s) from “${pack.name}”.`, "success");
            } else {
                showToast(`Added ${okCount} of ${pack.cards.length} card(s).`, "warning");
            }
            close();
        } catch {
            showToast("Something went wrong applying the pack.", "error");
        } finally {
            dismissSaveIndicator();
            showSaved();
            applyBtn.disabled = false;
        }
    });
}
