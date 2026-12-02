/**
 * Images in Notebook notes: paste or drop an image into a note (or use the toolbar's image button)
 * and it's uploaded to /note-images and inserted. The note's Markdown keeps ![name](/note-images/…).
 */
import { showToast } from "./ui.js";

const ACCEPT = ["image/png", "image/jpeg", "image/gif", "image/webp"];

function imageFiles(list) {
    return [...(list || [])].filter((f) => f && ACCEPT.includes(f.type));
}

async function upload(file) {
    const res = await fetch("/note-images", { method: "POST", headers: { "Content-Type": file.type }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Upload failed");
    return data.url;
}

/** Uploads and inserts images at `pos` (default: the cursor). */
export async function insertImages(editor, files, pos = null) {
    const list = imageFiles(files);
    if (!list.length) return false;
    showToast(list.length === 1 ? "Adding image…" : `Adding ${list.length} images…`, "info");
    for (const file of list) {
        try {
            const src = await upload(file);
            const node = { type: "image", attrs: { src, alt: file.name.replace(/\.[a-z0-9]+$/i, "") || "image" } };
            if (pos != null) editor.chain().focus().insertContentAt(pos, node).run();
            else editor.chain().focus().insertContent(node).run();
        } catch (err) {
            showToast(err.message || "Could not add the image", "error");
        }
    }
    return true;
}

/** Wires paste and drop on a TipTap editor. Returns a cleanup function. */
export function attachImagePaste(editor) {
    const dom = editor.view.dom;
    const onPaste = (e) => {
        const files = imageFiles(e.clipboardData?.files);
        if (!files.length) return;
        e.preventDefault();
        e.stopPropagation();
        void insertImages(editor, files);
    };
    const onDrop = (e) => {
        const files = imageFiles(e.dataTransfer?.files);
        if (!files.length) return;
        e.preventDefault();
        e.stopPropagation();
        const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
        void insertImages(editor, files, at ? at.pos : null);
    };
    dom.addEventListener("paste", onPaste, true);
    dom.addEventListener("drop", onDrop, true);
    return () => {
        dom.removeEventListener("paste", onPaste, true);
        dom.removeEventListener("drop", onDrop, true);
    };
}
