/**
 * Images pasted or dropped into Notebook notes. Stored by content hash in note-images/ next to the
 * workbook and referenced from the note's Markdown as ![](/note-images/<hash>.<ext>).
 * Raster formats only (no SVG, which can carry script); the file's own bytes decide the type.
 */
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DATA_FILE } = require("../paths");

const router = express.Router();
const DIR = path.join(path.dirname(DATA_FILE), "note-images");
const MAX_BYTES = 10 * 1024 * 1024;
const NAME_RE = /^[a-f0-9]{64}\.(png|jpg|gif|webp)$/;
const TYPES = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** Extension from the file's magic bytes, or null. */
function sniff(buf) {
    if (buf.length < 12) return null;
    if (buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return "png";
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    if (buf.toString("ascii", 0, 4) === "GIF8") return "gif";
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
    return null;
}

router.post("/note-images", express.raw({ type: () => true, limit: MAX_BYTES }), (req, res) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || !buf.length) return res.status(400).json({ error: "No image data" });
    const ext = sniff(buf);
    if (!ext) return res.status(415).json({ error: "Only PNG, JPEG, GIF and WebP images can be added" });
    const name = `${crypto.createHash("sha256").update(buf).digest("hex")}.${ext}`;
    fs.mkdirSync(DIR, { recursive: true });
    const file = path.join(DIR, name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
    res.json({ url: `/note-images/${name}` });
});

router.get("/note-images/:name", (req, res) => {
    const { name } = req.params;
    if (!NAME_RE.test(name)) return res.status(404).end();
    const file = path.join(DIR, name);
    if (!fs.existsSync(file)) return res.status(404).end();
    res.set({
        "Content-Type": TYPES[name.split(".").pop()],
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox"
    });
    res.sendFile(file);
});

// Upload too large
router.use("/note-images", (err, req, res, next) => {
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "Images can be up to 10 MB" });
    next(err);
});

module.exports = router;
