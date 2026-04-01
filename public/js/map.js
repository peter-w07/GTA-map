/* ═══════════════════════════════════════════════
   GTA V Territory Map – main map logic
   ═══════════════════════════════════════════════ */

// ── Custom CRS (identical to original) ──────────
const center_x = 117.3;
const center_y = 172.8;
const scale_x  = 0.02072;
const scale_y  = 0.0205;

const CUSTOM_CRS = L.extend({}, L.CRS.Simple, {
    projection: L.Projection.LonLat,
    scale:    (zoom) => Math.pow(2, zoom),
    zoom:     (sc)   => Math.log(sc) / 0.6931471805599453,
    distance: (a, b) => {
        const dx = b.lng - a.lng, dy = b.lat - a.lat;
        return Math.sqrt(dx * dx + dy * dy);
    },
    transformation: new L.Transformation(scale_x, center_x, -scale_y, center_y),
    infinite: true
});

// ── Tile Layers ──────────────────────────────────
const SateliteStyle = L.tileLayer('mapStyles/styleSatelite/{z}/{x}/{y}.jpg', {
    minZoom: 0, maxZoom: 8, noWrap: true, attribution: 'GTA V Map'
});
const AtlasStyle = L.tileLayer('mapStyles/styleAtlas/{z}/{x}/{y}.jpg', {
    minZoom: 0, maxZoom: 5, noWrap: true, attribution: 'GTA V Map'
});
const GridStyle = L.tileLayer('mapStyles/styleGrid/{z}/{x}/{y}.png', {
    minZoom: 0, maxZoom: 5, noWrap: true, attribution: 'GTA V Map'
});

// ── Layer Groups ─────────────────────────────────
const TerritoryGroup = L.layerGroup();
const ClipGroup      = L.layerGroup();

// ── Map Init ─────────────────────────────────────
const map = L.map('map', {
    crs:         CUSTOM_CRS,
    minZoom:     1,
    maxZoom:     5,
    preferCanvas: false,
    layers:      [SateliteStyle, TerritoryGroup, ClipGroup],
    center:      [0, 0],
    zoom:        3
});

L.control.layers(
    { 'Satellite': SateliteStyle, 'Atlas': AtlasStyle, 'Grid': GridStyle },
    { 'Territories': TerritoryGroup, 'Clips': ClipGroup }
).addTo(map);

// ── State ────────────────────────────────────────
let mapData       = { territories: [], clips: [] };
let activeDrawer  = null;   // current L.Draw handler
let placingClip   = false;
// Map of territory id → { polygon, labelMarker }
const tLayers     = {};
// Map of clip id → marker
const cMarkers    = {};

// ── Utility ──────────────────────────────────────
function uid() {
    return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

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
    el._t = setTimeout(() => el.classList.remove('show'), 2800);
}

// ── API ──────────────────────────────────────────
async function loadData() {
    try {
        const res = await fetch('/api/data');
        if (!res.ok) throw new Error();
        mapData = await res.json();
        renderAll();
    } catch {
        showToast('Failed to load map data', false);
    }
}

async function saveData() {
    try {
        const res = await fetch('/api/data', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify(mapData)
        });
        if (!res.ok) throw new Error();
    } catch {
        showToast('Failed to save data', false);
    }
}

// ── Render everything from mapData ───────────────
function renderAll() {
    TerritoryGroup.clearLayers();
    ClipGroup.clearLayers();
    Object.keys(tLayers).forEach(k => delete tLayers[k]);
    Object.keys(cMarkers).forEach(k => delete cMarkers[k]);

    mapData.territories.forEach(renderTerritory);
    mapData.clips.forEach(renderClip);
    refreshTerritoryList();
    refreshClipList();
}

// ── Territories ──────────────────────────────────
function renderTerritory(t) {
    const polygon = L.polygon(t.coordinates, {
        color:       t.color,
        fillColor:   t.color,
        fillOpacity: t.fillOpacity ?? 0.35,
        weight:      2,
        opacity:     0.85
    }).addTo(TerritoryGroup);

    polygon.bindPopup(`<b>${esc(t.name)}</b>`);

    // Label at polygon centroid
    const center = polygon.getBounds().getCenter();
    const labelMarker = L.marker(center, {
        icon: L.divIcon({
            className: '',
            html: `<div class="t-label">${esc(t.name)}</div>`,
            iconSize:   [0, 0],
            iconAnchor: [0, 0]
        }),
        interactive: false,
        zIndexOffset: -500
    }).addTo(TerritoryGroup);

    tLayers[t.id] = { polygon, labelMarker };
}

function addTerritory(coordinates, name, color, fillOpacity) {
    const t = {
        id:          `t_${uid()}`,
        name:        name || `Territory ${mapData.territories.length + 1}`,
        color:       color || '#ef4444',
        fillOpacity: fillOpacity ?? 0.35,
        coordinates
    };
    mapData.territories.push(t);
    renderTerritory(t);
    refreshTerritoryList();
    saveData();
    showToast(`Territory "${t.name}" added`);
    return t;
}

