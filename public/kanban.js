/**
 * @deprecated Legacy monolith — not loaded by the app (see views/board.ejs → public/js/app.js).
 * Kept for reference only. Card links, ClickUp, and forms are maintained in public/js/*.js modules.
 */
// ============================================
// PWA SERVICE WORKER
// ============================================
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
        .then(reg => console.log('Service Worker registered'))
        .catch(err => console.log('Service Worker registration failed:', err));
}

// ============================================
// TOAST NOTIFICATIONS
// ============================================
function showToast(message, type = 'info', duration = 4000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    
    const icons = {
        success: '✓',
        error: '✕',
        warning: '⚠',
        info: 'ℹ'
    };
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <span class="toast-icon">${icons[type] || icons.info}</span>
        <span class="toast-message">${message}</span>
        <button class="toast-close" aria-label="Close">×</button>
    `;
    
    container.appendChild(toast);
    
    const closeBtn = toast.querySelector('.toast-close');
    const removeToast = () => {
        toast.classList.add('removing');
        setTimeout(() => toast.remove(), 300);
    };
    
    closeBtn.addEventListener('click', removeToast);
    setTimeout(removeToast, duration);
    
    return toast;
}

// ============================================
// SAVE INDICATOR
// ============================================
const saveIndicator = document.getElementById('saveIndicator');
let saveTimeout = null;

function showSaving() {
    if (!saveIndicator) return;
    saveIndicator.classList.add('visible', 'saving');
    saveIndicator.querySelector('.save-icon').textContent = '↻';
    saveIndicator.querySelector('.save-text').textContent = 'Saving...';
}

function showSaved() {
    if (!saveIndicator) return;
    saveIndicator.classList.remove('saving');
    saveIndicator.classList.add('visible');
    saveIndicator.querySelector('.save-icon').textContent = '✓';
    saveIndicator.querySelector('.save-text').textContent = 'Saved';
    
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        saveIndicator.classList.remove('visible');
    }, 2000);
}

// ============================================
// LOADING OVERLAY
// ============================================
const loadingOverlay = document.getElementById('loadingOverlay');

function showLoading() {
    loadingOverlay?.classList.add('visible');
}

function hideLoading() {
    loadingOverlay?.classList.remove('visible');
}

// ============================================
// CONTEXT MENU (Right-Click)
// ============================================
const contextMenu = document.getElementById('contextMenu');
let contextMenuCard = null;

document.addEventListener('contextmenu', e => {
    const card = e.target.closest('.card');
    if (!card) {
        contextMenu?.classList.remove('visible');
        return;
    }
    
    e.preventDefault();
    contextMenuCard = card;
    
    // Position menu
    const x = Math.min(e.clientX, window.innerWidth - 200);
    const y = Math.min(e.clientY, window.innerHeight - 300);
    
    if (contextMenu) {
        contextMenu.style.left = `${x}px`;
        contextMenu.style.top = `${y}px`;
        contextMenu.classList.add('visible');
        
        // Update pin text
        const isPinned = card.dataset.pinned === '1';
        const pinItem = contextMenu.querySelector('[data-action="pin"]');
        if (pinItem) pinItem.textContent = isPinned ? '📌 Unpin' : '📍 Pin to Top';
        
        // Update blocker text
        const isBlocker = card.dataset.blocker === '1';
        const blockerItem = contextMenu.querySelector('[data-action="blocker"]');
        if (blockerItem) blockerItem.textContent = isBlocker ? '✓ Remove Blocker' : '🚧 Mark as Blocker';
    }
});

// Close context menu on click elsewhere
document.addEventListener('click', e => {
    if (!contextMenu?.contains(e.target)) {
        contextMenu?.classList.remove('visible');
    }
});

// Context menu actions
contextMenu?.addEventListener('click', async e => {
    const action = e.target.dataset.action;
    if (!action || !contextMenuCard) return;
    
    const card = contextMenuCard;
    contextMenu.classList.remove('visible');
    contextMenuCard = null;
    
    switch(action) {
        case 'edit':
            openEditModal(card);
            break;
        case 'pin':
            togglePin(card);
            break;
        case 'blocker':
            toggleBlocker(card);
            break;
        case 'delete':
            openDeleteModal(card);
            break;
        case 'move-doing':
        case 'move-done':
        case 'move-archive':
            const newStatus = action.replace('move-', '').replace('doing', 'Doing').replace('done', 'Done').replace('archive', 'Archive');
            await moveCardTo(card, newStatus);
            break;
    }
});

async function moveCardTo(card, newStatus) {
    const title = card.dataset.title;
    showSaving();
    
    try {
        const res = await fetch('/move', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, newStatus })
        });
        
        if (res.ok) {
            showToast(`Moved "${title}" to ${newStatus}`, 'success');
            location.reload();
        }
    } catch (error) {
        showToast('Failed to move card', 'error');
    }
}

// ============================================
// DOUBLE-CLICK TO EDIT
// ============================================
document.addEventListener('dblclick', e => {
    const card = e.target.closest('.card');
    if (
        card &&
        !e.target.closest('button') &&
        !e.target.closest('input') &&
        !e.target.closest('a') &&
        !e.target.closest('.subtasks')
    ) {
        openEditModal(card);
    }
});

// ============================================
// MARKDOWN SUPPORT (Simple)
// ============================================
function parseMarkdown(text) {
    if (!text) return '';
    return text
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')  // Bold
        .replace(/\*(.*?)\*/g, '<em>$1</em>')              // Italic
        .replace(/`(.*?)`/g, '<code>$1</code>')            // Code
        .replace(/\n/g, '<br>');                            // Line breaks
}

// Apply markdown to card descriptions on load
document.querySelectorAll('.card p').forEach(p => {
    const original = p.textContent;
    if (original.includes('**') || original.includes('*') || original.includes('`')) {
        p.innerHTML = parseMarkdown(original);
    }
});

// ============================================
// FOCUS TRAPPING (Modals)
// ============================================
function trapFocus(modal) {
    const focusableElements = modal.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];
    
    function handleTab(e) {
        if (e.key !== 'Tab') return;
        
        if (e.shiftKey) {
            if (document.activeElement === firstElement) {
                e.preventDefault();
                lastElement?.focus();
            }
        } else {
            if (document.activeElement === lastElement) {
                e.preventDefault();
                firstElement?.focus();
            }
        }
    }
    
    modal.addEventListener('keydown', handleTab);
    firstElement?.focus();
    
    return () => modal.removeEventListener('keydown', handleTab);
}

// Apply focus trapping to modals when opened
const observer = new MutationObserver(mutations => {
    mutations.forEach(mutation => {
        if (mutation.target.classList.contains('open')) {
            trapFocus(mutation.target);
        }
    });
});

document.querySelectorAll('.modal-overlay').forEach(modal => {
    observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
});

// ============================================
// USER PROFILE & SETTINGS
// ============================================
let userProfile = {
    name: "",
    enableStandup: true,
    enableQuickWin: true,
    enableFocus: true,
    enableReview: true,
    enableXP: true,
    enableTheme: true,
    enableBreakReminder: true,
    enableBadges: true,
    theme: "default",
    autoArchiveDoneDays: 14
};

async function loadProfile() {
    try {
        const res = await fetch("/profile");
        userProfile = await res.json();
        applyProfileSettings();
    } catch (error) {
        console.error("Failed to load profile:", error);
    }
}

function applyProfileSettings() {
    // Update desk title
    const deskTitle = document.getElementById("deskTitle");
    if (deskTitle) {
        deskTitle.textContent = userProfile.name ? `${userProfile.name}'s Desk` : "My Desk";
    }
    
    // Update document title
    document.title = userProfile.name ? `${userProfile.name}'s Desk` : "My Desk";
    
    // Toggle feature visibility
    const standupBtn = document.getElementById("standupBtn");
    const quickWinBtn = document.getElementById("quickWinBtn");
    const focusModeBtn = document.getElementById("focusModeBtn");
    const weeklyReviewBtn = document.getElementById("weeklyReviewBtn");
    const gamificationBarMobile = document.getElementById("gamificationBarMobile");
    const achievementsBtn = document.getElementById("achievementsBtn");
    
    if (standupBtn) standupBtn.classList.toggle("hidden", !userProfile.enableStandup);
    if (quickWinBtn) quickWinBtn.classList.toggle("hidden", !userProfile.enableQuickWin);
    if (focusModeBtn) focusModeBtn.classList.toggle("hidden", !userProfile.enableFocus);
    if (weeklyReviewBtn) weeklyReviewBtn.classList.toggle("hidden", !userProfile.enableReview);
    if (gamificationBarMobile) gamificationBarMobile.classList.toggle("hidden", !userProfile.enableXP);
    if (achievementsBtn) achievementsBtn.classList.toggle("hidden", !userProfile.enableBadges);
    
    // Update greeting with name
    updateGreeting();
    
    // Update profile form if open
    updateProfileForm();
}

function updateProfileForm() {
    const profileName = document.getElementById("profileName");
    const toggleStandup = document.getElementById("toggleStandup");
    const toggleQuickWin = document.getElementById("toggleQuickWin");
    const toggleFocus = document.getElementById("toggleFocus");
    const toggleReview = document.getElementById("toggleReview");
    const toggleXP = document.getElementById("toggleXP");
    const toggleBadges = document.getElementById("toggleBadges");
    const toggleBreakReminder = document.getElementById("toggleBreakReminder");
    
    if (profileName) profileName.value = userProfile.name || "";
    if (toggleStandup) toggleStandup.checked = userProfile.enableStandup;
    if (toggleQuickWin) toggleQuickWin.checked = userProfile.enableQuickWin;
    if (toggleFocus) toggleFocus.checked = userProfile.enableFocus;
    if (toggleReview) toggleReview.checked = userProfile.enableReview;
    if (toggleXP) toggleXP.checked = userProfile.enableXP;
    if (toggleBadges) toggleBadges.checked = userProfile.enableBadges;
    if (toggleBreakReminder) toggleBreakReminder.checked = userProfile.enableBreakReminder;

    const autoArchiveInput = document.getElementById("autoArchiveDoneDays");
    if (autoArchiveInput) {
        const d =
            typeof userProfile.autoArchiveDoneDays === "number"
                ? userProfile.autoArchiveDoneDays
                : parseInt(String(userProfile.autoArchiveDoneDays ?? 14), 10);
        autoArchiveInput.value = Number.isFinite(d) ? String(Math.min(365, Math.max(0, d))) : "14";
    }
}

