/**
 * Inline emphasis, links, code (no block structure). Escapes HTML first: callers assign the result to
 * innerHTML, and descriptions / notes are user text (a literal "<img onerror=…>" must stay text).
 */
export function parseInlineMarkdown(text) {
    if (!text) return "";
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*(.*?)\*/g, "<em>$1</em>")
        .replace(/`(.*?)`/g, "<code>$1</code>");
}

/** Card blurbs: inline markdown + newlines → &lt;br&gt; */
export function parseMarkdown(text) {
    if (!text) return "";
    return parseInlineMarkdown(text).replace(/\n/g, "<br>");
}

/**
 * Notebook notes / longer text: headings (#–###), bullets (-/*), task lists (- [ ] / - [x]), numbered (1.), paragraphs.
 */
export function parseMarkdownDocument(text) {
    if (!text) return "";
    const lines = text.split("\n");
    let html = "";
    let ulOpen = false;
    let taskUlOpen = false;
    let olOpen = false;

    function closeRegularUl() {
        if (ulOpen) {
            html += "</ul>";
            ulOpen = false;
        }
    }

    function closeTaskUl() {
        if (taskUlOpen) {
            html += "</ul>";
            taskUlOpen = false;
        }
    }

    function closeOl() {
        if (olOpen) {
            html += "</ol>";
            olOpen = false;
        }
    }

    function closeLists() {
        closeRegularUl();
        closeTaskUl();
        closeOl();
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
            closeLists();
            continue;
        }

        if (/^###\s+/.test(trimmed)) {
            closeLists();
            html += `<h3>${parseInlineMarkdown(trimmed.replace(/^###\s+/, ""))}</h3>`;
            continue;
        }
        if (/^##\s+/.test(trimmed)) {
            closeLists();
            html += `<h2>${parseInlineMarkdown(trimmed.replace(/^##\s+/, ""))}</h2>`;
            continue;
        }
        if (/^#\s+/.test(trimmed)) {
            closeLists();
            html += `<h1>${parseInlineMarkdown(trimmed.replace(/^#\s+/, ""))}</h1>`;
            continue;
        }

        const task = /^(\s*)[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
        if (task) {
            closeOl();
            closeRegularUl();
            if (!taskUlOpen) {
                html += '<ul class="desk-md-task-list">';
                taskUlOpen = true;
            }
            const checked = task[2].toLowerCase() === "x";
            const itemRaw = task[3] ?? "";
            const itemHtml = itemRaw.trim() ? parseInlineMarkdown(itemRaw) : "";
            const idAttr = `desk-md-task-line-${i}`;
            html += `<li class="desk-md-task-li"><label class="desk-md-task-label" for="${idAttr}"><input type="checkbox" class="desk-md-task-cb" id="${idAttr}" data-desk-line="${i}"${checked ? " checked" : ""} /><span class="desk-md-task-text">${itemHtml}</span></label></li>`;
            continue;
        }

        closeTaskUl();

        const ul = /^[-*]\s+(.+)$/.exec(trimmed);
        if (ul) {
            closeOl();
            if (!ulOpen) {
                html += "<ul>";
                ulOpen = true;
            }
            html += `<li>${parseInlineMarkdown(ul[1])}</li>`;
            continue;
        }

        const olm = /^(\d+)\.\s+(.+)$/.exec(trimmed);
        if (olm) {
            closeRegularUl();
            closeTaskUl();
            if (!olOpen) {
                html += "<ol>";
                olOpen = true;
            }
            html += `<li>${parseInlineMarkdown(olm[2])}</li>`;
            continue;
        }

        closeLists();
        html += `<p>${parseInlineMarkdown(trimmed)}</p>`;
    }

    closeLists();
    return html;
}

/**
 * Line-level diff (LCS). For comparing note bodies or any newline-delimited text.
 * @returns {{ type: "equal" | "insert" | "delete", line: string }[]}
 */
