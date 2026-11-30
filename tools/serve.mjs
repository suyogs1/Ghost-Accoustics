import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wav': 'audio/wav',
};

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

function resolveHost(argv, env) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--host' && argv[i + 1]) return argv[i + 1];
    if (arg.startsWith('--host=')) return arg.slice('--host='.length);
  }
  return env.HOST || '127.0.0.1';
}

const HOST = resolveHost(process.argv.slice(2), process.env);

const server = http.createServer((req, res) => {
  let reqPath = (req.url ?? '/').split('?')[0];
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (reqPath === '/' || reqPath === '/spike') {
    reqPath = '/packages/core/test/physical-spike.html';
  }

  const resolvedPath = path.resolve(rootDir, reqPath.replace(/^\/+/, ''));
  const rel = path.relative(rootDir, resolvedPath);

  // Security check: ensure resolvedPath stays strictly within rootDir
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(resolvedPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(`File not found: ${reqPath}`);
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(resolvedPath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`GhostAcoustics server running at http://${displayHost}:${PORT}/`);
  console.log(`Physical Spike URL: http://${displayHost}:${PORT}/packages/core/test/physical-spike.html (or http://${displayHost}:${PORT}/)`);
});

