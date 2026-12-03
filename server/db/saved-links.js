/** Saved links and link lists. */
const { loadStore, saveStore, getRows, setRows, nextId } = require("./store");

// --- Saved links (bookmark library, same pattern as DeskFiles) ---
const SAVED_LINK_LIST_NAME_MAX = 80;

const savedLinkListOps = {
    getAll() {
        const store = loadStore();
        const rows = getRows(store, "SavedLinkLists");
        return [...rows].sort((a, b) => {
            const sa = Number(a.SortOrder) || 0;
            const sb = Number(b.SortOrder) || 0;
            if (sa !== sb) return sa - sb;
            return String(a.Name || "").localeCompare(String(b.Name || ""), undefined, { sensitivity: "base" });
        });
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ name }) {
        const trimmed = String(name || "")
            .trim()
            .slice(0, SAVED_LINK_LIST_NAME_MAX);
        if (!trimmed) return null;
        const store = loadStore();
        const rows = getRows(store, "SavedLinkLists");
        const newId = nextId(rows);
        const sortOrder = rows.length > 0 ? Math.max(...rows.map((r) => Number(r.SortOrder) || 0)) + 1 : 0;
        rows.push({ ID: newId, Name: trimmed, SortOrder: sortOrder });
        setRows(store, "SavedLinkLists", rows);
        saveStore(store);
        return { lastInsertRowid: newId };
    },
    update({ id, name }) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        const store = loadStore();
        const rows = getRows(store, "SavedLinkLists");
        const idx = rows.findIndex((r) => Number(r.ID) === n);
        if (idx === -1) return null;
        const trimmed = String(name != null ? name : "")
            .trim()
            .slice(0, SAVED_LINK_LIST_NAME_MAX);
        if (!trimmed) return null;
        rows[idx].Name = trimmed;
        setRows(store, "SavedLinkLists", rows);
        saveStore(store);
        return rows[idx];
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n) || n === 1) return { error: "cannot_delete_default", changes: 0 };
        const store = loadStore();
        const links = getRows(store, "SavedLinks");
        const nextLinks = links.map((r) => {
            if (Number(r.ListId) === n) {
                return { ...r, ListId: 1 };
            }
            return r;
        });
        setRows(store, "SavedLinks", nextLinks);
        const lists = getRows(store, "SavedLinkLists");
        const nextLists = lists.filter((r) => Number(r.ID) !== n);
        if (nextLists.length === lists.length) return { changes: 0 };
        setRows(store, "SavedLinkLists", nextLists);
        saveStore(store);
        return { changes: 1 };
    }
};

