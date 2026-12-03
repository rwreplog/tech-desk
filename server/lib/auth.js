/**
 * Optional single password. The salted hash and signed-in sessions live in auth.json next to the database,
 * not in it, so backups and exports never contain them. Session cookies are stored only as hashes.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const { DATA_DIR } = require("../paths");

const scrypt = promisify(crypto.scrypt);
const FILE = path.join(DATA_DIR, "auth.json");
const SESSION_DAYS = 30;
const MAX_SESSIONS = 50;
const MIN_LENGTH = 8;
const MAX_LENGTH = 200;

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/** A damaged auth.json throws: carrying on would silently remove the password. */
function read() {
    let text;
    try {
        text = fs.readFileSync(FILE, "utf8");
    } catch (e) {
        if (e.code === "ENOENT") return {};
        throw e;
    }
    return JSON.parse(text);
}

function write(data) {
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, FILE);
}

const hasPassword = () => Boolean(read().hash);

async function verifyPassword(password) {
    const { hash, salt } = read();
    if (!hash || typeof password !== "string" || password.length > MAX_LENGTH) return false;
    return crypto.timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(hash, "hex"));
}

/** Sets a new password and signs every device out. */
async function setPassword(password) {
    if (typeof password !== "string" || password.length < MIN_LENGTH || password.length > MAX_LENGTH) {
        throw Object.assign(new Error(`Use ${MIN_LENGTH} to ${MAX_LENGTH} characters.`), { userFacing: true });
    }
    const salt = crypto.randomBytes(16).toString("hex");
    write({ hash: (await scrypt(password, salt, 64)).toString("hex"), salt, sessions: {} });
}

function removePassword() {
    fs.rmSync(FILE, { force: true });
}

function createSession() {
    const data = read();
    const token = crypto.randomBytes(32).toString("base64url");
    const now = Date.now();
    const live = Object.entries(data.sessions || {}).filter(([, expires]) => expires > now);
    live.sort((a, b) => b[1] - a[1]);
    const expires = now + SESSION_DAYS * 24 * 60 * 60 * 1000;
    data.sessions = Object.fromEntries([[sha256(token), expires], ...live].slice(0, MAX_SESSIONS));
    write(data);
    return { token, maxAge: expires - now };
}

function isValidSession(token) {
    return Boolean(token) && read().sessions?.[sha256(token)] > Date.now();
}

function endSession(token) {
    const data = read();
    if (!token || !data.sessions?.[sha256(token)]) return;
    delete data.sessions[sha256(token)];
    write(data);
}

/** DESK_PASSWORD (e.g. Docker) wins over whatever was set before. */
async function applyEnvPassword() {
    const wanted = process.env.DESK_PASSWORD;
    if (wanted && !(await verifyPassword(wanted))) await setPassword(wanted);
}

module.exports = {
    hasPassword,
    verifyPassword,
    setPassword,
    removePassword,
    createSession,
    isValidSession,
    endSession,
    applyEnvPassword
};
