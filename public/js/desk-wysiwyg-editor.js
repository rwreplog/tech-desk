/* After editing this file, run: npm run build:desk-editor */
/**
 * TipTap WYSIWYG that reads/writes Markdown (bundled for the browser).
 * @typedef {{ destroy: () => void; setMarkdown: (md: string) => void; insertMarkdown: (md: string) => void; insertText: (t: string) => void; focus: () => void; getEditor: () => import("@tiptap/core").Editor }} DeskRichEditorHandle
 */
import { Editor } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import { DeskCodeBlock } from "./desk-code-block.js";
import { DeskTableView } from "./desk-table-view.js";

/**
 * @param {{
 *   root: HTMLElement;
 *   textarea: HTMLTextAreaElement;
 *   initialMarkdown: string;
 *   placeholder?: string;
 *   onMarkdownChange: () => void;
 * }} opts
 * @returns {DeskRichEditorHandle | null}
 */
export function mountDeskRichEditor(opts) {
    const { root, textarea, initialMarkdown, placeholder, onMarkdownChange } = opts;
    if (!root || !textarea) return null;

    const editor = new Editor({
        element: root,
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
                bulletList: { keepMarks: true, keepAttributes: false },
                orderedList: { keepMarks: true, keepAttributes: false },
                codeBlock: false
            }),
            // Code blocks: highlighted, with a language picker and Copy; "mermaid" blocks draw a diagram
            DeskCodeBlock,
            // Tables are saved as markdown tables, so column widths aren't kept (no resizing);
            // the view adds a Delete table button
            TableKit.configure({ table: { resizable: false, View: DeskTableView } }),
            Markdown,
            TaskList,
            TaskItem.configure({ nested: true }),
            // card:ID / note:ID are links between notes and cards (typed with [[ in the Notebook)
            // Not inclusive: typing after a link (a line turned into a card, say) doesn't extend it
            Link.extend({ inclusive: false }).configure({
                openOnClick: false,
                autolink: true,
                defaultProtocol: "https",
                protocols: [
                    { scheme: "card", optionalSlashes: true },
                    { scheme: "note", optionalSlashes: true }
                ]
            }),
            // Pasted / dropped images are uploaded to /note-images and stored as ![](/note-images/…)
            Image.configure({ inline: false, allowBase64: false }),
            Placeholder.configure({
                placeholder: placeholder || "Start writing…"
            })
        ],
        content: initialMarkdown || "",
        contentType: "markdown",
        editorProps: {
            attributes: {
                class: "desk-files-tiptap ProseMirror",
                spellcheck: "true",
                "aria-label": "Note content"
            }
        },
        onUpdate: ({ editor: ed }) => {
            try {
                textarea.value = ed.getMarkdown();
            } catch {
                textarea.value = "";
            }
            onMarkdownChange();
        }
    });

    try {
        textarea.value = editor.getMarkdown();
    } catch {
        textarea.value = initialMarkdown || "";
    }

    return {
        destroy() {
            editor.destroy();
        },
        setMarkdown(md) {
            const s = md != null ? String(md) : "";
            editor.commands.setContent(s, { contentType: "markdown" });
            try {
                textarea.value = editor.getMarkdown();
            } catch {
                textarea.value = s;
            }
        },
        insertMarkdown(md) {
            const chunk = md != null ? String(md) : "";
            if (!chunk) return;
            editor.chain().focus().insertContent(chunk, { contentType: "markdown" }).run();
            try {
                textarea.value = editor.getMarkdown();
            } catch {
                /* onUpdate will sync */
            }
        },
        /** Plain text at the selection (stays inline in task lines; avoids markdown re-parsing). */
        insertText(t) {
            const chunk = t != null ? String(t) : "";
            if (!chunk) return;
            editor
                .chain()
                .focus()
                .command(({ tr, state }) => {
                    const { from, to } = state.selection;
                    tr.insertText(chunk, from, to);
                    return true;
                })
                .run();
            try {
                textarea.value = editor.getMarkdown();
            } catch {
                /* onUpdate will sync */
            }
        },
        focus() {
            editor.commands.focus();
        },
        getEditor() {
            return editor;
        }
    };
}