function deleteTerritory(id) {
    const entry = tLayers[id];
    if (entry) {
        TerritoryGroup.removeLayer(entry.polygon);
        TerritoryGroup.removeLayer(entry.labelMarker);
        delete tLayers[id];
    }
    mapData.territories = mapData.territories.filter(t => t.id !== id);
    refreshTerritoryList();
    saveData();
}

window.deleteTerritory = deleteTerritory;

function refreshTerritoryList() {
    const container = document.getElementById('territory-list');
    const count     = mapData.territories.length;
    document.getElementById('territory-count').textContent = count;

    if (count === 0) {
        container.innerHTML = '<p class="empty-msg">No territories yet. Draw one above!</p>';
        return;
    }

    container.innerHTML = '';
    mapData.territories.forEach(t => {
        const el = document.createElement('div');
        el.className    = 'list-item';
        el.dataset.id   = t.id;
        el.innerHTML = `
            <div class="item-body" title="Click to zoom">
                <span class="color-chip" style="background:${t.color}"></span>
                <span class="item-name">${esc(t.name)}</span>
            </div>
            <button class="icon-btn del-btn" onclick="deleteTerritory('${t.id}')" title="Delete">&times;</button>
        `;
        el.querySelector('.item-body').addEventListener('click', () => {
            const entry = tLayers[t.id];
            if (entry) map.fitBounds(entry.polygon.getBounds(), { padding: [40, 40] });
        });
        container.appendChild(el);
    });
}

// ── Clips ─────────────────────────────────────────
function clipIcon(clip) {
    if (clip.iconType === 'image' && clip.iconUrl) {
        return L.icon({
            iconUrl:     clip.iconUrl,
            iconSize:    [32, 32],
            iconAnchor:  [16, 16],
            popupAnchor: [0, -18]
        });
    }
    const emoji = clip.emoji || '📍';
    const bg    = clip.color || '#3b82f6';
    return L.divIcon({
        className: '',
        html: `<div class="clip-marker" style="background:${bg}">${emoji}</div>`,
        iconSize:    [34, 34],
        iconAnchor:  [17, 17],
        popupAnchor: [0, -20]
    });
}

function buildPopup(clip) {
    let html = `<b>${esc(clip.label)}</b>`;
    if (clip.url) {
        html += `<br><a href="${esc(clip.url)}" target="_blank" rel="noopener" class="popup-link">&#128279; Open Link</a>`;
    }
    return html;
}

function renderClip(clip) {
    const marker = L.marker([clip.lat, clip.lng], {
        icon:      clipIcon(clip),
        draggable: true
    }).addTo(ClipGroup);

    marker.bindPopup(buildPopup(clip));

    marker.on('dragend', () => {
        const pos = marker.getLatLng();
        clip.lat  = pos.lat;
        clip.lng  = pos.lng;
        saveData();
    });

    cMarkers[clip.id] = marker;
}

function addClip(lat, lng) {
    const label    = document.getElementById('clip-label').value.trim() || `Clip ${mapData.clips.length + 1}`;
    const url      = document.getElementById('clip-url').value.trim();
    const iconType = document.getElementById('clip-icon-type').value;
    const emoji    = document.getElementById('clip-emoji').value || '📍';
    const iconUrl  = document.getElementById('clip-icon-url').value.trim();
    const color    = document.getElementById('clip-color').value;

    const clip = {
        id:       `c_${uid()}`,
        label, url, iconType, emoji, iconUrl, color,
        lat, lng
    };
    mapData.clips.push(clip);
    renderClip(clip);
    refreshClipList();
    saveData();
    showToast(`Clip "${label}" placed`);

    // exit placing mode
    stopPlacingClip();
}

function deleteClip(id) {
    const marker = cMarkers[id];
    if (marker) { ClipGroup.removeLayer(marker); delete cMarkers[id]; }
    mapData.clips = mapData.clips.filter(c => c.id !== id);
    refreshClipList();
    saveData();
}

window.deleteClip = deleteClip;

