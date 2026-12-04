/* Part of the notebook editor bundle: run npm run build:desk-editor after editing. */
/**
 * Code blocks in notes: syntax highlighting (lowlight), a language picker and a Copy button.
 * A block whose language is "mermaid" draws its diagram under the code (Mermaid loads on first use).
 * Stored as ordinary fenced code in the note's markdown (```bash … ```).
 */
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { createLowlight } from "lowlight";
import plaintext from "highlight.js/lib/languages/plaintext";
import bash from "highlight.js/lib/languages/bash";
import powershell from "highlight.js/lib/languages/powershell";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import xml from "highlight.js/lib/languages/xml";
import sql from "highlight.js/lib/languages/sql";
import python from "highlight.js/lib/languages/python";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import ini from "highlight.js/lib/languages/ini";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import csharp from "highlight.js/lib/languages/csharp";
import go from "highlight.js/lib/languages/go";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import shell from "highlight.js/lib/languages/shell";

// Only the languages in the picker (all of highlight.js would add ~500 KB); "shell" covers pasted console sessions
const lowlight = createLowlight({
    plaintext,
    bash,
    powershell,
    json,
    yaml,
    xml,
    sql,
    python,
    javascript,
    typescript,
    ini,
    dockerfile,
    csharp,
    go,
    css,
    diff,
    shell
});

/** Picker choices: [value, label]. "" lets highlighting guess. */
export const CODE_LANGUAGES = [
    ["", "Auto"],
    ["plaintext", "Plain text"],
    ["bash", "Bash / shell"],
    ["powershell", "PowerShell"],
    ["json", "JSON"],
    ["yaml", "YAML"],
    ["xml", "HTML / XML"],
    ["sql", "SQL"],
    ["python", "Python"],
    ["javascript", "JavaScript"],
    ["typescript", "TypeScript"],
    ["ini", "INI / TOML"],
    ["dockerfile", "Dockerfile"],
    ["csharp", "C#"],
    ["go", "Go"],
    ["css", "CSS"],
    ["diff", "Diff"],
    ["mermaid", "Diagram (Mermaid)"]
];

const MERMAID_URL = "/vendor/mermaid/mermaid.esm.min.mjs";
let mermaidPromise = null;
let renderSeq = 0;

/** Redraw functions of the diagrams on screen, so a theme change recolors them. */
const liveDiagrams = new Set();
let themeObserver = null;
function watchTheme() {
    if (themeObserver) return;
    themeObserver = new MutationObserver(() => liveDiagrams.forEach((redraw) => redraw()));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

function loadMermaid() {
    // A variable URL keeps the bundler from trying to include Mermaid (it's large; most notes never need it)
    const url = MERMAID_URL;
    mermaidPromise ||= import(/* @vite-ignore */ url).then((m) => m.default);
    return mermaidPromise;
}

/** A theme color as rgb(), resolved through the page's CSS variables (Mermaid can't read var()). */
function themeColor(probe, cssVar, fallback) {
    probe.style.color = `var(${cssVar}, ${fallback})`;
    return getComputedStyle(probe).color;
}

function isDarkColor(rgb) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb || "");
    if (!m) return false;
    const [r, g, b] = m.slice(1).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

/** Diagram colors from the current theme, so a diagram looks like the rest of the desk. */
function mermaidTheme() {
    const probe = document.createElement("span");
    document.body.appendChild(probe);
    const c = (v, f) => themeColor(probe, v, f);
    const surface = c("--bg-surface", "#ffffff");
    const vars = {
        darkMode: isDarkColor(surface),
        background: surface,
        primaryColor: c("--bg-elevated", "#f3f4f6"),
        primaryTextColor: c("--text-primary", "#111827"),
        primaryBorderColor: c("--accent-primary", "#4f6bed"),
        secondaryColor: c("--accent-primary-subtle", "#e0e7ff"),
        tertiaryColor: c("--bg-surface-hover", "#f9fafb"),
        lineColor: c("--text-muted", "#6b7280"),
        textColor: c("--text-primary", "#111827"),
        edgeLabelBackground: surface,
        clusterBkg: c("--bg-surface-hover", "#f9fafb"),
        clusterBorder: c("--border-default", "#d1d5db"),
        noteBkgColor: c("--accent-warning-subtle", "#fef3c7"),
        noteTextColor: c("--text-primary", "#111827"),
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: "14px"
    };
    probe.remove();
    return vars;
}

async function renderMermaid(target, source) {
    const text = source.trim();
    if (!text) {
        target.replaceChildren();
        target.hidden = true;
        return false;
    }
    target.hidden = false;
    let mermaid;
    try {
        mermaid = await loadMermaid();
    } catch {
        target.className = "desk-mermaid-preview desk-mermaid-preview--error";
        target.textContent = "The diagram tool could not load.";
        return false;
    }
    mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        themeVariables: mermaidTheme()
    });
    try {
        await mermaid.parse(text);
        const { svg } = await mermaid.render(`desk-mermaid-${++renderSeq}`, text);
        target.className = "desk-mermaid-preview";
        target.innerHTML = svg; // Mermaid sanitizes labels (securityLevel "strict")
        return true;
    } catch (err) {
        target.className = "desk-mermaid-preview desk-mermaid-preview--error";
        target.textContent = String(err?.message || err || "This diagram has a mistake.")
            .split("\n")
            .slice(0, 4)
            .join("\n");
        return false;
    }
}

