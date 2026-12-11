/** DeskFiles table (notebook). */
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");
const { normFolderPath, parentOf, isWithin, reparent, withAncestors } = require("../lib/note-folders");

/** Folders kept without notes (Profile.NoteFolders, a JSON list of paths). */
function storedFolders(store) {
    try {
        const list = JSON.parse(getRows(store, "Profile")[0]?.NoteFolders || "[]");
        return Array.isArray(list) ? list.map(normFolderPath).filter(Boolean) : [];
    } catch {
        return [];
    }
}

function setStoredFolders(store, list) {
    const rows = getRows(store, "Profile");
    const row = rows[0] || { ...require("./profile").profileOps.get() };
    row.NoteFolders = JSON.stringify(withAncestors(list));
    rows[0] = row;
    setRows(store, "Profile", rows);
}

// --- Notebook / desk files (saved text documents, same pattern as Cards) ---
const deskFileOps = {
    getAll() {
        const store = loadStore();
        return getRows(store, "DeskFiles");
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    /** `meeting` ({ key, uid, start }) ties the note to a calendar feed occurrence. */
    create({ title, body, folder, meeting, kind }) {
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        const id = nextId(rows);
        const now = new Date().toISOString();
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled",
            Body: body != null ? String(body) : "",
            CreatedAt: now,
            UpdatedAt: now,
            Pinned: 0,
            Folder: normFolderPath(folder),
            MeetingKey: meeting?.key || "",
            MeetingUid: meeting?.uid || "",
            MeetingStart: meeting?.start || "",
            ...(kind === "sheet" ? { Kind: "sheet" } : {})
        });
        setRows(store, "DeskFiles", rows);
        saveStore(store);
        return { lastInsertRowid: id };
    },
    update({ id, title, body, pinned, folder }) {
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        const idx = rows.findIndex((r) => Number(r.ID) === id);
        if (idx === -1) return null;
        if (title !== undefined) {
            rows[idx].Title = String(title || "").trim() || "Untitled";
        }
        if (body !== undefined) {
            rows[idx].Body = body != null ? String(body) : "";
        }
        if (pinned !== undefined) {
            rows[idx].Pinned = pinned ? 1 : 0;
        }
        if (folder !== undefined) {
            // A folder stays until it's deleted, even when its last note moves out
            const was = normFolderPath(rows[idx].Folder);
            rows[idx].Folder = normFolderPath(folder);
            if (was && was !== rows[idx].Folder) setStoredFolders(store, [...storedFolders(store), was]);
        }
        // Filing a note elsewhere isn't an edit: its date and place in the list stay
        if (title !== undefined || body !== undefined || pinned !== undefined) {
            rows[idx].UpdatedAt = new Date().toISOString();
        }
        setRows(store, "DeskFiles", rows);
        saveStore(store);
        return rows[idx];
    },
    /** Every folder: the ones notes are in, the ones kept empty, and the folders those sit in. */
    folders() {
        const store = loadStore();
        const inUse = getRows(store, "DeskFiles").map((r) => r.Folder);
        return withAncestors([...storedFolders(store), ...inUse]);
    },
    /** Keeps an (empty) folder. */
    createFolder(path) {
        const store = loadStore();
        setStoredFolders(store, [...storedFolders(store), path]);
        saveStore(store);
    },
    /** Moves folder `from` (its notes and subfolders) to path `to`; renaming is a move within the same parent. */
    renameFolder(from, to) {
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        let moved = 0;
        for (const r of rows) {
            const next = reparent(normFolderPath(r.Folder), from, to);
            if (next !== normFolderPath(r.Folder)) {
                r.Folder = next;
                moved++;
            }
        }
        setRows(store, "DeskFiles", rows);
        const kept = storedFolders(store);
        setStoredFolders(store, [...kept.map((p) => reparent(p, from, to)), to]);
        saveStore(store);
        return moved;
    },
    /** Removes folder `path`: its notes and subfolders move up into its parent. Returns { moved, parent }. */
    deleteFolder(path) {
        const parent = parentOf(path);
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        let moved = 0;
        for (const r of rows) {
            const cur = normFolderPath(r.Folder);
            if (!isWithin(cur, path)) continue;
            r.Folder = cur === path ? parent : normFolderPath(parent + "/" + cur.slice(path.length + 1));
            moved++;
        }
        setRows(store, "DeskFiles", rows);
        const kept = storedFolders(store)
            .filter((p) => p !== path)
            .map((p) => (isWithin(p, path) ? normFolderPath(parent + "/" + p.slice(path.length + 1)) : p));
        // The parent stays even if this was all it held
        setStoredFolders(store, parent ? [...kept, parent] : kept);
        saveStore(store);
        return { moved, parent };
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const store = loadStore();
        const rows = getRows(store, "DeskFiles");
        const gone = rows.find((r) => Number(r.ID) === n);
        if (!gone) return { changes: 0 };
        setRows(
            store,
            "DeskFiles",
            rows.filter((r) => r !== gone)
        );
        const was = normFolderPath(gone.Folder);
        if (was) setStoredFolders(store, [...storedFolders(store), was]);
        saveStore(store);
        return { changes: 1 };
    }
};

module.exports = {
    deskFileOps
};
