import { showToast } from "./ui.js";
import { escapeHtml } from "./labels.js";

export let templates = [];

export async function loadTemplates() {
    try {
        const res = await fetch("/templates");
        templates = await res.json();
        updateTemplateSelect();
    } catch (error) {
        console.error("Failed to load templates:", error);
    }
}

export function updateTemplateSelect() {
    const selects = [document.getElementById("templateSelect"), document.getElementById("addTemplateSelect")];

    selects.forEach((select) => {
        if (!select) return;
        select.innerHTML = '<option value="">Use template...</option>';
        templates.forEach((t) => {
            const option = document.createElement("option");
            option.value = t.ID;
            option.textContent = t.Name;
            select.appendChild(option);
        });
    });
}

export function renderTemplateList() {
    const templateList = document.getElementById("templateList");
    if (!templateList) return;

    if (templates.length === 0) {
        templateList.innerHTML = `<li class="productivity-empty" role="status">
            <span class="productivity-empty__icon" aria-hidden="true"><i data-lucide="file-stack" class="icon-sm"></i></span>
            <span class="productivity-empty__text">No templates saved yet. Save a card as a template from the add-card form.</span>
        </li>`;
        if (typeof lucide !== "undefined") lucide.createIcons({ node: templateList });
        return;
    }

    templateList.innerHTML = templates
        .map(
            (t) => `
        <li class="productivity-item productivity-item--template">
            <span class="productivity-item__icon" aria-hidden="true"><i data-lucide="file-stack" class="icon-sm"></i></span>
            <div class="productivity-item__body">
                <div class="productivity-item__text">${escapeHtml(t.Name)}</div>
                <div class="productivity-item__meta">${escapeHtml(t.Priority)} priority${t.Labels ? ` · ${escapeHtml(t.Labels)}` : ""}</div>
            </div>
            <button type="button" class="productivity-item__delete template-item-delete" data-id="${t.ID}" title="Delete template" aria-label="Delete template"><i data-lucide="trash-2" class="icon-sm"></i></button>
        </li>
    `
        )
        .join("");

    if (typeof lucide !== "undefined") lucide.createIcons({ node: templateList });

    templateList.querySelectorAll(".template-item-delete").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const id = parseInt(btn.dataset.id);
            try {
                await fetch(`/templates/${id}`, { method: "DELETE" });
                loadTemplates();
                renderTemplateList();
            } catch (error) {
                console.error("Failed to delete template:", error);
            }
        });
    });
}

export function initTemplates() {
    // Save template modal
    const saveTemplateBtn = document.getElementById("saveTemplateBtn");
    const saveTemplateModal = document.getElementById("saveTemplateModal");
    const saveTemplateForm = document.getElementById("saveTemplateForm");
    const saveTemplateCancel = document.getElementById("saveTemplateCancel");

    saveTemplateBtn?.addEventListener("click", () => {
        saveTemplateModal?.classList.add("open");
    });

    saveTemplateCancel?.addEventListener("click", () => {
        saveTemplateModal?.classList.remove("open");
    });

    saveTemplateForm?.addEventListener("submit", async (e) => {
        e.preventDefault();

        const form = document.getElementById("addForm");
        const name = saveTemplateForm.querySelector('[name="templateName"]').value.trim();

        if (!name) return;

        const addLabelsInput = document.getElementById("addLabelsInput");
        const templateData = {
            name,
            description: form.querySelector('[name="description"]')?.value || "",
            priority: form.querySelector('[name="priority"]')?.value || "Medium",
            labels: addLabelsInput?.value || "",
            subtasks:
                form
                    .querySelector('[name="subtasks"]')
                    ?.value.split("\n")
                    .filter((s) => s.trim())
                    .map((s) => `0:${s.trim()}`)
                    .join("|") || ""
        };

        try {
            await fetch("/templates", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(templateData)
            });

            saveTemplateModal.classList.remove("open");
            saveTemplateForm.reset();
            loadTemplates();
            showToast("Template saved!", "success");
        } catch (error) {
            console.error("Failed to save template:", error);
            showToast("Failed to save template", "error");
        }
    });

    // Manage templates modal
    const manageTemplatesBtn = document.getElementById("manageTemplatesBtn");
    const templateModal = document.getElementById("templateModal");
    const templateClose = document.getElementById("templateClose");
    const templateCloseX = document.getElementById("templateCloseX");

    function closeTemplateModal() {
        templateModal?.classList.remove("open");
    }

    manageTemplatesBtn?.addEventListener("click", () => {
        renderTemplateList();
        templateModal?.classList.add("open");
    });

    templateClose?.addEventListener("click", closeTemplateModal);
    templateCloseX?.addEventListener("click", closeTemplateModal);
    templateModal?.addEventListener("click", (e) => {
        if (e.target === templateModal) closeTemplateModal();
    });
}