loadProfile();

// Profile Modal
const profileBtn = document.getElementById("profileBtn");
const profileModal = document.getElementById("profileModal");
const profileCancel = document.getElementById("profileCancel");
const profileForm = document.getElementById("profileForm");

profileBtn?.addEventListener("click", () => {
    updateProfileForm();
    profileModal?.classList.add("open");
});

profileCancel?.addEventListener("click", () => {
    profileModal?.classList.remove("open");
});

profileForm?.addEventListener("submit", async e => {
    e.preventDefault();
    
    const daysEl = document.getElementById("autoArchiveDoneDays");
    let autoArchiveDoneDays = 14;
    if (daysEl && daysEl.value !== "") {
        const n = parseInt(daysEl.value, 10);
        if (Number.isFinite(n)) autoArchiveDoneDays = Math.min(365, Math.max(0, n));
    }

    const newProfile = {
        name: document.getElementById("profileName")?.value.trim() || "",
        enableStandup: document.getElementById("toggleStandup")?.checked ?? true,
        enableQuickWin: document.getElementById("toggleQuickWin")?.checked ?? true,
        enableFocus: document.getElementById("toggleFocus")?.checked ?? true,
        enableReview: document.getElementById("toggleReview")?.checked ?? true,
        enableXP: document.getElementById("toggleXP")?.checked ?? true,
        enableBadges: document.getElementById("toggleBadges")?.checked ?? true,
        enableTheme: true,
        enableBreakReminder: document.getElementById("toggleBreakReminder")?.checked ?? true,
        theme: "default",
        autoArchiveDoneDays
    };
    
    try {
        await fetch("/profile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(newProfile)
        });
        
        userProfile = newProfile;
        applyProfileSettings();
        profileModal?.classList.remove("open");
    } catch (error) {
        console.error("Failed to save profile:", error);
    }
});

// ============================================
// HAMBURGER MENU
// ============================================
const hamburgerBtn = document.getElementById("hamburgerBtn");
const hamburgerDropdown = document.getElementById("hamburgerDropdown");

hamburgerBtn?.addEventListener("click", e => {
    e.stopPropagation();
    hamburgerDropdown?.classList.toggle("open");
});

// Close dropdown when clicking outside
document.addEventListener("click", e => {
    if (!hamburgerDropdown?.contains(e.target) && e.target !== hamburgerBtn) {
        hamburgerDropdown?.classList.remove("open");
    }
});

// Close dropdown when clicking a menu item
hamburgerDropdown?.addEventListener("click", () => {
    hamburgerDropdown?.classList.remove("open");
});

// ============================================
// USER STATS (Streak, XP, Level)
// ============================================
let userStats = { streak: 0, xp: 0, level: 1, currentXp: 0, xpToNextLevel: 100 };

async function loadUserStats() {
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

async function addXP(amount, reason) {
    // Only add XP if enabled in profile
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
        
        // Check for level up
        if (data.level > oldLevel) {
            showLevelUp(data.level);
        }
        
        // Show new achievements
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
        icon.textContent = achievement.icon;
        name.textContent = achievement.name;
        desc.textContent = achievement.desc;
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

loadUserStats();

// ============================================
// ACHIEVEMENTS MODAL
// ============================================
const achievementsBtn = document.getElementById("achievementsBtn");
const achievementsModal = document.getElementById("achievementsModal");
const achievementsClose = document.getElementById("achievementsClose");
const achievementsGrid = document.getElementById("achievementsGrid");

achievementsBtn?.addEventListener("click", () => {
    if (achievementsGrid && userStats.achievements) {
        achievementsGrid.innerHTML = userStats.achievements.map(a => `
            <div class="achievement-item ${a.unlocked ? 'unlocked' : 'locked'}">
                <span class="icon">${a.icon}</span>
                <div class="name">${a.name}</div>
                <div class="desc">${a.desc}</div>
            </div>
        `).join('');
    }
    achievementsModal?.classList.add("open");
});

achievementsClose?.addEventListener("click", () => {
    achievementsModal?.classList.remove("open");
});

// ============================================
// ACTIVITY LOG
// ============================================
const activityLogBtn = document.getElementById("activityLogBtn");
const activityLogModal = document.getElementById("activityLogModal");
const activityLogClose = document.getElementById("activityLogClose");
const activityList = document.getElementById("activityList");

async function logActivity(action, cardTitle, details) {
    try {
        await fetch("/activity-log", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, cardTitle, details })
        });
    } catch (error) {
        console.error("Failed to log activity:", error);
    }
}

activityLogBtn?.addEventListener("click", async () => {
    try {
        const res = await fetch("/activity-log");
        const logs = await res.json();
        const sorted = [...logs].sort(
            (a, b) => new Date(b.Timestamp || 0) - new Date(a.Timestamp || 0)
        );

        if (activityList) {
            activityList.innerHTML = sorted.length === 0
                ? '<p style="color:#718096;text-align:center;">No activity yet</p>'
                : sorted.map(log => {
                    const time = new Date(log.Timestamp);
                    const timeStr = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    const dateStr = time.toLocaleDateString();
                    return `
                        <div class="activity-item">
                            <span class="time">${dateStr}<br>${timeStr}</span>
                            <span class="action">${log.Action}${log.CardTitle ? `: <strong>${log.CardTitle}</strong>` : ''}${log.Details ? ` - ${log.Details}` : ''}</span>
                        </div>
                    `;
                }).join('');
        }
        
        activityLogModal?.classList.add("open");
    } catch (error) {
        console.error("Failed to load activity log:", error);
    }
});

activityLogClose?.addEventListener("click", () => {
    activityLogModal?.classList.remove("open");
});


// ============================================
// BLOCKER TOGGLE
// ============================================
async function toggleBlocker(card) {
    const title = card.dataset.title;
    const isBlocker = card.dataset.blocker === "1";
    const newBlocker = !isBlocker;
    
    try {
        await fetch("/blocker", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, isBlocker: newBlocker })
        });
        
        card.dataset.blocker = newBlocker ? "1" : "";
        card.classList.toggle("blocker", newBlocker);
        
        const blockerBtn = card.querySelector(".blocker-btn");
        if (blockerBtn) {
            blockerBtn.textContent = newBlocker ? "🚧" : "⚠️";
            blockerBtn.title = newBlocker ? "Remove blocker" : "Mark as blocker";
        }
        
        // Add or remove blocker badge
        let badge = card.querySelector(".blocker-badge");
        if (newBlocker && !badge) {
            badge = document.createElement("span");
            badge.className = "blocker-badge";
            badge.textContent = "🚧 Blocker";
            const cardActions = card.querySelector(".card-actions");
            if (cardActions) {
                cardActions.insertAdjacentElement("afterend", badge);
            } else {
                card.insertAdjacentElement("afterbegin", badge);
            }
        } else if (!newBlocker && badge) {
            badge.remove();
        }
        
        logActivity(newBlocker ? "Marked as blocker" : "Removed blocker", title);
        showToast(newBlocker ? "Marked as blocker" : "Blocker removed", "success");
    } catch (error) {
        console.error("Failed to toggle blocker:", error);
        showToast("Failed to toggle blocker", "error");
    }
}

document.addEventListener("click", async e => {
    if (!e.target.classList.contains("blocker-btn")) return;
    toggleBlocker(e.target.closest(".card"));
});

// ============================================
// BREAK REMINDERS
// ============================================
const breakReminder = document.getElementById("breakReminder");
const breakDismiss = document.getElementById("breakDismiss");
let breakInterval = null;
let lastBreakTime = Date.now();

function checkBreakReminder() {
    // Only show if enabled in profile
    if (!userProfile.enableBreakReminder) return;
    
    const workDuration = 45 * 60 * 1000; // 45 minutes
    if (Date.now() - lastBreakTime > workDuration) {
        breakReminder?.classList.add("visible");
    }
}

breakDismiss?.addEventListener("click", () => {
    breakReminder?.classList.remove("visible");
    lastBreakTime = Date.now();
});

// Check every 5 minutes
breakInterval = setInterval(checkBreakReminder, 5 * 60 * 1000);

// ============================================
// UNDO SYSTEM
// ============================================
const undoStack = [];
const MAX_UNDO = 20;

function pushUndo(action) {
    undoStack.push(action);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
}

// Ctrl+Z to undo
document.addEventListener("keydown", async e => {
    if (e.ctrlKey && e.key === "z" && undoStack.length > 0) {
        e.preventDefault();
        const action = undoStack.pop();
        
        if (action.type === "move") {
            // Undo move by moving back
            try {
                await fetch("/move", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title: action.title, newStatus: action.fromStatus })
                });
                location.reload(); // Simple reload to reflect changes
            } catch (error) {
                console.error("Undo failed:", error);
            }
        } else if (action.type === "delete") {
            // Can't truly undo delete without more complex logic
            showToast("Undo delete is not yet supported", "warning");
        }
    }
});

