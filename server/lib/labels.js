/** Label palette parsing and chip colors. */
const { profileOps } = require("../db");
const { isBoardKanbanRow } = require("./cards.js");

const DEFAULT_LABEL_PALETTE = [
    { name: "Frontend", color: "#5b8def" },
    { name: "Backend", color: "#34c77e" },
    { name: "Design", color: "#a855f7" },
    { name: "Infra", color: "#e8a33e" },
    { name: "Testing", color: "#ec4899" },
    { name: "Docs", color: "#14b8a6" },
    { name: "Spike", color: "#f97316" },
    { name: "Debt", color: "#e05050" }
];

/** Accept #RGB, #RRGGBB, or RRGGBB; returns #rrggbb or null. */
function normalizeLabelHex(raw) {
    if (raw == null) return null;
    let s = String(raw).trim().replace(/^#/, "");
    if (!s) return null;
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
        s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    }
    if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
    return null;
}

function fallbackHexFromString(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    const n = (h >>> 0) & 0xffffff;
    return `#${n.toString(16).padStart(6, "0")}`;
}

function parseLabelPalette(raw) {
    if (raw == null || (typeof raw === "string" && String(raw).trim() === "")) {
        return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
    }

    let p;
    if (Array.isArray(raw)) {
        p = raw;
    } else if (typeof raw === "string") {
        try {
            p = JSON.parse(raw);
        } catch {
            return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
        }
    } else {
        return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
    }

    if (!Array.isArray(p) || p.length === 0) {
        return DEFAULT_LABEL_PALETTE.map((x) => ({ ...x }));
    }

    const parsed = p
        .map((x) => {
            const name = String(x.name || "").trim();
            const hex = normalizeLabelHex(x.color);
            const def = DEFAULT_LABEL_PALETTE.find((d) => d.name.toLowerCase() === name.toLowerCase());
            const color = hex || (def ? def.color : fallbackHexFromString(name));
            return { name, color };
        })
        .filter((x) => x.name);
    const seen = new Set(parsed.map((x) => x.name.toLowerCase()));
    for (const d of DEFAULT_LABEL_PALETTE) {
        if (!seen.has(d.name.toLowerCase())) {
            parsed.push({ name: d.name, color: d.color });
            seen.add(d.name.toLowerCase());
        }
    }
    return parsed;
}

/** Inline style for a label chip on the board (SSR). */
function labelChipStyle(color) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(color || "").trim());
    const hex = m ? `#${m[1].toLowerCase()}` : "#6b7280";
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `background:rgba(${r},${g},${b},0.16);color:${hex};border:1px solid rgba(${r},${g},${b},0.38)`;
}

function findPaletteColorForLabelName(palette, name) {
    if (name === "Unlabeled") return "#5c6075";
    const n = String(name || "").trim().toLowerCase();
    const def = palette.find((x) => String(x.name || "").trim().toLowerCase() === n);
    if (def && def.color) {
        const oh = normalizeLabelHex(def.color);
        if (oh) return oh;
    }
    return fallbackHexFromString(name);
}

/** Label counts on cards on the visible board only (To Do / Doing / Done). */
function computeLabelMix(rows) {
    const palette = parseLabelPalette(profileOps.get().LabelPalette);
    const boardRows = rows.filter(isBoardKanbanRow);
    const counts = new Map();
    for (const row of boardRows) {
        const labels = String(row.Labels || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        if (labels.length === 0) {
            counts.set("Unlabeled", (counts.get("Unlabeled") || 0) + 1);
        } else {
            for (const lab of labels) {
                counts.set(lab, (counts.get(lab) || 0) + 1);
            }
        }
    }
    const totalAssignments = [...counts.values()].reduce((a, b) => a + b, 0);
    const items = [...counts.entries()]
        .map(([name, count]) => ({
            name,
            count,
            color: findPaletteColorForLabelName(palette, name)
        }))
        .sort((a, b) => b.count - a.count);
    return { items, totalCards: boardRows.length, totalAssignments };
}

module.exports = {
    parseLabelPalette,
    labelChipStyle,
    findPaletteColorForLabelName,
    computeLabelMix
};