export function diffLines(leftText, rightText) {
    const a = leftText != null ? String(leftText).split("\n") : [""];
    const b = rightText != null ? String(rightText).split("\n") : [""];
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            if (a[i - 1] === b[j - 1]) {
                dp[i][j] = dp[i - 1][j - 1] + 1;
            } else {
                dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
            }
        }
    }
    const rev = [];
    let i = m;
    let j = n;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
            rev.push({ type: "equal", line: a[i - 1] });
            i--;
            j--;
        } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
            rev.push({ type: "insert", line: b[j - 1] });
            j--;
        } else if (i > 0) {
            rev.push({ type: "delete", line: a[i - 1] });
            i--;
        }
    }
    rev.reverse();
    return rev;
}

export function parseDateLocal(dateStr) {
    if (!dateStr) return null;
    const parts = String(dateStr).split("-");
    if (parts.length === 3) {
        return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    }
    const d = new Date(dateStr);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Display name for a status key ("To Do" | "Doing" | "Done"); configurable in Settings → Board & region. */
export function columnLabel(status) {
    const labels = (typeof window !== "undefined" && window.__columnLabels) || {};
    return labels[status] || status;
}

/** Re-render every element marked data-column-label (headers, stat pills, menus) after labels change. */
export function refreshColumnLabels() {
    document.querySelectorAll("[data-column-label]").forEach((el) => {
        el.textContent = columnLabel(el.dataset.columnLabel);
    });
    document.querySelectorAll(".mobile-column-tab[data-column]").forEach((tab) => {
        const count = tab.querySelector(".tab-count");
        tab.textContent = columnLabel(tab.dataset.column);
        if (count) tab.appendChild(count);
    });
}

/** Local date for display; stored values are ISO timestamps (older rows may be locale strings). */
/** Same short style as the card template: "Dec 2", with the year only when it isn't this year. */
export function formatDisplayDate(raw) {
    if (!raw) return "";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    const opts = { month: "short", day: "numeric" };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
    return d.toLocaleDateString(undefined, opts);
}

export function formatTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

const FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Focusable controls in `root` that are actually visible now (looked up on each Tab, so added/hidden ones count). */
function visibleFocusables(root) {
    return [...root.querySelectorAll(FOCUSABLE)].filter(
        (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[inert]")
    );
}

/** Keeps Tab inside `modal`, closes it on Escape (via its own close button), and focuses into it. */
export function trapFocus(modal) {
    function onKey(e) {
        if (e.key === "Escape" && !e.defaultPrevented) {
            const close = [
                ...modal.querySelectorAll('.modal-close, [data-dialog-close], [id$="CloseX"], [id$="Close"], .cancel-btn')
            ].find((b) => b.getClientRects().length > 0);
            if (close) {
                e.preventDefault();
                close.click();
            }
            return;
        }
        if (e.key !== "Tab") return;
        const list = visibleFocusables(modal);
        if (!list.length) {
            e.preventDefault();
            return;
        }
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !modal.contains(active))) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (active === last || !modal.contains(active))) {
            e.preventDefault();
            first.focus();
        }
    }

    modal.addEventListener("keydown", onKey);
    // Dialogs that focus a field themselves do so on the next frame; otherwise move focus in now
    requestAnimationFrame(() => {
        if (!modal.contains(document.activeElement)) visibleFocusables(modal)[0]?.focus();
    });
    return () => modal.removeEventListener("keydown", onKey);
}

const modalA11yState = new WeakMap();
/** Drawers and overlays hidden off-screen (not display:none) must not be reachable by Tab while closed. */
const INERT_WHEN_CLOSED = ".quick-capture-drawer, .command-palette-overlay";