// ============================================
// CONFETTI CELEBRATION
// ============================================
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
    const colors = ["#667eea", "#68d391", "#f6ad55", "#fc8181", "#a78bfa", "#4fd1c5"];
    for (let i = 0; i < 80; i++) {
        confettiParticles.push({
            x: x,
            y: y,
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
        p.vy += 0.3; // gravity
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

function triggerConfetti() {
    createConfetti(window.innerWidth / 2, window.innerHeight / 3);
}

// ============================================
// BURNDOWN CHART
// ============================================
async function loadBurndown() {
    const chart = document.getElementById("burndownChart");
    if (!chart) return;
    
    try {
        const res = await fetch("/burndown");
        const data = await res.json();
        
        const maxRemaining = Math.max(...data.map(d => d.remaining), 1);
        
        chart.innerHTML = data.map((d, i) => {
            const height = (d.remaining / maxRemaining) * 100;
            const showDate = i === 0 || i === data.length - 1 || i === 6;
            const dateLabel = new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            return `<div class="burndown-bar" style="height: ${Math.max(height, 5)}%" data-value="${d.remaining}" ${showDate ? `data-date="${dateLabel}"` : ''}></div>`;
        }).join('');
    } catch (error) {
        console.error("Failed to load burndown:", error);
    }
}
loadBurndown();

// ============================================
// TEMPLATES
// ============================================
let templates = [];

async function loadTemplates() {
    try {
        const res = await fetch("/templates");
        templates = await res.json();
        updateTemplateSelect();
    } catch (error) {
        console.error("Failed to load templates:", error);
    }
}

function updateTemplateSelect() {
    const selects = [
        document.getElementById("templateSelect"),
        document.getElementById("addTemplateSelect")
    ];
    
    selects.forEach(select => {
        if (!select) return;
        select.innerHTML = '<option value="">📋 Use template...</option>';
        templates.forEach(t => {
            const option = document.createElement("option");
            option.value = t.ID;
            option.textContent = t.Name;
            select.appendChild(option);
        });
    });
}

loadTemplates();


// Save template modal
const saveTemplateBtn = document.getElementById("saveTemplateBtn");
const saveTemplateModal = document.getElementById("saveTemplateModal");
const saveTemplateForm = document.getElementById("saveTemplateForm");
const saveTemplateCancel = document.getElementById("saveTemplateCancel");

saveTemplateBtn?.addEventListener("click", () => {
    saveTemplateModal?.classList.add("open");
});

saveTemplateCancel?.addEventListener("click", () => {
    saveTemplateModal?.classList.remove("open");
});

saveTemplateForm?.addEventListener("submit", async e => {
    e.preventDefault();
    
    const form = document.getElementById("addForm");
    const name = saveTemplateForm.querySelector('[name="templateName"]').value.trim();
    
    if (!name) return;
    
    const templateData = {
        name,
        description: form.querySelector('[name="description"]')?.value || "",
        priority: form.querySelector('[name="priority"]')?.value || "Medium",
        tags: form.querySelector('[name="tags"]')?.value || "",
        subtasks: form.querySelector('[name="subtasks"]')?.value.split('\n').filter(s => s.trim()).map(s => `0:${s.trim()}`).join('|') || ""
    };
    
    try {
        await fetch("/templates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(templateData)
        });
        
        saveTemplateModal.classList.remove("open");
        saveTemplateForm.reset();
        loadTemplates();
        showToast("Template saved!", "success");
    } catch (error) {
        console.error("Failed to save template:", error);
        showToast("Failed to save template", "error");
    }
});

// Manage templates modal
const manageTemplatesBtn = document.getElementById("manageTemplatesBtn");
const templateModal = document.getElementById("templateModal");
const templateClose = document.getElementById("templateClose");
const templateList = document.getElementById("templateList");

manageTemplatesBtn?.addEventListener("click", () => {
    renderTemplateList();
    templateModal?.classList.add("open");
});

templateClose?.addEventListener("click", () => {
    templateModal?.classList.remove("open");
});

function renderTemplateList() {
    if (!templateList) return;
    
    if (templates.length === 0) {
        templateList.innerHTML = '<p style="color:#a0aec0;text-align:center;">No templates saved yet.</p>';
        return;
    }
    
    templateList.innerHTML = templates.map(t => `
        <div class="template-item">
            <div>
                <div class="template-item-name">${t.Name}</div>
                <div class="template-item-details">
                    ${t.Priority} priority ${t.Tags ? `• ${t.Tags}` : ''}
                </div>
            </div>
            <button class="template-item-delete" data-id="${t.ID}">Delete</button>
        </div>
    `).join('');
    
    templateList.querySelectorAll(".template-item-delete").forEach(btn => {
        btn.addEventListener("click", async () => {
            const id = parseInt(btn.dataset.id);
            try {
                await fetch(`/templates/${id}`, { method: "DELETE" });
                loadTemplates();
                renderTemplateList();
            } catch (error) {
                console.error("Failed to delete template:", error);
            }
        });
    });
}

// ============================================
// PIN CARDS
// ============================================
async function togglePin(card) {
    const title = card.dataset.title;
    const isPinned = card.dataset.pinned === "1";
    const newPinned = !isPinned;
    
    try {
        await fetch("/pin", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, pinned: newPinned })
        });
        
        card.dataset.pinned = newPinned ? "1" : "";
        card.classList.toggle("pinned", newPinned);
        
        const pinBtn = card.querySelector(".pin-btn");
        if (pinBtn) {
            pinBtn.textContent = newPinned ? "📌" : "📍";
            pinBtn.title = newPinned ? "Unpin" : "Pin to top";
        }
        
        // Re-sort the column to move pinned to top
        const cardsContainer = card.closest(".cards");
        const cards = Array.from(cardsContainer.querySelectorAll(".card"));
        cards.sort((a, b) => {
            const aPinned = a.dataset.pinned === "1";
            const bPinned = b.dataset.pinned === "1";
            if (aPinned && !bPinned) return -1;
            if (!aPinned && bPinned) return 1;
            return 0;
        });
        cards.forEach(c => cardsContainer.appendChild(c));
        
        showToast(newPinned ? "Card pinned" : "Card unpinned", "success");
    } catch (error) {
        console.error("Failed to pin card:", error);
        showToast("Failed to pin card", "error");
    }
}

document.addEventListener("click", async e => {
    if (!e.target.classList.contains("pin-btn")) return;
    togglePin(e.target.closest(".card"));
});

// ============================================
// DAILY STANDUP
// ============================================
const standupBtn = document.getElementById("standupBtn");
const standupModal = document.getElementById("standupModal");
const standupClose = document.getElementById("standupClose");
const standupCopy = document.getElementById("standupCopy");

standupBtn?.addEventListener("click", async () => {
    try {
        const res = await fetch("/standup");
        const data = await res.json();
        
        // Render yesterday
        const yesterdayList = document.getElementById("standupYesterday");
        if (yesterdayList) {
            yesterdayList.innerHTML = data.yesterday.length === 0 
                ? '<li class="empty-message">No tasks completed yesterday</li>'
                : data.yesterday.map(t => `<li class="priority-${(t.priority || 'medium').toLowerCase()}">${t.title}</li>`).join('');
        }
        
        // Render today
        const todayList = document.getElementById("standupToday");
        if (todayList) {
            todayList.innerHTML = data.today.length === 0 
                ? '<li class="empty-message">No tasks in progress</li>'
                : data.today.map(t => `<li class="priority-${(t.priority || 'medium').toLowerCase()}">${t.title}${t.dueDate ? `<span class="due-info">Due: ${new Date(t.dueDate).toLocaleDateString()}</span>` : ''}</li>`).join('');
        }
        
        // Render blockers
        const blockersList = document.getElementById("standupBlockers");
        if (blockersList) {
            blockersList.innerHTML = data.blockers.length === 0 
                ? '<li class="empty-message">No blockers! 🎉</li>'
                : data.blockers.map(t => `<li class="priority-high">${t.title}<span class="due-info">Overdue: ${t.dueDate}</span></li>`).join('');
        }
        
        standupModal?.classList.add("open");
    } catch (error) {
        console.error("Failed to load standup:", error);
    }
});

standupClose?.addEventListener("click", () => {
    standupModal?.classList.remove("open");
});

standupCopy?.addEventListener("click", () => {
    const yesterday = Array.from(document.querySelectorAll("#standupYesterday li:not(.empty-message)")).map(li => li.textContent.trim());
    const today = Array.from(document.querySelectorAll("#standupToday li:not(.empty-message)")).map(li => li.textContent.replace(/Due:.*/, '').trim());
    const blockers = Array.from(document.querySelectorAll("#standupBlockers li:not(.empty-message)")).map(li => li.textContent.replace(/Overdue:.*/, '').trim());
    
    let text = "📅 DAILY STANDUP\n\n";
    text += "✅ Yesterday:\n";
    text += yesterday.length ? yesterday.map(t => `  • ${t}`).join('\n') : "  • (none)";
    text += "\n\n🎯 Today:\n";
    text += today.length ? today.map(t => `  • ${t}`).join('\n') : "  • (none)";
    text += "\n\n🚧 Blockers:\n";
    text += blockers.length ? blockers.map(t => `  • ${t}`).join('\n') : "  • None";
    
    navigator.clipboard.writeText(text).then(() => {
        standupCopy.textContent = "✅ Copied!";
        setTimeout(() => { standupCopy.textContent = "📋 Copy to Clipboard"; }, 2000);
    });
});

