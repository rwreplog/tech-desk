/** Read-only reporting: stats, burndown, heatmap, weekly review/digest, standup. */
const express = require("express");
const { isDoingStatus } = require("../lib/columns");
const path = require("path");
const fs = require("fs");
const { ROOT } = require("../paths");
const { cardOps, startOfWorkWeekLocal, quickWinOps } = require("../db");
const { normalizeCardStatus, isActiveKanbanRow, activeDaysInColumnFromRow, deskToday } = require("../lib/cards");

const { parseSlot } = require("../lib/day-plan");

const router = express.Router();

/** Card id for rows that can open the card; archived cards are not on the board. */
const openId = (r) => (normalizeCardStatus(r.Status) === "Archive" ? null : r.ID);

router.get("/activity-heatmap", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const weeks = req.query.weeks === "52" ? 52 : 26;
    const rows = cardOps.getAll();
    const wins = quickWinOps.getAll();
    const counts = {};
    const details = {};

    function dayKey(isoOrDate) {
        const d = new Date(isoOrDate);
        if (Number.isNaN(d.getTime())) return null;
        const y = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, "0");
        const da = String(d.getDate()).padStart(2, "0");
        return `${y}-${mo}-${da}`;
    }

    function bump(isoOrDate, bucket, title) {
        const key = dayKey(isoOrDate);
        if (!key) return;
        counts[key] = (counts[key] || 0) + 1;
        if (!details[key]) details[key] = { completions: [], wins: [] };
        const label = String(title || "").trim() || (bucket === "wins" ? "Quick win" : "Completed card");
        details[key][bucket].push(label);
    }

    rows.forEach((r) => {
        if (r.CompletedAt) bump(r.CompletedAt, "completions", r.Title);
    });
    wins.forEach((w) => {
        if (w.CreatedAt) bump(w.CreatedAt, "wins", w.Text);
    });

    res.json({ weeks, counts, details });
});

router.get("/stats", (req, res) => {
    const rows = cardOps.getAll();
    const now = new Date();
    const weekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const stats = {
        total: rows.filter(isActiveKanbanRow).length,
        toDo: rows.filter((r) => normalizeCardStatus(r.Status) === "To Do").length,
        doing: rows.filter((r) => isDoingStatus(r.Status)).length,
        done: rows.filter((r) => normalizeCardStatus(r.Status) === "Done").length,
        archived: rows.filter((r) => normalizeCardStatus(r.Status) === "Archive").length,
        completedThisWeek: rows.filter((r) => {
            if (!r.CompletedAt) return false;
            return new Date(r.CompletedAt) >= weekAgo;
        }).length,
        overdue: rows.filter((r) => {
            const st = normalizeCardStatus(r.Status);
            if (!r.DueDate || st === "Done" || st === "Archive") return false;
            return String(r.DueDate).slice(0, 10) < deskToday(); // due today isn't overdue yet
        }).length
    };

    const completedItems = rows.filter((r) => r.CompletedAt && r.CreatedAt);
    if (completedItems.length > 0) {
        const totalDays = completedItems.reduce((sum, r) => {
            const created = new Date(r.CreatedAt);
            const completed = new Date(r.CompletedAt);
            return sum + (completed - created) / (1000 * 60 * 60 * 24);
        }, 0);
        stats.avgCompletionDays = Math.round((totalDays / completedItems.length) * 10) / 10;
    } else {
        stats.avgCompletionDays = 0;
    }

    res.json(stats);
});

