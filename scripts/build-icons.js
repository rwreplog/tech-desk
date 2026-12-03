// `npm run build:icons`: renders public/icon.svg to the PNG sizes phones and app launchers need.
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const PUBLIC = path.join(__dirname, "..", "public");
// `scale` shrinks the artwork on a solid background: launchers crop maskable icons, and iOS rounds corners itself.
const ICONS = [
    { file: "icon-192.png", size: 192, scale: 1 },
    { file: "icon-512.png", size: 512, scale: 1 },
    { file: "icon-maskable-512.png", size: 512, scale: 0.8, background: "#0a0e17" },
    { file: "apple-touch-icon.png", size: 180, scale: 1, background: "#0a0e17" }
];

(async () => {
    const svg = fs.readFileSync(path.join(PUBLIC, "icon.svg")).toString("base64");
    fs.mkdirSync(path.join(PUBLIC, "icons"), { recursive: true });
    const browser = await puppeteer.launch({ headless: "shell", args: ["--no-sandbox"] });
    const page = await browser.newPage();
    for (const { file, size, scale, background = "transparent" } of ICONS) {
        await page.setViewport({ width: size, height: size });
        await page.setContent(
            `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${background}"><img width="${size * scale}" height="${size * scale}" src="data:image/svg+xml;base64,${svg}">`
        );
        await page.screenshot({ path: path.join(PUBLIC, "icons", file), omitBackground: true });
    }
    await browser.close();
})();
