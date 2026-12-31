import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { mountPetRoutes, assetPaths } from "../lib/pet-routes.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (path) => readFileSync(join(root, path), "utf8");

test("manifest merges skin and pet under one DSH plugin", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.name, "@taosee258/dsh-client-ui-skin-qingxiao");
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.engines.dsh, "0.2.2-rc.3 || 0.3.0-rc.4 || 0.4.0-rc.1 || 0.4.0-rc.2");
  assert.equal(pkg.dsh.client.version, pkg.engines.dsh);
  assert.match(pkg.peerDependencies["@deepseek-ai/dsh-client-ui-slots"], /0\.4\.0-rc\.2/);
  assert.match(pkg.peerDependencies["@deepseek-ai/dsh-host-webserver"], /0\.4\.0-rc\.2/);
  assert.deepEqual(pkg.dsh.client.inject, [
    "@deepseek-ai/dsh-api-session-controller",
    "@deepseek-ai/dsh-client-ui-session",
  ]);
  for (const file of [
    "lib/pet-routes.js",
    "lib/pet-settings.js",
    "lib/pet-desktop-controller.js",
    "lib/pet-desktop-settings.js",
    "lib/pet-cursor.js",
    "lib/pet-cursor-win.ps1",
    "lib/pet-monitors.js",
    "lib/pet-monitors-win.ps1",
    "bin",
    "desktop",
    "LICENSE-pet-code",
    "NOTICE-pet.md",
    "PROVENANCE-pet.md",
    "RELEASE-0.7.1.md",
    "RELEASE-0.8.2.md",
    "RELEASE-0.8.3.md",
    "RELEASE-0.8.4.md",
    "RELEASE-0.8.9.md",
    "RELEASE-1.0.0.md",
    "RELEASE-1.1.0.md",
    "RELEASE-1.2.0.md",
    "RELEASE-1.3.0.md",
    "RELEASE-1.3.1.md",
    "RELEASE-1.3.2.md",
    "preview/screen-dark.png",
    "preview/screen-light.png",
    "preview/pet-menu-dark.png",
    "preview/pet-settings-light.png",
    "preview/pet-trial-light.png",
    "preview/pet-trial-tools.png",
  ]) {
    assert.ok(pkg.files.includes(file), file);
  }
  assert.ok(read("lib/client.js").includes(`var SKIN_VERSION = ${JSON.stringify(pkg.version)};`));
  assert.ok(read("lib/client.js").includes(`"${pkg.version}": [`));
  for (const file of [
    "bin/QingxiaoPetHost.exe",
    "bin/QingxiaoPetHost.cs",
    "bin/WebView2Loader.dll",
    "desktop/settings.html",
    "desktop/trial.html",
  ]) {
    assert.ok(existsSync(join(root, file)), file);
  }
  const patch = read("cordis.patch.yml");
  assert.match(patch, /id: ui-skin-qingxiao/);
  assert.doesNotMatch(patch, /ui-pet-qingxiao|dsh-client-ui-pet-qingxiao/);
});

