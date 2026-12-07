import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import dotenv from 'dotenv';
import { api, initialize, nightly } from './src/api.mjs';
import { isDbConfigured, closePool, query } from './src/db.mjs';

dotenv.config();

let repo = null;

if (isDbConfigured()) {
  console.log('[CivicTrack] Using Supabase PostgreSQL database.');
  try {
    // Quick probe to verify database connectivity
    await query('SELECT NOW()');
    console.log('[CivicTrack] Successfully connected to database pooler.');
    // Trigger scheduled catch-up scoring run
    await nightly();
  } catch (err) {
    console.warn('[CivicTrack] Warning connecting to PostgreSQL:', err.message);
    console.warn('[CivicTrack] Ensure you ran the SQL migration in Supabase SQL editor and set DATABASE_URL.');
  }
} else {
  console.log('[CivicTrack] DATABASE_URL not set in .env. Falling back to local SQLite database.');
  const { DatabaseSync } = await import('node:sqlite');
  await mkdir('data', { recursive: true });
  const db = new DatabaseSync(process.env.CIVICTRACK_DB || 'data/civictrack.sqlite');
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS civic_state (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL)');
  repo = {
    init: async body => db.prepare('INSERT OR IGNORE INTO civic_state (id,body) VALUES (1,?)').run(body),
    read: async () => db.prepare('SELECT version,body FROM civic_state WHERE id=1').get(),
    cas: async (version, body) => db.prepare('UPDATE civic_state SET version=version+1,body=? WHERE id=1 AND version=?').run(body, version).changes === 1
  };
  await initialize(repo);
  await nightly(repo);
}

// Scheduled scoring job check (every 60 seconds)
const timer = setInterval(() => {
  nightly(repo).catch(console.error);
}, 60000);
timer.unref();

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/mangaluru-5-wards.geojson': ['mangaluru-5-wards.geojson', 'application/geo+json; charset=utf-8']
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    // API Routes
    if (url.pathname.startsWith('/api/')) {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1100000) {
          res.writeHead(413, { 'content-type': 'application/json' });
          res.end('{"error":"Upload is too large."}');
          return;
        }
        chunks.push(chunk);
      }

      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        ...(req.method !== 'GET' && req.method !== 'HEAD' ? { body: Buffer.concat(chunks) } : {})
      });

      const response = await api(request, repo);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    // Static Assets
    const entry = files[url.pathname];
    if (!entry) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    res.writeHead(200, {
      'content-type': entry[1],
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin'
    });
    res.end(await readFile(new URL(`./public/${entry[0]}`, import.meta.url)));
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end('Server error');
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, '127.0.0.1', () => {
  console.log(`CivicTrack ready at http://localhost:${port}`);
});

process.on('SIGINT', () => {
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
});
