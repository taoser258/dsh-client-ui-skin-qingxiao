import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { spawn } from 'node:child_process';

const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.moc3': 'application/octet-stream',
  '.png': 'image/png',
  '.webm': 'video/webm',
};
const hostEnvironmentKeys = new Set([
  'ALLUSERSPROFILE', 'APPDATA', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMSPEC',
  'HOMEDRIVE', 'HOMEPATH', 'LANG', 'LC_ALL', 'LOCALAPPDATA', 'NUMBER_OF_PROCESSORS', 'OS',
  'PATH', 'PATHEXT', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROGRAMDATA',
  'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PUBLIC', 'SESSIONNAME', 'SYSTEMDRIVE', 'SYSTEMROOT',
  'TEMP', 'TMP', 'USERDOMAIN', 'USERDOMAIN_ROAMINGPROFILE', 'USERNAME', 'USERPROFILE', 'WINDIR',
]);
const desktopPreferenceKeys = new Set([
  'autoHideFullscreen', 'alwaysOnTop', 'startAtLogin', 'styleMode', 'sceneLight',
]);
let disposalBarrier = Promise.resolve();

export function cleanHostEnvironment(source = process.env) {
  const output = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const upper = key.toUpperCase();
    if (hostEnvironmentKeys.has(upper) || upper.startsWith('WEBVIEW2_')) output[key] = value;
  }
  return output;
}

function json(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': body.length,
  });
  res.end(body);
}

async function readJson(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('aborted', onAborted);
      req.off('error', onAborted);
      if (error) reject(error);
      else resolve(value);
    };
    const onData = chunk => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        req.resume();
        finish(Object.assign(new Error('request too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid json');
        finish(undefined, value);
      } catch {
        finish(Object.assign(new Error('invalid json'), { status: 400 }));
      }
    };
    const onAborted = () => finish(Object.assign(new Error('invalid json'), { status: 400 }));
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('aborted', onAborted);
    req.once('error', onAborted);
  });
}

function rejectNonJson(res, req) {
  if (/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || '').trim())) return false;
  json(res, 415, { ok: false, message: 'content-type 必须是 application/json' });
  return true;
}

function overlay(settings, desktop, positionOverride, motionPack) {
  const storedPosition = desktop.desktopPosition ?? null;
  const position = positionOverride === undefined ? storedPosition : positionOverride;
  return {
    ...desktop,
    ...settings,
    displayMode: 'desktop',
    position,
    corner: position ? 'free' : settings.corner,
    gazeMode: 'off',
    capabilities: { desktopMode: true, startAtLogin: false },
    ...(motionPack === undefined ? {} : { motionPack }),
  };
}