test("pet routes mount inside the merged plugin and keep every asset local", async () => {
  const home = mkdtempSync(join(tmpdir(), "qx-merged-pet-"));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const routes = new Map();
    let injected;
    const ctx = {
      webServer: {
        register({ kind, path, auth, handler }) {
          assert.equal(kind, "exact");
          assert.equal(auth, "required");
          assert.equal(typeof handler, "function");
          routes.set(path, handler);
          return () => routes.delete(path);
        },
      },
      connection: { requestRejection: () => undefined },
      on(event, listener) {
        if (event === "webserver/index-inject") injected = listener;
        return () => {};
      },
    };
    const dispose = mountPetRoutes(ctx);
    assert.ok(routes.has("/qx-pet/health"));
    assert.ok(routes.has("/qx-pet/settings"));
    assert.ok(routes.has("/qx-pet/events"));
    assert.ok(routes.has("/qx-pet/assets/pet.js"));
    assert.ok(routes.has("/qx-pet/select-control.js"));
    assert.ok(routes.has("/qx-pet/select-control.css"));
    for (const route of [
      "/qx-pet/ui/motion-pack",
      "/qx-pet/ui/motion-pack/read",
      "/qx-pet/ui/motion-pack/begin",
      "/qx-pet/ui/motion-pack/played",
      "/qx-pet/ui/motion-pack/enable",
      "/qx-pet/ui/motion-pack/activate",
      "/qx-pet/ui/motion-pack/remove",
      "/qx-pet/ui/avoid/layout",
      "/qx-pet/ui/avoid/preview",
      "/qx-pet/ui/avoid/apply",
      "/qx-pet/ui/avoid/cancel",
    ]) assert.ok(routes.has(route), route);
    const rows = [];
    injected(rows);
    assert.deepEqual(rows, [{ kind: "script-src", placement: "body", src: "/qx-pet/assets/pet.js" }]);
    assert.equal(new Set(assetPaths).size, assetPaths.length);
    for (const file of assetPaths) {
      assert.ok(existsSync(join(root, "assets", "pet", file)), file);
    }
    dispose();
    assert.equal(routes.size, 0);
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    rmSync(home, { recursive: true, force: true });
  }
});

test("skin server and client own the merged lifecycle without a second module", () => {
  const server = read("lib/index.js");
  const client = read("lib/client.js");
  assert.match(server, /const inject = \["webServer", "connection"\]/);
  assert.match(server, /import \{ mountPetRoutes \} from "\.\/pet-routes\.js"/);
  assert.match(server, /disposers\.push\(mountPetRoutes\(ctx\)\)/);
  assert.match(server, /typeof data\.reason === "object"/);
  assert.match(client, /function qxWatchPetConversation\(ctx\)/);
  assert.match(client, /ctx\.inject\(\["sessions", "uiSession"\]/);
  assert.equal((client.match(/window\.__ModuleLoader__\.load\(/g) || []).length, 1);
  assert.equal((client.match(/id:\s*"@taosee258\/dsh-client-ui-skin-qingxiao"/g) || []).length, 1);
  assert.match(client, /setAttribute\("role", "dialog"\)/);
  const settingsHtml = read("desktop/settings.html");
  const trialHtml = read("desktop/trial.html");
  const petScript = read("assets/pet/pet.js");
  assert.match(settingsHtml, /desktop-capabilities-note/);
  assert.doesNotMatch(settingsHtml, /<div class="name"/);
  assert.match(settingsHtml, /<h1>桌宠设置<\/h1>/);
  assert.match(trialHtml, /<h1>试用小屋<\/h1>/);
  assert.doesNotMatch(trialHtml, /<span class="name">清宵<\/span>/);
  assert.match(trialHtml, /name="trial-tool"/);
  assert.match(trialHtml, /id="album-empty"/);
  assert.match(trialHtml, /id="pack-saved" hidden/);
  assert.match(trialHtml, /data-available="false"/);
  assert.match(read("desktop/trial.js"), /scrollIntoView\(\{block:'nearest'\}\)/);
  assert.match(client, /自 0\.8\.9 起/);
  assert.match(petScript, /menuRow\('完整设置…'/);
  assert.match(petScript, /heading\.textContent = section\?\.title \?\? '桌宠设置'/);
  assert.match(read("lib/pet-routes.js"), /broadcast\('open-settings'/);
  assert.match(read("lib/pet-desktop-controller.js"), /\/qx-pet\/open-settings/);
  assert.doesNotMatch(read("assets/pet/pet.css"), /\.qx-pet-menu-heading::before/);
  assert.match(read("assets/pet/pet.css"), /body\[data-ds-dark-theme\][^{]*\.qx-pet-form-menu/);
  assert.match(read("assets/pet/pet.js"), /function createSelectUi\(\)/);
  assert.ok(existsSync(join(root, "desktop/select-control.js")));
  assert.ok(existsSync(join(root, "desktop/select-control.css")));
  assert.match(settingsHtml, /select-control\.css/);
  assert.match(trialHtml, /select-control\.css/);
});