// ============================================
// TIME-BASED GREETING
// ============================================
function updateGreeting() {
    const hour = new Date().getHours();
    const greetingEl = document.getElementById("greeting");
    if (!greetingEl) return;
    
    let greeting = "Good evening";
    let emoji = "🌙";
    
    if (hour >= 5 && hour < 12) {
        greeting = "Good morning";
        emoji = "☕";
    } else if (hour >= 12 && hour < 17) {
        greeting = "Good afternoon";
        emoji = "🍽️";
    }
    
    // Add name if set
    const name = userProfile.name || "";
    greetingEl.textContent = name ? `${greeting}, ${name}! ${emoji}` : `${greeting}! ${emoji}`;
}
// Initial greeting will be updated after profile loads

// Friday review reminder
function checkFridayReminder() {
    const today = new Date();
    const isFriday = today.getDay() === 5; // 5 = Friday
    const reviewBtn = document.getElementById("weeklyReviewBtn");
    
    if (reviewBtn && isFriday) {
        reviewBtn.classList.add("friday-reminder");
        reviewBtn.title = "It's Friday! Time to export your weekly review 📊";
    }
}
checkFridayReminder();

// Dashboard expand/collapse lives in `public/js/stats.js` (`initDashboardDetailsCollapse`) — board uses `app.js`.

// View toggle (normal/compact)
const viewNormal = document.getElementById("viewNormal");
const viewCompact = document.getElementById("viewCompact");

if (localStorage.getItem("compactView") === "true") {
    document.body.classList.add("compact-view");
    viewCompact?.classList.add("active");
    viewNormal?.classList.remove("active");
}

viewNormal?.addEventListener("click", () => {
    document.body.classList.remove("compact-view");
    viewNormal.classList.add("active");
    viewCompact.classList.remove("active");
    localStorage.setItem("compactView", "false");
});

viewCompact?.addEventListener("click", () => {
    document.body.classList.add("compact-view");
    viewCompact.classList.add("active");
    viewNormal.classList.remove("active");
    localStorage.setItem("compactView", "true");
});

// Animate stat value change
function animateStatValue(el, newValue) {
    const oldValue = el.textContent;
    if (oldValue !== String(newValue)) {
        el.textContent = newValue;
        el.classList.add("updated");
        setTimeout(() => el.classList.remove("updated"), 400);
    }
}

// Load stats on page load
async function loadStats() {
    const res = await fetch("/stats");
    const stats = await res.json();
    
    animateStatValue(document.getElementById("statTotal"), stats.total);
    animateStatValue(document.getElementById("statToDo"), stats.toDo);
    animateStatValue(document.getElementById("statDoing"), stats.doing);
    animateStatValue(document.getElementById("statDone"), stats.done);
    animateStatValue(document.getElementById("statWeek"), stats.completedThisWeek);
    animateStatValue(document.getElementById("statAvg"), stats.avgCompletionDays);
    
    if (stats.overdue > 0) {
        document.getElementById("overdueCard").style.display = "block";
        animateStatValue(document.getElementById("statOverdue"), stats.overdue);
    } else {
        document.getElementById("overdueCard").style.display = "none";
    }
    
    // Update progress bar
    const total = stats.toDo + stats.doing + stats.done;
    const progress = total > 0 ? Math.round((stats.done / total) * 100) : 0;
    document.getElementById("progressPercent").textContent = progress + "%";
    document.getElementById("progressFill").style.width = progress + "%";
    
    // Update filter counts
    updateFilterCounts();
}

// Update filter match counts
function updateFilterCounts() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneWeekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    const cards = document.querySelectorAll(".card");
    
    let overdueCount = 0, highCount = 0, weekCount = 0, todayCount = 0;
    
    cards.forEach(card => {
        const priority = card.dataset.priority;
        const dueDateOnly = parseDateLocal(card.dataset.dueDate);
        const column = card.closest(".column").dataset.column;
        
        if (priority === "High") highCount++;
        if (dueDateOnly && dueDateOnly < today && column !== "Done" && column !== "Archive") overdueCount++;
        if (dueDateOnly && dueDateOnly.getTime() === today.getTime() && column !== "Done" && column !== "Archive") todayCount++;
        if (dueDateOnly && dueDateOnly <= oneWeekFromNow && dueDateOnly >= today && column !== "Done" && column !== "Archive") weekCount++;
    });
    
    document.querySelectorAll(".filter-btn[data-filter]").forEach(btn => {
        const filter = btn.dataset.filter;
        let count = 0;
        if (filter === "overdue") count = overdueCount;
        else if (filter === "high") count = highCount;
        else if (filter === "due-week") count = weekCount;
        else if (filter === "due-today") count = todayCount;
        
        let countEl = btn.querySelector(".filter-count");
        if (count > 0) {
            if (!countEl) {
                countEl = document.createElement("span");
                countEl.className = "filter-count";
                btn.appendChild(countEl);
            }
            countEl.textContent = count;
        } else if (countEl) {
            countEl.remove();
        }
    });
}

// Search functionality
const searchInput = document.getElementById("searchInput");
let activeFilter = null;

searchInput.addEventListener("input", () => {
    clearActiveFilter();
    applyFilters();
});

// Parse date string without timezone issues
function parseDateLocal(dateStr) {
    if (!dateStr) return null;
    const parts = String(dateStr).split('-');
    if (parts.length === 3) {
        return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    }
    const d = new Date(dateStr);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function applyFilters() {
    const query = searchInput.value.toLowerCase().trim();
    const cards = document.querySelectorAll(".card");
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneWeekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    
    cards.forEach(card => {
        const title = card.dataset.title.toLowerCase();
        const description = card.dataset.description.toLowerCase();
        const notes = card.dataset.notes.toLowerCase();
        const priority = card.dataset.priority;
        const dueDateOnly = parseDateLocal(card.dataset.dueDate);
        const tags = card.dataset.tags || "";
        const column = card.closest(".column").dataset.column;
        
        let matchesSearch = !query || title.includes(query) || description.includes(query) || notes.includes(query) || tags.toLowerCase().includes(query);
        let matchesFilter = true;
        
        if (activeFilter === "overdue") {
            matchesFilter = dueDateOnly && dueDateOnly < today && column !== "Done" && column !== "Archive";
        } else if (activeFilter === "high") {
            matchesFilter = priority === "High";
        } else if (activeFilter === "due-week") {
            matchesFilter = dueDateOnly && dueDateOnly <= oneWeekFromNow && dueDateOnly >= today && column !== "Done" && column !== "Archive";
        } else if (activeFilter === "due-today") {
            matchesFilter = dueDateOnly && dueDateOnly.getTime() === today.getTime() && column !== "Done" && column !== "Archive";
        }
        
        if (matchesSearch && matchesFilter) {
            card.classList.remove("filtered-out");
        } else {
            card.classList.add("filtered-out");
        }
    });
    
    updateCardCounts();
}

// Success flash helper
function flashSuccess(element) {
    element.classList.add("success-flash");
    setTimeout(() => element.classList.remove("success-flash"), 600);
}

function clearActiveFilter() {
    activeFilter = null;
    document.querySelectorAll(".filter-btn").forEach(btn => btn.classList.remove("active"));
}

function setFilter(filter) {
    if (activeFilter === filter) {
        clearActiveFilter();
    } else {
        activeFilter = filter;
        document.querySelectorAll(".filter-btn").forEach(btn => {
            btn.classList.toggle("active", btn.dataset.filter === filter);
        });
    }
    applyFilters();
}

// Filter button clicks (only for buttons with data-filter attribute)
document.querySelectorAll(".filter-btn[data-filter]").forEach(btn => {
    btn.addEventListener("click", () => setFilter(btn.dataset.filter));
});

// Focus mode
let focusModeActive = false;

function toggleFocusMode() {
    focusModeActive = !focusModeActive;
    document.body.classList.toggle("focus-mode", focusModeActive);
    const btn = document.getElementById("focusModeBtn");
    if (btn) {
        const label = btn.querySelector(".side-nav-label");
        if (label) label.textContent = focusModeActive ? "Exit Focus" : "Focus Mode";
        btn.title = focusModeActive ? "Exit Focus" : "Focus Mode";
        btn.setAttribute("aria-pressed", focusModeActive ? "true" : "false");
        btn.classList.toggle("active", focusModeActive);
    }
}

function updateCardCounts() {
    document.querySelectorAll(".column").forEach(column => {
        const visibleCards = column.querySelectorAll(".card:not(.filtered-out)").length;
        const countEl = column.querySelector(".card-count");
        if (countEl) {
            countEl.textContent = visibleCards;
        }
    });
}

// Add item modal
const inlineAddBtn = document.getElementById("inlineAddBtn");
const addModal = document.getElementById("addModal");
const addForm = document.getElementById("addForm");
const addCancel = document.getElementById("addCancel");
const addTemplateSelect = document.getElementById("addTemplateSelect");

function openForm() {
    addModal.classList.add("open");
    document.body.style.overflow = "hidden";
    updateTemplateSelect();
    setTimeout(() => addForm.querySelector('input[name="title"]').focus(), 100);
}

function closeForm() {
    addModal.classList.remove("open");
    document.body.style.overflow = "";
    addForm.reset();
}

inlineAddBtn.addEventListener("click", openForm);
addCancel.addEventListener("click", closeForm);
addModal.addEventListener("click", e => {
    if (e.target === addModal) closeForm();
});

// Template selection in add modal
addTemplateSelect.addEventListener("change", () => {
    const templateId = parseInt(addTemplateSelect.value);
    if (!templateId) return;
    
    const template = templates.find(t => t.ID === templateId);
    if (template) {
        addForm.querySelector('[name="description"]').value = template.Description || "";
        addForm.querySelector('[name="priority"]').value = template.Priority || "Medium";
        addForm.querySelector('[name="tags"]').value = template.Tags || "";
        addForm.querySelector('[name="subtasks"]').value = template.Subtasks ? 
            template.Subtasks.split('|').map(s => s.split(':')[1]).join('\n') : "";
    }
    
    addTemplateSelect.value = "";
});

// Add form submission
addForm.addEventListener("submit", async e => {
    e.preventDefault();

    const formData = new FormData(addForm);
    const title = formData.get("title").trim();
    const description = formData.get("description").trim();
    const priority = formData.get("priority");
    const dueDate = formData.get("dueDate");
    const clickUpLink = ""; /* deprecated: use Links field in app.js modules */
    const notes = formData.get("notes").trim();
    const tags = formData.get("tags") ? formData.get("tags").trim() : "";
    const subtasks = formData.get("subtasks") ? formData.get("subtasks").trim() : "";
    const status = "To Do";

    if (!title) return;

    const res = await fetch("/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description, priority, dueDate, ahaLink: "", notes, tags, subtasks, status })
    });

    if (!res.ok) {
        const data = await res.json();
        showToast(data.error || "Failed to add card", "error");
        return;
    }

    const data = await res.json();

    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = data.id;
    card.dataset.title = title;
    card.dataset.description = description;
    card.dataset.priority = priority;
    card.dataset.dueDate = dueDate || "";
    card.dataset.clickupLink = "";
    card.dataset.notes = notes;
    card.dataset.tags = tags;
    card.dataset.subtasks = data.subtasks || "";
    card.dataset.created = data.createdAt;

    const _pr = ["High", "Medium", "Low"].includes(priority) ? priority : "Medium";
    const priorityBadge = `<span class="priority-badge priority-${_pr.toLowerCase()}">${_pr}</span>`;
    
    const dueDateHtml = dueDate 
        ? `<div class="due-date on-track">Due: ${new Date(dueDate).toLocaleDateString()}</div>` 
        : "";
    
    const notesHtml = notes 
        ? `<div class="notes-indicator"><span class="notes-trigger">Has notes<div class="notes-tooltip">${notes}</div></span></div>` 
        : "";
    
    let tagsHtml = "";
    if (tags) {
        const tagList = tags.split(',').map(t => t.trim()).filter(t => t);
        if (tagList.length > 0) {
            tagsHtml = `<div class="card-tags">${tagList.map(tag => {
                const tagClass = ['work','personal','urgent','bug','feature','meeting','research'].includes(tag.toLowerCase()) 
                    ? `tag-${tag.toLowerCase()}` : 'tag-default';
                return `<span class="tag ${tagClass}">${tag}</span>`;
            }).join('')}</div>`;
        }
    }
    
    let subtasksHtml = "";
    if (data.subtasks) {
        const subtaskList = data.subtasks.split('|').map((s, idx) => {
            const [done, text] = s.split(':');
            return { done: done === '1', text, idx };
        }).filter(s => s.text);
        if (subtaskList.length > 0) {
            subtasksHtml = `<div class="subtasks" role="group" aria-label="Subtasks">
                ${subtaskList.map(s => `<div class="subtask ${s.done ? 'completed' : ''}">
                    <input type="checkbox" ${s.done ? 'checked' : ''} data-subtask-idx="${s.idx}" />
                    <span>${s.text}</span>
                </div>`).join('')}
                <div class="subtask-progress">✓ 0/${subtaskList.length} complete</div>
            </div>`;
        }
    }

    card.innerHTML = `
        <div class="card-actions">
            <button class="hidden card-action-btn blocker-btn" title="Mark as blocker">⚠️</button>
            <button class="hidden card-action-btn pin-btn" title="Pin to top">📍</button>
            <button class="hidden card-action-btn edit-btn" title="Edit">✏️</button>
            <button class="hidden card-action-btn delete-btn" title="Delete">×</button>
        </div>
        ${priorityBadge}
        <strong>${title}</strong>
        <p>${description}</p>
        ${tagsHtml}
        ${subtasksHtml}
        ${dueDateHtml}
        ${notesHtml}
        <div class="card-date">Created: ${new Date(data.createdAt).toLocaleDateString()}</div>
        <div class="card-move-btns">
            <button class="move-btn" data-direction="prev" disabled>← Previous</button>
            <button class="move-btn" data-direction="next">Next →</button>
        </div>
    `;

    const cardsContainer = document.querySelector(`.cards[data-status="${status}"]`);
    
    const emptyState = cardsContainer.querySelector(".empty-state");
    if (emptyState) emptyState.remove();
    
    cardsContainer.appendChild(card);
    
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    flashSuccess(card);
    showSaved();
    showToast(`Created "${title}"`, 'success');
    
    logActivity("Created card", title);
    addXP(5, "task_create");
    
    closeForm();
    updateCardCounts();
    loadStats();
});

