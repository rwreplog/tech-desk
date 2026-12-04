/**
 * Spreadsheet formulas for Notebook sheets, evaluated without eval / new Function (the app's CSP forbids them).
 * Jspreadsheet calls `evaluateFormula("SUM(A1,A2)+B1", { A1: 1, A2: 2, B1: '"x"' })`: the leading "=" is gone,
 * ranges arrive expanded to comma lists, and cell values are numbers, null (empty) or "quoted" text.
 * Errors come back as Excel-style text (#DIV/0!, #VALUE!, #NAME?, #ERROR).
 */

class FormulaError extends Error {
    constructor(code) {
        super(code);
        this.code = code;
    }
}

const fail = (code) => {
    throw new FormulaError(code);
};

function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) {
            i++;
            continue;
        }
        const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
        if (num) {
            tokens.push({ t: "num", v: Number(num[0]) });
            i += num[0].length;
            continue;
        }
        if (c === '"') {
            let s = "";
            i++;
            for (;;) {
                if (i >= src.length) fail("#ERROR");
                if (src[i] === '"') {
                    if (src[i + 1] === '"') {
                        s += '"';
                        i += 2;
                        continue;
                    }
                    i++;
                    break;
                }
                s += src[i++];
            }
            tokens.push({ t: "str", v: s });
            continue;
        }
        const id = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i));
        if (id) {
            tokens.push({ t: "id", v: id[0] });
            i += id[0].length;
            continue;
        }
        const op = /^(<>|<=|>=|[-+*/^&=<>(),%;])/.exec(src.slice(i));
        if (op) {
            tokens.push({ t: "op", v: op[0] === ";" ? "," : op[0] });
            i += op[0].length;
            continue;
        }
        fail("#ERROR");
    }
    return tokens;
}

/** Parses into a tree of closures so IF / IFERROR only evaluate the branch they need. */
function parse(tokens, lookup) {
    let pos = 0;
    const peek = () => tokens[pos];
    const isOp = (v) => peek()?.t === "op" && peek().v === v;
    const expect = (v) => {
        if (!isOp(v)) fail("#ERROR");
        pos++;
    };

    function comparison() {
        let left = concat();
        while (peek()?.t === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(peek().v)) {
            const op = tokens[pos++].v;
            const l = left;
            const r = concat();
            left = () => compare(op, l(), r());
        }
        return left;
    }
    function concat() {
        let left = additive();
        while (isOp("&")) {
            pos++;
            const l = left;
            const r = additive();
            left = () => text(l()) + text(r());
        }
        return left;
    }
    function additive() {
        let left = multiplicative();
        while (isOp("+") || isOp("-")) {
            const op = tokens[pos++].v;
            const l = left;
            const r = multiplicative();
            left = op === "+" ? () => num(l()) + num(r()) : () => num(l()) - num(r());
        }
        return left;
    }
    function multiplicative() {
        let left = power();
        while (isOp("*") || isOp("/")) {
            const op = tokens[pos++].v;
            const l = left;
            const r = power();
            left =
                op === "*"
                    ? () => num(l()) * num(r())
                    : () => {
                          const d = num(r());
                          if (d === 0) fail("#DIV/0!");
                          return num(l()) / d;
                      };
        }
        return left;
    }
    function power() {
        let left = unary();
        while (isOp("^")) {
            pos++;
            const l = left;
            const r = unary();
            left = () => num(l()) ** num(r());
        }
        return left;
    }
    function unary() {
        if (isOp("-")) {
            pos++;
            const v = unary();
            return () => -num(v());
        }
        if (isOp("+")) {
            pos++;
            return unary();
        }
        return percent();
    }
    function percent() {
        let v = primary();
        while (isOp("%")) {
            pos++;
            const inner = v;
            v = () => num(inner()) / 100;
        }
        return v;
    }
    function primary() {
        const tok = tokens[pos++];
        if (!tok) fail("#ERROR");
        if (tok.t === "num" || tok.t === "str") return () => tok.v;
        if (tok.t === "op" && tok.v === "(") {
            const inner = comparison();
            expect(")");
            return inner;
        }
        if (tok.t === "id") {
            const name = tok.v.toUpperCase();
            if (isOp("(")) {
                pos++;
                const args = [];
                if (!isOp(")")) {
                    for (;;) {
                        args.push(isOp(",") || isOp(")") ? () => null : comparison());
                        if (isOp(",")) {
                            pos++;
                            continue;
                        }
                        break;
                    }
                }
                expect(")");
                const fn = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : null;
                if (!fn) return () => fail("#NAME?");
                return () => fn(args);
            }
            if (name === "TRUE") return () => true;
            if (name === "FALSE") return () => false;
            if (/^[A-Z]+[0-9]+$/.test(name)) return () => lookup(name);
            return () => fail("#NAME?");
        }
        fail("#ERROR");
    }

    const tree = comparison();
    if (pos !== tokens.length) fail("#ERROR");
    return tree;
}

