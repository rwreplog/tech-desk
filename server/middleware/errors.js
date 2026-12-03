/** Last in line: unknown addresses and anything a route threw, always answered as { error }. */
const log = require("../lib/log");

function notFound(req, res) {
    res.status(404).json({ error: "Not found" });
}

// Express recognises error handlers by their four arguments.
function errorHandler(err, req, res, next) {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) log.error(`${req.method} ${req.path} failed:`, err);
    if (res.headersSent) return next(err);
    const messages = { 400: "That request couldn't be read.", 413: "That's too large to upload." };
    res.status(status).json({
        error:
            status === 500 ? "Something went wrong. The details are in the server log." : messages[status] || "Request refused."
    });
}

module.exports = { notFound, errorHandler };