// Save template from add modal
document.getElementById("addSaveTemplateBtn").addEventListener("click", () => {
    saveTemplateModal.classList.add("open");
});

document.getElementById("addManageTemplatesBtn").addEventListener("click", () => {
    renderTemplateList();
    templateModal?.classList.add("open");
});

// Sortable columns
document.querySelectorAll(".cards").forEach(column => {
    new Sortable(column, {
        group: "kanban",
        animation: 180,
        direction: "vertical",
        ghostClass: "sortable-ghost",
        dragClass: "sortable-drag",
        chosenClass: "sortable-chosen",
        emptyInsertThreshold: 72,
        swapThreshold: 0.68,
        onStart() {
            document.body.classList.add("kanban-dragging");
        },
        onEnd: async evt => {
            try {
                const card = evt.item;
                const title = card.dataset.title;
                const newStatus = evt.to.dataset.status;

                const destEmptyState = evt.to.querySelector(".empty-state");
                if (destEmptyState) {
                    destEmptyState.remove();
                }

                const sourceCards = evt.from.querySelectorAll(".card");
                if (sourceCards.length === 0) {
                    const sourceStatus = evt.from.dataset.status;
                    const emptyState = document.createElement("div");
                    emptyState.className = "empty-state";
                    const emojis = { "To Do": "✨", "Doing": "🚀", "Done": "🎉", "Archive": "📦" };
                    const messages = {
                        "To Do": "Add your first task!",
                        "Doing": "Drag a task here to start",
                        "Done": "Complete tasks to celebrate!",
                        "Archive": "Archived items appear here"
                    };
                    emptyState.innerHTML = `
                    <span class="empty-icon">${emojis[sourceStatus] || "📋"}</span>
                    <span class="empty-text">${messages[sourceStatus] || "No items"}</span>
                `;
                    evt.from.appendChild(emptyState);
                }

                const res = await fetch("/move", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, newStatus })
                });

                const data = await res.json();

                let completedEl = card.querySelector(".completed-date");
                if (data.completedAt) {
                    if (!completedEl) {
                        completedEl = document.createElement("div");
                        completedEl.className = "card-date completed-date";
                        card.appendChild(completedEl);
                    }
                    completedEl.textContent = `Completed: ${data.completedAt}`;
                    flashSuccess(card);
                    triggerConfetti();
                    addXP(25, "task_complete");
                    logActivity("Completed task", title);
                } else if (completedEl) {
                    completedEl.remove();
                }

                logActivity("Moved card", title, `to ${newStatus}`);
                pushUndo({ type: "move", title, fromStatus: evt.from.dataset.status, toStatus: newStatus });

                updateCardCounts();
                loadStats();
                loadBurndown();
            } finally {
                document.body.classList.remove("kanban-dragging");
            }
        }
    });
});


// Quick move buttons
const columnOrder = ["To Do", "Doing", "Done", "Archive"];

document.addEventListener("click", async e => {
    if (!e.target.classList.contains("move-btn")) return;
    
    const card = e.target.closest(".card");
    const sourceCardsContainer = card.closest(".cards");
    const currentColumn = card.closest(".column").dataset.column;
    const direction = e.target.dataset.direction;
    const currentIndex = columnOrder.indexOf(currentColumn);
    
    let newIndex;
    if (direction === "next" && currentIndex < columnOrder.length - 1) {
        newIndex = currentIndex + 1;
    } else if (direction === "prev" && currentIndex > 0) {
        newIndex = currentIndex - 1;
    } else {
        return;
    }
    
    const newStatus = columnOrder[newIndex];
    const title = card.dataset.title;
    
    const res = await fetch("/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, newStatus })
    });
    
    const data = await res.json();
    
    // Move card to new column
    const targetColumn = document.querySelector(`.cards[data-status="${newStatus}"]`);
    
    // Remove empty state in destination column
    const destEmptyState = targetColumn.querySelector(".empty-state");
    if (destEmptyState) destEmptyState.remove();
    
    targetColumn.appendChild(card);
    
    // Show empty state in source column if now empty
    const remainingCards = sourceCardsContainer.querySelectorAll(".card");
    if (remainingCards.length === 0) {
        const emojis = { "To Do": "✨", "Doing": "🚀", "Done": "🎉", "Archive": "📦" };
        const messages = { 
            "To Do": "Add your first task!", 
            "Doing": "Drag a task here to start", 
            "Done": "Complete tasks to celebrate!", 
            "Archive": "Archived items appear here" 
        };
        const emptyState = document.createElement("div");
        emptyState.className = "empty-state";
        emptyState.innerHTML = `
            <span class="empty-icon">${emojis[currentColumn] || "📋"}</span>
            <span class="empty-text">${messages[currentColumn] || "No items"}</span>
        `;
        sourceCardsContainer.appendChild(emptyState);
    }
    
    // Update completed date
    let completedEl = card.querySelector(".completed-date");
    if (data.completedAt) {
        if (!completedEl) {
            completedEl = document.createElement("div");
            completedEl.className = "card-date completed-date";
            card.appendChild(completedEl);
        }
        completedEl.textContent = `Completed: ${data.completedAt}`;
        flashSuccess(card);
        triggerConfetti(); // 🎉 Celebrate completion!
        addXP(25, "task_complete");
        logActivity("Completed task", title);
    } else if (completedEl) {
        completedEl.remove();
    }
    
    logActivity("Moved card", title, `to ${newStatus}`);
    pushUndo({ type: "move", title, fromStatus: currentColumn, toStatus: newStatus });
    
    updateCardCounts();
    loadStats();
    loadBurndown();
});

