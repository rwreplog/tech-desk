/** CSV for spreadsheet notes (RFC 4180: quotes around fields with commas, quotes or line breaks). */

export function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const s = String(text ?? "").replace(/^\uFEFF/, "");
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (quoted) {
            if (c === '"') {
                if (s[i + 1] === '"') {
                    field += '"';
                    i++;
                } else quoted = false;
            } else field += c;
            continue;
        }
        if (c === '"' && field === "") quoted = true;
        else if (c === ",") {
            row.push(field);
            field = "";
        } else if (c === "\n" || c === "\r") {
            if (c === "\r" && s[i + 1] === "\n") i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else field += c;
    }
    if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
    }
    return trimGrid(rows);
}

/** Drops empty rows and columns at the end (the grid always shows spare ones). */
export function trimGrid(rows) {
    const text = (v) => (v == null ? "" : String(v));
    const out = rows.map((r) => r.map(text));
    while (out.length && out[out.length - 1].every((v) => v === "")) out.pop();
    let width = 0;
    for (const r of out) {
        for (let i = r.length - 1; i >= 0; i--) {
            if (r[i] !== "") {
                width = Math.max(width, i + 1);
                break;
            }
        }
    }
    return out.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
}

export function toCsv(rows) {
    return trimGrid(rows)
        .map((r) => r.map((v) => (/[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(","))
        .join("\n");
}
