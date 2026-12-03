/** Read-only reporting: stats, weekly review/digest, standup. */
const express = require("express");
const { isDoingStatus } = require("../lib/columns");
const path = require("path");
const fs = require("fs");
const { ROOT } = require("../paths");
const { cardOps, startOfWorkWeekLocal, quickWinOps, deskFileOps, calendarEventOps } = require("../db");
const {
    normalizeCardStatus,
    isActiveKanbanRow,
    activeDaysInColumnFromRow,
    deskToday,
    isSnoozeActiveOnCard
} = require("../lib/cards");
const { weekStarts } = require("../lib/week-plan");

const { parseSlot } = require("../lib/day-plan");

const router = express.Router();

/** Card id for rows that can open the card; archived cards are not on the board. */
const openId = (r) => (normalizeCardStatus(r.Status) === "Archive" ? null : r.ID);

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

const STALE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Next week's due cards and calendar, cards that need a decision, and notes touched this week. */
function lookAhead(rows, weekStart) {
    const { nextWeek: start } = weekStarts();
    const [y, m, d] = start.split("-").map(Number);
    const end = new Date(Date.UTC(y, m - 1, d + 6)).toISOString().slice(0, 10);
    const inNextWeek = (ymd) => ymd && ymd >= start && ymd <= end;

    const open = rows.filter((r) => isActiveKanbanRow(r) && normalizeCardStatus(r.Status) !== "Done");
    const due = open
        .filter((r) => inNextWeek(String(r.DueDate || "").slice(0, 10)))
        .map((r) => ({
            id: r.ID,
            title: r.Title,
            dueDate: String(r.DueDate).slice(0, 10),
            status: normalizeCardStatus(r.Status)
        }))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const events = calendarEventOps
        .getAll()
        .filter((e) => {
            const s = String(e.StartDate || "").slice(0, 10);
            const f = String(e.EndDate || e.StartDate || "").slice(0, 10);
            return s && s <= end && f >= start;
        })
        .map((e) => ({
            id: e.ID,
            title: e.Title || "",
            person: e.PersonName || "",
            type: e.EventType || "event",
            startDate: String(e.StartDate).slice(0, 10),
            endDate: String(e.EndDate || e.StartDate).slice(0, 10)
        }));

    const now = Date.now();
    const cleanup = open
        .filter((r) => !isSnoozeActiveOnCard(r))
        .map((r) => {
            const parked = r.IsParked == 1 || r.IsParked === "1";
            const status = normalizeCardStatus(r.Status);
            if (parked) {
                const t = new Date(r.ParkedAt).getTime();
                const days = Number.isFinite(t) ? Math.floor((now - t) / DAY_MS) : 0;
                return { id: r.ID, title: r.Title, status, days, reason: "parked" };
            }
            if (status !== "To Do") return null;
            return { id: r.ID, title: r.Title, status, days: activeDaysInColumnFromRow(r), reason: "untouched" };
        })
        .filter((c) => c && c.days >= STALE_DAYS)
        .sort((a, b) => b.days - a.days)
        .slice(0, 12);

    const notesThisWeek = deskFileOps
        .getAll()
        .filter(
            (n) =>
                String(n.Title || "")
                    .trim()
                    .toLowerCase() !== "scratchpad"
        )
        .filter((n) => n.UpdatedAt && new Date(n.UpdatedAt) >= weekStart)
        .sort((a, b) => String(b.UpdatedAt).localeCompare(String(a.UpdatedAt)))
        .slice(0, 10)
        .map((n) => ({ id: n.ID, title: n.Title, folder: n.Folder || "", updatedAt: n.UpdatedAt }));

    return { nextWeek: { start, end, due, events }, cleanup, notesThisWeek };
}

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
        .map((r) => ({
            id: openId(r),
            title: r.Title,
            completedAt: r.CompletedAt,
            priority: r.Priority,
            labels: String(r.Labels || "")
                .split(",")
                .map((l) => l.trim())
                .filter(Boolean)
        }));

    // Last week, for "3 more than last week"
    const lastWeekStart = new Date(weekStart);
    lastWeekStart.setDate(lastWeekStart.getDate() - 7);
    const completedLastWeek = rows.filter((r) => {
        if (!r.CompletedAt) return false;
        const t = new Date(r.CompletedAt);
        return t >= lastWeekStart && t < weekStart;
    }).length;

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
        ...lookAhead(rows, weekStart),
        completedLastWeek,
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