// Delete confirmation
const deleteModal = document.getElementById("deleteModal");
const deleteCardTitle = document.getElementById("deleteCardTitle");
const deleteCancel = document.getElementById("deleteCancel");
const deleteConfirm = document.getElementById("deleteConfirm");
let cardToDelete = null;

function openDeleteModal(card) {
    cardToDelete = card;
    deleteCardTitle.textContent = cardToDelete.dataset.title;
    deleteModal.classList.add("open");
}

document.addEventListener("click", e => {
    if (!e.target.classList.contains("delete-btn")) return;
    openDeleteModal(e.target.closest(".card"));
});

deleteCancel.addEventListener("click", () => {
    deleteModal.classList.remove("open");
    cardToDelete = null;
});

deleteModal.addEventListener("click", e => {
    if (e.target === deleteModal) {
        deleteModal.classList.remove("open");
        cardToDelete = null;
    }
});

deleteConfirm.addEventListener("click", async () => {
    if (!cardToDelete) return;
    
    const title = cardToDelete.dataset.title;
    const cardsContainer = cardToDelete.closest(".cards");
    const columnStatus = cardsContainer.dataset.status;
    
    const res = await fetch("/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title })
    });

    if (res.ok) {
        logActivity("Deleted card", title);
        pushUndo({ type: "delete", title, data: cardToDelete.dataset });
        
        cardToDelete.remove();
        
        // Show empty state if column is now empty
        const remainingCards = cardsContainer.querySelectorAll(".card");
        if (remainingCards.length === 0) {
            const emojis = { "To Do": "✨", "Doing": "🚀", "Done": "🎉", "Archive": "📦" };
            const messages = { 
                "To Do": "Add your first task!", 
                "Doing": "Drag a task here to start", 
                "Done": "Complete tasks to celebrate!", 
                "Archive": "Archived items appear here" 
            };
            const emptyState = document.createElement("div");
            emptyState.className = "empty-state";
            emptyState.innerHTML = `
                <span class="empty-icon">${emojis[columnStatus] || "📋"}</span>
                <span class="empty-text">${messages[columnStatus] || "No items"}</span>
            `;
            cardsContainer.appendChild(emptyState);
        }
        
        updateCardCounts();
        loadStats();
    }
    
    deleteModal.classList.remove("open");
    cardToDelete = null;
});

// Edit modal
const editModal = document.getElementById("editModal");
const editForm = document.getElementById("editForm");
const editCancel = document.getElementById("editCancel");
let cardToEdit = null;

function openEditModal(card) {
    cardToEdit = card;
    
    editForm.querySelector('[name="originalTitle"]').value = cardToEdit.dataset.title;
    editForm.querySelector('[name="title"]').value = cardToEdit.dataset.title;
    editForm.querySelector('[name="description"]').value = cardToEdit.dataset.description;
    editForm.querySelector('[name="priority"]').value = cardToEdit.dataset.priority || "Medium";
    editForm.querySelector('[name="dueDate"]').value = cardToEdit.dataset.dueDate || "";
    editForm.querySelector('[name="notes"]').value = cardToEdit.dataset.notes || "";
    editForm.querySelector('[name="tags"]').value = cardToEdit.dataset.tags || "";
    
    // Convert subtasks from stored format to newline format for editing
    const subtasksStored = cardToEdit.dataset.subtasks || "";
    const subtasksText = subtasksStored.split('|').map(s => {
        const parts = s.split(':');
        return parts.length > 1 ? parts.slice(1).join(':') : '';
    }).filter(s => s).join('\n');
    editForm.querySelector('[name="subtasks"]').value = subtasksText;
    
    editModal.classList.add("open");
}

document.addEventListener("click", e => {
    if (!e.target.classList.contains("edit-btn")) return;
    openEditModal(e.target.closest(".card"));
});

editCancel.addEventListener("click", () => {
    editModal.classList.remove("open");
    cardToEdit = null;
});

editModal.addEventListener("click", e => {
    if (e.target === editModal) {
        editModal.classList.remove("open");
        cardToEdit = null;
    }
});

editForm.addEventListener("submit", async e => {
    e.preventDefault();
    
    if (!cardToEdit) return;
    
    const formData = new FormData(editForm);
    const updateData = {
        originalTitle: formData.get("originalTitle"),
        title: formData.get("title").trim(),
        description: formData.get("description").trim(),
        priority: formData.get("priority"),
        dueDate: formData.get("dueDate"),
        ahaLink: "",
        notes: formData.get("notes").trim(),
        tags: formData.get("tags") ? formData.get("tags").trim() : "",
        subtasks: formData.get("subtasks") ? formData.get("subtasks").trim() : ""
    };
    
    const res = await fetch("/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updateData)
    });
    
    if (res.ok) {
        const result = await res.json();
        
        // Update the card in the DOM
        cardToEdit.dataset.title = updateData.title;
        cardToEdit.dataset.description = updateData.description;
        cardToEdit.dataset.priority = updateData.priority;
        cardToEdit.dataset.dueDate = updateData.dueDate || "";
        cardToEdit.dataset.clickupLink = "";
        cardToEdit.dataset.notes = updateData.notes;
        cardToEdit.dataset.tags = updateData.tags;
        cardToEdit.dataset.subtasks = result.card.Subtasks || "";
        
        // Rebuild card content
        const _prU = ["High", "Medium", "Low"].includes(updateData.priority) ? updateData.priority : "Medium";
        const priorityBadge = `<span class="priority-badge priority-${_prU.toLowerCase()}">${_prU}</span>`;
        
        let dueDateHtml = "";
        if (updateData.dueDate) {
            const dueDate = new Date(updateData.dueDate);
            const now = new Date();
            const isOverdue = dueDate < now;
            const isDueSoon = !isOverdue && (dueDate - now) < (3 * 24 * 60 * 60 * 1000);
            const dueDateClass = isOverdue ? "overdue" : isDueSoon ? "due-soon" : "on-track";
            dueDateHtml = `<div class="due-date ${dueDateClass}">Due: ${dueDate.toLocaleDateString()}</div>`;
        }
        
        const notesHtml = updateData.notes 
            ? `<div class="notes-indicator" title="${updateData.notes}">Has notes</div>` 
            : "";
        
        // Build tags HTML
        let tagsHtml = "";
        if (updateData.tags) {
            const tagList = updateData.tags.split(',').map(t => t.trim()).filter(t => t);
            if (tagList.length > 0) {
                tagsHtml = `<div class="card-tags">${tagList.map(tag => {
                    const tagClass = ['work','personal','urgent','bug','feature','meeting','research'].includes(tag.toLowerCase()) 
                        ? `tag-${tag.toLowerCase()}` : 'tag-default';
                    return `<span class="tag ${tagClass}">${tag}</span>`;
                }).join('')}</div>`;
            }
        }
        
        // Build subtasks HTML
        let subtasksHtml = "";
        if (result.card.Subtasks) {
            const subtaskList = result.card.Subtasks.split('|').map((s, idx) => {
                const [done, ...textParts] = s.split(':');
                return { done: done === '1', text: textParts.join(':'), idx };
            }).filter(s => s.text);
            if (subtaskList.length > 0) {
                const completedCount = subtaskList.filter(s => s.done).length;
                subtasksHtml = `<div class="subtasks" role="group" aria-label="Subtasks">
                    ${subtaskList.map(s => `<div class="subtask ${s.done ? 'completed' : ''}">
                        <input type="checkbox" ${s.done ? 'checked' : ''} data-subtask-idx="${s.idx}" />
                        <span>${s.text}</span>
                    </div>`).join('')}
                    <div class="subtask-progress">✓ ${completedCount}/${subtaskList.length} complete</div>
                </div>`;
            }
        }
        
        // Keep existing dates and move buttons
        const createdDate = cardToEdit.querySelector(".card-date:not(.completed-date)");
        const completedDate = cardToEdit.querySelector(".completed-date");
        const timeInColumn = cardToEdit.querySelector(".time-in-column");
        const moveBtns = cardToEdit.querySelector(".card-move-btns");
        
        const isPinned = cardToEdit.dataset.pinned === "1";
        const isBlocker = cardToEdit.dataset.blocker === "1";
        const blockerBadge = isBlocker ? '<span class="blocker-badge">🚧 Blocker</span>' : '';
        
        cardToEdit.innerHTML = `
            <div class="card-actions">
                <button class="hidden card-action-btn blocker-btn" title="${isBlocker ? 'Remove blocker' : 'Mark as blocker'}">${isBlocker ? '🚧' : '⚠️'}</button>
                <button class="hidden card-action-btn pin-btn" title="${isPinned ? 'Unpin' : 'Pin to top'}">${isPinned ? '📌' : '📍'}</button>
                <button class="hidden card-action-btn edit-btn" title="Edit">✏️</button>
                <button class="hidden card-action-btn delete-btn" title="Delete">×</button>
            </div>
            ${blockerBadge}
            ${priorityBadge}
            <strong>${updateData.title}</strong>
            <p>${updateData.description}</p>
            ${tagsHtml}
            ${subtasksHtml}
            ${dueDateHtml}
            ${notesHtml}
            ${createdDate ? createdDate.outerHTML : ""}
            ${completedDate ? completedDate.outerHTML : ""}
            ${timeInColumn ? timeInColumn.outerHTML : ""}
            ${moveBtns ? moveBtns.outerHTML : ""}
        `;
        loadStats();
    }
    
    editModal.classList.remove("open");
    cardToEdit = null;
});

