const center_x = 117.3;
const center_y = 172.8;
const scale_x = 0.02072;
const scale_y = 0.0205;

CUSTOM_CRS = L.extend({}, L.CRS.Simple, {
    projection: L.Projection.LonLat,
    scale: function (zoom) {
        return Math.pow(2, zoom);
    },
    zoom: function (sc) {
        return Math.log(sc) / 0.6931471805599453;
    },
    distance: function (pos1, pos2) {
        var x_difference = pos2.lng - pos1.lng;
        var y_difference = pos2.lat - pos1.lat;
        return Math.sqrt(x_difference * x_difference + y_difference * y_difference);
    },
    transformation: new L.Transformation(scale_x, center_x, -scale_y, center_y),
    infinite: true
});

// No bounds needed to avoid breaking the simpler map structure

// Custom Gyazo Tile Layer to use external images for map tiles
const GyazoTileLayer = L.TileLayer.extend({
    getTileUrl: function (coords) {
        const styleKey = this.options.id;
        const key = `${coords.z}/${coords.x}/${coords.y}`;
        if (TILE_MAPPINGS && TILE_MAPPINGS[styleKey] && TILE_MAPPINGS[styleKey][key]) {
            return TILE_MAPPINGS[styleKey][key];
        }
        // Fallback to empty tile if coordinate not found
        return (TILE_MAPPINGS && TILE_MAPPINGS[styleKey] && TILE_MAPPINGS[styleKey]['empty']) ? TILE_MAPPINGS[styleKey]['empty'] : '';
    }
});

var SateliteStyle = new GyazoTileLayer('', { id: 'satellite', minZoom: 0, maxZoom: 8, noWrap: true, continuousWorld: false, attribution: 'Online map GTA V' }),
    AtlasStyle = new GyazoTileLayer('', { id: 'atlas', minZoom: 0, maxZoom: 5, noWrap: true, continuousWorld: false, attribution: 'Online map GTA V' }),
    GridStyle = new GyazoTileLayer('', { id: 'grid', minZoom: 0, maxZoom: 5, noWrap: true, continuousWorld: false, attribution: 'Online map GTA V' });

var BlipGroup = L.layerGroup();
var Icons = {
    "Blips": BlipGroup,
};

var mymap = L.map('map', {
    crs: CUSTOM_CRS,
    minZoom: 1,
    maxZoom: 5,
    Zoom: 5,
    maxNativeZoom: 5,
    preferCanvas: true,
    layers: [SateliteStyle, BlipGroup],
    center: [0, 0],
    zoom: 3,
});

var layersControl = L.control.layers({ "Satelite": SateliteStyle, "Atlas": AtlasStyle, "Grid": GridStyle }, Icons).addTo(mymap);

