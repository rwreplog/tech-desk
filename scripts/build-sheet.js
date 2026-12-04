/**
 * Bundles public/js/desk-sheet.js (Jspreadsheet CE + SheetJS) into desk-sheet.bundle.js / .css.
 * The app's CSP has no 'unsafe-eval', so two parts of Jspreadsheet are replaced at build time:
 *  - its formula parser (@jspreadsheet/formula, built on new Function) → public/js/sheet-formula.js;
 *  - an eval("typeof(A1) == \"undefined\"") check in executeFormula, which is always true
 *    (it asks whether a global variable named after the cell exists) → true;
 *  - an inline onselectstart="return false" attribute (blocked too) → an event listener.
 * The build fails if either can't be found, so an upgrade can't quietly bring them back.
 */
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

const ROOT = path.join(__dirname, "..");
const EVAL_CHECK = `eval("typeof("+tokens[i]+') == "undefined"')`;
const INLINE_SELECTSTART = `.setAttribute("onselectstart","return false")`;

const cspSafe = {
    name: "csp-safe-jspreadsheet",
    setup(build) {
        build.onResolve({ filter: /^@jspreadsheet\/formula$/ }, () => ({ path: "sheet-formula-shim", namespace: "desk" }));
        build.onLoad({ filter: /.*/, namespace: "desk" }, () => ({
            contents: `module.exports = require(${JSON.stringify(path.join(ROOT, "public/js/sheet-formula.js"))}).evaluateFormula;`,
            loader: "js",
            resolveDir: ROOT
        }));
        build.onLoad({ filter: /jspreadsheet-ce[\\/]dist[\\/]index\.js$/ }, (args) => {
            const src = fs.readFileSync(args.path, "utf8");
            const count = src.split(EVAL_CHECK).length - 1;
            if (count !== 1)
                throw new Error(`Expected Jspreadsheet's eval check once, found ${count}: update scripts/build-sheet.js`);
            // Inline handlers are blocked by the CSP too (it would only log an error): use a listener instead
            const inline = src.split(INLINE_SELECTSTART).length - 1;
            if (inline < 1) throw new Error("Expected Jspreadsheet's inline onselectstart: update scripts/build-sheet.js");
            const contents = src
                .replace(EVAL_CHECK, "true")
                .split(INLINE_SELECTSTART)
                .join(`.addEventListener("selectstart",function(e){e.preventDefault()})`);
            return { contents, loader: "js" };
        });
    }
};

/**
 * jSuites' stylesheet styles the whole page (every placeholder in capitals, .red, .row, .fullscreen…).
 * Keep only the selectors for the grid (.jss…) and its right-click menu (.jcontextmenu…).
 */
const KEEP_SELECTOR = /\.jss|\.jcontextmenu|^:root$/;
function scopeCss(css) {
    let out = "";
    let i = 0;
    while (i < css.length) {
        const open = css.indexOf("{", i);
        if (open < 0) break;
        const prelude = css.slice(i, open).trim();
        // find the matching close brace
        let depth = 1;
        let j = open + 1;
        while (j < css.length && depth) {
            if (css[j] === "{") depth++;
            else if (css[j] === "}") depth--;
            j++;
        }
        const body = css.slice(open + 1, j - 1);
        if (prelude.startsWith("@keyframes") || prelude.startsWith("@font-face")) out += `${prelude}{${body}}`;
        else if (prelude.startsWith("@")) {
            const inner = scopeCss(body);
            if (inner) out += `${prelude}{${inner}}`;
        } else {
            const kept = prelude
                .split(",")
                .map((sel) => sel.trim())
                .filter((sel) => KEEP_SELECTOR.test(sel));
            if (kept.length) out += `${kept.join(",")}{${body}}`;
        }
        i = j;
    }
    return out;
}

esbuild
    .build({
        entryPoints: [path.join(ROOT, "public/js/desk-sheet.js")],
        bundle: true,
        format: "esm",
        platform: "browser",
        minify: true,
        legalComments: "none",
        outfile: path.join(ROOT, "public/js/desk-sheet.bundle.js"),
        plugins: [cspSafe],
        logLevel: "warning"
    })
    .then(() => {
        const cssFile = path.join(ROOT, "public/js/desk-sheet.bundle.css");
        const before = fs.readFileSync(cssFile, "utf8");
        const scoped = scopeCss(before);
        fs.writeFileSync(cssFile, scoped);
        console.log(
            `desk-sheet.bundle.css ${(before.length / 1024).toFixed(0)} KB → ${(scoped.length / 1024).toFixed(0)} KB (grid and menu rules only)`
        );
        const js = fs.readFileSync(path.join(ROOT, "public/js/desk-sheet.bundle.js"), "utf8");
        const left = (js.match(/\beval\(|\bFunction\(/g) || []).length;
        console.log(`desk-sheet.bundle.js ${(js.length / 1024).toFixed(0)} KB; eval / Function calls left: ${left}`);
    })
    .catch(() => process.exit(1));
