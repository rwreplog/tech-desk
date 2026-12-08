const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const css = fs.readFileSync(path.join(__dirname, "../public/styles/base.css"), "utf8");
const THEMES = ["midnight", "slate", "dawn", "evergreen", "ember", "carbon", "harbor", "arcade"];

function tokens(theme) {
    const start = css.indexOf(`[data-theme="${theme}"] {`);
    const block = css.slice(start, css.indexOf("\n}", start));
    return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}

// A theme that leaves one of these out silently gets Midnight's
test("every theme sets its own colors", () => {
    const names = Object.keys(tokens("midnight")).filter((n) => /^--(bg|sidebar|text|border|accent|column)-/.test(n));
    for (const theme of THEMES) {
        const own = tokens(theme);
        assert.deepEqual(
            names.filter((n) => !own[n]),
            [],
            `${theme} is missing colors`
        );
    }
    assert.equal(new Set(THEMES.map((t) => tokens(t)["--sidebar-bg"])).size, THEMES.length);
});

test("To Do, Doing and Done have different colors in every theme", () => {
    for (const theme of THEMES) {
        const t = tokens(theme);
        assert.equal(new Set([t["--column-todo"], t["--column-doing"], t["--column-done"]]).size, 3, theme);
    }
});
