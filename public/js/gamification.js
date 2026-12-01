import { userProfile } from './profile.js';
import { escapeHtml } from './labels.js';

export let userStats = { streak: 0, xp: 0, level: 1, currentXp: 0, xpToNextLevel: 100 };

export async function loadUserStats() {
    try {
        const res = await fetch("/user-stats");
        userStats = await res.json();
        updateStatsDisplay();
    } catch (error) {
        console.error("Failed to load user stats:", error);
    }
}

function updateStatsDisplay() {
    const streak = String(userStats.streak || 0);
    const levelText = `Lv ${userStats.level || 1}`;
    const xpPct = `${(userStats.currentXp / userStats.xpToNextLevel) * 100}%`;
    document.querySelectorAll('[data-gamify="streak"]').forEach((el) => {
        el.textContent = streak;
    });
    document.querySelectorAll('[data-gamify="level"]').forEach((el) => {
        el.textContent = levelText;
    });
    document.querySelectorAll('[data-gamify="xp-fill"]').forEach((el) => {
        el.style.width = xpPct;
    });
}

export async function addXP(amount, reason) {
    if (!userProfile.enableXP) return;

    try {
        const res = await fetch("/add-xp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amount, reason })
        });
        const data = await res.json();

        const oldLevel = userStats.level;
        userStats = { ...userStats, ...data };
        updateStatsDisplay();

        if (data.level > oldLevel) {
            showLevelUp(data.level);
        }

        if (data.newAchievements && data.newAchievements.length > 0) {
            data.newAchievements.forEach((a, i) => {
                setTimeout(() => showAchievementPopup(a), i * 2500);
            });
        }
    } catch (error) {
        console.error("Failed to add XP:", error);
    }
}

function showAchievementPopup(achievement) {
    const popup = document.getElementById("achievementPopup");
    const icon = document.getElementById("achievementIcon");
    const name = document.getElementById("achievementName");
    const desc = document.getElementById("achievementDesc");

    if (popup && icon && name && desc) {
        icon.innerHTML = `<i data-lucide="${achievement.icon}" class="icon-lg"></i>`;
        name.textContent = achievement.name;
        desc.textContent = achievement.desc;
        if (typeof lucide !== 'undefined') lucide.createIcons();
        popup.classList.add("visible");
        setTimeout(() => popup.classList.remove("visible"), 3000);
    }
}

function showLevelUp(level) {
    const popup = document.getElementById("levelUpPopup");
    const newLevel = document.getElementById("newLevel");

    if (popup && newLevel) {
        newLevel.textContent = `Level ${level}`;
        popup.classList.add("visible");
        triggerConfetti();
        setTimeout(() => popup.classList.remove("visible"), 2500);
    }
}

// --- Confetti ---
const confettiCanvas = document.getElementById("confettiCanvas");
const confettiCtx = confettiCanvas ? confettiCanvas.getContext("2d") : null;
let confettiParticles = [];

function resizeConfettiCanvas() {
    if (!confettiCanvas) return;
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
}
resizeConfettiCanvas();
window.addEventListener("resize", resizeConfettiCanvas);

function createConfetti(x, y) {
    const colors = ["#4f6bff", "#34d399", "#fbbf24", "#f87171", "#93a8ff", "#38bdf8"];
    for (let i = 0; i < 80; i++) {
        confettiParticles.push({
            x, y,
            vx: (Math.random() - 0.5) * 15,
            vy: (Math.random() - 0.7) * 15,
            color: colors[Math.floor(Math.random() * colors.length)],
            size: Math.random() * 8 + 4,
            rotation: Math.random() * 360,
            rotationSpeed: (Math.random() - 0.5) * 10,
            life: 1
        });
    }
    animateConfetti();
}

