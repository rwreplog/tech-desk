/** Notebook (desk files). */
const express = require("express");
const { cardOps, deskFileOps } = require("../db");
const { MAX_DEPTH, normFolderPath, isWithin, reservedName } = require("../lib/note-folders");

const router = express.Router();

function deskFileToJson(row) {
    if (!row || row.ID == null) return null;
    return {
        id: row.ID,
        title: row.Title || "",
        body: row.Body != null ? String(row.Body) : "",
        createdAt: row.CreatedAt || "",
        updatedAt: row.UpdatedAt || "",
        pinned: row.Pinned === 1 || row.Pinned === "1",
        folder: String(row.Folder != null ? row.Folder : "").trim(),
        // "sheet": a spreadsheet note (body is CSV); otherwise a text note (body is markdown)
        kind: row.Kind === "sheet" ? "sheet" : "note",
        meeting: row.MeetingKey
            ? { key: String(row.MeetingKey), uid: String(row.MeetingUid || ""), start: String(row.MeetingStart || "") }
            : null
    };
}

/** Notes that link to a card ([text](card:ID)), newest first — shown in Edit card → Linked notes. */
router.get("/card-mentions", (req, res) => {
    const id = Number(req.query.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Missing card id" });
    const re = new RegExp(`\\]\\(card:(?://)?${id}\\)`);
    const notes = deskFileOps
        .getAll()
        .filter((r) => re.test(String(r.Body || "")))
        .sort((a, b) => String(b.UpdatedAt || "").localeCompare(String(a.UpdatedAt || "")))
        .map((r) => ({
            id: r.ID,
            title: r.Title || "Untitled",
            folder: String(r.Folder || "").trim(),
            updatedAt: r.UpdatedAt || ""
        }));
    res.json({ notes });
});

/** Which of the cards ?ids=1,2 are done (archived ones included) — notes strike through links to them. */
router.get("/card-done", (req, res) => {
    const ids = new Set(
        String(req.query.ids || "")
            .split(",")
            .map(Number)
            .filter(Number.isFinite)
    );
    const done = cardOps
        .getAll()
        .filter((r) => ids.has(r.ID) && (r.Status === "Done" || r.Status === "Archive"))
        .map((r) => r.ID);
    res.json({ done });
});

router.get("/desk-files", (req, res) => {
    const rows = deskFileOps.getAll();
    const list = [...rows]
        .map((row) => deskFileToJson(row))
        .filter(Boolean)
        .sort((a, b) => {
            const pa = a.pinned ? 1 : 0;
            const pb = b.pinned ? 1 : 0;
            if (pa !== pb) return pb - pa;
            return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
        });
    res.json(list);
});

/** Every folder path, parents before children ("Projects", "Projects/Wi-Fi"). Before /desk-files/:id, which would take "folders" for an id. */
router.get("/desk-files/folders", (req, res) => {
    res.json({ folders: deskFileOps.folders() });
});

router.get("/desk-files/:id", (req, res) => {
    const row = deskFileOps.getById(req.params.id);
    if (!row) {
        return res.status(404).json({ error: "Not found" });
    }
    const json = deskFileToJson(row);
    if (!json) return res.status(404).json({ error: "Not found" });
    res.json(json);
});

router.post("/desk-files/create", (req, res) => {
    const { title, body, folder, meeting, kind } = req.body;
    const result = deskFileOps.create({
        kind: kind === "sheet" ? "sheet" : undefined,
        title: title != null ? String(title) : "Untitled",
        body: body != null ? String(body) : "",
        folder: folder != null ? String(folder) : "",
        // Sent when a deleted meeting note is restored, so it stays that meeting's note
        meeting:
            meeting && meeting.key
                ? { key: String(meeting.key), uid: String(meeting.uid || ""), start: String(meeting.start || "") }
                : undefined
    });
    const row = deskFileOps.getById(result.lastInsertRowid);
    res.json(deskFileToJson(row));
});

router.post("/desk-files/update", (req, res) => {
    const { id, title, body, pinned, folder } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const numId = parseInt(String(id), 10);
    if (!Number.isFinite(numId)) {
        return res.status(400).json({ error: "Invalid id" });
    }
    const payload = { id: numId };
    if (title !== undefined) payload.title = title;
    if (body !== undefined) payload.body = body;
    if (pinned !== undefined) payload.pinned = Boolean(pinned);
    if (folder !== undefined) payload.folder = folder;
    if (Object.keys(payload).length === 1) {
        return res.status(400).json({ error: "No fields to update" });
    }
    const updated = deskFileOps.update(payload);
    if (!updated) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json(deskFileToJson(updated));
});

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Why `path` can't be a new folder's path, or "" when it can. `except` is the folder being renamed. */
function folderPathProblem(path, except = "") {
    if (!path) return "Type a folder name";
    if (reservedName(path)) return "Unfiled is for notes without a folder. Choose another name.";
    if (path.split("/").length > MAX_DEPTH) return `Folders go ${MAX_DEPTH} levels deep at most`;
    const taken = deskFileOps.folders().some((f) => sameName(f, path) && !(except && sameName(f, except)));
    return taken ? `There's already a folder called ${path.split("/").pop()} there` : "";
}

/** { path } keeps a new, empty folder ("Projects/Wi-Fi" makes Wi-Fi inside Projects). */
router.post("/desk-files/folders/create", (req, res) => {
    const path = normFolderPath(req.body?.path);
    const problem = folderPathProblem(path);
    if (problem) return res.status(problem.startsWith("There's") ? 409 : 400).json({ error: problem });
    deskFileOps.createFolder(path);
    res.json({ folder: path, folders: deskFileOps.folders() });
});

/** { from, to }: `to` is the folder's whole new path, so this renames it or moves it into another folder. */
router.post("/desk-files/rename-folder", (req, res) => {
    const from = normFolderPath(req.body?.from);
    const to = normFolderPath(req.body?.to);
    if (!from || !deskFileOps.folders().includes(from)) return res.status(404).json({ error: "That folder no longer exists" });
    if (isWithin(to, from) && to !== from && !sameName(to, from)) {
        return res.status(400).json({ error: "A folder can't go inside itself" });
    }
    const deepest = Math.max(
        ...deskFileOps
            .folders()
            .filter((f) => isWithin(f, from))
            .map((f) => f.split("/").length)
    );
    if (to && to.split("/").length + deepest - from.split("/").length > MAX_DEPTH) {
        return res.status(400).json({ error: `Folders go ${MAX_DEPTH} levels deep at most` });
    }
    // Merging two folders can't be undone by renaming back, so a taken name is refused
    const problem = folderPathProblem(to, from);
    if (problem) return res.status(problem.startsWith("There's") ? 409 : 400).json({ error: problem });
    const renamed = deskFileOps.renameFolder(from, to);
    res.json({ renamed, folder: to, folders: deskFileOps.folders() });
});

/** { path } deletes a folder; its notes and subfolders move up into the folder it was in (or Unfiled). */
router.post("/desk-files/folders/delete", (req, res) => {
    const path = normFolderPath(req.body?.path);
    if (!path || !deskFileOps.folders().includes(path)) return res.status(404).json({ error: "That folder no longer exists" });
    const { moved, parent } = deskFileOps.deleteFolder(path);
    res.json({ moved, parent, folders: deskFileOps.folders() });
});

router.post("/desk-files/delete", (req, res) => {
    const { id } = req.body;
    if (id === undefined || id === null || id === "") {
        return res.status(400).json({ error: "Missing id" });
    }
    const r = deskFileOps.delete(id);
    if (!r.changes) {
        return res.status(404).json({ error: "Not found" });
    }
    res.json({ success: true });
});

module.exports = router;
