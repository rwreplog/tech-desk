/** GET /favicon/:domain — link-pill icon, fetched from the site itself and cached (server/lib/favicons.js). */
const express = require("express");
const { getFavicon } = require("../lib/favicons");

const router = express.Router();

router.get("/favicon/:domain", async (req, res) => {
    const icon = await getFavicon(req.params.domain);
    if (!icon) {
        res.setHeader("Cache-Control", "public, max-age=86400");
        return res.status(404).end();
    }
    res.setHeader("Content-Type", icon.type);
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.end(icon.body);
});

module.exports = router;