function animateConfetti() {
    if (!confettiCtx || confettiParticles.length === 0) return;

    confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);

    confettiParticles = confettiParticles.filter(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.3;
        p.rotation += p.rotationSpeed;
        p.life -= 0.015;

        if (p.life <= 0) return false;

        confettiCtx.save();
        confettiCtx.translate(p.x, p.y);
        confettiCtx.rotate(p.rotation * Math.PI / 180);
        confettiCtx.globalAlpha = p.life;
        confettiCtx.fillStyle = p.color;
        confettiCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size / 2);
        confettiCtx.restore();

        return true;
    });

    if (confettiParticles.length > 0) {
        requestAnimationFrame(animateConfetti);
    }
}

export function triggerConfetti() {
    if (userProfile.enableXP !== true) return; // celebrations are opt-in with Level & XP
    createConfetti(window.innerWidth / 2, window.innerHeight / 3);
}

// --- Activity Logging ---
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

export function initAchievements() {
    const achievementsBtn = document.getElementById("achievementsBtn");
    const achievementsModal = document.getElementById("achievementsModal");
    const achievementsClose = document.getElementById("achievementsClose");
    const achievementsCloseX = document.getElementById("achievementsCloseX");
    const achievementsGrid = document.getElementById("achievementsGrid");
    const achievementsSummary = document.getElementById("achievementsSummary");

    function closeAchievementsModal() {
        achievementsModal?.classList.remove("open");
    }

    function renderAchievementsModal() {
        const list = Array.isArray(userStats.achievements) ? userStats.achievements : [];
        const unlocked = list.filter((a) => a.unlocked).length;
        const total = list.length;

        if (achievementsSummary) {
            achievementsSummary.innerHTML = `<div class="workspace-dash-stats achievements-summary-stats" aria-label="Achievement progress">
                <div class="workspace-stat-card workspace-stat-card--success">
                    <span class="workspace-stat-card__icon" aria-hidden="true"><i data-lucide="award" class="icon-sm"></i></span>
                    <span class="workspace-stat-card__value">${unlocked}</span>
                    <span class="workspace-stat-card__label">Unlocked</span>
                </div>
                <div class="workspace-stat-card">
                    <span class="workspace-stat-card__icon" aria-hidden="true"><i data-lucide="lock" class="icon-sm"></i></span>
                    <span class="workspace-stat-card__value">${Math.max(0, total - unlocked)}</span>
                    <span class="workspace-stat-card__label">Locked</span>
                </div>
            </div>`;
        }

        if (achievementsGrid) {
            achievementsGrid.innerHTML = list.map(a => `
                <div class="achievement-item ${a.unlocked ? 'unlocked' : 'locked'}">
                    <span class="icon"><i data-lucide="${a.icon}" class="icon-xl"></i></span>
                    <div class="name">${escapeHtml(a.name)}</div>
                    <div class="desc">${escapeHtml(a.desc)}</div>
                </div>
            `).join('');
        }

        if (typeof lucide !== 'undefined' && achievementsModal) lucide.createIcons({ node: achievementsModal });
    }

    achievementsBtn?.addEventListener("click", () => {
        renderAchievementsModal();
        achievementsModal?.classList.add("open");
    });

    achievementsClose?.addEventListener("click", closeAchievementsModal);
    achievementsCloseX?.addEventListener("click", closeAchievementsModal);
    achievementsModal?.addEventListener("click", (e) => {
        if (e.target === achievementsModal) closeAchievementsModal();
    });
}

function activityIconName(action) {
    const a = String(action || '');
    if (a.includes('Deleted')) return 'trash-2';
    if (a.includes('Created')) return 'plus-circle';
    if (a.includes('Completed')) return 'check-circle-2';
    if (a.includes('Moved')) return 'arrow-right-left';
    if (a.includes('Renamed')) return 'pencil';
    if (a.includes('blocker') || a.includes('Blocker')) return 'construction';
    if (a.includes('parked') || a.includes('Parked')) return 'pause-circle';
    if (a.includes('time') || a.includes('Time')) return 'timer';
    if (a.includes('archive') || a.includes('Archive')) return 'archive';
    if (a.includes('Auto-archived')) return 'archive';
    if (a.includes('Quick Win') || a.includes('win')) return 'trophy';
    if (a.includes('Pinned') || a.includes('pin')) return 'pin';
    return 'history';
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
