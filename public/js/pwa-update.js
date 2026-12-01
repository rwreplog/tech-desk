import { showToastWithAction } from "./ui.js";

const SW_URL = "/sw.js";

function wireWaitingWorker(reg) {
    if (!reg.waiting || !navigator.serviceWorker.controller) return;

    showToastWithAction("A new version of the app is ready.", "info", {
        actionLabel: "Refresh",
        duration: 60000,
        onAction: async () => {
            if (!reg.waiting) {
                window.location.reload();
                return;
            }
            await new Promise((resolve) => {
                navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
                reg.waiting.postMessage({ type: "SKIP_WAITING" });
                setTimeout(resolve, 8000);
            });
            window.location.reload();
        }
    });
}

/**
 * Register the service worker and prompt when an update is waiting (after a deploy).
 */
export function initPwaUpdateAndRegister() {
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker
        .register(SW_URL)
        .then((reg) => {
            if (reg.waiting) wireWaitingWorker(reg);

            reg.addEventListener("updatefound", () => {
                const installing = reg.installing;
                if (!installing) return;
                installing.addEventListener("statechange", () => {
                    if (installing.state === "installed" && navigator.serviceWorker.controller) {
                        wireWaitingWorker(reg);
                    }
                });
            });

            const ping = () => {
                reg.update().catch(() => {});
            };
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "visible") ping();
            });
            setInterval(ping, 4 * 60 * 60 * 1000);
        })
        .catch((err) => console.warn("Service worker registration failed:", err));
}
