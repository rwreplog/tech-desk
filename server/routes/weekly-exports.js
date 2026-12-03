/** Browse, preview and download weekly CSV exports. */
const log = require("../lib/log");
const express = require("express");
const path = require("path");
const fs = require("fs");
const {
    EXPORTS_DIR,
    WEEKLY_EXPORT_FILENAME_RE,
    WEEKLY_PREVIEW_COLUMN_ORDER,
    isSafeWeeklyExportBasename,
    parseCsvDocument,
    csvRowHasContent
} = require("../lib/weekly-export");

const router = express.Router();

// Paginated list of server-side weekly CSV snapshots (./exports/kanban-weekly-*.csv)
router.get("/api/weekly-exports", (req, res) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
        const pageSize = Math.min(50, Math.max(1, parseInt(String(req.query.pageSize || "8"), 10) || 8));
        if (!fs.existsSync(EXPORTS_DIR)) {
            return res.json({ items: [], total: 0, page, pageSize });
        }
        const names = fs.readdirSync(EXPORTS_DIR).filter((n) => WEEKLY_EXPORT_FILENAME_RE.test(n));
        const withStat = names.map((filename) => {
            const fp = path.join(EXPORTS_DIR, filename);
            const st = fs.statSync(fp);
            const m = /^kanban-weekly-(\d{4}-\d{2}-\d{2})\.csv$/.exec(filename);
            return {
                filename,
                date: m ? m[1] : filename,
                size: st.size,
                mtime: st.mtimeMs
            };
        });
        withStat.sort((a, b) => b.mtime - a.mtime);
        const total = withStat.length;
        const start = (page - 1) * pageSize;
        const items = withStat.slice(start, start + pageSize);
        res.json({ items, total, page, pageSize });
    } catch (e) {
        log.error("[api/weekly-exports]", e);
        res.status(500).json({ error: "Failed to list exports" });
    }
});

// Paginated row preview for one weekly CSV (subset of columns)
router.get("/api/weekly-exports/preview", (req, res) => {
    try {
        const file = req.query.file;
        if (!isSafeWeeklyExportBasename(file)) {
            return res.status(400).json({ error: "Invalid filename" });
        }
        const fpath = path.join(EXPORTS_DIR, file);
        if (!fs.existsSync(fpath)) {
            return res.status(404).json({ error: "File not found" });
        }
        const st = fs.statSync(fpath);
        const maxBytes = 4 * 1024 * 1024;
        if (st.size > maxBytes) {
            return res.status(413).json({ error: "File too large to preview; use download." });
        }
        const content = fs.readFileSync(fpath, "utf8");
        const parsed = parseCsvDocument(content);
        if (parsed.length === 0) {
            return res.json({
                filename: file,
                columns: [],
                rows: [],
                totalDataRows: 0,
                page: 1,
                pageSize: 25
            });
        }
        const header = parsed[0];
        const colIndexMap = new Map(header.map((h, idx) => [h, idx]));
        const displayCols = [];
        const indices = [];
        for (const c of WEEKLY_PREVIEW_COLUMN_ORDER) {
            const idx = colIndexMap.get(c);
            if (idx !== undefined) {
                displayCols.push(c);
                indices.push(idx);
            }
        }
        const dataRows = parsed.slice(1).filter(csvRowHasContent);
        const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
        const pageSize = Math.min(100, Math.max(5, parseInt(String(req.query.pageSize || "25"), 10) || 25));
        const totalDataRows = dataRows.length;
        const rowStart = (page - 1) * pageSize;
        const slice = dataRows.slice(rowStart, rowStart + pageSize);
        const rows = slice.map((row) => indices.map((ci) => (row[ci] != null ? String(row[ci]) : "")));
        res.json({
            filename: file,
            columns: displayCols,
            rows,
            totalDataRows,
            page,
            pageSize
        });
    } catch (e) {
        log.error("[api/weekly-exports/preview]", e);
        res.status(500).json({ error: "Failed to read export" });
    }
});

router.get("/api/weekly-exports/download", (req, res) => {
    const file = req.query.file;
    if (!isSafeWeeklyExportBasename(file)) {
        return res.status(400).send("Invalid filename");
    }
    const fpath = path.join(EXPORTS_DIR, file);
    if (!fs.existsSync(fpath)) {
        return res.status(404).send("Not found");
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${file}"`);
    fs.createReadStream(fpath).pipe(res);
});

module.exports = router;
