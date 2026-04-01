/* ═══════════════════════════════════════════════
   GTA V Territory Map – admin panel logic
   ═══════════════════════════════════════════════ */

let mapData = { territories: [], clips: [] };

// ── Utility ──────────────────────────────────────
function esc(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showToast(msg, ok = true) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className   = `toast ${ok ? 'ok' : 'err'} show`;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3000);
}

// ── API ──────────────────────────────────────────
async function load() {
    const res  = await fetch('/api/data');
    mapData    = await res.json();
    renderAll();
}

async function save() {
    const res  = await fetch('/api/data', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(mapData)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
}

// ── Render ────────────────────────────────────────
function renderAll() {
    document.getElementById('stat-territories').textContent = mapData.territories.length;
    document.getElementById('stat-clips').textContent       = mapData.clips.length;
    renderTerritories();
    renderClips();
}

// ── Territories ───────────────────────────────────
function renderTerritories() {
    const el = document.getElementById('territories-container');

    if (mapData.territories.length === 0) {
        el.innerHTML = '<p class="empty">No territories. Draw some on the map.</p>';
        return;
    }

    el.innerHTML = `
        <table class="data-table">
            <thead>
                <tr>
                    <th style="width:42px">Color</th>
                    <th>Name</th>
                    <th style="width:70px">Opacity</th>
                    <th style="width:90px">Points</th>
                    <th style="width:130px">Actions</th>
                </tr>
            </thead>
            <tbody id="territory-tbody"></tbody>
        </table>
    `;

    const tbody = document.getElementById('territory-tbody');
    mapData.territories.forEach(t => {
        const tr = document.createElement('tr');
        tr.dataset.id = t.id;
        tr.innerHTML = buildTerritoryRow(t);
        tbody.appendChild(tr);
    });
}

function buildTerritoryRow(t) {
    return `
        <td>
            <span class="color-swatch" style="background:${esc(t.color)}" title="${esc(t.color)}"></span>
        </td>
        <td class="cell-name">${esc(t.name)}</td>
        <td class="cell-muted">${Math.round((t.fillOpacity ?? 0.35) * 100)}%</td>
        <td class="cell-muted">${t.coordinates.length} pts</td>
        <td>
            <div class="row-actions">
                <button class="btn-sm accent" onclick="editTerritory('${t.id}')">Edit</button>
                <button class="btn-sm danger" onclick="deleteTerritory('${t.id}')">Delete</button>
            </div>
        </td>
    `;
}

function editTerritory(id) {
    const t = mapData.territories.find(x => x.id === id);
    if (!t) return;

    const tr = document.querySelector(`tr[data-id="${id}"]`);
    tr.innerHTML = `
        <td>
            <input type="color" class="color-inline" value="${esc(t.color)}" id="ec-${id}">
        </td>
        <td>
            <input type="text" class="inline-input" value="${esc(t.name)}" id="en-${id}">
        </td>
        <td colspan="2">
            <input type="range" min="0.05" max="0.9" step="0.05"
                   value="${t.fillOpacity ?? 0.35}" id="eo-${id}"
                   style="width:100%; accent-color: var(--accent);">
        </td>
        <td>
            <div class="row-actions">
                <button class="btn-sm accent" onclick="saveTerritory('${id}')">Save</button>
                <button class="btn-sm secondary" onclick="cancelEdit('${id}', 'territory')">Cancel</button>
            </div>
        </td>
    `;
}

function cancelEdit(id, type) {
    if (type === 'territory') {
        const t  = mapData.territories.find(x => x.id === id);
        const tr = document.querySelector(`tr[data-id="${id}"]`);
        if (t && tr) tr.innerHTML = buildTerritoryRow(t);
    } else {
        const c  = mapData.clips.find(x => x.id === id);
        const tr = document.querySelector(`tr[data-id="${id}"]`);
        if (c && tr) tr.innerHTML = buildClipRow(c);
    }
}

async function saveTerritory(id) {
    const t = mapData.territories.find(x => x.id === id);
    if (!t) return;

    t.name        = document.getElementById(`en-${id}`).value.trim() || t.name;
    t.color       = document.getElementById(`ec-${id}`).value;
    t.fillOpacity = parseFloat(document.getElementById(`eo-${id}`).value);

    try {
        await save();
        showToast(`Territory "${t.name}" saved`);
        renderTerritories();
        renderAll();
    } catch (err) {
        showToast(`Save failed: ${err.message}`, false);
    }
}

async function deleteTerritory(id) {
    if (!confirm('Delete this territory?')) return;
    mapData.territories = mapData.territories.filter(t => t.id !== id);
    try {
        await save();
        showToast('Territory deleted');
        renderAll();
    } catch (err) {
        showToast('Delete failed', false);
    }
}

window.editTerritory   = editTerritory;
window.saveTerritory   = saveTerritory;
window.cancelEdit      = cancelEdit;
window.deleteTerritory = deleteTerritory;

// ── Clips ─────────────────────────────────────────
function renderClips() {
    const el = document.getElementById('clips-container');

    if (mapData.clips.length === 0) {
        el.innerHTML = '<p class="empty">No clips. Add some on the map.</p>';
        return;
    }

    el.innerHTML = `
        <table class="data-table">
            <thead>
                <tr>
                    <th style="width:42px">Color</th>
                    <th>Label</th>
                    <th>URL</th>
                    <th style="width:60px">Icon</th>
                    <th style="width:130px">Actions</th>
                </tr>
            </thead>
            <tbody id="clips-tbody"></tbody>
        </table>
    `;

    const tbody = document.getElementById('clips-tbody');
    mapData.clips.forEach(c => {
        const tr = document.createElement('tr');
        tr.dataset.id = c.id;
        tr.innerHTML  = buildClipRow(c);
        tbody.appendChild(tr);
    });
}

function buildClipRow(c) {
    const iconHtml = c.iconType === 'image' && c.iconUrl
        ? `<img src="${esc(c.iconUrl)}" style="width:22px;height:22px;border-radius:4px;object-fit:cover" alt="">`
        : `<span style="font-size:1.1rem">${esc(c.emoji || '📍')}</span>`;

    const urlHtml = c.url
        ? `<a href="${esc(c.url)}" target="_blank" rel="noopener" class="table-link">${esc(c.url.slice(0, 40))}${c.url.length > 40 ? '…' : ''}</a>`
        : '<span class="cell-muted">—</span>';

    return `
        <td>
            <span class="color-swatch" style="background:${esc(c.color || '#3b82f6')}" title="${esc(c.color || '')}"></span>
        </td>
        <td class="cell-name">${esc(c.label)}</td>
        <td>${urlHtml}</td>
        <td style="text-align:center">${iconHtml}</td>
        <td>
            <div class="row-actions">
                <button class="btn-sm accent" onclick="editClip('${c.id}')">Edit</button>
                <button class="btn-sm danger" onclick="deleteClip('${c.id}')">Delete</button>
            </div>
        </td>
    `;
}

function editClip(id) {
    const c  = mapData.clips.find(x => x.id === id);
    if (!c) return;
    const tr = document.querySelector(`tr[data-id="${id}"]`);
    const isImage = c.iconType === 'image';
    tr.innerHTML = `
        <td>
            <input type="color" class="color-inline" value="${esc(c.color || '#3b82f6')}" id="cc-${id}">
        </td>
        <td>
            <input type="text" class="inline-input" value="${esc(c.label)}" id="cl-${id}">
        </td>
        <td>
            <input type="url" class="inline-input" value="${esc(c.url || '')}" id="cu-${id}" placeholder="https://...">
        </td>
        <td colspan="1">
            <select class="inline-input" id="cit-${id}" onchange="toggleClipIconEdit('${id}')">
                <option value="emoji" ${!isImage ? 'selected' : ''}>Emoji</option>
                <option value="image" ${isImage ? 'selected' : ''}>Image URL</option>
            </select>
            <input type="text" class="inline-input" id="ce-${id}"
                   value="${esc(c.emoji || '📍')}" maxlength="2"
                   placeholder="📍" ${isImage ? 'style="display:none"' : ''}>
            <input type="url" class="inline-input" id="ciu-${id}"
                   value="${esc(c.iconUrl || '')}" placeholder="/blips/1.png"
                   ${!isImage ? 'style="display:none"' : ''}>
        </td>
        <td>
            <div class="row-actions">
                <button class="btn-sm accent" onclick="saveClip('${id}')">Save</button>
                <button class="btn-sm secondary" onclick="cancelEdit('${id}', 'clip')">Cancel</button>
            </div>
        </td>
    `;
}

function toggleClipIconEdit(id) {
    const isImage = document.getElementById(`cit-${id}`).value === 'image';
    document.getElementById(`ce-${id}`).style.display  = isImage ? 'none' : '';
    document.getElementById(`ciu-${id}`).style.display = isImage ? '' : 'none';
}

async function saveClip(id) {
    const c = mapData.clips.find(x => x.id === id);
    if (!c) return;

    c.label    = document.getElementById(`cl-${id}`).value.trim() || c.label;
    c.url      = document.getElementById(`cu-${id}`).value.trim();
    c.color    = document.getElementById(`cc-${id}`).value;
    c.iconType = document.getElementById(`cit-${id}`).value;
    c.emoji    = document.getElementById(`ce-${id}`).value || '📍';
    c.iconUrl  = document.getElementById(`ciu-${id}`).value.trim();

    try {
        await save();
        showToast(`Clip "${c.label}" saved`);
        renderClips();
        renderAll();
    } catch (err) {
        showToast(`Save failed: ${err.message}`, false);
    }
}

async function deleteClip(id) {
    if (!confirm('Delete this clip?')) return;
    mapData.clips = mapData.clips.filter(c => c.id !== id);
    try {
        await save();
        showToast('Clip deleted');
        renderAll();
    } catch (err) {
        showToast('Delete failed', false);
    }
}

window.editClip            = editClip;
window.toggleClipIconEdit  = toggleClipIconEdit;
window.saveClip            = saveClip;
window.deleteClip          = deleteClip;

// ── Export ────────────────────────────────────────
document.getElementById('export-btn').addEventListener('click', () => {
    window.location.href = '/api/export';
});

// ── Import ────────────────────────────────────────
document.getElementById('import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        const text = await file.text();
        const data = JSON.parse(text);
        const res  = await fetch('/api/import', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify(data)
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error);
        mapData = data;
        renderAll();
        showToast(json.message);
    } catch (err) {
        showToast(`Import failed: ${err.message}`, false);
    }
    e.target.value = '';
});

// ── Clear All ─────────────────────────────────────
document.getElementById('clear-btn').addEventListener('click', async () => {
    const msg = `Clear ALL data?\n\n  • ${mapData.territories.length} territories\n  • ${mapData.clips.length} clips\n\nThis cannot be undone.`;
    if (!confirm(msg)) return;
    mapData = { territories: [], clips: [] };
    try {
        await save();
        renderAll();
        showToast('All data cleared');
    } catch (err) {
        showToast('Clear failed', false);
    }
});

// ── Init ──────────────────────────────────────────
load().catch(() => showToast('Failed to load data', false));
