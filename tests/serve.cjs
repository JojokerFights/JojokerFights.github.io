// A tiny static file server for the tests (no Python needed).
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".xml": "application/xml",
  ".woff2": "font/woff2"
};

function serve(dir, port) {
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(root, path.normalize(p));
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    // like GitHub Pages: "/page" is page.html, and a missing page gets 404.html
    const found = !fs.existsSync(file) && !path.extname(file) && fs.existsSync(file + ".html") ? file + ".html" : file;
    fs.readFile(found, (err, body) => {
      if (err) {
        fs.readFile(path.join(root, "404.html"), (e2, page) => {
          if (e2 || !/\.html$|\/[^.]*$/.test(p)) { res.writeHead(404); res.end(); return; }
          res.writeHead(404, { "Content-Type": TYPES[".html"] });
          res.end(page);
        });
        return;
      }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(found).toLowerCase()] || "application/octet-stream" });
      res.end(body);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

module.exports = { serve };
