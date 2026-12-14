import { open, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = await realpath(dirname(fileURLToPath(import.meta.url)));
const types = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".wasm":"application/wasm",".task":"application/octet-stream",".json":"application/json; charset=utf-8"};

createServer(async (request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400).end("Invalid URL");
    return;
  }

  let handle;
  try {
    const file = await realpath(resolve(root, "." + (pathname === "/" ? "/index.html" : pathname)));
    const local = relative(root, file);
    if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    handle = await open(file);
    if (!(await handle.stat()).isFile()) throw new Error("Not a file");
    response.writeHead(200, {"Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control":"no-cache"});
    const stream = handle.createReadStream();
    response.on("close", () => stream.destroy());
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  } catch {
    await handle?.close();
    response.writeHead(404).end("Not found");
  }
}).listen(8080, "127.0.0.1", () => console.log("PCA-Enhanced Webcam Gaze Tracker: http://127.0.0.1:8080/"));
