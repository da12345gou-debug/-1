import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
};

test("disabled new branches reject direct access and generation while legacy extension remains usable", { timeout: 30000 }, async (t) => {
  const received = [];
  const upstreams = [];
  const ports = {};
  for (const id of ["extend", "extend-multi", "extend-background"]) {
    const upstream = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      if (req.method === "POST") received.push({ id, body: JSON.parse(Buffer.concat(chunks).toString()) });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ imageUrl: "/outputs/result.png", filename: "result.png" }));
    });
    upstreams.push(upstream);
    ports[id] = await listen(upstream);
  }
  const reservation = http.createServer();
  const port = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const temporary = await mkdtemp(path.join(os.tmpdir(), "gtm-extension-test-"));
  let stderr = "";
  const child = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      GENERATED_OUTPUT_ROOT: temporary,
      WORKBENCH_ACCESS_PASSWORD: "extension-test-user",
      WORKBENCH_OWNER_PASSWORD: "extension-test-owner",
      EXTEND_DAILY_LIMIT: "1",
      EXTEND_COPY_PORT: String(ports.extend),
      EXTEND_MULTI_COPY_PORT: String(ports["extend-multi"]),
      EXTEND_BACKGROUND_COPY_PORT: String(ports["extend-background"])
    },
    stdio: ["ignore", "ignore", "pipe"], windowsHide: true
  });
  child.stderr.on("data", (data) => { stderr += data; });
  t.after(async () => {
    if (child.exitCode === null) { child.kill(); await once(child, "exit"); }
    for (const upstream of upstreams) await new Promise((resolve) => upstream.close(resolve));
    assert(temporary.startsWith(path.join(os.tmpdir(), "gtm-extension-test-")));
    await rm(temporary, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { ready = (await fetch(`${base}/healthz`)).ok; } catch { /* Await startup. */ }
    if (ready) break;
    if (child.exitCode !== null) throw Error(stderr);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, stderr);
  const jar = new Map();
  async function request(url, body, authorized = true) {
    const response = await fetch(base + url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", cookie: authorized ? [...jar].map(([key, value]) => `${key}=${value}`).join("; ") : "" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0];
      const at = pair.indexOf("=");
      jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }
  assert.equal((await request("/tools/extend-multi/", undefined, false)).status, 401);
  assert.equal((await request("/api/unlock", { password: "extension-test-user" })).status, 200);
  const index = await (await request("/")).text();
  for (const id of ["aggregate", "copy", "landing", "extend", "extend-multi", "extend-background"]) {
    assert(index.includes(`data-tool="${id}"`));
  }
  for (const id of ["extend-multi", "extend-background"]) {
    assert.match(index, new RegExp(`data-tool="${id}" disabled`));
    assert.equal((await request(`/tools/${id}/`)).status, 503);
    assert.equal((await request(`/tools/${id}/api/extend-image`, { runId: `${id}-first` })).status, 503);
  }
  const statuses = (await (await request("/api/tools")).json()).tools;
  for (const id of ["extend-multi", "extend-background"]) {
    assert.equal(statuses.find((tool) => tool.id === id).status.disabled, true);
  }
  for (const id of ["extend"]) {
    assert.equal((await request(`/tools/${id}/server.js`)).status, 404);
    const response = await request(`/tools/${id}/api/extend-image`, { runId: `${id}-first`, width: 750, height: 410 });
    assert.equal(response.status, 200, `${id} should have its own quota`);
    assert.equal((await response.json()).imageUrl, `/tools/${id}/outputs/result.png`);
  }
  for (const id of ["extend"]) {
    const repeat = await request(`/tools/${id}/api/extend-image`, { runId: `${id}-first`, sourceUrl: `/tools/${id}/outputs/result.png` });
    assert.equal(repeat.status, 200);
    assert.equal(received.at(-1).body.sourceUrl, "/outputs/result.png");
    assert.equal((await request(`/tools/${id}/api/extend-image`, { runId: `${id}-second` })).status, 429);
  }
  assert.equal((await request("/tools/extend-background/api/extend-image", null)).status, 503);
  assert(received.every((request) => request.id === "extend"));
  const originalClient = await readFile(path.join(root, "tools/extend-multi/app.js"), "utf8");
  const backgroundClient = await readFile(path.join(root, "tools/extend-background/app.js"), "utf8");
  assert.match(originalClient, /主标题文字修改为/);
  assert.doesNotMatch(backgroundClient, /主标题|副标题|左标题|标题区域|textFields|inlineFillMarkup|ensureField/);
  assert.match(backgroundClient, /disabled: true/);
});
