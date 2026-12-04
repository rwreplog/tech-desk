/* Part of the notebook editor bundle: run npm run build:desk-editor after editing. */
/** Tables in notes: TipTap's table view plus a "Delete table" button at its top right (Ctrl+Z brings it back). */
import { TableView } from "@tiptap/extension-table";

/** Where `node` starts in the document (node views of tables aren't given getPos). */
function findNodePos(doc, node) {
    let found = null;
    doc.descendants((n, pos) => {
        if (found != null) return false;
        if (n === node) {
            found = pos;
            return false;
        }
        return true;
    });
    return found;
}

export class DeskTableView extends TableView {
    constructor(node, cellMinWidth, view, HTMLAttributes) {
        super(node, cellMinWidth, view, HTMLAttributes);
        this.dom.classList.add("desk-table");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "desk-block-delete desk-table-delete";
        remove.contentEditable = "false";
        remove.textContent = "Delete table";
        remove.title = "Delete this table (Ctrl+Z brings it back)";
        remove.addEventListener("mousedown", (e) => e.preventDefault());
        remove.addEventListener("click", () => {
            const pos = findNodePos(view.state.doc, this.node);
            if (pos == null) return;
            view.dispatch(view.state.tr.delete(pos, pos + this.node.nodeSize).scrollIntoView());
            view.focus();
        });
        this.dom.insertBefore(remove, this.table);
        this.removeButton = remove;
    }

    ignoreMutation(mutation) {
        if (this.removeButton.contains(mutation.target)) return true;
        return super.ignoreMutation(mutation);
    }

    stopEvent(event) {
        return this.removeButton.contains(event.target);
    }
}