function syncModalA11y(modal) {
    if (!(modal instanceof HTMLElement)) return;
    const isOpen = modal.classList.contains("open");
    if (modal.matches(INERT_WHEN_CLOSED)) modal.inert = !isOpen;
    let state = modalA11yState.get(modal);
    if (!state) {
        state = {};
        modalA11yState.set(modal, state);
    }

    if (isOpen) {
        if (state.isOpen) return;
        state.isOpen = true;
        state.previousFocus = document.activeElement;
        state.cleanup = trapFocus(modal);
        return;
    }

    if (!state.isOpen) return;
    state.isOpen = false;
    state.cleanup?.();
    state.cleanup = null;
    // Back to what opened it: the trigger, or an element the opener named (e.g. the card being edited)
    const target = modal._returnFocusTo || state.previousFocus;
    modal._returnFocusTo = null;
    if (target instanceof HTMLElement && document.contains(target)) {
        if (!target.matches(FOCUSABLE) && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
    }
}

export function initFocusTrapping() {
    const selector = ".modal-overlay, .kbd-modal-overlay, .quick-capture-drawer, .command-palette-overlay";
    const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            if (mutation.attributeName !== "class") return;
            syncModalA11y(mutation.target);
        });
    });

    document.querySelectorAll(selector).forEach((modal) => {
        observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
        syncModalA11y(modal);
    });
}

export function initMarkdown() {
    document.querySelectorAll(".card p").forEach((p) => {
        const original = p.textContent;
        if (original.includes("**") || original.includes("*") || original.includes("`") || original.includes("[")) {
            p.innerHTML = parseMarkdown(original);
        }
    });
}

function coercePriorityLabel(raw) {
    const s = String(raw || "").trim();
    if (s === "High") return "High";
    if (s === "Low") return "Low";
    return "Medium";
}

function priorityLabelToKey(label) {
    if (label === "High") return "high";
    if (label === "Low") return "low";
    return "medium";
}

/**
 * Custom priority dropdown (`.modal-priority-dd`): hidden `name="priority"` + trigger + listbox.
 * @param {HTMLElement} dd
 * @param {string} rawValue
 */
export function setModalPriorityValue(dd, rawValue) {
    if (!dd || !dd.classList.contains("modal-priority-dd")) return;
    const label = coercePriorityLabel(rawValue);
    const key = priorityLabelToKey(label);
    const hidden = dd.querySelector('input[type="hidden"][name="priority"]');
    if (hidden) hidden.value = label;
    dd.dataset.priority = key;
    const valueEl = dd.querySelector(".modal-priority-dd-value");
    if (valueEl) valueEl.textContent = label;
    const trigger = dd.querySelector(".modal-priority-dd-trigger");
    if (trigger) trigger.setAttribute("aria-label", `Priority: ${label}`);
    dd.querySelectorAll('.modal-priority-dd-option[role="option"]').forEach((opt) => {
        const sel = opt.dataset.value === label;
        opt.setAttribute("aria-selected", sel ? "true" : "false");
        opt.classList.toggle("is-selected", sel);
    });
}

