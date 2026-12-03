const MAX_TOASTS = 4;

function getToastContainer() {
    const container = document.getElementById("toastContainer");
    if (!container) return null;

    if (!container.querySelector(".toast-dismiss-all")) {
        const dismissAll = document.createElement("button");
        dismissAll.type = "button";
        dismissAll.className = "toast-dismiss-all";
        dismissAll.textContent = "Dismiss all";
        dismissAll.hidden = true;
        dismissAll.addEventListener("click", () => dismissAllToasts());
        container.appendChild(dismissAll);
    }
    return container;
}

function syncToastStackUi(container) {
    const toasts = container.querySelectorAll(".toast");
    const dismissAll = container.querySelector(".toast-dismiss-all");
    if (dismissAll) dismissAll.hidden = toasts.length < 2;
    container.classList.toggle("toast-container--stacked", toasts.length > 1);

    while (container.querySelectorAll(".toast").length > MAX_TOASTS) {
        container.querySelector(".toast")?.remove();
    }
}

function mountToast(toast, container) {
    const liveToasts = container.querySelectorAll(".toast");
    container.insertBefore(toast, liveToasts.length ? liveToasts[0] : container.querySelector(".toast-dismiss-all"));
    syncToastStackUi(container);
}

export function showToast(message, type = "info", duration = 4000) {
    const container = getToastContainer();
    if (!container) return;

    const iconNames = {
        success: "check-circle",
        error: "x-circle",
        warning: "alert-triangle",
        info: "info"
    };

    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <span class="toast-icon"><i data-lucide="${iconNames[type] || iconNames.info}" class="icon-sm"></i></span>
        <span class="toast-message">${message}</span>
        <button class="toast-close" aria-label="Close">×</button>
        <div class="toast-progress" style="width:100%"></div>
    `;

    mountToast(toast, container);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: toast });

    const progressBar = toast.querySelector(".toast-progress");
    requestAnimationFrame(() => {
        progressBar.style.transition = `width ${duration}ms linear`;
        progressBar.style.width = "0%";
    });

    const closeBtn = toast.querySelector(".toast-close");
    const removeToast = () => {
        toast.classList.add("removing");
        setTimeout(() => {
            toast.remove();
            syncToastStackUi(container);
        }, 300);
    };

    closeBtn.addEventListener("click", removeToast);
    setTimeout(removeToast, duration);

    return toast;
}

/**
 * Toast with a primary action button (e.g. Undo). Message is plain text (not HTML).
 * @param {string} message
 * @param {string} [type]
 * @param {{ actionLabel?: string, onAction?: () => void | Promise<void>, duration?: number }} [options]
 */
export function showToastWithAction(message, type = "info", options = {}) {
    const { actionLabel = "Undo", onAction, duration = 8000 } = options;
    const container = getToastContainer();
    if (!container) return null;

    const iconNames = {
        success: "check-circle",
        error: "x-circle",
        warning: "alert-triangle",
        info: "info"
    };

    const toast = document.createElement("div");
    toast.className = `toast toast--with-action ${type}`;

    const iconWrap = document.createElement("span");
    iconWrap.className = "toast-icon";
    iconWrap.innerHTML = `<i data-lucide="${iconNames[type] || iconNames.info}" class="icon-sm"></i>`;

    const msg = document.createElement("span");
    msg.className = "toast-message";
    msg.textContent = message;

    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "toast-action-btn";
    actionBtn.textContent = actionLabel;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "toast-close";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.textContent = "×";

    const progressBar = document.createElement("div");
    progressBar.className = "toast-progress";
    progressBar.style.width = "100%";

    toast.append(iconWrap, msg, actionBtn, closeBtn, progressBar);
    mountToast(toast, container);
    if (typeof lucide !== "undefined") lucide.createIcons({ node: toast });

    requestAnimationFrame(() => {
        progressBar.style.transition = `width ${duration}ms linear`;
        progressBar.style.width = "0%";
    });

    let removed = false;
    const removeToast = () => {
        if (removed) return;
        removed = true;
        clearTimeout(timer);
        toast.classList.add("removing");
        setTimeout(() => {
            toast.remove();
            syncToastStackUi(container);
        }, 300);
    };

    const timer = setTimeout(removeToast, duration);

    closeBtn.addEventListener("click", removeToast);
    actionBtn.addEventListener("click", async () => {
        actionBtn.disabled = true;
        try {
            await onAction?.();
        } catch {
            /* caller may toast errors */
        }
        removeToast();
    });

    return toast;
}

/** Remove all toasts (e.g. before keyboard undo so stale action toasts disappear). */
export function dismissAllToasts() {
    const container = document.getElementById("toastContainer");
    container?.querySelectorAll(".toast").forEach((t) => t.remove());
    if (container) syncToastStackUi(container);
}

const saveIndicator = document.getElementById("saveIndicator");
let saveTimeout = null;

export function showSaving() {
    if (!saveIndicator) return;
    saveIndicator.classList.add("visible", "saving");
    saveIndicator.querySelector(".save-icon").textContent = "↻";
    saveIndicator.querySelector(".save-text").textContent = "Saving...";
}

export function showSaved() {
    if (!saveIndicator) return;
    saveIndicator.classList.remove("saving");
    saveIndicator.classList.add("visible");
    saveIndicator.querySelector(".save-icon").textContent = "✓";
    saveIndicator.querySelector(".save-text").textContent = "Saved";

    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        saveIndicator.classList.remove("visible");
    }, 2000);
}

/** Clears the saving/saved indicator without showing "Saved" (errors, aborted flows). */
export function dismissSaveIndicator() {
    if (!saveIndicator) return;
    clearTimeout(saveTimeout);
    saveIndicator.classList.remove("visible", "saving");
}

const loadingOverlay = document.getElementById("loadingOverlay");

export function showLoading() {
    loadingOverlay?.classList.add("visible");
}

export function hideLoading() {
    loadingOverlay?.classList.remove("visible");
}

export function flashSuccess(element) {
    element.classList.add("success-flash");
    setTimeout(() => element.classList.remove("success-flash"), 600);
}

/**
 * Rich empty state for workspace lists and panels.
 * @param {{ icon?: string, messageHtml: string, hintHtml?: string, ctaHtml?: string }} opts
 */
/** A drawing from views/partials/overlays/empty-art.ejs: todo, doing, done, notebook, links, people or music. */
export function emptyArtHtml(name) {
    return `<svg class="empty-art" aria-hidden="true"><use href="#art-${name}"></use></svg>`;
}

export function workspaceEmptyStateHtml({ icon = "inbox", art = "", messageHtml, hintHtml = "", ctaHtml = "" }) {
    return `<div class="workspace-empty-state workspace-empty-state--rich" role="status">
        <span class="workspace-empty-state-icon" aria-hidden="true">${art ? emptyArtHtml(art) : `<i data-lucide="${icon}" class="icon-xl"></i>`}</span>
        <p class="workspace-empty-state-text">${messageHtml}</p>
        ${hintHtml ? `<p class="workspace-empty-state-hint">${hintHtml}</p>` : ""}
        ${ctaHtml}
    </div>`;
}

/** Shimmer rows for table tbody loading states. */
export function tableLoadingSkeletonHtml(colspan, rows = 5) {
    return Array.from(
        { length: rows },
        () =>
            `<tr class="loading-skeleton-row"><td colspan="${colspan}"><span class="loading-skeleton loading-skeleton--row" aria-hidden="true"></span></td></tr>`
    ).join("");
}

/** Shimmer blocks for list-style panels. */
export function listLoadingSkeletonHtml(items = 4) {
    return `<div class="loading-skeleton-list" role="status" aria-label="Loading">
        ${Array.from({ length: items }, () => `<span class="loading-skeleton loading-skeleton--block" aria-hidden="true"></span>`).join("")}
    </div>`;
}