function refreshClipList() {
    const container = document.getElementById('clip-list');
    const count     = mapData.clips.length;
    document.getElementById('clip-count').textContent = count;

    if (count === 0) {
        container.innerHTML = '<p class="empty-msg">No clips yet. Add one above!</p>';
        return;
    }

    container.innerHTML = '';
    mapData.clips.forEach(c => {
        const el = document.createElement('div');
        el.className  = 'list-item';
        el.dataset.id = c.id;
        const icon = c.iconType === 'image' && c.iconUrl
            ? `<img src="${esc(c.iconUrl)}" class="clip-thumb" alt="">`
            : `<span class="clip-thumb-emoji">${c.emoji || '📍'}</span>`;

        el.innerHTML = `
            <div class="item-body" title="Click to zoom">
                <span class="color-chip" style="background:${c.color || '#3b82f6'}"></span>
                <div class="item-meta">
                    <span class="item-name">${esc(c.label)}</span>
                    ${c.url ? `<span class="item-sub">${esc(c.url.replace(/^https?:\/\//, '').slice(0, 32))}${c.url.length > 36 ? '…' : ''}</span>` : ''}
                </div>
            </div>
            <button class="icon-btn del-btn" onclick="deleteClip('${c.id}')" title="Delete">&times;</button>
        `;
        el.querySelector('.item-body').addEventListener('click', () => {
            const m = cMarkers[c.id];
            if (m) { map.panTo([c.lat, c.lng]); m.openPopup(); }
        });
        container.appendChild(el);
    });
}

// ── Drawing ───────────────────────────────────────
function currentDrawOptions() {
    const color   = document.getElementById('territory-color').value;
    const opacity = parseFloat(document.getElementById('territory-opacity').value);
    return {
        shapeOptions: {
            color,
            fillColor:   color,
            fillOpacity: opacity,
            weight:      2,
            opacity:     0.85
        }
    };
}

function setDrawBtn(active) {
    document.getElementById('draw-polygon-btn').classList.toggle('active', active === 'polygon');
    document.getElementById('draw-rect-btn').classList.toggle('active', active === 'rect');
    map.getContainer().style.cursor = active ? 'crosshair' : '';
}

function stopDraw() {
    if (activeDrawer) { activeDrawer.disable(); activeDrawer = null; }
    setDrawBtn(null);
}

document.getElementById('draw-polygon-btn').addEventListener('click', () => {
    if (activeDrawer && activeDrawer instanceof L.Draw.Polygon) { stopDraw(); return; }
    stopDraw();
    activeDrawer = new L.Draw.Polygon(map, currentDrawOptions());
    activeDrawer.enable();
    setDrawBtn('polygon');
});

document.getElementById('draw-rect-btn').addEventListener('click', () => {
    if (activeDrawer && activeDrawer instanceof L.Draw.Rectangle) { stopDraw(); return; }
    stopDraw();
    activeDrawer = new L.Draw.Rectangle(map, currentDrawOptions());
    activeDrawer.enable();
    setDrawBtn('rect');
});

map.on(L.Draw.Event.CREATED, (e) => {
    stopDraw();
    const lls   = e.layer.getLatLngs()[0];
    const coords = lls.map(ll => [ll.lat, ll.lng]);
    const name   = document.getElementById('territory-name').value.trim();
    const color  = document.getElementById('territory-color').value;
    const opacity = parseFloat(document.getElementById('territory-opacity').value);
    addTerritory(coords, name, color, opacity);
});

map.on(L.Draw.Event.DRAWSTOP, stopDraw);

// ── Clip Placement Mode ───────────────────────────
function stopPlacingClip() {
    placingClip = false;
    const btn = document.getElementById('place-clip-btn');
    btn.textContent = '📌 Place Clip on Map';
    btn.classList.remove('active');
    document.getElementById('clip-hint').style.display = 'none';
    map.getContainer().style.cursor = '';
}

document.getElementById('place-clip-btn').addEventListener('click', () => {
    if (placingClip) { stopPlacingClip(); return; }
    stopDraw();
    placingClip = true;
    const btn = document.getElementById('place-clip-btn');
    btn.textContent = 'Click map to place…';
    btn.classList.add('active');
    document.getElementById('clip-hint').style.display = 'block';
    map.getContainer().style.cursor = 'crosshair';
});

map.on('click', (e) => {
    if (placingClip) {
        addClip(e.latlng.lat, e.latlng.lng);
    }
});

// ── Color inputs ──────────────────────────────────
document.getElementById('territory-color').addEventListener('input', (e) => {
    document.getElementById('territory-color-hex').textContent = e.target.value;
});

document.getElementById('territory-opacity').addEventListener('input', (e) => {
    document.getElementById('opacity-value').textContent = parseFloat(e.target.value).toFixed(2);
});

document.getElementById('clip-color').addEventListener('input', (e) => {
    document.getElementById('clip-color-hex').textContent = e.target.value;
});

document.getElementById('clip-icon-type').addEventListener('change', (e) => {
    const isImage = e.target.value === 'image';
    document.getElementById('clip-emoji-group').style.display  = isImage ? 'none' : '';
    document.getElementById('clip-image-group').style.display  = isImage ? '' : 'none';
});

// ── Map Style ─────────────────────────────────────
const mapStyles = { satellite: SateliteStyle, atlas: AtlasStyle, grid: GridStyle };

document.getElementById('map-style').addEventListener('change', (e) => {
    Object.values(mapStyles).forEach(s => map.removeLayer(s));
    map.addLayer(mapStyles[e.target.value] || SateliteStyle);
});

// ── Tabs ──────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(btn.dataset.tab).classList.add('active');
    });
});

// ── Export / Import (Settings tab) ───────────────
document.getElementById('import-btn').addEventListener('click', () => {
    document.getElementById('import-file').click();
});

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

// ── Init ──────────────────────────────────────────
loadData();
