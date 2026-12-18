import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const types = {
  '.webp': 'image/webp',
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};

export async function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const requested = pathname.endsWith('/') ? pathname + 'index.html' : pathname;
      const file = await realpath(path.join(root, requested));
      const relative = path.relative(root, file).split(path.sep).join('/');
      const type = types[path.extname(file)];
      if (!type || !(relative === 'index.html' || /^(assets|games|js|styles)\//.test(relative))) {
        res.writeHead(404).end();
        return;
      }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': type }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