function num(v) {
    if (v == null || v === "") return 0;
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    const n = Number(String(v).trim());
    if (String(v).trim() !== "" && Number.isFinite(n)) return n;
    return fail("#VALUE!");
}

function text(v) {
    if (v == null) return "";
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    if (typeof v === "number") return String(tidy(v));
    return String(v);
}

function compare(op, a, b) {
    const bothNum = (typeof a === "number" || a == null) && (typeof b === "number" || b == null);
    let x = a;
    let y = b;
    if (bothNum) {
        x = a ?? 0;
        y = b ?? 0;
    } else {
        x = text(a).toLowerCase();
        y = text(b).toLowerCase();
    }
    switch (op) {
        case "=":
            return x === y;
        case "<>":
            return x !== y;
        case "<":
            return x < y;
        case ">":
            return x > y;
        case "<=":
            return x <= y;
        default:
            return x >= y;
    }
}

/** Numbers among the values (text and empty cells are skipped, as in a spreadsheet's SUM). */
const numbers = (vals) => vals.filter((v) => typeof v === "number" || typeof v === "boolean").map(num);
const all = (args) => args.map((a) => a());

function round(x, digits, mode) {
    const f = 10 ** digits;
    const v = x * f;
    const r =
        mode === "up"
            ? Math.sign(v) * Math.ceil(Math.abs(v) - 1e-9)
            : mode === "down"
              ? Math.trunc(v)
              : Math.sign(v) * Math.round(Math.abs(v));
    return r / f;
}

function matchesCriteria(value, criteria) {
    const m = /^(<>|<=|>=|=|<|>)?(.*)$/.exec(text(criteria));
    const op = m[1] || "=";
    const target = m[2];
    const t = target.trim() !== "" && Number.isFinite(Number(target)) ? Number(target) : target;
    const v = typeof t === "number" && value != null && Number.isFinite(Number(value)) ? Number(value) : value;
    return compare(op, v, t);
}

