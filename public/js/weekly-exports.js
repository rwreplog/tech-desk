import { escapeHtml } from './labels.js';
import { tableLoadingSkeletonHtml } from './ui.js';

const FILE_PAGE_SIZE = 8;
const ROW_PAGE_SIZE = 25;

let previewFilename = null;
let filesPage = 1;
let rowsPage = 1;

function formatBytes(n) {
    const b = Number(n);
    if (!Number.isFinite(b) || b < 0) return '—';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function renderPager(el, { page, pageSize, total, onPage }) {
    if (!el) return;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (totalPages <= 1) {
        el.innerHTML = total > 0
            ? `<span class="weekly-exports-pager-meta">${total} total</span>`
            : '';
        return;
    }
    const prevDisabled = page <= 1 ? 'disabled' : '';
    const nextDisabled = page >= totalPages ? 'disabled' : '';
    el.innerHTML = `
        <button type="button" class="weekly-exports-pager-btn" data-pager-action="prev" ${prevDisabled} aria-label="Previous page">Prev</button>
        <span class="weekly-exports-pager-meta">Page ${page} / ${totalPages}</span>
        <button type="button" class="weekly-exports-pager-btn" data-pager-action="next" ${nextDisabled} aria-label="Next page">Next</button>
    `;
    el.querySelector('[data-pager-action="prev"]')?.addEventListener('click', () => {
        if (page > 1) onPage(page - 1);
    });
    el.querySelector('[data-pager-action="next"]')?.addEventListener('click', () => {
        if (page < totalPages) onPage(page + 1);
    });
}

async function loadFileList(page) {
    const tbody = document.getElementById('weeklyExportsFileTbody');
    const emptyEl = document.getElementById('weeklyExportsFileEmpty');
    const table = document.querySelector('.weekly-exports-files-table');
    const pagerEl = document.getElementById('weeklyExportsFilesPager');
    if (!tbody) return;

    filesPage = page;
    tbody.innerHTML = tableLoadingSkeletonHtml(4, 5);

    try {
        const res = await fetch(`/api/weekly-exports?page=${page}&pageSize=${FILE_PAGE_SIZE}`);
        if (!res.ok) throw new Error('list failed');
        const data = await res.json();
        const { items = [], total = 0, page: p = 1, pageSize = FILE_PAGE_SIZE } = data;

        if (total === 0) {
            tbody.innerHTML = '';
            emptyEl.hidden = false;
            if (table) table.hidden = true;
            pagerEl.innerHTML = '';
            return;
        }
        emptyEl.hidden = true;
        if (table) table.hidden = false;

        tbody.innerHTML = items
            .map(
                (it) => `
            <tr data-export-file="${escapeHtml(it.filename)}">
                <td>${escapeHtml(it.date)}</td>
                <td><code class="weekly-exports-fname">${escapeHtml(it.filename)}</code></td>
                <td>${formatBytes(it.size)}</td>
                <td class="weekly-exports-actions">
                    <button type="button" class="weekly-exports-action-btn" data-action="preview" data-filename="${escapeHtml(it.filename)}">Preview</button>
                    <a class="weekly-exports-action-link" href="/api/weekly-exports/download?file=${encodeURIComponent(it.filename)}" download="${escapeHtml(it.filename)}">Download</a>
                </td>
            </tr>`
            )
            .join('');

        renderPager(pagerEl, {
            page: p,
            pageSize,
            total,
            onPage: (np) => void loadFileList(np)
        });
    } catch {
        tbody.innerHTML = `<tr><td colspan="4" class="weekly-exports-error">Could not load export list.</td></tr>`;
        emptyEl.hidden = true;
        if (table) table.hidden = false;
    }
}

async function loadPreview(filename, page) {
    const wrap = document.getElementById('weeklyExportsPreviewWrap');
    const nameEl = document.getElementById('weeklyExportsPreviewName');
    const thead = document.getElementById('weeklyExportsPreviewThead');
    const tbody = document.getElementById('weeklyExportsPreviewTbody');
    const rowsPager = document.getElementById('weeklyExportsRowsPager');
    const dl = document.getElementById('weeklyExportsDownloadLink');
    if (!wrap || !thead || !tbody) return;

    previewFilename = filename;
    rowsPage = page;
    wrap.hidden = false;
    nameEl.textContent = filename;
    dl.href = `/api/weekly-exports/download?file=${encodeURIComponent(filename)}`;
    dl.setAttribute('download', filename);

    tbody.innerHTML = tableLoadingSkeletonHtml(99, 8);
    thead.innerHTML = '';
    rowsPager.innerHTML = '';

    try {
        const qs = new URLSearchParams({
            file: filename,
            page: String(page),
            pageSize: String(ROW_PAGE_SIZE)
        });
        const res = await fetch(`/api/weekly-exports/preview?${qs}`);
        if (res.status === 413) {
            tbody.innerHTML = `<tr><td colspan="99" class="weekly-exports-error">File too large to preview — use Download.</td></tr>`;
            return;
        }
        if (!res.ok) throw new Error('preview failed');
        const data = await res.json();
        const { columns = [], rows = [], totalDataRows = 0, page: p = 1, pageSize = ROW_PAGE_SIZE } = data;

        thead.innerHTML = `<tr>${columns.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join('')}</tr>`;
        if (rows.length === 0) {
            tbody.innerHTML = `<tr><td colspan="${Math.max(1, columns.length)}" class="weekly-exports-empty-cell">No data rows in this file.</td></tr>`;
        } else {
            tbody.innerHTML = rows
                .map(
                    (cells) =>
                        `<tr>${cells.map((cell) => `<td title="${escapeHtml(cell)}">${escapeHtml(cell)}</td>`).join('')}</tr>`
                )
                .join('');
        }

        renderPager(rowsPager, {
            page: p,
            pageSize,
            total: totalDataRows,
            onPage: (np) => void loadPreview(filename, np)
        });
    } catch {
        tbody.innerHTML = `<tr><td colspan="99" class="weekly-exports-error">Could not load preview.</td></tr>`;
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

/** Loads the Saved CSVs list (Review → Saved CSVs). */
export async function loadWeeklyExportsList() {
    await loadFileList(filesPage);
}

export function clearWeeklyReviewPreview() {
    previewFilename = null;
    filesPage = 1;
    rowsPage = 1;
    const wrap = document.getElementById('weeklyExportsPreviewWrap');
    if (wrap) wrap.hidden = true;
}

export function initWeeklyExports() {
    document.getElementById('weeklyExportsFileTbody')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action="preview"]');
        if (!btn) return;
        const filename = btn.getAttribute('data-filename');
        if (filename) void loadPreview(filename, 1);
    });
}