router.get("/burndown", (req, res) => {
    const rows = cardOps.getAll();
    const days = 14;
    const out = [];
    const now = new Date();

    for (let i = days - 1; i >= 0; i--) {
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        end.setDate(end.getDate() - i);
        const endMs = end.getTime();
        let remaining = 0;
        let completed = 0;

        rows.forEach((r) => {
            const createdMs = r.CreatedAt ? new Date(r.CreatedAt).getTime() : NaN;
            if (!Number.isFinite(createdMs) || createdMs > endMs) return;

            const completedMs = r.CompletedAt ? new Date(r.CompletedAt).getTime() : NaN;
            if (Number.isFinite(completedMs) && completedMs <= endMs) {
                completed += 1;
            } else if (normalizeCardStatus(r.Status) !== "Archive") {
                remaining += 1;
            }
        });

        out.push({
            date: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`,
            remaining,
            completed,
            openCards: [],
            completedOnDay: []
        });
        const dayEntry = out[out.length - 1];
        const dayStart = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
        const dayEnd = endMs;

        rows.forEach((r) => {
            const createdMs = r.CreatedAt ? new Date(r.CreatedAt).getTime() : NaN;
            if (!Number.isFinite(createdMs) || createdMs > endMs) return;

            const completedMs = r.CompletedAt ? new Date(r.CompletedAt).getTime() : NaN;
            const title = String(r.Title || "").trim();
            if (!title) return;

            if (Number.isFinite(completedMs) && completedMs <= endMs) {
                if (completedMs >= dayStart && completedMs <= dayEnd) {
                    dayEntry.completedOnDay.push(title);
                }
            } else if (normalizeCardStatus(r.Status) !== "Archive") {
                dayEntry.openCards.push(title);
            }
        });
    }

    res.json(
        out.map(({ date, remaining, completed, openCards, completedOnDay }) => ({
            date,
            remaining,
            completed,
            openCards,
            completedOnDay
        }))
    );
});

// Weekly review
router.get("/weekly-review", (req, res) => {
    const rows = cardOps.getAll();
    const wins = quickWinOps.getThisWeek();
    const now = new Date();
    const weekStart = startOfWorkWeekLocal(now);

    const completedThisWeek = rows
        .filter((r) => {
            if (!r.CompletedAt) return false;
            return new Date(r.CompletedAt) >= weekStart;
        })
        .map((r) => ({ id: openId(r), title: r.Title, completedAt: r.CompletedAt, priority: r.Priority }));

    const quickWinsThisWeek = wins.map((w) => ({ id: w.ID, text: w.Text, createdAt: w.CreatedAt }));

    const createdThisWeek = rows.filter((r) => {
        if (!r.CreatedAt) return false;
        return new Date(r.CreatedAt) >= weekStart;
    });

    const inProgress = rows
        .filter((r) => isDoingStatus(r.Status))
        .map((r) => ({ id: openId(r), title: r.Title, dueDate: r.DueDate, priority: r.Priority }));

    const agingInDoing = rows
        .filter((r) => isDoingStatus(r.Status))
        .map((r) => {
            const days = activeDaysInColumnFromRow(r);
            return {
                id: openId(r),
                title: r.Title,
                days,
                priority: r.Priority || "Medium",
                dueDate: r.DueDate || "",
                stale: days >= 14,
                aging: days >= 7
            };
        })
        .filter((x) => x.aging)
        .sort((a, b) => b.days - a.days);

    const overdue = rows
        .filter((r) => {
            if (!r.DueDate || r.Status === "Done" || r.Status === "Archive") return false;
            return String(r.DueDate).slice(0, 10) < deskToday(); // due today isn't overdue yet
        })
        .map((r) => ({ id: openId(r), title: r.Title, dueDate: r.DueDate, status: r.Status }));

    let avgDays = 0;
    const completedWithDates = rows.filter((r) => r.CompletedAt && r.CreatedAt && new Date(r.CompletedAt) >= weekStart);
    if (completedWithDates.length > 0) {
        const totalDays = completedWithDates.reduce((sum, r) => {
            return sum + (new Date(r.CompletedAt) - new Date(r.CreatedAt)) / (1000 * 60 * 60 * 24);
        }, 0);
        avgDays = Math.round((totalDays / completedWithDates.length) * 10) / 10;
    }

    res.json({
        weekStart: weekStart.toISOString(),
        weekEnd: now.toISOString(),
        completedThisWeek,
        quickWinsThisWeek,
        createdCount: createdThisWeek.length,
        inProgress,
        agingInDoing,
        overdue,
        avgDays
    });
});

router.get("/standup", (req, res) => {
    const rows = cardOps.getAll();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const completedYesterday = rows
        .filter((r) => {
            if (!r.CompletedAt) return false;
            const completed = new Date(r.CompletedAt);
            const completedDate = new Date(completed.getFullYear(), completed.getMonth(), completed.getDate());
            return completedDate.getTime() === yesterday.getTime();
        })
        .map((r) => ({ id: openId(r), title: r.Title, priority: r.Priority }));

    const inProgress = rows
        .filter((r) => isDoingStatus(r.Status))
        .map((r) => ({ id: openId(r), title: r.Title, priority: r.Priority, dueDate: r.DueDate }));

    const blockers = rows
        .filter((r) => {
            if (r.Status === "Done" || r.Status === "Archive") return false;
            if (r.IsBlocker == 1) return true;
            if (!r.DueDate) return false;
            const parts = String(r.DueDate).split("-");
            if (parts.length !== 3) return false;
            const dueDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
            return dueDate < today;
        })
        .map((r) => ({
            id: openId(r),
            title: r.Title,
            dueDate: r.DueDate,
            status: r.Status,
            isExplicitBlocker: r.IsBlocker == 1
        }));

    // Planned for today (starred on the board), open or already done today
    const todayStr = deskToday();
    const planned = rows
        .filter((r) => r.TodayDate === todayStr && r.Status !== "Archive")
        .map((r) => ({
            id: r.ID,
            title: r.Title,
            priority: r.Priority,
            status: normalizeCardStatus(r.Status),
            done: r.Status === "Done",
            slot: parseSlot(r.TodaySlot)
        }));

    res.json({ yesterday: completedYesterday, today: inProgress, blockers, planned });
});

// Save weekly review
router.post("/save-review", (req, res) => {
    const { content, filename } = req.body;

    if (!content || !filename) {
        return res.status(400).json({ error: "Missing content or filename" });
    }

    const reviewDir = path.join(ROOT, "weekly_review");
    if (!fs.existsSync(reviewDir)) {
        fs.mkdirSync(reviewDir, { recursive: true });
    }

    // Only a plain .txt/.md name inside weekly_review/ — never a client-supplied path.
    const safeName = path.basename(String(filename));
    if (safeName !== String(filename) || !/^[\w.-]+\.(txt|md)$/.test(safeName)) {
        return res.status(400).json({ error: "Invalid filename" });
    }
    const filePath = path.join(reviewDir, safeName);

    try {
        fs.writeFileSync(filePath, content, "utf8");
        res.json({ success: true, path: filePath });
    } catch (error) {
        res.status(500).json({ error: "Error saving file: " + error.message });
    }
});

module.exports = router;