const FUNCTIONS = {
    SUM: (a) => numbers(all(a)).reduce((s, n) => s + n, 0),
    PRODUCT: (a) => numbers(all(a)).reduce((s, n) => s * n, 1),
    AVERAGE: (a) => {
        const n = numbers(all(a));
        return n.length ? n.reduce((s, x) => s + x, 0) / n.length : fail("#DIV/0!");
    },
    MEDIAN: (a) => {
        const n = numbers(all(a)).sort((x, y) => x - y);
        if (!n.length) fail("#NUM!");
        const mid = Math.floor(n.length / 2);
        return n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2;
    },
    MIN: (a) => {
        const n = numbers(all(a));
        return n.length ? Math.min(...n) : 0;
    },
    MAX: (a) => {
        const n = numbers(all(a));
        return n.length ? Math.max(...n) : 0;
    },
    COUNT: (a) => numbers(all(a)).length,
    COUNTA: (a) => all(a).filter((v) => v != null && v !== "").length,
    COUNTBLANK: (a) => all(a).filter((v) => v == null || v === "").length,
    /** Ranges arrive expanded, so the criteria is the last argument: COUNTIF(A1:A9, ">2"). */
    COUNTIF: (a) => {
        const vals = all(a);
        const criteria = vals.pop();
        return vals.filter((v) => matchesCriteria(v, criteria)).length;
    },
    ROUND: (a) => round(num(a[0]?.()), num(a[1]?.() ?? 0)),
    ROUNDUP: (a) => round(num(a[0]?.()), num(a[1]?.() ?? 0), "up"),
    ROUNDDOWN: (a) => round(num(a[0]?.()), num(a[1]?.() ?? 0), "down"),
    INT: (a) => Math.floor(num(a[0]?.())),
    ABS: (a) => Math.abs(num(a[0]?.())),
    SQRT: (a) => {
        const n = num(a[0]?.());
        return n < 0 ? fail("#NUM!") : Math.sqrt(n);
    },
    POWER: (a) => num(a[0]?.()) ** num(a[1]?.()),
    MOD: (a) => {
        const d = num(a[1]?.());
        if (d === 0) fail("#DIV/0!");
        const n = num(a[0]?.());
        return n - d * Math.floor(n / d);
    },
    IF: (a) => {
        const c = a[0]?.();
        const truthy = typeof c === "string" ? c !== "" : Boolean(c);
        return truthy ? (a[1] ? a[1]() : true) : a[2] ? a[2]() : false;
    },
    IFERROR: (a) => {
        try {
            return a[0]?.();
        } catch (e) {
            if (e instanceof FormulaError) return a[1] ? a[1]() : "";
            throw e;
        }
    },
    AND: (a) => all(a).every((v) => Boolean(typeof v === "string" ? v : num(v))),
    OR: (a) => all(a).some((v) => Boolean(typeof v === "string" ? v : num(v))),
    NOT: (a) => !num(a[0]?.()),
    CONCAT: (a) => all(a).map(text).join(""),
    CONCATENATE: (a) => all(a).map(text).join(""),
    LEN: (a) => text(a[0]?.()).length,
    UPPER: (a) => text(a[0]?.()).toUpperCase(),
    LOWER: (a) => text(a[0]?.()).toLowerCase(),
    TRIM: (a) => text(a[0]?.()).trim().replace(/\s+/g, " "),
    LEFT: (a) => text(a[0]?.()).slice(0, a[1] ? num(a[1]()) : 1),
    RIGHT: (a) => {
        const s = text(a[0]?.());
        const n = a[1] ? num(a[1]()) : 1;
        return n <= 0 ? "" : s.slice(-n);
    },
    TODAY: () => {
        const d = new Date();
        return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    }
};

/** Drops float noise (0.1 + 0.2 → 0.3). */
function tidy(n) {
    return Number.isFinite(n) ? parseFloat(n.toPrecision(12)) : n;
}

/** Value of a cell as Jspreadsheet passes it: number, null, or text wrapped in double quotes. */
function cellValue(raw) {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" || typeof raw === "boolean") return raw;
    const s = String(raw);
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1);
    const n = Number(s);
    return s.trim() !== "" && Number.isFinite(n) ? n : s;
}

const ERROR_CODES = new Set(["#DIV/0!", "#VALUE!", "#NAME?", "#NUM!", "#ERROR", "#REF!"]);

export function evaluateFormula(expression, variables = {}) {
    try {
        const tree = parse(tokenize(String(expression ?? "")), (ref) => {
            const v = cellValue(variables[ref]);
            if (typeof v === "string" && ERROR_CODES.has(v)) fail(v);
            return v;
        });
        const v = tree();
        if (v == null) return 0;
        if (typeof v === "number") return Number.isFinite(v) ? tidy(v) : "#NUM!";
        if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
        return v;
    } catch (e) {
        if (e instanceof FormulaError) return e.code;
        return "#ERROR";
    }
}