// Load stats on page load
loadStats();

// Focus mode button
const focusModeBtn = document.getElementById("focusModeBtn");
if (focusModeBtn) {
    focusModeBtn.addEventListener("click", toggleFocusMode);
}

// Weekly review button
const weeklyReviewBtn = document.getElementById("weeklyReviewBtn");
const reviewModal = document.getElementById("reviewModal");
const reviewClose = document.getElementById("reviewClose");

if (weeklyReviewBtn) {
    weeklyReviewBtn.addEventListener("click", openWeeklyReview);
}
if (reviewClose) {
    reviewClose.addEventListener("click", () => reviewModal.classList.remove("open"));
}
if (reviewModal) {
    reviewModal.addEventListener("click", e => {
        if (e.target === reviewModal) reviewModal.classList.remove("open");
    });
}

let currentReviewData = null;

async function openWeeklyReview() {
    const res = await fetch("/weekly-review");
    const data = await res.json();
    currentReviewData = data;
    
    document.getElementById("reviewCompleted").textContent = data.completedThisWeek.length;
    document.getElementById("reviewQuickWins").textContent = data.quickWinsThisWeek.length;
    document.getElementById("reviewCreated").textContent = data.createdCount;
    document.getElementById("reviewAvgDays").textContent = data.avgDays;
    
    const quickWinsList = document.getElementById("reviewQuickWinsList");
    quickWinsList.innerHTML = data.quickWinsThisWeek.length > 0 
        ? data.quickWinsThisWeek.map(item => `<li><span class="text">🏆 ${item.text}</span><span class="date">${new Date(item.createdAt).toLocaleDateString()}</span></li>`).join('')
        : '<li style="opacity:0.5;text-align:center;">No quick wins this week - add some!</li>';
    
    const completedList = document.getElementById("reviewCompletedList");
    completedList.innerHTML = data.completedThisWeek.length > 0 
        ? data.completedThisWeek.map(item => `<li><span class="text">${item.title}</span><span class="date">${item.completedAt}</span></li>`).join('')
        : '<li style="opacity:0.5;text-align:center;">No tasks completed this week</li>';
    
    const inProgressList = document.getElementById("reviewInProgressList");
    inProgressList.innerHTML = data.inProgress.length > 0 
        ? data.inProgress.map(item => `<li><span class="text">${item.title}</span>${item.dueDate ? `<span class="date">Due: ${new Date(item.dueDate).toLocaleDateString()}</span>` : ''}</li>`).join('')
        : '<li style="opacity:0.5;text-align:center;">No items in progress</li>';
    
    const overdueList = document.getElementById("reviewOverdueList");
    overdueList.innerHTML = data.overdue.length > 0 
        ? data.overdue.map(item => `<li style="background:#742a2a;"><span class="text">${item.title}</span><span class="date">Due: ${new Date(item.dueDate).toLocaleDateString()}</span></li>`).join('')
        : '<li style="opacity:0.5;text-align:center;">No overdue items 🎉</li>';
    
    reviewModal.classList.add("open");
}