/** One-time listeners per `.modal-priority-dd` (idempotent via data-priority-wired). */
export function wireModalPriorityDropdown(dd) {
    if (!dd || dd.getAttribute("data-priority-wired") === "1") return;
    const trigger = dd.querySelector(".modal-priority-dd-trigger");
    const menu = dd.querySelector(".modal-priority-dd-menu");
    const hidden = dd.querySelector('input[type="hidden"][name="priority"]');
    if (!trigger || !menu || !hidden) return;

    let docClick = null;
    let docKey = null;
    let winResize = null;
    let scrollClose = null;

    function applyMenuGeometry() {
        const r = trigger.getBoundingClientRect();
        menu.style.position = "fixed";
        menu.style.left = `${r.left}px`;
        menu.style.top = `${r.bottom + 4}px`;
        menu.style.width = `${r.width}px`;
        menu.style.minWidth = `${r.width}px`;
        menu.style.zIndex = "2005";
    }

    function clearMenuGeometry() {
        menu.style.position = "";
        menu.style.left = "";
        menu.style.top = "";
        menu.style.width = "";
        menu.style.minWidth = "";
        menu.style.zIndex = "";
    }

    function closeMenu() {
        if (menu.hidden) return;
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        dd.classList.remove("is-open");
        clearMenuGeometry();
        if (winResize) {
            window.removeEventListener("resize", winResize);
            winResize = null;
        }
        const scrollParent = dd.closest(".modal-form");
        if (scrollClose && scrollParent) {
            scrollParent.removeEventListener("scroll", scrollClose);
            scrollClose = null;
        }
        if (docClick) {
            document.removeEventListener("click", docClick, true);
            document.removeEventListener("keydown", docKey, true);
            docClick = null;
            docKey = null;
        }
    }

    function openMenu() {
        if (!menu.hidden) return;
        menu.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        dd.classList.add("is-open");
        applyMenuGeometry();
        winResize = () => closeMenu();
        window.addEventListener("resize", winResize);
        const scrollParent = dd.closest(".modal-form");
        if (scrollParent) {
            scrollClose = () => closeMenu();
            scrollParent.addEventListener("scroll", scrollClose, { passive: true });
        }
        requestAnimationFrame(() => {
            docKey = (e) => {
                if (e.key === "Escape") closeMenu();
            };
            docClick = (e) => {
                if (!dd.contains(e.target) && !menu.contains(e.target)) closeMenu();
            };
            document.addEventListener("keydown", docKey, true);
            document.addEventListener("click", docClick, true);
        });
    }

    trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (menu.hidden) openMenu();
        else closeMenu();
    });

    menu.addEventListener("click", (e) => {
        const opt = e.target.closest(".modal-priority-dd-option");
        if (!opt) return;
        e.preventDefault();
        e.stopPropagation();
        setModalPriorityValue(dd, opt.dataset.value);
        closeMenu();
        hidden.dispatchEvent(new Event("change", { bubbles: true }));
    });

    trigger.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            if (menu.hidden) {
                e.preventDefault();
                openMenu();
                const options = [...menu.querySelectorAll('.modal-priority-dd-option[role="option"]')];
                const idx = e.key === "ArrowDown" ? 0 : options.length - 1;
                options[idx]?.focus();
            }
        } else if ((e.key === "Enter" || e.key === " ") && menu.hidden) {
            e.preventDefault();
            openMenu();
        }
    });

    menu.addEventListener("keydown", (e) => {
        const options = [...menu.querySelectorAll('.modal-priority-dd-option[role="option"]')];
        const cur = options.indexOf(document.activeElement);
        if (e.key === "Escape") {
            e.preventDefault();
            closeMenu();
            trigger.focus();
            return;
        }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (cur === -1) options[0]?.focus();
            else options[Math.min(options.length - 1, cur + 1)]?.focus();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (cur === -1) options[options.length - 1]?.focus();
            else options[Math.max(0, cur - 1)]?.focus();
        } else if (e.key === "Enter" || e.key === " ") {
            const act = document.activeElement;
            if (act?.matches?.(".modal-priority-dd-option")) {
                e.preventDefault();
                setModalPriorityValue(dd, act.dataset.value);
                closeMenu();
                trigger.focus();
                hidden.dispatchEvent(new Event("change", { bubbles: true }));
            }
        }
    });

    menu.querySelectorAll(".modal-priority-dd-option").forEach((el) => {
        el.setAttribute("tabindex", "-1");
    });

    dd.setAttribute("data-priority-wired", "1");
}

export function initModalPriorityDropdowns(root = document) {
    root.querySelectorAll('.modal-priority-dd:not([data-priority-wired="1"])').forEach(wireModalPriorityDropdown);
}

const KNOWN_CARD_PRIORITIES = new Set(["High", "Medium", "Low"]);

