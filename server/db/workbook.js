/** Excel workbook access: load (creating missing sheets), save, and sheet helpers. */
const xlsx = require('xlsx');
const fs = require('fs');

const { DATA_FILE: EXCEL_FILE } = require('../paths');

const DEFAULT_LABEL_PALETTE_JSON = JSON.stringify([
    { name: 'Frontend', color: '#5b8def' },
    { name: 'Backend', color: '#34c77e' },
    { name: 'Design', color: '#a855f7' },
    { name: 'Infra', color: '#e8a33e' },
    { name: 'Testing', color: '#ec4899' },
    { name: 'Docs', color: '#14b8a6' },
    { name: 'Spike', color: '#f97316' },
    { name: 'Debt', color: '#e05050' }
]);

function loadWorkbook() {
    if (!fs.existsSync(EXCEL_FILE)) {
        const wb = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Cards');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'QuickWins');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Templates');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{
            Streak: 0, XP: 0, Level: 1, LastCompletionDate: '', Achievements: '', TotalCompleted: 0
        }]), 'UserStats');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'ActivityLog');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'DeskFiles');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'MusicTracks');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'MusicTagCatalog');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'SavedLinks');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Name: 'General', SortOrder: 0 }]), 'SavedLinkLists');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'CalendarEvents');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'CalendarTeam');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Snippets');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'Habits');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), 'HabitLogs');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Body: '', UpdatedAt: '' }]), 'Scratchpad');
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{
            Name: '', EnableStandup: 1, EnableQuickWin: 1, EnableFocus: 1,
            EnableReview: 1, EnableXP: 1, EnableTheme: 1, EnableBreakReminder: 1,
            EnableBadges: 1, Theme: 'default', AutoArchiveDoneDays: 14,
            LabelPalette: DEFAULT_LABEL_PALETTE_JSON,
            EnableQuickCapture: 1, WipLimitDoing: 0, EnableEndOfDayPrompt: 0, EndOfDayPromptHour: 17,
            EnableWeeklyCsvExport: 1, WeeklyCsvExportHour: 17, WeeklyCsvExportMinute: 0,
            UIFontScalePct: 100
        }]), 'Profile');
        xlsx.writeFile(wb, EXCEL_FILE);
    }
    const wb = xlsx.readFile(EXCEL_FILE);
    if (!wb.SheetNames.includes("DeskFiles")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "DeskFiles");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("MusicTracks")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "MusicTracks");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("MusicTagCatalog")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "MusicTagCatalog");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("SavedLinks")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "SavedLinks");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("CalendarEvents")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "CalendarEvents");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("CalendarTeam")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "CalendarTeam");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("Snippets")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "Snippets");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("Habits")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "Habits");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("HabitLogs")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "HabitLogs");
        saveWorkbook(wb);
    }
    if (!wb.SheetNames.includes("Scratchpad")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Body: "", UpdatedAt: "" }]), "Scratchpad");
        saveWorkbook(wb);
    }
    ensureSavedLinkListInfrastructure(wb);
    return wb;
}

function ensureSavedLinkListInfrastructure(wb) {
    let disk = false;
    if (!wb.SheetNames.includes("SavedLinkLists")) {
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ ID: 1, Name: "General", SortOrder: 0 }]), "SavedLinkLists");
        disk = true;
    }
    let lists = getSheet(wb, "SavedLinkLists");
    if (lists.length === 0) {
        setSheet(wb, "SavedLinkLists", [{ ID: 1, Name: "General", SortOrder: 0 }]);
        disk = true;
        lists = getSheet(wb, "SavedLinkLists");
    }
    const links = getSheet(wb, "SavedLinks");
    let linkDirty = false;
    const nextLinks = links.map((r) => {
        const o = { ...r };
        const lid = Number(o.ListId);
        if (!Number.isFinite(lid) || lid < 1) {
            o.ListId = 1;
            linkDirty = true;
        }
        return o;
    });
    if (linkDirty) {
        setSheet(wb, "SavedLinks", nextLinks);
        disk = true;
    }
    const linksForSort = getSheet(wb, "SavedLinks");
    const needsSortMigrate =
        linksForSort.length > 0 &&
        linksForSort.some((r) => {
            const s = Number(r.SortOrder);
            return !Number.isFinite(s);
        });
    if (needsSortMigrate) {
        const byList = new Map();
        for (const r of linksForSort) {
            const lid = Number(r.ListId) || 1;
            if (!byList.has(lid)) byList.set(lid, []);
            byList.get(lid).push({ ...r });
        }
        const idToSort = new Map();
        for (const [, arr] of byList) {
            arr.sort((a, b) => {
                const pa = a.Pinned === 1 || a.Pinned === "1" ? 1 : 0;
                const pb = b.Pinned === 1 || b.Pinned === "1" ? 1 : 0;
                if (pa !== pb) return pb - pa;
                return new Date(b.CreatedAt || 0) - new Date(a.CreatedAt || 0);
            });
            arr.forEach((row, idx) => {
                idToSort.set(Number(row.ID), idx);
            });
        }
        const migrated = linksForSort.map((r) => {
            const so = idToSort.get(Number(r.ID));
            return { ...r, SortOrder: so !== undefined ? so : 0 };
        });
        setSheet(wb, "SavedLinks", migrated);
        disk = true;
    }
    if (disk) saveWorkbook(wb);
}

/** Write to a temp file then rename, so a crash mid-save never leaves a truncated workbook. */
function saveWorkbook(wb) {
    const tmp = `${EXCEL_FILE}.${process.pid}.tmp`;
    xlsx.writeFile(wb, tmp, { bookType: 'xlsx' });
    fs.renameSync(tmp, EXCEL_FILE);
}

function getSheet(wb, name) {
    if (!wb.Sheets[name]) return [];
    return xlsx.utils.sheet_to_json(wb.Sheets[name]);
}

function setSheet(wb, name, data) {
    wb.Sheets[name] = xlsx.utils.json_to_sheet(data);
    if (!wb.SheetNames.includes(name)) {
        wb.SheetNames.push(name);
    }
}

function nextId(rows) {
    if (rows.length === 0) return 1;
    return Math.max(...rows.map(r => r.ID || 0)) + 1;
}

module.exports = {
    DEFAULT_LABEL_PALETTE_JSON,
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
};
