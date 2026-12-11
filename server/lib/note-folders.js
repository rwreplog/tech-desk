/**
 * Notebook folders are paths: "Projects/Wi-Fi" is the Wi-Fi folder inside Projects. A note's Folder holds
 * its path ("" is Unfiled). Folders without notes are kept in Profile.NoteFolders so a new folder stays
 * until you put something in it.
 */
const SEP = "/";
const MAX_NAME = 60;
const MAX_DEPTH = 5;

/** " Projects / Wi-Fi/ " → "Projects/Wi-Fi": trimmed names, no empty parts, at most MAX_DEPTH deep. */
function normFolderPath(raw) {
    return String(raw ?? "")
        .split(SEP)
        .map((s) => s.trim().slice(0, MAX_NAME))
        .filter(Boolean)
        .slice(0, MAX_DEPTH)
        .join(SEP);
}

function parentOf(path) {
    const i = path.lastIndexOf(SEP);
    return i === -1 ? "" : path.slice(0, i);
}

function nameOf(path) {
    return path.slice(path.lastIndexOf(SEP) + 1);
}

/** True for `base` itself and anything inside it. */
function isWithin(path, base) {
    return Boolean(base) && (path === base || path.startsWith(base + SEP));
}

/** `path` moved along with folder `from` to `to` (unchanged when it isn't inside `from`). */
function reparent(path, from, to) {
    if (!isWithin(path, from)) return path;
    return normFolderPath(to + path.slice(from.length));
}

/** Every folder in `paths` plus the folders they sit in, sorted so a parent comes before its children. */
function withAncestors(paths) {
    const all = new Set();
    for (const p of paths) {
        let cur = normFolderPath(p);
        while (cur) {
            all.add(cur);
            cur = parentOf(cur);
        }
    }
    return [...all].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** "Unfiled" is the list's name for notes without a folder, so no folder may be called that. */
function reservedName(path) {
    return path.split(SEP).some((s) => ["unfiled", "__unfiled__"].includes(s.toLowerCase()));
}

module.exports = { SEP, MAX_DEPTH, normFolderPath, parentOf, nameOf, isWithin, reparent, withAncestors, reservedName };