const savedLinkOps = {
    getAll() {
        const store = loadStore();
        return getRows(store, "SavedLinks");
    },
    getById(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return null;
        return this.getAll().find((r) => Number(r.ID) === n) || null;
    },
    create({ title, url, notes, tags, listId }) {
        const store = loadStore();
        const listRows = getRows(store, "SavedLinkLists");
        let lid = listId != null ? parseInt(String(listId), 10) : 1;
        if (!Number.isFinite(lid) || lid < 1) lid = 1;
        if (!listRows.some((l) => Number(l.ID) === lid)) lid = 1;
        const rows = getRows(store, "SavedLinks");
        const id = nextId(rows);
        const now = new Date().toISOString();
        const sameList = rows.filter((r) => (Number(r.ListId) || 1) === lid);
        const maxSo = sameList.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
        rows.push({
            ID: id,
            Title: String(title || "").trim() || "Untitled link",
            Url: String(url || "").trim(),
            Notes: notes != null ? String(notes) : "",
            Tags: tags != null ? String(tags).trim() : "",
            CreatedAt: now,
            Pinned: 0,
            ListId: lid,
            SortOrder: maxSo + 1
        });
        setRows(store, "SavedLinks", rows);
        saveStore(store);
        return { lastInsertRowid: id };
    },
    update({ id, title, url, notes, tags, pinned, listId }) {
        const store = loadStore();
        const rows = getRows(store, "SavedLinks");
        const idx = rows.findIndex((r) => Number(r.ID) === id);
        if (idx === -1) return null;
        const wasPinnedAtStart = rows[idx].Pinned === 1 || rows[idx].Pinned === "1";
        if (title !== undefined) {
            rows[idx].Title = String(title || "").trim() || "Untitled link";
        }
        if (url !== undefined) {
            rows[idx].Url = String(url || "").trim();
        }
        if (notes !== undefined) {
            rows[idx].Notes = notes != null ? String(notes) : "";
        }
        if (tags !== undefined) {
            rows[idx].Tags = tags != null ? String(tags).trim() : "";
        }
        if (listId !== undefined) {
            const listRows = getRows(store, "SavedLinkLists");
            let lid = parseInt(String(listId), 10);
            if (!Number.isFinite(lid) || lid < 1) lid = 1;
            if (!listRows.some((l) => Number(l.ID) === lid)) lid = 1;
            rows[idx].ListId = lid;
            const dest = rows.filter((r) => (Number(r.ListId) || 1) === lid && Number(r.ID) !== id);
            const maxDest = dest.reduce((m, r) => Math.max(m, Number(r.SortOrder) || 0), -1);
            rows[idx].SortOrder = maxDest + 1;
        }
        if (pinned !== undefined) {
            const wantPinned = Boolean(pinned);
            const myList = Number(rows[idx].ListId) || 1;
            rows[idx].Pinned = wantPinned ? 1 : 0;
            if (wantPinned && !wasPinnedAtStart) {
                const same = rows.filter((r) => (Number(r.ListId) || 1) === myList);
                const pinSorts = same
                    .filter((r) => (r.Pinned === 1 || r.Pinned === "1") && Number(r.ID) !== id)
                    .map((r) => Number(r.SortOrder) || 0);
                const minP = pinSorts.length ? Math.min(...pinSorts) : 0;
                rows[idx].SortOrder = minP - 1;
            } else if (!wantPinned && wasPinnedAtStart) {
                const same = rows.filter((r) => (Number(r.ListId) || 1) === myList);
                const allSorts = same.filter((r) => Number(r.ID) !== id).map((r) => Number(r.SortOrder) || 0);
                rows[idx].SortOrder = allSorts.length ? Math.max(...allSorts) + 1 : 0;
            }
        }
        setRows(store, "SavedLinks", rows);
        saveStore(store);
        return rows[idx];
    },
    reorderList({ listId, orderedIds }) {
        const lid = parseInt(String(listId), 10);
        if (!Number.isFinite(lid) || lid < 1) return { error: "invalid_list" };
        const store = loadStore();
        const rows = getRows(store, "SavedLinks");
        const inList = rows.filter((r) => (Number(r.ListId) || 1) === lid);
        const expected = new Set(inList.map((r) => Number(r.ID)));
        const ordered = (orderedIds || []).map((x) => parseInt(String(x), 10)).filter(Number.isFinite);
        if (ordered.length !== expected.size || ordered.length !== inList.length) {
            return { error: "length_mismatch" };
        }
        const seen = new Set();
        for (const oid of ordered) {
            if (!expected.has(oid) || seen.has(oid)) return { error: "invalid_ids" };
            seen.add(oid);
        }
        const orderMap = new Map();
        ordered.forEach((oid, i) => orderMap.set(oid, i));
        const next = rows.map((r) => {
            if ((Number(r.ListId) || 1) !== lid) return r;
            const newSo = orderMap.get(Number(r.ID));
            if (newSo === undefined) return r;
            return { ...r, SortOrder: newSo };
        });
        setRows(store, "SavedLinks", next);
        saveStore(store);
        return { success: true };
    },
    delete(id) {
        const n = parseInt(String(id), 10);
        if (!Number.isFinite(n)) return { changes: 0 };
        const store = loadStore();
        const rows = getRows(store, "SavedLinks");
        const next = rows.filter((r) => Number(r.ID) !== n);
        if (next.length === rows.length) return { changes: 0 };
        setRows(store, "SavedLinks", next);
        saveStore(store);
        return { changes: 1 };
    }
};

module.exports = {
    savedLinkListOps,
    savedLinkOps
};
