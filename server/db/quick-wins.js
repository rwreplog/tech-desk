/** Quick wins sheet. */
const {
    loadWorkbook,
    saveWorkbook,
    getSheet,
    setSheet,
    nextId
} = require('./workbook');

// --- Quick Wins Operations ---
/** Local Monday 00:00:00 for the work week containing `d` (Sun counts with prior Mon–Sat week). */
function startOfWorkWeekLocal(d = new Date()) {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = start.getDay(); // 0 Sun … 6 Sat
    const daysFromMonday = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - daysFromMonday);
    return start;
}

const quickWinOps = {
    getAll() {
        const wb = loadWorkbook();
        return getSheet(wb, 'QuickWins');
    },
    getThisWeek() {
        const weekStart = startOfWorkWeekLocal();
        return this.getAll().filter(w => {
            if (!w.CreatedAt) return false;
            return new Date(w.CreatedAt) >= weekStart;
        });
    },
    create(text, createdAt) {
        const wb = loadWorkbook();
        const wins = getSheet(wb, 'QuickWins');
        const id = nextId(wins);
        wins.push({ ID: id, Text: text, CreatedAt: createdAt });
        setSheet(wb, 'QuickWins', wins);
        saveWorkbook(wb);
        return { lastInsertRowid: id };
    },
    delete(id) {
        const wb = loadWorkbook();
        const wins = getSheet(wb, 'QuickWins');
        const filtered = wins.filter(w => w.ID !== id);
        const changed = wins.length !== filtered.length;
        setSheet(wb, 'QuickWins', filtered);
        saveWorkbook(wb);
        return { changes: changed ? 1 : 0 };
    }
};

module.exports = {
    startOfWorkWeekLocal,
    quickWinOps
};
