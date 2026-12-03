/** Excel in and out: reading workbooks (old desks, restores) and the "Export to Excel" download. */
const xlsx = require("xlsx");

/** Excel's hard limit for one cell. */
const MAX_CELL = 32767;
const CUT_NOTE = "… [cut: too long for Excel]";

/** { sheetName: rows } */
function readWorkbook(buf) {
    const wb = xlsx.read(buf, { type: "buffer" });
    return Object.fromEntries(wb.SheetNames.map((name) => [name, xlsx.utils.sheet_to_json(wb.Sheets[name])]));
}

function writeWorkbook(tables) {
    const wb = xlsx.utils.book_new();
    const fit = (v) => (typeof v === "string" && v.length > MAX_CELL ? v.slice(0, MAX_CELL - CUT_NOTE.length) + CUT_NOTE : v);
    for (const [name, rows] of Object.entries(tables)) {
        const safe = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fit(v)])));
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet(safe), name.slice(0, 31));
    }
    return xlsx.write(wb, { type: "buffer", bookType: "xlsx" });
}

module.exports = { readWorkbook, writeWorkbook };