function customIcon(hexColor) {
    return L.divIcon({
        className: 'custom-div-icon',
        html: `<div style="background-color: ${hexColor}; width: 18px; height: 18px; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 4px rgba(0,0,0,0.5);"></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -11]
    });
}

// --- New Blip Management Logic ---

let savedBlips = [];
let activeBlip = null;
const roundingSelect = document.getElementById('rounding');
const mapStyleSelect = document.getElementById('map-style');
const collectionTitleInput = document.getElementById('collection-title');
const blipListContainer = document.getElementById('blip-list');
const blipLabelInput = document.getElementById('blip-label');
const blipColorInput = document.getElementById('blip-color');
const blipXInput = document.getElementById('blip-x');
const blipYInput = document.getElementById('blip-y');
const addBlipBtn = document.getElementById('add-blip-btn');
const copyUrlBtn = document.getElementById('copy-url-btn');

function updatePageMetadata(title) {
    const displayTitle = title ? `${title} | GTA V Map` : "GTA V Interactive Map";
    document.title = displayTitle;

    // Update Meta Tags
    const ogTitle = document.getElementById('og-title');
    const ogDesc = document.getElementById('og-desc');

    if (ogTitle) ogTitle.setAttribute('content', displayTitle);
    if (ogDesc) {
        const count = savedBlips.length;
        ogDesc.setAttribute('content', `Shared collection with ${count} custom blip${count === 1 ? '' : 's'}.`);
    }
}

function getRounding() {
    return parseInt(roundingSelect.value) || 2;
}

function formatCoord(val) {
    const precision = getRounding();
    return parseFloat(val).toFixed(precision);
}

// Map Style Sync
const styles = {
    'satellite': SateliteStyle,
    'atlas': AtlasStyle,
    'grid': GridStyle
};

function setMapStyle(styleKey) {
    Object.values(styles).forEach(style => mymap.removeLayer(style));
    if (styles[styleKey]) {
        mymap.addLayer(styles[styleKey]);
        mapStyleSelect.value = styleKey;
    }
}

mapStyleSelect.addEventListener('change', (e) => {
    setMapStyle(e.target.value);
    syncToUrl();
});

// Map Click: Move Active Blip or Place New
mymap.on('click', function (e) {
    const y = parseFloat(formatCoord(e.latlng.lat));
    const x = parseFloat(formatCoord(e.latlng.lng));

    if (activeBlip && !activeBlip.locked) {
        // MOVE EXISTING
        activeBlip.y = y;
        activeBlip.x = x;
        activeBlip.marker.setLatLng([y, x]);
        activeBlip.marker.getPopup().setContent(`<b>${activeBlip.label}</b><br>Y: ${y}<br>X: ${x}`);
        renderBlipList();
        syncToUrl();
    } else {
        // PLACE NEW
        const color = blipColorInput.value;
        const label = blipLabelInput.value || `Pin #${savedBlips.length + 1}`;
        activeBlip = addBlip(label, y, x, color);
    }

    blipYInput.value = y;
    blipXInput.value = x;
});

function addBlip(label, y, x, color, updateUrl = true) {
    const blip = {
        id: Date.now() + Math.random(),
        label: label,
        y: parseFloat(y),
        x: parseFloat(x),
        color: color || "#ffffff",
        locked: false
    };

    const marker = L.marker([blip.y, blip.x], {
        icon: customIcon(blip.color),
        draggable: true
    }).addTo(BlipGroup);

    marker.bindPopup(`<b>${blip.label}</b><br>Y: ${blip.y}<br>X: ${blip.x}`);

    marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        activeBlip = blip;
        renderBlipList();
    });

    // Update coordinates on drag
    marker.on('dragend', function (event) {
        const position = marker.getLatLng();
        blip.y = parseFloat(formatCoord(position.lat));
        blip.x = parseFloat(formatCoord(position.lng));
        marker.setLatLng([blip.y, blip.x]); // Snap to rounded
        marker.getPopup().setContent(`<b>${blip.label}</b><br>Y: ${blip.y}<br>X: ${blip.x}`);
        activeBlip = blip;
        renderBlipList();
        syncToUrl();
    });

    blip.marker = marker;
    savedBlips.push(blip);

    renderBlipList();
    if (updateUrl) syncToUrl();
    return blip;
}

function toggleLock(id) {
    const blip = savedBlips.find(b => b.id === id);
    if (blip) {
        blip.locked = !blip.locked;
        if (blip.locked) {
            blip.marker.dragging.disable();
            if (activeBlip === blip) activeBlip = null;
        } else {
            blip.marker.dragging.enable();
            activeBlip = blip;
        }
        renderBlipList();
        syncToUrl();
    }
}
window.toggleLock = toggleLock;

function removeBlip(id) {
    const index = savedBlips.findIndex(b => b.id === id);
    if (index !== -1) {
        if (activeBlip === savedBlips[index]) activeBlip = null;
        BlipGroup.removeLayer(savedBlips[index].marker);
        savedBlips.splice(index, 1);
        renderBlipList();
        syncToUrl();
    }
}
window.removeBlip = removeBlip; // Make it global for the onclick attribute

