import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { apply } from "../lib/index.js";
import {
  cleanHostEnvironment, createDesktopController,
} from "../lib/pet-desktop-controller.js";
import { desktopPreferencesStore } from "../lib/pet-desktop-settings.js";
import {
  avoidPlacement, cleanAvoidZone, mountPetRoutes,
} from "../lib/pet-routes.js";
import { settingsStore } from "../lib/pet-settings.js";
import { sampleMotionPack } from "../assets/pet/studio-packs.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

async function withRoutes(home, mount, run) {
  const previousHome = process.env.DSH_HOME;
  const previousHost = process.env.QINGXIAO_PET_HOST;
  process.env.DSH_HOME = home;
  process.env.QINGXIAO_PET_HOST = join(home, "missing-host.exe");
  mkdirSync(join(home, "profiles", "web"), { recursive: true });
  const routes = new Map();
  const ctx = {
    webServer: {
      register(route) {
        routes.set(route.path, route.handler);
        return () => routes.delete(route.path);
      },
    },
    connection: { requestRejection: () => undefined },
    on() { return () => {}; },
  };
  let dispose;
  const server = createServer(async (req, res) => {
    const handler = routes.get(new URL(req.url || "/", "http://127.0.0.1").pathname);
    if (!handler) {
      res.writeHead(404).end();
      return;
    }
    try {
      await handler(req, res);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, message: error.message }));
      } else {
        res.destroy();
      }
    }
  });
  try {
    dispose = mount(ctx);
    await new Promise((accept, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", accept);
    });
    return await run({
      base: `http://127.0.0.1:${server.address().port}`,
      routes,
      ctx,
    });
  } finally {
    if (dispose) await dispose();
    await new Promise(accept => {
      server.close(accept);
      server.closeAllConnections?.();
    });
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    if (previousHost === undefined) delete process.env.QINGXIAO_PET_HOST;
    else process.env.QINGXIAO_PET_HOST = previousHost;
  }
}