export const DeskCodeBlock = CodeBlockLowlight.extend({
    addStorage() {
        // Set by Insert → Code block / Diagram so the new block opens with its code showing
        return { openNext: false };
    },
    addNodeView() {
        return ({ node, editor, getPos }) => {
            let current = node;
            const dom = document.createElement("div");
            dom.className = "desk-code-block";

            const bar = document.createElement("div");
            bar.className = "desk-code-bar";
            bar.contentEditable = "false";
            const select = document.createElement("select");
            select.className = "desk-code-lang";
            select.setAttribute("aria-label", "Code language");
            for (const [value, label] of CODE_LANGUAGES) select.add(new Option(label, value));
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "desk-code-btn desk-code-toggle";
            const copy = document.createElement("button");
            copy.type = "button";
            copy.className = "desk-code-btn";
            copy.textContent = "Copy";
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "desk-code-btn desk-block-delete";
            remove.title = "Ctrl+Z brings it back";
            bar.append(select, toggle, copy, remove);

            const pre = document.createElement("pre");
            const code = document.createElement("code");
            pre.appendChild(code);
            const preview = document.createElement("div");
            preview.className = "desk-mermaid-preview";
            preview.contentEditable = "false";
            preview.hidden = true;
            dom.append(bar, pre, preview);

            const storage = editor.storage.codeBlock;
            let showCode = !node.textContent.trim() || Boolean(storage?.openNext);
            if (storage) storage.openNext = false;
            let timer = null;
            let lastSource = null;

            const isDiagram = () => current.attrs.language === "mermaid";
            const sync = () => {
                const lang = current.attrs.language || "";
                if (![...select.options].some((o) => o.value === lang)) select.add(new Option(lang, lang));
                select.value = lang;
                dom.classList.toggle("desk-code-block--diagram", isDiagram());
                toggle.hidden = !isDiagram();
                pre.hidden = isDiagram() && !showCode && Boolean(current.textContent.trim());
                toggle.textContent = pre.hidden ? "Edit diagram" : "Hide code";
                remove.textContent = isDiagram() ? "Delete diagram" : "Delete";
                remove.setAttribute("aria-label", isDiagram() ? "Delete this diagram" : "Delete this code block");
                if (!isDiagram()) {
                    preview.hidden = true;
                    lastSource = null;
                    return;
                }
                if (current.textContent === lastSource) return;
                clearTimeout(timer);
                timer = setTimeout(
                    () => {
                        lastSource = current.textContent;
                        void renderMermaid(preview, lastSource);
                    },
                    lastSource === null ? 0 : 500
                );
            };

            select.addEventListener("change", () => {
                const pos = getPos();
                if (typeof pos !== "number") return;
                editor.view.dispatch(
                    editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, language: select.value || null })
                );
            });
            toggle.addEventListener("click", () => {
                showCode = pre.hidden;
                sync();
                if (showCode) {
                    const pos = getPos();
                    if (typeof pos === "number")
                        editor
                            .chain()
                            .focus(pos + current.nodeSize - 1)
                            .run();
                }
            });
            copy.addEventListener("click", async () => {
                try {
                    await navigator.clipboard.writeText(current.textContent);
                    copy.textContent = "Copied";
                } catch {
                    copy.textContent = "Couldn't copy";
                }
                setTimeout(() => (copy.textContent = "Copy"), 1500);
            });
            remove.addEventListener("click", () => {
                const pos = getPos();
                if (typeof pos !== "number") return;
                editor
                    .chain()
                    .focus()
                    .deleteRange({ from: pos, to: pos + current.nodeSize })
                    .run();
            });
            preview.addEventListener("dblclick", () => {
                showCode = true;
                sync();
            });

            const redraw = () => {
                lastSource = null;
                sync();
            };
            liveDiagrams.add(redraw);
            watchTheme();
            sync();
            return {
                dom,
                contentDOM: code,
                update(next) {
                    if (next.type !== current.type) return false;
                    current = next;
                    sync();
                    return true;
                },
                // Only the code text is the editor's; the bar and the drawn diagram are ours
                ignoreMutation(m) {
                    if (m.type === "selection") return false;
                    return !code.contains(m.target) || m.type === "attributes";
                },
                stopEvent(e) {
                    return bar.contains(e.target) || preview.contains(e.target);
                },
                destroy() {
                    clearTimeout(timer);
                    liveDiagrams.delete(redraw);
                }
            };
        };
    }
}).configure({ lowlight, defaultLanguage: null });