function renderBlipList() {
    blipListContainer.innerHTML = '';
    savedBlips.forEach(blip => {
        const item = document.createElement('div');
        const isActive = activeBlip === blip;
        item.className = `blip-item ${isActive ? 'active' : ''}`;
        const lockIcon = blip.locked ? '🔒' : '🔓';

        item.innerHTML = `
            <div class="blip-info" style="cursor: pointer; flex: 1;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <div style="width: 10px; height: 10px; border-radius: 50%; background: ${blip.color}; border: 1px solid white;"></div>
                    <span class="blip-name">${blip.label}</span>
                </div>
                <span class="blip-coords">Y: ${blip.y.toFixed(2)}, X: ${blip.x.toFixed(2)}</span>
            </div>
            <div style="display: flex; gap: 4px;">
                <button class="secondary" style="padding: 4px 8px; font-size: 0.8rem; flex: none; width: 32px;" onclick="event.stopPropagation(); toggleLock(${blip.id})">${lockIcon}</button>
                <button class="delete-btn" style="flex: none; width: 32px;" onclick="event.stopPropagation(); removeBlip(${blip.id})">&times;</button>
            </div>
        `;

        item.addEventListener('click', () => {
            activeBlip = blip;
            mymap.panTo([blip.y, blip.x]);
            renderBlipList();
        });

        blipListContainer.appendChild(item);
    });
    updatePageMetadata(collectionTitleInput.value);
}

function syncToUrl() {
    // Format: Label,Y,X,Color (hex without #)
    const data = savedBlips.map(b => `${encodeURIComponent(b.label)},${b.y},${b.x},${b.color.substring(1)}`).join('|');
    const url = new URL(window.location);
    if (data) {
        url.searchParams.set('blips', data);
    } else {
        url.searchParams.delete('blips');
    }
    url.searchParams.set('round', roundingSelect.value);
    url.searchParams.set('style', mapStyleSelect.value);

    const title = collectionTitleInput.value.trim();
    if (title) {
        url.searchParams.set('title', title);
    } else {
        url.searchParams.delete('title');
    }

    window.history.replaceState({}, '', url);
    updatePageMetadata(title);
}

function loadFromUrl() {
    const params = new URLSearchParams(window.location.search);

    const title = params.get('title');
    if (title) {
        collectionTitleInput.value = title;
        updatePageMetadata(title);
    }

    const round = params.get('round');
    if (round) {
        roundingSelect.value = round;
    }

    const style = params.get('style');
    if (style) {
        setMapStyle(style);
    }

    const blipsParam = params.get('blips');
    if (blipsParam) {
        const blipStrings = blipsParam.split('|');
        blipStrings.forEach(s => {
            const parts = s.split(',');
            if (parts.length >= 3) {
                const label = decodeURIComponent(parts[0]);
                const y = parts[1];
                const x = parts[2];
                const color = parts[3] ? `#${parts[3]}` : "#ffffff";
                addBlip(label, y, x, color, false);
            }
        });
    }
}

// Event Listeners
addBlipBtn.addEventListener('click', () => {
    // "Place it" logic: clear active blip so next click is fresh
    activeBlip = null;
    blipLabelInput.value = ''; // Reset for next pin
    renderBlipList();
});

roundingSelect.addEventListener('change', () => {
    syncToUrl();
});

copyUrlBtn.addEventListener('click', () => {
    // Force a final sync just in case
    syncToUrl();

    // Copy the current URL (which now has Title, Style, Rounding, and Blips)
    navigator.clipboard.writeText(window.location.href).then(() => {
        const originalText = copyUrlBtn.innerText;
        copyUrlBtn.innerText = "URL Copied!";
        setTimeout(() => copyUrlBtn.innerText = originalText, 2000);
    });
});

// Init
loadFromUrl();