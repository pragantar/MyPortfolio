/* Local preview only: node serve.js, then open http://localhost:4173. Not needed on a web host. */
const http = require('http'), fs = require('fs'), path = require('path');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };
http.createServer((req, res) => {
  let file;
  try { file = path.join(__dirname, decodeURIComponent(req.url.split('?')[0])); } catch { res.writeHead(400); return res.end(); }
  if (file !== __dirname && !file.startsWith(__dirname + path.sep)) { res.writeHead(403); return res.end(); }
  if (file.endsWith(path.sep)) file += 'index.html';
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain', 'cache-control': 'no-store' });
    res.end(err ? 'Not found' : data);
  });
}).listen(4173, '127.0.0.1', () => console.log('http://localhost:4173'));
