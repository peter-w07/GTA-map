const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data', 'mapdata.json');

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/mapStyles', express.static(path.join(__dirname, 'mapStyles')));
app.use('/blips', express.static(path.join(__dirname, 'blips')));

function ensureDataFile() {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(DATA_FILE)) {
        fs.writeFileSync(DATA_FILE, JSON.stringify({ territories: [], clips: [] }, null, 2));
    }
}

ensureDataFile();

// Pages
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

// API: read all data
app.get('/api/data', (_req, res) => {
    try {
        res.json(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
    } catch (err) {
        res.status(500).json({ error: 'Failed to read data' });
    }
});

// API: overwrite all data
app.post('/api/data', (req, res) => {
    try {
        const data = req.body;
        if (!Array.isArray(data.territories) || !Array.isArray(data.clips)) {
            return res.status(400).json({ error: 'Invalid structure: must have territories[] and clips[]' });
        }
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Failed to save data' });
    }
});

// API: export as file download
app.get('/api/export', (_req, res) => {
    try {
        res.download(DATA_FILE, 'gta-map-data.json');
    } catch (err) {
        res.status(500).json({ error: 'Export failed' });
    }
});

// API: import — accepts raw JSON body
app.post('/api/import', (req, res) => {
    try {
        const data = req.body;
        if (!Array.isArray(data.territories) || !Array.isArray(data.clips)) {
            return res.status(400).json({ error: 'Invalid format: expected { territories: [], clips: [] }' });
        }
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        res.json({
            success: true,
            message: `Imported ${data.territories.length} territories and ${data.clips.length} clips`
        });
    } catch (err) {
        res.status(400).json({ error: 'Invalid JSON' });
    }
});

app.listen(PORT, () => {
    console.log(`GTA V Map → http://localhost:${PORT}`);
    console.log(`Admin     → http://localhost:${PORT}/admin`);
});
