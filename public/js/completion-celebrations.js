import { userProfile } from "./profile.js";
import { userStats } from "./gamification.js";
import { showToast } from "./ui.js";
import { triggerConfetti } from "./gamification.js";
import { flashSuccess } from "./ui.js";

const LS_CELEBRATION_IDX = "kanbanCelebrationIdx";

const MESSAGES = [
    "Nice — one less thing on the board.",
    "Shipped it.",
    "Done and dusted.",
    "That one's off your plate.",
    "Progress.",
    "Checked off — keep going."
];

function nextCelebrationIndex() {
    let idx = 0;
    try {
        idx = (parseInt(localStorage.getItem(LS_CELEBRATION_IDX) || "0", 10) || 0) % 5;
        localStorage.setItem(LS_CELEBRATION_IDX, String(idx + 1));
    } catch {
        idx = Math.floor(Math.random() * 5);
    }
    return idx;
}

function pulseStreakFlame() {
    document.querySelectorAll(".nav-xp-card__flame").forEach((el) => {
        el.classList.remove("celebration-streak-pulse");
        void el.offsetWidth;
        el.classList.add("celebration-streak-pulse");
        window.setTimeout(() => el.classList.remove("celebration-streak-pulse"), 1200);
    });
}

function sparkleCard(card) {
    if (!(card instanceof HTMLElement)) return;
    card.classList.add("card--celebrate-sparkle");
    window.setTimeout(() => card.classList.remove("card--celebrate-sparkle"), 900);
}

function streakBonusToast(streak) {
    const day = new Date().getDay();
    if (day === 5 && streak >= 5) {
        showToast(`Week warrior — ${streak}-day streak!`, "success", 4500);
        return true;
    }
    if (streak >= 7 && streak % 7 === 0) {
        showToast(`${streak}-day streak — unstoppable`, "success", 4500);
        return true;
    }
    return false;
}

/**
 * Rotating completion feedback when a card moves to Done.
 * @param {HTMLElement | null} card
 * @param {string} title
 */
export function celebrateTaskComplete(card, title) {
    const safeTitle = String(title || "Task").trim() || "Task";
    const streak = userStats?.streak || 0;
    // Celebrations are part of Level & XP (Settings → Motivation); with it off, just a brief highlight.
    if (userProfile.enableXP !== true) {
        if (card) flashSuccess(card);
        return;
    }

    if (streakBonusToast(streak)) {
        pulseStreakFlame();
        if (card) flashSuccess(card);
        return;
    }

    const variant = nextCelebrationIndex();

    switch (variant) {
        case 0:
            triggerConfetti();
            break;
        case 1:
            pulseStreakFlame();
            showToast(MESSAGES[Math.floor(Math.random() * MESSAGES.length)], "success", 3500);
            break;
        case 2:
            if (card) flashSuccess(card);
            sparkleCard(card);
            showToast(`Done: ${safeTitle}`, "success", 3200);
            break;
        case 3:
            triggerConfetti();
            if (card) flashSuccess(card);
            break;
        case 4:
        default:
            sparkleCard(card);
            showToast(MESSAGES[Math.floor(Math.random() * MESSAGES.length)], "success", 3200);
            break;
    }
}
