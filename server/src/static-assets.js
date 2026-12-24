import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);

/**
 * Production front end, built in memory at start-up from client/index.html (no build tool needed):
 * every stylesheet and every deferred script listed there becomes one hashed, pre-compressed file.
 * Hashed files are cached forever; index.html and sw.js are always revalidated.
 */
export function buildClient(clientDir) {
  const read = (f) => fs.readFileSync(path.join(clientDir, f), 'utf8');
  const files = new Map();
  let html = read('index.html');

  const css = [], js = [];
  html = html.replace(/<link rel="stylesheet"([^>]*?) ?href="([^"]+)">(?:\r?\n)?/g, (_m, attrs, href) => {
    const media = /media="([^"]+)"/.exec(attrs)?.[1];
    css.push(media ? `@media ${media}{\n${read(href)}\n}` : read(href));
    return '';
  });
  html = html.replace(/<script defer src="([^"]+)"><\/script>(?:\r?\n)?/g, (_m, src) => { js.push(read(src)); return ''; });

  const add = (url, body, type, cache) => files.set(url, {
    type, cache, etag: `"${sha(body)}"`, raw: Buffer.from(body),
    br: zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }),
    gzip: zlib.gzipSync(body, { level: 9 }),
  });
  const forever = 'public, max-age=31536000, immutable', revalidate = 'no-cache';
  const cssBody = css.join('\n'), jsBody = js.join('\n;\n');
  const cssUrl = `/app.${sha(cssBody)}.css`, jsUrl = `/app.${sha(jsBody)}.js`;
  add(cssUrl, cssBody, 'text/css; charset=utf-8', forever);
  add(jsUrl, jsBody, 'text/javascript; charset=utf-8', forever);

  // Files the installed app needs to open without waiting for the network
  const shell = ['/', cssUrl, jsUrl, '/js/theme.js', '/manifest.webmanifest', ...['mark-wide.webp', 'mark-compact.webp', 'knot.webp', 'favicon.png', 'icon-192.png'].map((f) => '/assets/' + f)];
  const build = sha(html + cssUrl + jsUrl + read('sw.js') + shell.slice(3).map((f) => sha(fs.readFileSync(path.join(clientDir, f)))).join());
  html = html.replace('</head>', `<meta name="app-build" content="${build}">\n<link rel="stylesheet" href="${cssUrl}">\n<script defer src="${jsUrl}"></script>\n</head>`);
  add('/', html, 'text/html; charset=utf-8', revalidate);
  add('/sw.js', read('sw.js').replace("'__BUILD__'", JSON.stringify(build)).replace("['__SHELL__']", JSON.stringify(shell)), 'text/javascript; charset=utf-8', revalidate);
  return { build, files, cssUrl, jsUrl };
}

/** Serves the built files; anything else falls through to express.static. */
export function serveClient(client) {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const f = client.files.get(req.path === '/index.html' ? '/' : req.path);
    if (!f) return next();
    res.setHeader('Content-Type', f.type); res.setHeader('Cache-Control', f.cache);
    res.setHeader('ETag', f.etag); res.setHeader('Vary', 'Accept-Encoding');
    if (req.fresh) return res.status(304).end();
    const enc = req.acceptsEncodings('br', 'gzip');
    const body = enc === 'br' ? f.br : enc === 'gzip' ? f.gzip : f.raw;
    if (body !== f.raw) res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