export function createDesktopController({
  pluginRoot,
  store,
  desktopStore,
  spawnImpl = spawn,
  platform = process.platform,
  existsImpl = existsSync,
  hostPath,
  onOpenSettings,
  onRequestDisplayMode,
  onQuietOverride,
  onManualPositionChange,
  getMotionPack,
}) {
  const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh');
  const hostExe = hostPath || process.env.QINGXIAO_PET_HOST?.trim() || join(pluginRoot, 'bin', 'QingxiaoPetHost.exe');
  const webviewData = join(dshHome, 'qx-pet-webview2');
  let child;
  let server;
  let token;
  let port;
  let error;
  let temporaryPosition;
  let disposed = false;
  let disposing;
  let lifecycle = Promise.resolve();
  const streams = new Set();
  const touchRequests = new Map();
  const zoneWaiters = new Set();
  let desktopState = {
    x: 0, y: 0, width: 0, height: 0, dpr: 1,
    viewport: { width: 0, height: 0 },
    zones: [],
  };

  const available = () => platform === 'win32' && existsImpl(hostExe);
  const running = () => Boolean(child && child.exitCode === null && child.signalCode === null);
  const status = () => ({
    available: available(),
    running: running(),
    pid: running() ? child.pid : null,
    error: error || null,
    host: available() ? hostExe : null,
  });

  function currentMotionPack() {
    if (typeof getMotionPack !== 'function') return undefined;
    try { return getMotionPack() ?? null; } catch { return null; }
  }

  function currentOverlay() {
    return overlay(store.read(), desktopStore.read(), temporaryPosition, currentMotionPack());
  }

  function broadcast(event, value) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
    for (const stream of [...streams]) {
      try {
        if (!stream.writableEnded && !stream.writableNeedDrain) stream.write(frame);
      } catch {
        streams.delete(stream);
        try { stream.destroy(); } catch {}
      }
    }
  }

  function serializeLifecycle(run) {
    const task = lifecycle.then(run, run);
    lifecycle = task.catch(() => {});
    return task;
  }

  function matchesToken(candidate) {
    if (typeof candidate !== 'string' || typeof token !== 'string') return false;
    const left = Buffer.from(candidate, 'utf8');
    const right = Buffer.from(token, 'utf8');
    return left.length === right.length && timingSafeEqual(left, right);
  }

  function updateDesktopState(value) {
    const zones = Array.isArray(value?.zones)
      ? [...new Set(value.zones.filter(zone => ['head', 'body', 'charm'].includes(zone)))]
      : [];
    const width = Number(value?.width);
    const height = Number(value?.height);
    desktopState = {
      x: Number.isFinite(Number(value?.x)) ? Math.round(Number(value.x)) : 0,
      y: Number.isFinite(Number(value?.y)) ? Math.round(Number(value.y)) : 0,
      width: Number.isFinite(width) && width > 0 ? Math.round(width) : 0,
      height: Number.isFinite(height) && height > 0 ? Math.round(height) : 0,
      dpr: Number.isFinite(Number(value?.dpr)) && Number(value.dpr) > 0 ? Number(value.dpr) : 1,
      viewport: {
        width: Math.max(0, Math.round(Number(value?.viewport?.width) || 0)),
        height: Math.max(0, Math.round(Number(value?.viewport?.height) || 0)),
      },
      zones,
    };
    if (zones.length) {
      for (const waiter of zoneWaiters) waiter(zones);
    }
  }

  function assetPath(url) {
    let relative;
    try {
      relative = decodeURIComponent(url.pathname.slice('/qx-pet/assets/'.length));
    } catch {
      return undefined;
    }
    if (!relative || relative.includes('\0')) return undefined;
    const root = resolve(pluginRoot, 'assets', 'pet');
    const file = resolve(root, normalize(relative));
    if (!file.startsWith(`${root}${process.platform === 'win32' ? '\\' : '/'}`)) return undefined;
    return file;
  }

  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const fetchSite = String(req.headers['sec-fetch-site'] || '');
    if (fetchSite === 'cross-site' || fetchSite === 'same-site') return json(res, 403, { ok: false });
    const queryToken = url.searchParams.get('token');
    const cookieToken = /(?:^|;\s*)qx_desktop=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (!matchesToken(queryToken || cookieToken)) return json(res, 403, { ok: false });

    if (url.pathname === '/desktop') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { ok: false });
      if (queryToken) {
        res.writeHead(302, {
          Location: '/desktop',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Set-Cookie': `qx_desktop=${token}; Path=/; HttpOnly; SameSite=Strict`,
        });
        res.end();
        return;
      }
      const file = resolve(pluginRoot, 'assets', 'pet', 'desktop-window.html');
      if (!existsSync(file)) return json(res, 404, { ok: false });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "frame-ancestors 'none'",
      });
      if (req.method === 'HEAD') return res.end();
      const page = createReadStream(file);
      page.on('error', () => res.destroy());
      return page.pipe(res);
    }
    if (url.pathname.startsWith('/qx-pet/assets/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { ok: false });
      const file = assetPath(url);
      if (!file || !existsSync(file)) return json(res, 404, { ok: false });
      const info = statSync(file);
      if (!info.isFile()) return json(res, 404, { ok: false });
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(file);
      res.once('close', () => stream.destroy());
      stream.on('error', () => res.destroy());
      return stream.pipe(res);
    }
    if (url.pathname === '/qx-pet/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { ok: false });
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end();
      }
      return json(res, 200, {
        ok: true,
        displayMode: 'desktop',
        version: JSON.parse(readFileSync(requirePackage(), 'utf8')).version,
      });
    }
    if (url.pathname === '/qx-pet/settings') {
      if (req.method === 'GET') return json(res, 200, currentOverlay());
      if (req.method !== 'PUT') return json(res, 405, { ok: false });
      if (rejectNonJson(res, req)) return;
      const previousSettings = store.read();
      const previousDesktop = desktopStore.read();
      let settingsChanged = false;
      let desktopChanged = false;
      try {
        const body = await readJson(req);
        const { position, ...changes } = body;
        const requestedDisplayMode = body.displayMode === 'window' ? 'window' : 'desktop';
        delete changes.displayMode;
        let point;
        let hasPosition = false;
        if (Object.hasOwn(body, 'position')) {
          hasPosition = true;
          point = null;
          if (body.position !== null) {
            const candidate = body.position;
            if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)
              || ![candidate.x, candidate.y].every(axis => Number.isInteger(axis) && axis >= -32768 && axis <= 32768)) {
              throw Object.assign(new Error('无效的桌宠位置'), { status: 400 });
            }
            point = { x: candidate.x, y: candidate.y };
          }
        }
        const petChanges = {};
        const desktopChanges = {};
        for (const [key, value] of Object.entries(changes)) {
          if (desktopPreferenceKeys.has(key)) desktopChanges[key] = value;
          else petChanges[key] = value;
        }
        if (Object.hasOwn(petChanges, 'corner') && !hasPosition) {
          point = null;
          hasPosition = true;
        }
        if (hasPosition) desktopChanges.desktopPosition = point;
        const next = Object.keys(petChanges).length ? store.update(petChanges) : previousSettings;
        settingsChanged = JSON.stringify(next) !== JSON.stringify(previousSettings);
        if (Object.keys(desktopChanges).length) {
          const nextDesktop = desktopStore.update(desktopChanges);
          desktopChanged = JSON.stringify(nextDesktop) !== JSON.stringify(previousDesktop);
        }
        if (hasPosition || requestedDisplayMode === 'window') {
          temporaryPosition = undefined;
          if (typeof onManualPositionChange === 'function') {
            try { onManualPositionChange(); } catch {}
          }
        }
        const current = overlay(next, desktopStore.read(), temporaryPosition, currentMotionPack());
        if (requestedDisplayMode === 'window') {
          current.displayMode = 'window';
          if (typeof onRequestDisplayMode === 'function') {
            res.once('finish', () => {
              setTimeout(() => {
                try {
                  Promise.resolve(onRequestDisplayMode('window')).catch(() => {});
                } catch {}
              }, 0);
            });
          }
        }
        broadcast('settings', current);
        return json(res, 200, current);
      } catch (caught) {
        if (desktopChanged) {
          try { desktopStore.update(previousDesktop); } catch {}
        }
        if (settingsChanged) {
          try { store.update(previousSettings); } catch {}
        }
        return json(res, caught.status || 500, { ok: false, message: caught.message });
      }
    }
    if (url.pathname === '/qx-pet/events') {
      if (req.method !== 'GET') return json(res, 405, { ok: false });
      if (streams.size >= 16) return json(res, 429, { ok: false });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Content-Type-Options': 'nosniff',
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ displayMode: 'desktop' })}\n\n`);
      res.write(`event: motion-pack\ndata: ${JSON.stringify(currentMotionPack() ?? null)}\n\n`);
      streams.add(res);
      const heartbeat = setInterval(() => {
        if (!res.writableNeedDrain) res.write(': heartbeat\n\n');
      }, 15000);
      res.once('close', () => {
        clearInterval(heartbeat);
        streams.delete(res);
      });
      return;
    }
    if (url.pathname === '/qx-pet/open-settings') {
      if (req.method !== 'POST') return json(res, 405, { ok: false });
      if (rejectNonJson(res, req)) return;
      try {
        const body = await readJson(req, 1024);
        const target = ['appearance', 'standby', 'interaction', 'desktop', 'precision', 'comfort', 'prefs-card', 'diagnostic'].includes(body.target)
          ? body.target
          : 'appearance';
        if (typeof onOpenSettings !== 'function' || onOpenSettings(target) === false) {
          return json(res, 503, { ok: false, message: 'DSH 设置页面尚未连接，请稍后重试' });
        }
        return json(res, 200, { ok: true, target });
      } catch (caught) {
        return json(res, caught.status || 400, { ok: false, message: caught.message });
      }
    }
    if (url.pathname === '/qx-pet/ui/quiet-override') {
      if (req.method !== 'POST') return json(res, 405, { ok: false });
      if (rejectNonJson(res, req)) return;
      try {
        await readJson(req, 1024);
        if (typeof onQuietOverride !== 'function') {
          return json(res, 503, { ok: false, message: '安静的定时恢复暂不可用' });
        }
        return json(res, 200, await onQuietOverride());
      } catch (caught) {
        return json(res, caught.status || 500, { ok: false, message: caught.message });
      }
    }
    if (url.pathname === '/qx-pet/desktop-state') {
      if (req.method !== 'POST') return json(res, 405, { ok: false });
      if (rejectNonJson(res, req)) return;
      try {
        updateDesktopState(await readJson(req, 16384));
        return json(res, 200, { ok: true });
      } catch (caught) {
        return json(res, caught.status || 400, { ok: false, message: caught.message });
      }
    }
    if (url.pathname === '/qx-pet/touch-result') {
      if (req.method !== 'POST') return json(res, 405, { ok: false });
      if (rejectNonJson(res, req)) return;
      try {
        const body = await readJson(req, 2048);
        const pending = touchRequests.get(String(body.id || ''));
        if (pending) {
          touchRequests.delete(String(body.id || ''));
          clearTimeout(pending.timer);
          pending.resolve(body.ok === true);
        }
        return json(res, 200, { ok: true });
      } catch (caught) {
        return json(res, caught.status || 400, { ok: false, message: caught.message });
      }
    }
    return json(res, 404, { ok: false });
  }

  function requirePackage() {
    return resolve(pluginRoot, 'package.json');
  }

  async function ensureServer() {
    if (server) return;
    token = randomBytes(24).toString('hex');
    const candidate = createServer((req, res) => {
      void handle(req, res).catch(caught => {
        if (!res.headersSent) json(res, caught.status || 500, { ok: false, message: caught.message });
        else res.destroy();
      });
    });
    candidate.on('clientError', (_error, socket) => socket.destroy());
    server = candidate;
    try {
      await new Promise((accept, reject) => {
        const onError = error => {
          candidate.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          candidate.off('error', onError);
          port = candidate.address().port;
          accept();
        };
        candidate.once('error', onError);
        candidate.once('listening', onListening);
        candidate.listen(0, '127.0.0.1');
      });
    } catch (caught) {
      if (server === candidate) {
        server = undefined;
        token = undefined;
        port = undefined;
      }
      try { candidate.close(); } catch {}
      throw caught;
    }
    candidate.on('error', caught => {
      if (server !== candidate) return;
      error = caught.message;
      broadcast('desktop-status', status());
    });
  }

  async function startInternal() {
    if (disposed) throw new Error('桌面桌宠控制器已关闭');
    await disposalBarrier;
    if (disposed) throw new Error('桌面桌宠控制器已关闭');
    if (!available()) throw new Error('当前宿主缺少独立桌面窗口组件（bin/QingxiaoPetHost.exe）');
    if (running()) return status();
    error = undefined;
    temporaryPosition = undefined;
    desktopState = { x: 0, y: 0, width: 0, height: 0, dpr: 1, viewport: { width: 0, height: 0 }, zones: [] };
    try {
      await ensureServer();
    } catch (caught) {
      error = caught.message;
      broadcast('desktop-status', status());
      throw caught;
    }
    if (disposed) throw new Error('桌面桌宠控制器已关闭');
    const url = `http://127.0.0.1:${port}/desktop?token=${token}`;
    const childProcess = spawnImpl(hostExe, [
      url, '--data-dir', webviewData, '--prefs', desktopStore.path,
      '--parent-pid', String(process.pid),
    ], {
      cwd: pluginRoot,
      env: cleanHostEnvironment(),
      windowsHide: false,
      stdio: 'ignore',
    });
    child = childProcess;
    const spawned = new Promise((accept, reject) => {
      childProcess.once('spawn', accept);
      childProcess.once('error', reject);
    });
    childProcess.once('error', caught => {
      if (child === childProcess) {
        error = caught.message;
        child = undefined;
        broadcast('desktop-status', status());
      }
    });
    childProcess.once('exit', code => {
      if (child === childProcess) {
        if (code === 4) error = '桌面桌宠已在另一个 DSH 实例中运行';
        else if (code && code !== 0) error = `桌面窗口异常退出（${code}）`;
        child = undefined;
      }
      broadcast('desktop-status', status());
    });
    try {
      await spawned;
    } catch (caught) {
      error = caught.message;
      if (child === childProcess) child = undefined;
      throw caught;
    }
    return status();
  }

  async function stopInternal() {
    const current = child;
    child = undefined;
    if (current && current.exitCode === null && current.signalCode === null) {
      await new Promise(resolve => {
        let settled = false;
        let timer;
        let hardTimer;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearTimeout(hardTimer);
          resolve();
        };
        current.once('exit', finish);
        timer = setTimeout(() => {
          try { current.kill('SIGKILL'); } catch {}
        }, 1500);
        hardTimer = setTimeout(finish, 2000);
        if (current.exitCode !== null || current.signalCode !== null) finish();
        else {
          try { current.kill(); } catch {
            if (current.exitCode !== null || current.signalCode !== null) finish();
          }
        }
      });
    }
    for (const pending of touchRequests.values()) {
      clearTimeout(pending.timer);
      pending.resolve(false);
    }
    touchRequests.clear();
    for (const waiter of zoneWaiters) waiter([]);
    zoneWaiters.clear();
    for (const stream of streams) stream.end('event: dispose\ndata: {}\n\n');
    streams.clear();
    const closing = server;
    server = undefined;
    token = undefined;
    port = undefined;
    if (closing) {
      await new Promise(accept => {
        let settled = false;
        let timer;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          accept();
        };
        timer = setTimeout(() => {
          try { closing.closeAllConnections?.(); } catch {}
          finish();
        }, 1000);
        try {
          closing.close(finish);
        } catch {
          finish();
        }
        try { closing.closeIdleConnections?.(); } catch {}
      });
    }
    error = undefined;
    temporaryPosition = undefined;
    desktopState = { x: 0, y: 0, width: 0, height: 0, dpr: 1, viewport: { width: 0, height: 0 }, zones: [] };
  }

  function start() {
    return serializeLifecycle(startInternal);
  }

  function stop() {
    return serializeLifecycle(stopInternal);
  }

  return {
    available,
    status,
    start,
    stop,
    setTemporaryPosition(point) {
      const next = point && Number.isInteger(point.x) && Number.isInteger(point.y)
        && point.x >= -32768 && point.x <= 32768 && point.y >= -32768 && point.y <= 32768
        ? { x: point.x, y: point.y }
        : undefined;
      if (JSON.stringify(next) === JSON.stringify(temporaryPosition)) return;
      temporaryPosition = next;
      broadcast('settings', currentOverlay());
    },
    sendMotionPack(pack) {
      broadcast('motion-pack', pack ?? null);
    },
    snapshot: () => ({
      ...desktopState,
      viewport: { ...desktopState.viewport },
      zones: [...desktopState.zones],
    }),
    waitForZones(timeout = 1200) {
      if (desktopState.zones.length) return Promise.resolve([...desktopState.zones]);
      return new Promise(resolve => {
        const done = zones => {
          clearTimeout(timer);
          zoneWaiters.delete(done);
          resolve([...zones]);
        };
        const timer = setTimeout(() => done([]), timeout);
        zoneWaiters.add(done);
      });
    },
    touch(zone) {
      if (!running() || !streams.size || !['head', 'body', 'charm'].includes(zone)) return Promise.resolve(false);
      const id = randomBytes(8).toString('hex');
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          touchRequests.delete(id);
          resolve(false);
        }, 1100);
        touchRequests.set(id, { resolve, timer });
        broadcast('touch-zone', { id, zone });
      });
    },
    sendReaction: state => broadcast('reaction', { state }),
    sendSettings: settings => broadcast('settings', settings),
    sendQuietOverride: until => broadcast('quiet-override', { until }),
    dispose() {
      if (disposing) return disposing;
      disposed = true;
      disposing = serializeLifecycle(stopInternal);
      disposalBarrier = disposing.catch(() => {});
      return disposing;
    },
  };
}
