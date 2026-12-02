/** Activity log: records board actions for History (Review → History). */
export async function logActivity(action, cardTitle, details) {
    try {
        await fetch("/activity-log", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, cardTitle, details })
        });
        refreshSidebar();
    } catch (error) {
        console.error("Failed to log activity:", error);
    }
}

export function refreshSidebar() {
    void import("./history-workspace.js")
        .then((m) => m.refreshActivityIfOpen())
        .catch(() => {});
}

/** Activity log UI lives in the History workspace (no slide-out drawer). */
export function initActivityLog() {
    try {
        localStorage.removeItem("sidebarOpen");
    } catch {
        /* ignore */
    }
}
