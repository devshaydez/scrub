// Tiny static server for the built Scrub dashboard. No dependencies.
// Serves the repository root so /scrub/dashboard/ mirrors the GitHub Pages
// path, with ../deployments.json and ../errors.json resolving to the repo root.
//
// Usage: node scripts/dashboard-serve.mjs [port]   (default 4173)
// Then open http://localhost:4173/scrub/dashboard/
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const server = createServer(async (req, res) => {
  try {
    let urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (['/', '/dashboard', '/dashboard/', '/scrub', '/scrub/', '/scrub/dashboard'].includes(urlPath)) {
      res.writeHead(302, { location: '/scrub/dashboard/' }).end();
      return;
    }
    // Mirror GitHub Pages project path: /scrub/<repo path> maps to <repo root>/<path>.
    let fileUrlPath = urlPath.startsWith('/scrub/') ? urlPath.slice('/scrub'.length) : urlPath;
    if (fileUrlPath.endsWith('/')) fileUrlPath += 'index.html';
    const filePath = normalize(join(ROOT, fileUrlPath));
    if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    const info = await stat(filePath);
    const size = info.size;
    const type = TYPES[extname(filePath)] || 'application/octet-stream';
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
        return;
      }
      let start = match[1] === '' ? null : Number(match[1]);
      let end = match[2] === '' ? null : Number(match[2]);
      if (start === null && end !== null) {
        start = Math.max(0, size - end);
        end = size - 1;
      } else if (start !== null && end === null) {
        end = size - 1;
      } else if (start === null && end === null) {
        start = 0;
        end = size - 1;
      }
      if (start > end || start >= size) {
        res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
        return;
      }
      end = Math.min(end, size - 1);
      const body = await readFile(filePath);
      res.writeHead(206, {
        'content-type': type,
        'content-length': end - start + 1,
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes',
      });
      res.end(body.subarray(start, end + 1));
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': type,
      'content-length': size,
      'accept-ranges': 'bytes',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
  }
});

server.listen(PORT, () => {
  console.log(`Scrub dashboard: http://localhost:${PORT}/scrub/dashboard/`);
  console.log(`Data: http://localhost:${PORT}/scrub/deployments.json`);
});