/** Card title strip: colored priority badge (always shown; unknown → Medium). */
export function priorityBadgeHtml(raw) {
    const p = KNOWN_CARD_PRIORITIES.has(String(raw || "").trim()) ? String(raw).trim() : "Medium";
    const slug = p.toLowerCase();
    return `<span class="priority-badge priority-${slug}">${p}</span>`;
}

/**
 * Milliseconds excluded from "age" while a card is or was parked (current session + prior accum).
 * @param {{ parkedMsAccum?: string|number, isParked?: string|number, parkedAt?: string }} card
 * @param {number} [nowMs]
 */
export function parkedExcludedMs(card, nowMs = Date.now()) {
    let excluded = Math.max(0, Math.floor(Number(card?.ParkedMsAccum) || 0));
    if (card?.IsParked === "1" || card?.IsParked === 1) {
        const pa = card?.ParkedAt ? new Date(card.ParkedAt).getTime() : NaN;
        if (Number.isFinite(pa)) excluded += Math.max(0, nowMs - pa);
    }
    return excluded;
}

/**
 * Active aging ms since CreatedAt (wall clock minus parked intervals).
 * @param {{ CreatedAt?: string, ParkedMsAccum?: string|number, IsParked?: string|number, ParkedAt?: string }} card
 * @param {number} [nowMs]
 */
export function activeAgeMsSinceCreated(card, nowMs = Date.now()) {
    const createdMs = card?.CreatedAt ? new Date(card.CreatedAt).getTime() : NaN;
    if (!Number.isFinite(createdMs)) return 0;
    return Math.max(0, nowMs - createdMs - parkedExcludedMs(card, nowMs));
}

/**
 * Active days in the card's current column (StatusEnteredAt, minus parked intervals).
 * Falls back to CreatedAt when StatusEnteredAt is missing (legacy rows).
 * @param {DOMStringMap} ds - `dataset` from a `.card` (statusEntered, created, parked…)
 */
export function activeDaysFromCardDataset(ds, nowMs = Date.now()) {
    const cardLike = {
        CreatedAt: ds.statusEntered || ds.created || "",
        ParkedMsAccum: ds.parkedMsAccum,
        IsParked: ds.parked,
        ParkedAt: ds.parkedAt || ""
    };
    return Math.floor(activeAgeMsSinceCreated(cardLike, nowMs) / (86400 * 1000));
}

/** Keep a fixed-position menu inside the viewport (flip above cursor when needed). */
export function positionFloatingMenu(el, clientX, clientY, padding = 8) {
    if (!(el instanceof HTMLElement)) return;

    const prevVisibility = el.style.visibility;
    el.style.visibility = "hidden";
    el.style.left = "0px";
    el.style.top = "0px";

    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = Math.max(0, padding);

    let left = clientX;
    let top = clientY;

    if (left + width > vw - pad) left = vw - width - pad;
    if (left < pad) left = pad;

    if (top + height > vh - pad) top = clientY - height;
    if (top < pad) top = pad;
    if (top + height > vh - pad) top = vh - height - pad;

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.visibility = prevVisibility;
}

/** Board columns in order: [{ key, label, kind: "todo"|"doing"|"done" }] (Settings → Board → Columns). */
export function getBoardColumns() {
    const cols = typeof window !== "undefined" ? window.__columns : null;
    if (Array.isArray(cols) && cols.length) return cols;
    return [
        { key: "To Do", label: "To Do", kind: "todo" },
        { key: "Doing", label: "Doing", kind: "doing" },
        { key: "Done", label: "Done", kind: "done" }
    ];
}

/** Column keys in board order. */
export function columnKeys() {
    return getBoardColumns().map((c) => c.key);
}

/** Keys of the in-progress columns (everything between To Do and Done). */
export function doingKeys() {
    return getBoardColumns()
        .filter((c) => c.kind === "doing")
        .map((c) => c.key);
}

export function isDoingStatus(status) {
    return doingKeys().includes(String(status ?? ""));
}
