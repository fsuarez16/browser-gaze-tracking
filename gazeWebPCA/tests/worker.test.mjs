import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Exercise the real worker and bundled OpenCV without requiring a webcam.
// This covers computation and messages, not browser permissions or rendering.
const root = new URL("../", import.meta.url);
const pending = new Map();
let resolveReady, rejectReady;
const ready = new Promise((resolve, reject) => {
  resolveReady = resolve;
  rejectReady = reject;
});
const context = vm.createContext({
  console, WebAssembly, performance, setTimeout, clearTimeout,
  atob: value => Buffer.from(value, "base64").toString("binary")
});
context.self = context;
context.location = { href: "http://localhost/gazeWebPCA/opencv-worker.js" };
context.importScripts = (...urls) => {
  for (const url of urls) {
    vm.runInContext(readFileSync(new URL(url.split("?")[0], root), "utf8"), context, { filename: url });
  }
};
context.postMessage = message => {
  if (message.type === "ready") resolveReady(message);
  if (message.type === "error") rejectReady(new Error(message.error));
  if (message.type === "patches") {
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request?.reject(new Error(message.error));
    else request?.resolve(message.patches);
  }
};

async function withTimeout(promise, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), 15000); })
    ]);
  } finally { clearTimeout(timer); }
}

vm.runInContext(readFileSync(new URL("opencv-worker.js", root), "utf8"), context, { filename: "opencv-worker.js" });
await withTimeout(ready, "OpenCV initialization");

async function checkFrame(id, intensity) {
  const width = 120, height = 90;
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const value = intensity === null ? 30 + i % 200 : intensity;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
    pixels[i + 3] = 255;
  }
  const reply = new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); });
  context.onmessage({ data: {
    type: "patches", id, width, height, pixels: pixels.buffer,
    left: [20, 30, 50, 30, 35, 35],
    right: [65, 30, 95, 30, 80, 35],
    face: [25, 40, 95, 40, 60, 15]
  } });
  const patches = await withTimeout(reply, `Frame ${id}`);
  assert.equal(patches.length, 3);
  for (let i = 0; i < patches.length; i++) {
    assert.equal(patches[i].length, i === 2 ? 480 : 720);
    assert.ok(patches[i].every(Number.isFinite), "worker features must stay finite");
  }
}

await checkFrame(1, null);
await checkFrame(2, 0);
await checkFrame(3, 255);
console.log("OpenCV worker smoke tests passed");
