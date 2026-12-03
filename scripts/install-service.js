// `npm run service:install`: start the desk when you log in (Linux with systemd, including WSL).
// `npm run service:remove` undoes it.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const NAME = "tech-desk.service";
const FILE = path.join(os.homedir(), ".config", "systemd", "user", NAME);
const systemctl = (...args) => execFileSync("systemctl", ["--user", ...args], { stdio: "inherit" });

if (process.platform !== "linux") {
    console.error("This works on Linux only. The README explains how to start the desk at login on Windows.");
    process.exit(1);
}

if (process.argv[2] === "remove") {
    if (fs.existsSync(FILE)) {
        systemctl("disable", "--now", NAME);
        fs.rmSync(FILE);
        systemctl("daemon-reload");
    }
    console.log("Tech Desk no longer starts at login.");
} else {
    // systemd reads % as a specifier and needs quotes around spaces.
    const quote = (s) => `"${s.replace(/%/g, "%%").replace(/(["\\])/g, "\\$1")}"`;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(
        FILE,
        `[Unit]
Description=Tech Desk

[Service]
WorkingDirectory=${ROOT.replace(/%/g, "%%")}
ExecStart=${quote(process.execPath)} app.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`
    );
    systemctl("daemon-reload");
    systemctl("enable", "--now", NAME);
    console.log("Tech Desk is running and will start when you log in. Settings such as HOST: systemctl --user edit tech-desk");
}
