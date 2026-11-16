const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const DATA = path.join(__dirname, 'data');
const BACKUPS_DIR = path.join(DATA, 'backups');
const PRODUCTS_DIR = path.join(PUBLIC, 'images', 'products');

// Ensure necessary directories exist
if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });
if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
if (!fs.existsSync(PRODUCTS_DIR)) fs.mkdirSync(PRODUCTS_DIR, { recursive: true });

// In-memory store for waiter calls (max 50 recent items)
const waiterCalls = [];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
};

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function createBackup() {
  try {
    const src = path.join(DATA, 'menu.json');
    if (!fs.existsSync(src)) return;
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const dest = path.join(BACKUPS_DIR, `menu_${stamp}.json`);
    fs.copyFileSync(src, dest);

    // Keep latest 30 backups
    const files = fs.readdirSync(BACKUPS_DIR)
      .filter(f => f.startsWith('menu_') && f.endsWith('.json'))
      .sort()
      .reverse();
    if (files.length > 30) {
      files.slice(30).forEach(f => {
        try { fs.unlinkSync(path.join(BACKUPS_DIR, f)); } catch(e) {}
      });
    }
  } catch(err) {
    console.error('Backup error:', err.message);
  }
}

http.createServer((req, res) => {
  let urlPath = req.url.split('?')[0];
  if (urlPath === '/') urlPath = '/index.html';

  // CORS preflight
  if (req.method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  // ── POST /save-menu ───────────────────────────────────────────────
  if (req.method === 'POST' && (urlPath === '/save-menu' || urlPath === '/api/save-menu')) {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const menu = JSON.parse(body);
        createBackup(); // Auto backup previous version before saving
        fs.writeFileSync(path.join(DATA, 'menu.json'), JSON.stringify(menu, null, 2), 'utf8');
        cors(res);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, message: 'Menü başarıyla kaydedildi ve yedeklendi.' }));
      } catch (e) {
        cors(res);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  // ── GET /api/backups ──────────────────────────────────────────────
  if (req.method === 'GET' && urlPath === '/api/backups') {
    try {
      const files = fs.readdirSync(BACKUPS_DIR)
        .filter(f => f.startsWith('menu_') && f.endsWith('.json'))
        .sort()
        .reverse()
        .map(f => {
          const stat = fs.statSync(path.join(BACKUPS_DIR, f));
          return {
            filename: f,
            time: stat.mtime.toISOString(),
            size: stat.size
          };
        });
      cors(res);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, backups: files }));
    } catch (e) {
      cors(res);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // ── POST /api/restore-backup ──────────────────────────────────────
  if (req.method === 'POST' && urlPath === '/api/restore-backup') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { filename } = JSON.parse(body);
        const safeName = path.basename(filename);
        const backupFile = path.join(BACKUPS_DIR, safeName);
        if (!fs.existsSync(backupFile)) {
          throw new Error('Yedek dosyası bulunamadı: ' + safeName);
        }
        createBackup(); // Safety backup of current state
        fs.copyFileSync(backupFile, path.join(DATA, 'menu.json'));
        cors(res);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, message: 'Yedek başarıyla geri yüklendi.' }));
      } catch (e) {
        cors(res);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  // ── POST /api/call-waiter ─────────────────────────────────────────
  if (req.method === 'POST' && urlPath === '/api/call-waiter') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const callItem = {
          id: 'call_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
          table: payload.table || 'Belirtilmedi',
          type: payload.type || 'Garson Çağrısı',
          note: payload.note || '',
          time: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          timestamp: Date.now(),
          resolved: false
        };
        waiterCalls.unshift(callItem);
        if (waiterCalls.length > 50) waiterCalls.pop();
        cors(res);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, call: callItem }));
      } catch (e) {
        cors(res);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  // ── GET /api/waiter-calls ─────────────────────────────────────────
  if (req.method === 'GET' && urlPath === '/api/waiter-calls') {
    cors(res);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, calls: waiterCalls }));
    return;
  }

  // ── POST /api/resolve-waiter-call ─────────────────────────────────
  if (req.method === 'POST' && urlPath === '/api/resolve-waiter-call') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const { id } = JSON.parse(body);
        const item = waiterCalls.find(c => c.id === id);
        if (item) item.resolved = true;
        cors(res);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        cors(res);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  // ── POST /upload-image ────────────────────────────────────────────
  if (req.method === 'POST' && (urlPath === '/upload-image' || urlPath === '/api/upload-image')) {
    const ct = req.headers['content-type'] || '';
    const boundaryMatch = ct.match(/boundary=(.+)$/);
    if (!boundaryMatch) {
      cors(res);
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Multipart boundary bulunamadı' }));
      return;
    }
    const boundary = '--' + boundaryMatch[1];
    const chunks = [];
    req.on('data', d => chunks.push(d));
    req.on('end', () => {
      try {
        const buf = Buffer.concat(chunks);
        const boundaryBuf = Buffer.from(boundary);
        const parts = [];
        let start = 0;
        while (start < buf.length) {
          const idx = buf.indexOf(boundaryBuf, start);
          if (idx === -1) break;
          const next = buf.indexOf(boundaryBuf, idx + boundaryBuf.length);
          if (next === -1) break;
          parts.push(buf.slice(idx + boundaryBuf.length, next));
          start = next;
        }

        let fileData = null, filename = 'upload.jpg';
        for (const part of parts) {
          const headerEnd = part.indexOf('\r\n\r\n');
          if (headerEnd === -1) continue;
          const header = part.slice(0, headerEnd).toString();
          if (!header.includes('filename=')) continue;
          const fnMatch = header.match(/filename="([^"]+)"/);
          if (fnMatch) filename = fnMatch[1].replace(/[^a-zA-Z0-9._-]/g, '_');
          fileData = part.slice(headerEnd + 4, part.length - 2);
          break;
        }

        if (!fileData || !fileData.length) throw new Error('Yüklenecek görsel verisi bulunamadı');
        const ext = path.extname(filename) || '.jpg';
        const safeName = 'img_' + Date.now() + ext;
        fs.writeFileSync(path.join(PRODUCTS_DIR, safeName), fileData);
        cors(res);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, url: '/images/products/' + safeName }));
      } catch (e) {
        cors(res);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  // ── GET /data/menu.json & /api/menu ───────────────────────────────
  if (urlPath === '/data/menu.json' || urlPath === '/api/menu') {
    const fp = path.join(DATA, 'menu.json');
    if (fs.existsSync(fp)) {
      cors(res);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fs.readFileSync(fp));
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
    return;
  }

  // ── Static files from public/ ─────────────────────────────────────
  const filePath = path.join(PUBLIC, urlPath);
  const ext = path.extname(filePath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    cors(res);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(fs.readFileSync(filePath));
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end(`404 Not Found: ${urlPath}`);
  }

}).listen(PORT, () => {
  console.log(`\n✨ Bayramoğlu QR Menü Ultra-Premium Sunucusu Aktif!\n`);
  console.log(`🍽️  Müşteri Menüsü:    http://localhost:${PORT}`);
  console.log(`⚙️  Admin Paneli:      http://localhost:${PORT}/admin.html`);
  console.log(`📱 Masa QR Yöneticisi: http://localhost:${PORT}/qr.html\n`);
});
