import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { serveVisualEngine, visualEngineMount } from "./visual-engine-server.mjs";

test("3D product pages load through the mount with a bridge and correct asset types", async t => {
  const server = http.createServer((req, res) => serveVisualEngine(req, res, decodeURIComponent(req.url.split("?")[0])));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}${visualEngineMount}`;
  const redirect = await fetch(base, { redirect: "manual" });
  assert.equal(redirect.status, 308);
  const index = await fetch(base + "/");
  const html = await index.text();
  assert.equal(index.status, 200);
  assert.equal((html.match(/visual-engine-bridge.js/g) || []).length, 1);
  for (const product of ["ROCK", "C800", "GM32", "X9", "X10", "MOON", "C1200"]) {
    const response = await fetch(`${base}/${product}/index.html`);
    const source = await response.text();
    assert.equal(response.status, 200, product);
    assert(source.includes(`data-product="${product}"`), product);
    assert(source.includes("visual-engine-bridge.js"), product);
    const head = await fetch(`${base}/${product}/asset.js`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.match(head.headers.get("content-type"), /javascript/);
    assert(Number(head.headers.get("content-length")) > 100000);
    assert.equal(await head.text(), "");
  }
  const hdri = await fetch(base + "/HDRI/manifest.js");
  assert.equal(hdri.status, 200);
  const texture = await fetch(base + "/GM32/" + encodeURIComponent("前置摄像头.png"), { method: "HEAD" });
  assert.equal(texture.status, 200);
  assert.equal(texture.headers.get("content-type"), "image/png");
});

test("3D mount rejects writes, private archive metadata, tools and path escapes", async t => {
  const server = http.createServer((req, res) => serveVisualEngine(req, res, decodeURIComponent(req.url)));
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}${visualEngineMount}`;
  for (const suffix of ["/.toolhub.json", "/README.txt", "/tools/build-x10-optics.py", "/ROCK/%2e%2e%5c%2e%2e%5cserver.js", "/C1200/missing.js"]) {
    assert.equal((await fetch(base + suffix)).status, 404, suffix);
  }
  assert.equal((await fetch(base + "/", { method: "POST", body: "test" })).status, 405);
});
