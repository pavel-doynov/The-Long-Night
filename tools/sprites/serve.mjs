// Serves the sprite renderer and saves what it draws.
//   node tools/sprites/serve.mjs <folder with the unpacked model packs> [port]
// Then open http://localhost:5180 and press a button (or call window.build('witch')).
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeVersions } from './versions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const packs = resolve(process.argv[2] ?? join(root, 'art-src'));
const port = Number(process.argv[3] ?? 5180);
const out = join(root, 'public/sprites');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.bin': 'application/octet-stream' };

/** Short names for the packs, whatever their zip was called. */
function index(dir, list = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) index(p, list);
    else if (/\.(gltf|glb|fbx|png)$/i.test(f) && !/Legacy|Unity|unity|Unreal Normals|Normals-Unreal/.test(p)) list.push(p.slice(packs.length + 1).split(sep).join('/'));
  }
  return list;
}
const files = index(packs);

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (req.method === 'POST' && path === '/save') {
    const name = url.searchParams.get('name') ?? '';
    if (!/^[\w@-]+\.(png|webp|json)$/.test(name)) return void res.writeHead(400).end('bad name');
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const dir = url.searchParams.get('preview') ? join(packs, '..', 'preview') : out;
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), Buffer.concat(parts));
      if (dir === out) writeVersions();
      res.end('ok');
    });
    return;
  }
  if (path === '/files') return void res.writeHead(200, { 'content-type': MIME['.json'] }).end(JSON.stringify(files));
  const [, top, ...rest] = path.split('/');
  const base = { three: join(root, 'node_modules/three'), packs }[top];
  const file = base ? join(base, normalize(rest.join('/'))) : join(here, normalize(path === '/' ? 'index.html' : path));
  if (!file.startsWith(base ?? here)) return void res.writeHead(403).end();
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Sprite renderer on http://localhost:${port}, ${files.length} model files`));