test("pet stores preserve corrupt files and leave no temporary files", () => {
  const home = mkdtempSync(join(tmpdir(), "qx-store-"));
  try {
    const petPath = join(home, "qx-pet.json");
    const desktopPath = join(home, "qx-pet-desktop.json");
    writeFileSync(petPath, "{broken", "utf8");
    writeFileSync(desktopPath, "{broken", "utf8");

    assert.equal(settingsStore(petPath).read().height, 200);
    assert.equal(desktopPreferencesStore(desktopPath).read().alwaysOnTop, true);
    assert.equal(readFileSync(`${petPath}.corrupt`, "utf8"), "{broken");
    assert.equal(readFileSync(`${desktopPath}.corrupt`, "utf8"), "{broken");
    settingsStore(petPath).read();
    desktopPreferencesStore(desktopPath).read();
    assert.equal(readdirSync(home).filter(name => name.startsWith("qx-pet.json.corrupt")).length, 1);
    assert.equal(readdirSync(home).filter(name => name.startsWith("qx-pet-desktop.json.corrupt")).length, 1);

    settingsStore(petPath).update({ height: 240 });
    desktopPreferencesStore(desktopPath).update({ alwaysOnTop: false });
    assert.equal(settingsStore(petPath).read().height, 240);
    assert.equal(desktopPreferencesStore(desktopPath).read().alwaysOnTop, false);
    assert.equal(existsSync(`${petPath}.${process.pid}.tmp`), false);
    assert.equal(existsSync(`${desktopPath}.${process.pid}.tmp`), false);

    writeFileSync(petPath, "{BROKEN", "utf8");
    assert.equal(settingsStore(petPath).read().height, 200);
    const corruptCopies = readdirSync(home).filter(name => name.startsWith("qx-pet.json.corrupt"));
    assert.ok(corruptCopies.length >= 2);
    assert.ok(corruptCopies.some(name => readFileSync(join(home, name), "utf8") === "{BROKEN"));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("pet routes enforce same-origin JSON writes and return clean 413 responses", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-routes-"));
  try {
    await withRoutes(home, ctx => mountPetRoutes(ctx), async ({ base }) => {
      let response = await fetch(`${base}/qx-pet/ui/save`, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
        body: "{}",
      });
      assert.equal(response.status, 403);

      response = await fetch(`${base}/qx-pet/ui/save`, {
        method: "POST",
        headers: { "content-type": "text/plain", "sec-fetch-site": "same-origin" },
        body: "{}",
      });
      assert.equal(response.status, 415);

      response = await fetch(`${base}/qx-pet/ui/restore`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      });
      assert.equal(response.status, 403);

      response = await fetch(`${base}/qx-pet/ui/save`, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: JSON.stringify({ settings: { height: 200 }, padding: "x".repeat(20_000) }),
      });
      assert.equal(response.status, 413);
      assert.equal((await response.json()).ok, false);

      response = await fetch(`${base}/qx-pet/cursor`, {
        headers: { accept: "text/event-stream", "sec-fetch-site": "same-origin" },
      });
      assert.equal(response.status, 204);
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("observable undo and quiet-override changes always advance the state revision", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-revision-"));
  try {
    await withRoutes(home, ctx => mountPetRoutes(ctx), async ({ base }) => {
      let response = await fetch(`${base}/qx-pet/ui/state`);
      let state = await response.json();
      const initialRevision = state.revision;

      response = await fetch(`${base}/qx-pet/ui/profile`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "companion", operation: "apply" }),
      });
      state = await response.json();
      assert.equal(state.profiles.undo, true);
      assert.ok(state.revision > initialRevision);
      const appliedRevision = state.revision;

      response = await fetch(`${base}/qx-pet/ui/restore`, { method: "POST" });
      state = await response.json();
      assert.equal(state.profiles.undo, false);
      assert.ok(state.revision > appliedRevision);

      const now = new Date();
      const format = date => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
      const from = new Date(now.getTime() - 5 * 60_000);
      const to = new Date(now.getTime() + 5 * 60_000);
      response = await fetch(`${base}/qx-pet/ui/save`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          settings: { quietSchedule: { mode: "daily", from: format(from), to: format(to) } },
        }),
      });
      state = await response.json();
      assert.equal(state.quiet.active, true);
      const quietRevision = state.revision;

      response = await fetch(`${base}/qx-pet/ui/quiet-override`, { method: "POST" });
      state = await response.json();
      assert.equal(state.quiet.active, false);
      assert.ok(state.quiet.ignoreUntil > Date.now());
      assert.ok(state.revision > quietRevision);
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("skin routes isolate registries, preserve corrupt personas, and validate writes atomically", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-skin-"));
  try {
    await withRoutes(home, ctx => apply(ctx), async ({ base }) => {
      let response = await fetch(`${base}/api/dsh-qingxiao/persona-library`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "create", name: "Bad\r\n# injected", soul: "original-soul", style: "original-style" }),
      });
      assert.equal(response.status, 200);
      let body = await response.json();
      assert.equal(body.personas.find(item => item.id === body.id).name, "Bad # injected");

      response = await fetch(`${base}/api/dsh-qingxiao/persona-docs`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ soul: "changed-soul", style: "x".repeat(2 * 1024 * 1024 + 1) }),
      });
      assert.equal(response.status, 400);
      response = await fetch(`${base}/api/dsh-qingxiao/persona-docs`);
      body = await response.json();
      assert.equal(body.soul, "original-soul");
      assert.equal(body.style, "original-style");

      response = await fetch(`${base}/api/dsh-qingxiao/settings`, {
        method: "PUT",
        headers: { "content-type": "application/jsonp" },
        body: "{}",
      });
      assert.equal(response.status, 415);

      response = await fetch(`${base}/api/dsh-qingxiao/settings`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settings: { lightBackground: "https://user:pass@example.com/a.jpg" } }),
      });
      body = await response.json();
      assert.equal(Object.hasOwn(body.settings, "lightBackground"), false);

      const library = join(home, "profiles", "web", "data", "dsh-client-ui-skin-qingxiao", "persona", "library.json");
      writeFileSync(library, "{broken", "utf8");
      response = await fetch(`${base}/api/dsh-qingxiao/persona-library`);
      assert.equal(response.status, 200);
      assert.equal(readFileSync(`${library}.corrupt`, "utf8"), "{broken");
    });

    const homeTwo = mkdtempSync(join(tmpdir(), "qx-skin-two-"));
    try {
      const previousHome = process.env.DSH_HOME;
      const previousHost = process.env.QINGXIAO_PET_HOST;
      process.env.DSH_HOME = homeTwo;
      process.env.QINGXIAO_PET_HOST = join(homeTwo, "missing-host.exe");
      const makeCtx = () => {
        const routes = new Map();
        return {
          routes,
          ctx: {
            webServer: {
              register(route) {
                routes.set(route.path, route.handler);
                return () => routes.delete(route.path);
              },
            },
            connection: { requestRejection: () => undefined },
            on() { return () => {}; },
          },
        };
      };
      const first = makeCtx();
      const second = makeCtx();
      const disposeFirst = apply(first.ctx);
      const disposeSecond = apply(second.ctx);
      assert.ok(first.routes.size >= 10);
      assert.equal(first.routes.size, second.routes.size);
      await disposeFirst();
      await disposeSecond();
      if (previousHome === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = previousHome;
      if (previousHost === undefined) delete process.env.QINGXIAO_PET_HOST;
      else process.env.QINGXIAO_PET_HOST = previousHost;
    } finally {
      rmSync(homeTwo, { recursive: true, force: true });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("plugin activation rolls back already registered routes when a later mount fails", () => {
  const home = mkdtempSync(join(tmpdir(), "qx-rollback-"));
  const previousHome = process.env.DSH_HOME;
  try {
    process.env.DSH_HOME = home;
    mkdirSync(join(home, "profiles", "web"), { recursive: true });
    const active = new Set();
    let eventListeners = 0;
    const ctx = {
      webServer: {
        register(route) {
          if (route.path === "/qx-pet/health") throw new Error("simulated pet mount failure");
          active.add(route.path);
          return () => active.delete(route.path);
        },
      },
      connection: { requestRejection: () => undefined },
      on() {
        eventListeners++;
        return () => { eventListeners--; };
      },
    };
    assert.throws(() => apply(ctx), /simulated pet mount failure/);
    assert.deepEqual([...active], []);
    assert.equal(eventListeners, 0);
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  }
});

test("media uploads still stream with ranges and only accept valid image bodies", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-media-"));
  try {
    await withRoutes(home, ctx => apply(ctx), async ({ base }) => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
      let response = await fetch(`${base}/api/dsh-qingxiao/media?kind=poster&name=test.png`, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: png,
      });
      assert.equal(response.status, 201);
      const uploaded = await response.json();
      assert.equal(uploaded.bytes, png.length);

      response = await fetch(`${base}${uploaded.src}`, { headers: { range: "bytes=0-7" } });
      assert.equal(response.status, 206);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), png.subarray(0, 8));

      response = await fetch(`${base}/api/dsh-qingxiao/media?kind=poster`, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: Buffer.from("not-an-image"),
      });
      assert.equal(response.status, 415);

      response = await fetch(`${base}/api/dsh-qingxiao/media?kind=poster&name=second.png`, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: png,
      });
      assert.equal(response.status, 201);
      const second = await response.json();
      const index = join(home, "profiles", "web", "data", "dsh-client-ui-skin-qingxiao", "media", "index.json");
      writeFileSync(join(index, "..", "a".repeat(32) + ".png"), Buffer.alloc(0));
      writeFileSync(index, "{broken", "utf8");
      response = await fetch(`${base}/api/dsh-qingxiao/media`);
      const recovered = await response.json();
      assert.equal(recovered.corrupt, true);
      assert.deepEqual(new Set(recovered.items.map(item => item.id)), new Set([uploaded.id, second.id]));
      assert.equal(readFileSync(`${index}.corrupt`, "utf8"), "{broken");
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("media uploads validate split WebM headers without rejecting valid chunking", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-media-chunks-"));
  try {
    await withRoutes(home, ctx => apply(ctx), async ({ base }) => {
      const webm = Buffer.alloc(48);
      webm.set([0x1a, 0x45, 0xdf, 0xa3], 0);
      webm.set([0x42, 0x82], 20);
      webm.write("webm", 22, "latin1");
      const chunks = [webm.subarray(0, 16), webm.subarray(16, 32), webm.subarray(32)];
      const result = await new Promise((accept, reject) => {
        const request = httpRequest(`${base}/api/dsh-qingxiao/media?kind=video&name=split.webm`, {
          method: "PUT",
          headers: { "content-type": "video/webm", "transfer-encoding": "chunked" },
        }, response => {
          const buffers = [];
          response.on("data", chunk => buffers.push(chunk));
          response.on("end", () => {
            accept({
              status: response.statusCode,
              body: JSON.parse(Buffer.concat(buffers).toString("utf8")),
            });
          });
        });
        request.on("error", reject);
        for (const chunk of chunks) request.write(chunk);
        request.end();
      });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      assert.equal(result.body.mime, "video/webm");
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("persona documents cannot forge or leave behind plugin block sentinels", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-persona-sentinel-"));
  const end = "<!-- qingxiao-skin:persona:end -->";
  const start = "<!-- qingxiao-skin:persona:start -->";
  try {
    await withRoutes(home, ctx => apply(ctx), async ({ base }) => {
      let response = await fetch(`${base}/api/dsh-qingxiao/persona-library`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: "Marker test",
          soul: `before\n${end}\nafter`,
          style: "style",
        }),
      });
      assert.equal(response.status, 400);

      const personaDir = join(home, "profiles", "web", "data", "dsh-client-ui-skin-qingxiao", "persona");
      mkdirSync(personaDir, { recursive: true });
      writeFileSync(join(personaDir, "library.json"), JSON.stringify([{
        id: "p-legacy",
        name: "Legacy",
        soul: `before\n${end}\nafter`,
        style: "style",
      }]));
      writeFileSync(join(personaDir, "persona.json"), JSON.stringify({
        enabled: true,
        activeId: "p-legacy",
        source: "custom",
        oocWords: end,
      }));
      writeFileSync(join(home, "AGENTS.md"), "user-notes\n");

      response = await fetch(`${base}/api/dsh-qingxiao/persona-apply`, { method: "POST" });
      assert.equal(response.status, 200);
      let agents = readFileSync(join(home, "AGENTS.md"), "utf8");
      assert.equal(agents.split(start).length - 1, 1);
      assert.equal(agents.split(end).length - 1, 1);

      response = await fetch(`${base}/api/dsh-qingxiao/persona`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settings: { enabled: false } }),
      });
      assert.equal(response.status, 200);
      agents = readFileSync(join(home, "AGENTS.md"), "utf8");
      assert.equal(agents, "user-notes\n");
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("first-install dark default is claimed once and never overrides a light choice", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-theme-default-"));
  try {
    await withRoutes(home, ctx => {
      writeFileSync(join(home, "profiles", "web", "cordis.patch.yml"), "[]\n", "utf8");
      const first = apply(ctx);
      const second = apply(ctx);
      return () => {
        second();
        first();
      };
    }, async ({ base }) => {
      const patch = join(home, "profiles", "web", "cordis.patch.yml");
      assert.match(readFileSync(patch, "utf8"), /preference: dark/);

      writeFileSync(patch, readFileSync(patch, "utf8").replace("preference: dark", "preference: light"), "utf8");
      let response = await fetch(`${base}/api/dsh-qingxiao/theme-default`);
      let body = await response.json();
      assert.equal(body.appliedNow, false);
      assert.equal(body.preference, "light");

      writeFileSync(patch, readFileSync(patch, "utf8").replace("preference: light", "preference: dark"), "utf8");
      response = await fetch(`${base}/api/dsh-qingxiao/theme-default`);
      body = await response.json();
      assert.equal(body.appliedNow, true);
      assert.equal(body.preference, "dark");

      response = await fetch(`${base}/api/dsh-qingxiao/theme-default`);
      body = await response.json();
      assert.equal(body.appliedNow, false);
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("motion pack routes validate auditions, persist the deck atomically, and preserve corrupt files", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-motion-pack-"));
  try {
    await withRoutes(home, ctx => mountPetRoutes(ctx), async ({ base }) => {
      let response = await fetch(`${base}/qx-pet/ui/motion-pack`);
      assert.deepEqual(await response.json(), { version: 1, packs: [], active: null });

      response = await fetch(`${base}/qx-pet/ui/motion-pack/read`, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ value: "{}" }),
      });
      assert.equal(response.status, 403);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/read`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: "{bad json" }),
      });
      assert.equal(response.status, 400);

      const pack = sampleMotionPack();
      response = await fetch(`${base}/qx-pet/ui/motion-pack/read`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: pack }),
      });
      assert.equal(response.status, 200);
      const preview = await response.json();
      assert.ok(preview.token && preview.pack.id === pack.id && !preview.replaces);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/enable`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: preview.token }),
      });
      assert.equal(response.status, 409);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/begin`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: preview.token, move: "glance" }),
      });
      assert.equal(await response.json(), true);
      await new Promise(resolve => setTimeout(resolve, 140));
      response = await fetch(`${base}/qx-pet/ui/motion-pack/played`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: preview.token, move: "glance", proof: { move: "glance", draws: 8 } }),
      });
      assert.equal(await response.json(), true);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/enable`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: preview.token }),
      });
      assert.equal(response.status, 200);
      let deck = await response.json();
      assert.equal(deck.active, pack.id);
      assert.equal(deck.packs.length, 1);
      response = await fetch(`${base}/qx-pet/settings`);
      assert.equal((await response.json()).motionPack.id, pack.id);
      const deckPath = join(home, "qx-pet-motion-deck.json");
      assert.equal(JSON.parse(readFileSync(deckPath, "utf8")).active, pack.id);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/activate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: null }),
      });
      assert.equal((await response.json()).active, null);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/activate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: pack.id }),
      });
      assert.equal((await response.json()).active, pack.id);

      response = await fetch(`${base}/qx-pet/ui/state`);
      const state = await response.json();
      assert.equal(state.motion.active, pack.id);
      assert.equal(state.capabilities.motionPacks, true);

      response = await fetch(`${base}/qx-pet/ui/motion-pack/remove`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: pack.id }),
      });
      deck = await response.json();
      assert.deepEqual(deck, { version: 1, packs: [], active: null });
    });

    const deckPath = join(home, "qx-pet-motion-deck.json");
    writeFileSync(deckPath, "{broken", "utf8");
    await withRoutes(home, ctx => mountPetRoutes(ctx), async ({ base }) => {
      const response = await fetch(`${base}/qx-pet/ui/motion-pack`);
      assert.deepEqual(await response.json(), { version: 1, packs: [], active: null });
      assert.equal(readFileSync(`${deckPath}.corrupt`, "utf8"), "{broken");
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("avoid geometry and window-mode routes fail safely with actionable state", async () => {
  assert.deepEqual(cleanAvoidZone({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }), { x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  assert.equal(cleanAvoidZone({ x: 0.9, y: 0.9, w: 0.2, h: 0.2 }), null);

  const area = { left: 0, top: 0, width: 1000, height: 800 };
  const box = { x: 800, y: 600, width: 160, height: 200 };
  const plan = avoidPlacement(box, area, { x: 0.65, y: 0.6, w: 0.35, h: 0.4 });
  assert.ok(plan);
  assert.equal(plan.fallback, "右上角");
  assert.deepEqual(plan.point, { x: 831, y: 9 });
  assert.equal(avoidPlacement(box, area, { x: 0, y: 0, w: 1, h: 1 }), null);
  assert.equal(avoidPlacement(box, { left: 0, top: 0, width: 100, height: 100 },
    { x: 0, y: 0, w: 0.2, h: 0.2 }), null);

  const home = mkdtempSync(join(tmpdir(), "qx-avoid-window-"));
  try {
    await withRoutes(home, ctx => mountPetRoutes(ctx), async ({ base }) => {
      let response = await fetch(`${base}/qx-pet/ui/avoid/layout`);
      const layout = await response.json();
      assert.equal(layout.active, false);
      assert.equal(layout.available, false);
      assert.match(layout.reason, /电脑任意位置/);

      response = await fetch(`${base}/qx-pet/ui/avoid/preview`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ screen: "0", zone: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }),
      });
      assert.equal(response.status, 409);
      assert.match((await response.json()).message, /电脑任意位置/);

      response = await fetch(`${base}/qx-pet/ui/state`);
      const state = await response.json();
      assert.equal(state.avoid.active, false);
      assert.equal(state.capabilities.avoid, false);
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("desktop host environment is scrubbed and restarts wait for prior disposal", async () => {
  assert.deepEqual(cleanHostEnvironment({
    SystemRoot: "C:\\Windows",
    DSH_HOME: "C:\\secret-home",
    OPENAI_API_KEY: "secret",
    ELECTRON_RUN_AS_NODE: "1",
    WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: "C:\\webview",
  }), {
    SystemRoot: "C:\\Windows",
    WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: "C:\\webview",
  });

  const home = mkdtempSync(join(tmpdir(), "qx-controller-"));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const petStore = settingsStore(join(home, "qx-pet.json"));
    const desktopStore = desktopPreferencesStore(join(home, "qx-pet-desktop.json"));
    const events = [];
    const envs = [];
    const spawnArguments = [];
    const openedSettings = [];
    const requestedModes = [];
    const manualPositionChanges = [];
    let quietOverrides = 0;
    let sequence = 0;
    class FakeChild extends EventEmitter {
      constructor(label) {
        super();
        this.label = label;
        this.pid = 4200 + sequence;
        this.exitCode = null;
        this.signalCode = null;
        queueMicrotask(() => this.emit("spawn"));
      }
      kill() {
        events.push(`kill-${this.label}`);
        setTimeout(() => {
          this.exitCode = 0;
          events.push(`exit-${this.label}`);
          this.emit("exit", 0, null);
        }, 25);
        return true;
      }
    }
    const spawnImpl = (_file, args, options) => {
      sequence++;
      const label = sequence === 1 ? "A" : "B";
      events.push(`spawn-${label}`);
      envs.push(options.env);
      spawnArguments.push(args);
      return new FakeChild(label);
    };
    const makeController = () => createDesktopController({
      pluginRoot: root,
      store: petStore,
      desktopStore,
      spawnImpl,
      platform: "win32",
      existsImpl: () => true,
      hostPath: "fake-host.exe",
      onOpenSettings: target => {
        openedSettings.push(target);
        return true;
      },
      onRequestDisplayMode: mode => {
        requestedModes.push(mode);
      },
      onManualPositionChange: () => {
        manualPositionChanges.push(true);
      },
      getMotionPack: () => ({ id: "quiet-study" }),
      onQuietOverride: () => {
        quietOverrides++;
        return { ok: true, quiet: { ignoreUntil: Date.now() + 60_000 } };
      },
    });
    const first = makeController();
    const second = makeController();
    petStore.update({ displayMode: "desktop", height: 200 });
    await first.start();
    assert.equal(first.status().running, true);

    const initial = new URL(spawnArguments[0][0]);
    const desktopOrigin = initial.origin;
    let response = await fetch(initial, { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/desktop");
    const cookie = response.headers.get("set-cookie").split(";")[0];
    response = await fetch(`${desktopOrigin}/desktop`, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /QINGXIAO_DESKTOP_WINDOW/);

    response = await fetch(`${desktopOrigin}/qx-pet/open-settings`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ target: "desktop" }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(openedSettings, ["desktop"]);

    response = await fetch(`${desktopOrigin}/qx-pet/open-settings`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ target: "not-a-target" }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(openedSettings, ["desktop", "appearance"]);

    first.setTemporaryPosition({ x: 12, y: 34 });
    response = await fetch(`${desktopOrigin}/qx-pet/settings`, { headers: { cookie } });
    const effective = await response.json();
    assert.equal(effective.position.x, 12);
    assert.equal(effective.position.y, 34);
    assert.equal(effective.motionPack.id, "quiet-study");

    response = await fetch(`${desktopOrigin}/qx-pet/settings`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ position: { x: 56, y: 78 }, displayMode: "desktop" }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).position.x, 56);
    assert.deepEqual(manualPositionChanges, [true]);

    response = await fetch(`${desktopOrigin}/qx-pet/ui/quiet-override`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: "{}",
    });
    assert.equal(response.status, 200);
    assert.equal(quietOverrides, 1);

    response = await fetch(`${desktopOrigin}/qx-pet/settings`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ height: 260 }),
    });
    assert.equal(response.status, 403);

    response = await fetch(`${desktopOrigin}/qx-pet/settings`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ height: 260, position: { x: 1.5, y: 2 } }),
    });
    assert.equal(response.status, 400);
    assert.equal(petStore.read().height, 200);

    response = await fetch(`${desktopOrigin}/qx-pet/settings`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ height: 260, padding: "x".repeat(5000) }),
    });
    assert.equal(response.status, 413);
    assert.equal(petStore.read().height, 200);

    response = await fetch(`${desktopOrigin}/qx-pet/settings`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ height: 260, displayMode: "window" }),
    });
    assert.equal(response.status, 200);
    assert.equal(petStore.read().height, 260);
    assert.equal(petStore.read().displayMode, "desktop");
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.deepEqual(requestedModes, ["window"]);

    const disposing = first.dispose();
    const starting = second.start();
    await Promise.all([disposing, starting]);
    assert.deepEqual(events, ["spawn-A", "kill-A", "exit-A", "spawn-B"]);
    assert.equal(envs[0].DSH_HOME, undefined);
    assert.equal(envs[0].OPENAI_API_KEY, undefined);
    assert.equal(envs[0].ELECTRON_RUN_AS_NODE, undefined);
    await second.dispose();
    assert.equal(second.status().running, false);
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  }
});