// Export weekly review to text
const reviewExport = document.getElementById("reviewExport");
if (reviewExport) {
    reviewExport.addEventListener("click", () => {
        if (!currentReviewData) return;
        
        const now = new Date();
        const weekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
        
        let text = `WEEKLY REVIEW\n`;
        text += `${weekAgo.toLocaleDateString()} - ${now.toLocaleDateString()}\n`;
        text += `${'='.repeat(50)}\n\n`;
        
        text += `SUMMARY\n`;
        text += `-`.repeat(30) + `\n`;
        text += `Tasks Completed: ${currentReviewData.completedThisWeek.length}\n`;
        text += `Quick Wins: ${currentReviewData.quickWinsThisWeek.length}\n`;
        text += `Tasks Created: ${currentReviewData.createdCount}\n`;
        text += `Avg Days to Complete: ${currentReviewData.avgDays}\n\n`;
        
        if (currentReviewData.quickWinsThisWeek.length > 0) {
            text += `🏆 QUICK WINS\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.quickWinsThisWeek.forEach(item => {
                text += `• ${item.text} (${new Date(item.createdAt).toLocaleDateString()})\n`;
            });
            text += `\n`;
        }
        
        if (currentReviewData.completedThisWeek.length > 0) {
            text += `✅ COMPLETED TASKS\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.completedThisWeek.forEach(item => {
                text += `• ${item.title} (${item.completedAt})\n`;
            });
            text += `\n`;
        }
        
        if (currentReviewData.inProgress.length > 0) {
            text += `🔨 IN PROGRESS\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.inProgress.forEach(item => {
                text += `• ${item.title}${item.dueDate ? ` (Due: ${new Date(item.dueDate).toLocaleDateString()})` : ''}\n`;
            });
            text += `\n`;
        }
        
        if (currentReviewData.overdue.length > 0) {
            text += `🚨 OVERDUE\n`;
            text += `-`.repeat(30) + `\n`;
            currentReviewData.overdue.forEach(item => {
                text += `• ${item.title} (Due: ${new Date(item.dueDate).toLocaleDateString()})\n`;
            });
            text += `\n`;
        }
        
        // Save to weekly_review directory on server
        const filename = `weekly-review-${now.toISOString().split('T')[0]}.txt`;
        
        fetch("/save-review", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: text, filename })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast(`Weekly review saved to weekly_review/${filename}`, 'success');
            }
        })
        .catch(err => {
            console.error("Error saving review:", err);
            showToast("Error saving review", 'error');
        });
    });
}

// Quick Win modal
const quickWinBtn = document.getElementById("quickWinBtn");
const quickWinModal = document.getElementById("quickWinModal");
const quickWinForm = document.getElementById("quickWinForm");
const quickWinCancel = document.getElementById("quickWinCancel");

if (quickWinBtn) {
    quickWinBtn.addEventListener("click", openQuickWinModal);
}
if (quickWinCancel) {
    quickWinCancel.addEventListener("click", () => quickWinModal.classList.remove("open"));
}
if (quickWinModal) {
    quickWinModal.addEventListener("click", e => {
        if (e.target === quickWinModal) quickWinModal.classList.remove("open");
    });
}

async function openQuickWinModal() {
    await loadRecentQuickWins();
    quickWinModal.classList.add("open");
    quickWinForm.querySelector("textarea").focus();
}

async function loadRecentQuickWins() {
    const res = await fetch("/quick-wins");
    const wins = await res.json();
    
    const list = document.getElementById("recentQuickWins");
    list.innerHTML = wins.length > 0 
        ? wins.map(w => `<li>
            <span class="text">🏆 ${w.Text}</span>
            <span class="date">${new Date(w.CreatedAt).toLocaleDateString()}</span>
            <button class="delete-win" data-id="${w.ID}" title="Delete">×</button>
        </li>`).join('')
        : '<li style="opacity:0.5;text-align:center;">No quick wins yet this week</li>';
}

if (quickWinForm) {
    quickWinForm.addEventListener("submit", async e => {
        e.preventDefault();
        
        const text = quickWinForm.querySelector("textarea").value.trim();
        if (!text) return;
        
        await fetch("/quick-wins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text })
        });
        
        quickWinForm.reset();
        await loadRecentQuickWins();
    });
}

// Delete quick win
document.addEventListener("click", async e => {
    if (!e.target.classList.contains("delete-win")) return;
    
    const id = e.target.dataset.id;
    await fetch(`/quick-wins/${id}`, { method: "DELETE" });
    await loadRecentQuickWins();
});

// Subtask checkbox handling
document.addEventListener("change", async e => {
    if (!e.target.matches('.subtask input[type="checkbox"]')) return;
    
    const card = e.target.closest(".card");
    const title = card.dataset.title;
    const subtaskIndex = parseInt(e.target.dataset.subtaskIdx);
    const completed = e.target.checked;
    
    await fetch("/subtask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, subtaskIndex, completed })
    });
    
    // Update visual state
    const subtaskDiv = e.target.closest(".subtask");
    subtaskDiv.classList.toggle("completed", completed);
    
    // Update progress
    const subtasks = card.querySelectorAll(".subtask:not(.subtask-progress)");
    const completedCount = card.querySelectorAll(".subtask.completed").length;
    const progressEl = card.querySelector(".subtask-progress");
    if (progressEl) {
        progressEl.textContent = `✓ ${completedCount}/${subtasks.length} complete`;
    }
});

// Keyboard shortcuts
document.addEventListener("keydown", e => {
    // Don't trigger shortcuts when typing in inputs
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") {
        // Escape to blur input and close form
        if (e.key === "Escape") {
            e.target.blur();
            closeForm();
        }
        return;
    }
    
    // Ctrl+N or Cmd+N to add new card
    if ((e.ctrlKey || e.metaKey) && e.key === "n") {
        e.preventDefault();
        openForm();
    }
    
    // / to focus search
    if (e.key === "/") {
        e.preventDefault();
        searchInput.focus();
    }
    
    // Escape to close modals
    if (e.key === "Escape") {
        closeForm();
        editModal.classList.remove("open");
        deleteModal.classList.remove("open");
        if (reviewModal) reviewModal.classList.remove("open");
        if (quickWinModal) quickWinModal.classList.remove("open");
        cardToEdit = null;
        cardToDelete = null;
    }
    
    // F to toggle focus mode
    if (e.key === "f" || e.key === "F") {
        toggleFocusMode();
    }
});

// ============================================
// MOBILE ENHANCEMENTS
// ============================================

const isMobile = () => window.innerWidth <= 768;
// columnOrder is already defined earlier in the file

// Mobile column tabs and swipe navigation
function initMobileNavigation() {
    if (!isMobile()) return;
    
    const board = document.querySelector(".board");
    const columns = document.querySelectorAll(".column");
    
    // Create column tabs container if it doesn't exist
    let tabsContainer = document.querySelector(".mobile-column-tabs");
    if (!tabsContainer) {
        tabsContainer = document.createElement("div");
        tabsContainer.className = "mobile-column-tabs";
        
        // Insert after stats panel or before board
        const statsPanel = document.querySelector(".stats-panel");
        if (statsPanel && statsPanel.nextSibling) {
            statsPanel.parentNode.insertBefore(tabsContainer, statsPanel.nextSibling);
        } else {
            board.parentNode.insertBefore(tabsContainer, board);
        }
        
        // Create tabs for each column
        columns.forEach((col, idx) => {
            const columnName = col.dataset.column;
            const cardCount = col.querySelectorAll(".card").length;
            
            const tab = document.createElement("button");
            tab.className = "mobile-column-tab" + (idx === 0 ? " active" : "");
            tab.dataset.column = columnName;
            
            // Short names for mobile tabs
            const shortNames = {
                "To Do": "To Do",
                "Doing": "Doing", 
                "Done": "Done",
                "Archive": "Archive"
            };
            tab.innerHTML = `${shortNames[columnName] || columnName}<span class="tab-count">${cardCount}</span>`;
            
            tab.addEventListener("click", () => {
                setActiveColumn(columnName);
            });
            
            tabsContainer.appendChild(tab);
        });
    }
    
    // Add mobile-view class to board
    board.classList.add("mobile-view");
    
    // Set first column as active
    if (!document.querySelector(".column.active")) {
        columns[0]?.classList.add("active");
    }
    
    // Add floating action button
    let fab = document.querySelector(".fab-add");
    if (!fab) {
        fab = document.createElement("button");
        fab.className = "fab-add";
        fab.innerHTML = "+";
        fab.setAttribute("aria-label", "Add new card");
        fab.addEventListener("click", openForm);
        document.body.appendChild(fab);
    }
}

function setActiveColumn(columnName) {
    const columns = document.querySelectorAll(".column");
    const tabs = document.querySelectorAll(".mobile-column-tab");
    
    columns.forEach(col => {
        col.classList.toggle("active", col.dataset.column === columnName);
    });
    
    tabs.forEach(tab => {
        tab.classList.toggle("active", tab.dataset.column === columnName);
    });
    
    // Scroll to top of column
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateMobileTabCounts() {
    const tabs = document.querySelectorAll(".mobile-column-tab");
    tabs.forEach(tab => {
        const columnName = tab.dataset.column;
        const column = document.querySelector(`.column[data-column="${columnName}"]`);
        const count = column?.querySelectorAll(".card").length || 0;
        const countEl = tab.querySelector(".tab-count");
        if (countEl) countEl.textContent = count;
    });
}

// Swipe gesture handling
function initSwipeGestures() {
    if (!isMobile()) return;
    
    const cards = document.querySelectorAll(".card");
    
    cards.forEach(card => {
        let startX = 0;
        let startY = 0;
        let currentX = 0;
        let isDragging = false;
        let isHorizontalSwipe = false;
        
        const onTouchStart = (e) => {
            if (e.target.closest("button, input, a, .subtasks")) return;
            
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
            isDragging = true;
            isHorizontalSwipe = false;
            card.style.transition = "none";
        };
        
        const onTouchMove = (e) => {
            if (!isDragging) return;
            
            currentX = e.touches[0].clientX;
            const currentY = e.touches[0].clientY;
            const diffX = currentX - startX;
            const diffY = currentY - startY;
            
            // Determine if this is a horizontal swipe
            if (!isHorizontalSwipe && Math.abs(diffX) > 10) {
                isHorizontalSwipe = Math.abs(diffX) > Math.abs(diffY) * 1.5;
            }
            
            if (!isHorizontalSwipe) return;
            
            e.preventDefault();
            
            // Limit swipe distance
            const maxSwipe = 80;
            const clampedDiff = Math.max(-maxSwipe, Math.min(maxSwipe, diffX));
            
            card.style.transform = `translateX(${clampedDiff}px)`;
            
            // Add visual feedback
            card.classList.remove("swiping-left", "swiping-right");
            if (clampedDiff > 30) {
                card.classList.add("swiping-right");
            } else if (clampedDiff < -30) {
                card.classList.add("swiping-left");
            }
        };
        
        const onTouchEnd = async () => {
            if (!isDragging) return;
            isDragging = false;
            
            const diffX = currentX - startX;
            card.style.transition = "transform 0.2s ease-out";
            card.style.transform = "";
            card.classList.remove("swiping-left", "swiping-right");
            
            if (!isHorizontalSwipe) return;
            
            const currentColumn = card.closest(".column")?.dataset.column;
            const currentIndex = columnOrder.indexOf(currentColumn);
            
            if (Math.abs(diffX) > 60) {
                let newIndex;
                let direction;
                
                if (diffX > 0 && currentIndex > 0) {
                    // Swipe right = move to previous column
                    newIndex = currentIndex - 1;
                    direction = "prev";
                } else if (diffX < 0 && currentIndex < columnOrder.length - 1) {
                    // Swipe left = move to next column
                    newIndex = currentIndex + 1;
                    direction = "next";
                }
                
                if (newIndex !== undefined) {
                    const newStatus = columnOrder[newIndex];
                    const title = card.dataset.title;
                    
                    // Animate card out
                    card.style.transition = "transform 0.3s ease-out, opacity 0.3s ease-out";
                    card.style.transform = `translateX(${diffX > 0 ? "100%" : "-100%"})`;
                    card.style.opacity = "0";
                    
                    // Move card via API
                    try {
                        const res = await fetch("/move", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ title, newStatus })
                        });
                        
                        if (res.ok) {
                            const data = await res.json();
                            
                            // Move card to new column in DOM
                            setTimeout(() => {
                                const targetColumn = document.querySelector(`.cards[data-status="${newStatus}"]`);
                                if (targetColumn) {
                                    card.style.transform = "";
                                    card.style.opacity = "";
                                    card.style.transition = "";
                                    targetColumn.appendChild(card);
                                    
                                    // Update move buttons
                                    const prevBtn = card.querySelector('.move-btn[data-direction="prev"]');
                                    const nextBtn = card.querySelector('.move-btn[data-direction="next"]');
                                    if (prevBtn) prevBtn.disabled = newIndex === 0;
                                    if (nextBtn) nextBtn.disabled = newIndex === columnOrder.length - 1;
                                    
                                    // Handle completion
                                    if (newStatus === "Done" && data.completedAt) {
                                        flashSuccess(card);
                                        triggerConfetti();
                                        addXP(25, "task_complete");
                                        logActivity("Completed task", title);
                                    }
                                    
                                    updateCardCounts();
                                    updateMobileTabCounts();
                                    loadStats();
                                    
                                    showToast(`Moved to ${newStatus}`, "success");
                                }
                            }, 300);
                        }
                    } catch (error) {
                        console.error("Failed to move card:", error);
                        card.style.transform = "";
                        card.style.opacity = "";
                        showToast("Failed to move card", "error");
                    }
                }
            }
        };
        
        card.addEventListener("touchstart", onTouchStart, { passive: true });
        card.addEventListener("touchmove", onTouchMove, { passive: false });
        card.addEventListener("touchend", onTouchEnd);
    });
}

// Swipe between columns (on empty areas)
function initColumnSwipe() {
    if (!isMobile()) return;
    
    const board = document.querySelector(".board");
    let startX = 0;
    let isColumnSwipe = false;
    
    board.addEventListener("touchstart", (e) => {
        if (e.target.closest(".card")) return;
        startX = e.touches[0].clientX;
        isColumnSwipe = true;
    }, { passive: true });
    
    board.addEventListener("touchend", (e) => {
        if (!isColumnSwipe) return;
        isColumnSwipe = false;
        
        const endX = e.changedTouches[0].clientX;
        const diffX = endX - startX;
        
        if (Math.abs(diffX) < 80) return;
        
        const activeColumn = document.querySelector(".column.active");
        if (!activeColumn) return;
        
        const currentIndex = columnOrder.indexOf(activeColumn.dataset.column);
        let newIndex;
        
        if (diffX > 0 && currentIndex > 0) {
            newIndex = currentIndex - 1;
        } else if (diffX < 0 && currentIndex < columnOrder.length - 1) {
            newIndex = currentIndex + 1;
        }
        
        if (newIndex !== undefined) {
            setActiveColumn(columnOrder[newIndex]);
        }
    });
}

// Cleanup mobile elements on resize
function handleResize() {
    const wasMobile = document.querySelector(".board.mobile-view");
    const nowMobile = isMobile();
    
    if (nowMobile && !wasMobile) {
        initMobileNavigation();
        initSwipeGestures();
        initColumnSwipe();
    } else if (!nowMobile && wasMobile) {
        // Remove mobile-specific elements
        document.querySelector(".mobile-column-tabs")?.remove();
        document.querySelector(".fab-add")?.remove();
        document.querySelector(".board")?.classList.remove("mobile-view");
        document.querySelectorAll(".column").forEach(col => col.classList.remove("active"));
    }
}

// Initialize mobile features
if (isMobile()) {
    initMobileNavigation();
    initSwipeGestures();
    initColumnSwipe();
}

window.addEventListener("resize", handleResize);

// Re-init swipe gestures when cards are added dynamically
const originalUpdateCardCounts = updateCardCounts;
updateCardCounts = function() {
    originalUpdateCardCounts();
    updateMobileTabCounts();
};
