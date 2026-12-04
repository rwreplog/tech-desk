/* After editing this file, run: npm run build:desk-sheet */
/**
 * Spreadsheet notes: a Jspreadsheet grid whose cells are saved as CSV in the note body (formulas kept as "=…").
 * Formulas use sheet-formula.js (no eval; the build swaps it in for Jspreadsheet's own parser).
 * SheetJS opens and saves .xlsx / .ods / .csv files.
 */
import jspreadsheet from "jspreadsheet-ce";
import "jspreadsheet-ce/dist/jspreadsheet.css";
import "jsuites/dist/jsuites.css";
import * as XLSX from "xlsx";
import { parseCsv, toCsv, trimGrid } from "./sheet-csv.js";

const MIN_COLS = 8;
const MIN_ROWS = 20;

/** Cell matrix from the first sheet of an .xlsx / .ods / .csv file, formulas as "=…". */
function matrixFromWorkbook(wb) {
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws || !ws["!ref"]) return [];
    const range = XLSX.utils.decode_range(ws["!ref"]);
    const rows = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
        const row = [];
        for (let c = range.s.c; c <= range.e.c; c++) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })];
            if (!cell) row.push("");
            else if (cell.f) row.push("=" + cell.f);
            else row.push(cell.w ?? (cell.v == null ? "" : String(cell.v)));
        }
        rows.push(row);
    }
    return trimGrid(rows);
}

function workbookFromMatrix(rows) {
    const aoa = rows.map((row) =>
        row.map((v) => {
            const s = v == null ? "" : String(v);
            if (s.startsWith("=") && s.length > 1) return { t: "n", f: s.slice(1) };
            if (s.trim() !== "" && Number.isFinite(Number(s))) return Number(s);
            return s;
        })
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Sheet1");
    return wb;
}

function safeFileName(title) {
    return (String(title || "").trim() || "Sheet").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80);
}

/**
 * @param {{ root: HTMLElement; csv: string; onChange: (csv: string) => void }} opts
 */
export function mountDeskSheet({ root, csv, onChange }) {
    root.innerHTML = "";
    const host = document.createElement("div");
    host.className = "desk-sheet-host";
    root.appendChild(host);

    const data = parseCsv(csv || "");
    let timer = null;
    let destroyed = false;
    const current = () => trimGrid(ws().getData(false, false));
    const emit = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!destroyed) onChange(toCsv(current()));
        }, 150);
    };

    const sheets = jspreadsheet(host, {
        tabs: false,
        toolbar: false,
        // The File menu downloads the sheet; "About" would leave the desk for the library's website
        contextMenu: (instance, col, row, event, items) =>
            items.filter((item) => !item || !/^(about|save as)/i.test(String(item.title || "").trim())),
        worksheets: [
            {
                data: data.length ? data : [[""]],
                minDimensions: [Math.max(MIN_COLS, data[0]?.length || 0), Math.max(MIN_ROWS, data.length + 5)],
                defaultColWidth: 110,
                defaultColAlign: "left",
                tableOverflow: false,
                columnSorting: true,
                allowComments: false
            }
        ],
        onafterchanges: emit,
        oninsertrow: emit,
        ondeleterow: emit,
        oninsertcolumn: emit,
        ondeletecolumn: emit,
        onmoverow: emit,
        onmovecolumn: emit,
        onsort: emit,
        onundo: emit,
        onredo: emit,
        onpaste: emit
    });
    const ws = () => sheets[0];

    // Jspreadsheet takes every key press for the grid it last selected, even while you type in the title,
    // the search box or the command palette. Focus moving outside the grid lets go of it; clicking a cell
    // selects it again.
    const release = (e) => {
        if (host.contains(e.target) || e.target?.closest?.(".jcontextmenu")) return;
        if (jspreadsheet.current) jspreadsheet.current = null;
    };
    document.addEventListener("focusin", release, true);
    document.addEventListener("mousedown", release, true);

    return {
        destroy() {
            destroyed = true;
            clearTimeout(timer);
            document.removeEventListener("focusin", release, true);
            document.removeEventListener("mousedown", release, true);
            if (jspreadsheet.current) jspreadsheet.current = null;
            try {
                jspreadsheet.destroy(host, true);
            } catch {
                /* already gone */
            }
            root.innerHTML = "";
        },
        /** True while the grid takes the keyboard (a cell was clicked and nothing else since). */
        hasKeyboard() {
            return !destroyed && Boolean(jspreadsheet.current) && host.contains(jspreadsheet.current.element || null);
        },
        /** The grid as CSV right now (used before a save, so a pending change isn't lost). */
        getCsv() {
            return toCsv(current());
        },
        addRow() {
            ws().insertRow(1);
            emit();
        },
        addColumn() {
            ws().insertColumn(1);
            emit();
        },
        /** Replaces the grid with the first sheet of an .xlsx, .ods or .csv file. */
        async importFile(file) {
            const buf = await file.arrayBuffer();
            const rows = /\.csv$/i.test(file.name)
                ? parseCsv(new TextDecoder().decode(buf))
                : matrixFromWorkbook(XLSX.read(buf, { cellFormula: true }));
            const cols = Math.max(MIN_COLS, ...rows.map((r) => r.length));
            const padded = [...rows, ...Array.from({ length: Math.max(0, MIN_ROWS - rows.length) }, () => [])].map((r) =>
                Array.from({ length: cols }, (_, i) => r[i] ?? "")
            );
            ws().setData(padded);
            onChange(toCsv(current()));
            return rows.length;
        },
        download(kind, title) {
            const name = safeFileName(title);
            if (kind === "csv") {
                const blob = new Blob([toCsv(current())], { type: "text/csv" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = name + ".csv";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                return;
            }
            XLSX.writeFile(workbookFromMatrix(current()), `${name}.${kind === "ods" ? "ods" : "xlsx"}`);
        }
    };
}
