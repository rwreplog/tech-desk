// Questions to answer with a button or some text, in the current theme, instead of the browser's own pop-ups.
const $ = (id) => document.getElementById(id);
let finish = null;

function open({ title, message = "", confirmLabel = "OK", danger = false, value = null, label = "" }) {
    const modal = $("askDialog");
    finish?.(null); // a newer question replaces an open one
    $("askDialogTitle").textContent = title;
    $("askDialogMessage").textContent = message;
    $("askDialogMessage").hidden = !message;
    $("askDialogIcon").hidden = !danger;
    const field = $("askDialogField");
    const input = $("askDialogInput");
    field.hidden = value === null;
    $("askDialogLabel").textContent = label;
    input.value = value ?? "";
    const ok = $("askDialogConfirm");
    ok.textContent = confirmLabel;
    ok.className = danger ? "delete-confirm" : "save-btn";
    modal.setAttribute("role", value === null ? "alertdialog" : "dialog");
    return new Promise((resolve) => {
        finish = (answer) => {
            finish = null;
            modal.classList.remove("open");
            resolve(answer);
        };
        modal.classList.add("open");
        if (value !== null) requestAnimationFrame(() => input.select());
    });
}

/** Resolves to true or false. `message` is plain text; line breaks are kept. */
export async function askConfirm(options) {
    return (await open(options)) !== null;
}

/** Resolves to the text, or null when cancelled. */
export function askText(options) {
    return open({ value: "", ...options });
}

export function initAskDialog() {
    const modal = $("askDialog");
    if (!modal) return;
    $("askDialogCancel").addEventListener("click", () => finish?.(null));
    $("askDialogForm").addEventListener("submit", (e) => {
        e.preventDefault();
        finish?.($("askDialogInput").value);
    });
    modal.addEventListener("click", (e) => {
        if (e.target === modal) finish?.(null);
    });
    // Escape and shortcuts belong to this dialog, not to the one or the page behind it
    modal.addEventListener("keydown", (e) => e.stopPropagation());
}
