/** XP, levels, achievements and the activity log. */
const express = require("express");
const { userStatsOps, activityOps } = require("../db");

const router = express.Router();

// User stats
const ACHIEVEMENTS = [
    { id: "first_task", name: "First Steps", desc: "Complete your first task", icon: "crosshair", check: (s) => s.TotalCompleted >= 1 },
    { id: "ten_tasks", name: "Getting Things Done", desc: "Complete 10 tasks", icon: "check-circle-2", check: (s) => s.TotalCompleted >= 10 },
    { id: "fifty_tasks", name: "Productivity Pro", desc: "Complete 50 tasks", icon: "rocket", check: (s) => s.TotalCompleted >= 50 },
    { id: "hundred_tasks", name: "Centurion", desc: "Complete 100 tasks", icon: "infinity", check: (s) => s.TotalCompleted >= 100 },
    { id: "streak_3", name: "On a Roll", desc: "3-day streak", icon: "flame", check: (s) => s.Streak >= 3 },
    { id: "streak_7", name: "Week Warrior", desc: "7-day streak", icon: "zap", check: (s) => s.Streak >= 7 },
    { id: "streak_30", name: "Unstoppable", desc: "30-day streak", icon: "crown", check: (s) => s.Streak >= 30 },
    { id: "level_5", name: "Rising Star", desc: "Reach level 5", icon: "star", check: (s) => calculateLevel(s.XP || 0).level >= 5 },
    { id: "level_10", name: "Veteran", desc: "Reach level 10", icon: "trophy", check: (s) => calculateLevel(s.XP || 0).level >= 10 }
];

function calculateLevel(xp) {
    let level = 1;
    let xpNeeded = 100;
    let totalXpNeeded = 0;
    while (xp >= totalXpNeeded + xpNeeded) {
        totalXpNeeded += xpNeeded;
        level++;
        xpNeeded = 100 + (level - 1) * 50;
    }
    return { level, currentXp: xp - totalXpNeeded, xpToNextLevel: xpNeeded };
}

router.get("/user-stats", (req, res) => {
    const stats = userStatsOps.get();
    const levelInfo = calculateLevel(stats.XP || 0);
    const unlockedAchievements = stats.Achievements ? String(stats.Achievements).split(",") : [];

    res.json({
        streak: stats.Streak || 0,
        xp: stats.XP || 0,
        level: levelInfo.level,
        currentXp: levelInfo.currentXp,
        xpToNextLevel: levelInfo.xpToNextLevel,
        totalCompleted: stats.TotalCompleted || 0,
        achievements: ACHIEVEMENTS.map(a => ({
            id: a.id, name: a.name, desc: a.desc, icon: a.icon,
            unlocked: unlockedAchievements.includes(a.id)
        }))
    });
});

router.post("/add-xp", (req, res) => {
    const { amount, reason } = req.body;
    const stats = userStatsOps.get();

    const today = new Date().toDateString();
    const lastCompletion = stats.LastCompletionDate || "";

    let newStreak = stats.Streak || 0;
    if (lastCompletion) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        if (lastCompletion === yesterday.toDateString()) {
            newStreak = (stats.Streak || 0) + 1;
        } else if (lastCompletion !== today) {
            newStreak = 1;
        }
    } else {
        newStreak = 1;
    }

    const newXp = (stats.XP || 0) + amount;
    const newTotalCompleted = reason === "task_complete" ? (stats.TotalCompleted || 0) + 1 : stats.TotalCompleted || 0;

    const updatedStats = {
        Streak: newStreak,
        XP: newXp,
        Level: calculateLevel(newXp).level,
        LastCompletionDate: today,
        TotalCompleted: newTotalCompleted,
        Achievements: stats.Achievements || ""
    };

    // Check achievements
    const unlockedAchievements = updatedStats.Achievements ? String(updatedStats.Achievements).split(",").filter(a => a) : [];
    const newAchievements = [];

    ACHIEVEMENTS.forEach(a => {
        if (!unlockedAchievements.includes(a.id) && a.check(updatedStats)) {
            unlockedAchievements.push(a.id);
            newAchievements.push({ id: a.id, name: a.name, desc: a.desc, icon: a.icon });
        }
    });

    updatedStats.Achievements = unlockedAchievements.join(",");

    userStatsOps.update({
        streak: updatedStats.Streak,
        xp: updatedStats.XP,
        level: updatedStats.Level,
        last_completion_date: updatedStats.LastCompletionDate,
        total_completed: updatedStats.TotalCompleted,
        achievements: updatedStats.Achievements
    });

    const levelInfo = calculateLevel(newXp);

    res.json({
        streak: newStreak,
        xp: newXp,
        level: levelInfo.level,
        currentXp: levelInfo.currentXp,
        xpToNextLevel: levelInfo.xpToNextLevel,
        newAchievements
    });
});

// Activity log
router.get("/activity-log", (req, res) => {
    const logs = activityOps.getRecent();
    res.json(logs.map(l => ({
        ID: l.ID,
        Action: l.Action,
        CardTitle: l.CardTitle,
        Details: l.Details,
        Timestamp: l.Timestamp
    })));
});

router.post("/activity-log", (req, res) => {
    const { action, cardTitle, details } = req.body;

    activityOps.create({
        action,
        card_title: cardTitle || "",
        details: details || "",
        timestamp: new Date().toISOString()
    });

    res.json({ success: true });
});

module.exports = router;
