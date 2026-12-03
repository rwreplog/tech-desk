/** CHANGELOG.md as data, so the "What's new" dialog and the file can't disagree. */
const fs = require("fs");
const path = require("path");
const { ROOT } = require("../paths");

/** "## 3.0.0 — 2026-12-03" headings, "### Added" groups, "- " items → [{ version, date, groups: [{ name, items }] }] */
function parseChangelog(text) {
    const releases = [];
    for (const line of text.split(/\r?\n/)) {
        const release = /^## (\d+\.\d+\.\d+)(?: — (.+))?$/.exec(line);
        const current = releases[releases.length - 1];
        if (release) releases.push({ version: release[1], date: release[2] || "", groups: [] });
        else if (!current) continue;
        else if (line.startsWith("### ")) current.groups.push({ name: line.slice(4).trim(), items: [] });
        else if (line.startsWith("- ")) current.groups.at(-1)?.items.push(line.slice(2).trim());
    }
    return releases;
}

const readChangelog = () => parseChangelog(fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8"));

module.exports = { parseChangelog, readChangelog };
