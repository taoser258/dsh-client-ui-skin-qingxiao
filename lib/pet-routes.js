import {
  createReadStream, existsSync, readFileSync, readdirSync, statSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { extname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { desktopPreferencesStore, desktopDefaults } from './pet-desktop-settings.js';
import { desktopMonitors } from './pet-monitors.js';
import {
  petDefaults, preserveCorruptFile, sanitize as cleanPetSettings, settingsStore, writeFileAtomic,
} from './pet-settings.js';
import { desktopCursor, desktopCursorAvailable } from './pet-cursor.js';
import { createDesktopController } from './pet-desktop-controller.js';
import { makePreferenceCard } from '../assets/pet/preference-card.js';
import { quietWindow } from '../assets/pet/quiet-schedule.js';
import { cleanMotionDeck, proposeDeck, readMotionPack } from '../assets/pet/studio-packs.js';
import { deskDurations } from '../assets/pet/desk-clock.js';
import { comfortFields, presetsOf, planPreset, undoPreset } from '../desktop/comfort.mjs';

export const name = 'dsh-client-ui-skin-qingxiao:pet';
export const inject = ['webServer', 'connection'];

const pluginRoot = fileURLToPath(new URL('..', import.meta.url));
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const root = '/qx-pet';
const script = `${root}/assets/pet.js`;
const installs = new WeakMap();
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const mime = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.moc3': 'application/octet-stream',
  '.png': 'image/png',
  '.webm': 'video/webm',
};
const desktopPreferenceKeys = new Set([
  'autoHideFullscreen', 'alwaysOnTop', 'startAtLogin', 'styleMode', 'sceneLight',
]);

function isSameOriginRequest(req) {
  const site = req.headers?.['sec-fetch-site'];
  if (site === 'same-origin' || site === 'none') return true;
  if (site) return false;
  const origin = req.headers?.origin;
  if (origin === undefined) return true;
  if (!origin || origin === 'null') return false;
  try {
    return new URL(origin).host === (req.headers?.host || '');
  } catch {
    return false;
  }
}

function rejectCrossSite(res, req) {
  if (isSameOriginRequest(req)) return false;
  json(res, 403, { ok: false, message: '跨站请求被拒绝' });
  return true;
}

function isJsonBody(req) {
  return /^application\/json(?:\s*;|$)/i.test(String(req.headers?.['content-type'] || '').trim());
}

function rejectNonJson(res, req) {
  if (isJsonBody(req)) return false;
  json(res, 415, { ok: false, message: 'content-type 必须是 application/json' });
  return true;
}
const live2dV2Assets = ['base', 'heart-demon', 'ephemeral'].flatMap(form => {
  const directory = new URL(`../assets/pet/model/v2/${form}/`, import.meta.url);
  return readdirSync(directory, { recursive: true })
    .filter(path => statSync(new URL(path, directory)).isFile())
    .map(path => `model/v2/${form}/${path.replaceAll('\\', '/')}`);
});
export const assetPaths = Object.freeze([
  'pet.js', 'pet.css', 'motion-studio.js', 'presence.js', 'tap-response.js', 'touch-control.js',
  'desk-clock.js', 'studio-tools.js', 'scene-light.js', 'local-pluck.js', 'actor-record.js',
  'studio-packs.js', 'preference-card.js', 'rehearsal.js', 'quiet-schedule.js',
  'vendor/pixi-6.5.10.min.js', 'vendor/pixi-live2d-display-0.4.0.min.js',
  'vendor/live2dcubismcore.min.js',
  ...live2dV2Assets,
]);
const uiFiles = new Map([
  ['/settings-ui', 'desktop/settings.html'],
  ['/settings.css', 'desktop/settings.css'],
  ['/select-control.css', 'desktop/select-control.css'],
  ['/select-control.js', 'desktop/select-control.js'],
  ['/settings.js', 'desktop/settings.js'],
  ['/settings-bridge.js', 'desktop/settings-bridge.js'],
  ['/settings-scene.js', 'desktop/settings-scene.js'],
  ['/setting-fields.js', 'desktop/setting-fields.js'],
  ['/preferences-card-ui.js', 'desktop/preferences-card-ui.js'],
  ['/trial', 'desktop/trial.html'],
  ['/trial.css', 'desktop/trial.css'],
  ['/trial.js', 'desktop/trial.js'],
  ['/trial-bridge.js', 'desktop/trial-bridge.js'],
  ['/trial-state.js', 'desktop/trial-state.js'],
  ['/trial-avoid.js', 'desktop/trial-avoid.js'],
  ['/trial-album.js', 'desktop/trial-album.js'],
  ['/trial-packs.js', 'desktop/trial-packs.js'],
  ['/trial-rehearsal.js', 'desktop/trial-rehearsal.js'],
  ['/trial-guest.js', 'desktop/trial-guest.js'],
  ['/trial-stage', 'desktop/trial-stage.html'],
]);

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

function serveUrl(url, file) {
  return (req, res) => {
    if (!existsSync(url) || !statSync(url).isFile()) return json(res, 404, { ok: false });
    const info = statSync(url);
    let start = 0;
    let end = info.size - 1;
    let status = 200;
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (req.headers.range && !match) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      return res.end();
    }
    if (match) {
      const [, rawStart, rawEnd] = match;
      if (rawStart) start = Number(rawStart);
      if (rawEnd) end = Number(rawEnd);
      else if (!rawStart) start = Math.max(0, info.size - Number(rawEnd));
      end = Math.min(end, info.size - 1);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= info.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
        return res.end();
      }
      status = 206;
    }
    const contentType = mime[extname(file)] || 'application/octet-stream';
    res.writeHead(status, {
      'Content-Type': contentType,
      'Content-Length': end - start + 1,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...(contentType.startsWith('text/html') ? {
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy': "frame-ancestors 'self'",
      } : {}),
      'Accept-Ranges': 'bytes',
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${info.size}` } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(url, { start, end });
    res.once('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };
}

function serve(file) {
  return serveUrl(new URL(`../assets/pet/${file}`, import.meta.url), file);
}

function serveUi(relative) {
  return serveUrl(new URL(`../${relative}`, import.meta.url), relative);
}

async function readBody(req, limit = 4096) {
  return new Promise(resolve => {
    let length = 0;
    let settled = false;
    const chunks = [];
    const finish = result => {
      if (settled) return;
      settled = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('aborted', onAborted);
      req.off('error', onAborted);
      resolve(result);
    };
    const onData = chunk => {
      length += chunk.length;
      if (length > limit) {
        chunks.length = 0;
        req.resume();
        finish({ error: 413 });
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          finish({ error: 400 });
          return;
        }
        finish({ value });
      } catch {
        finish({ error: 400 });
      }
    };
    const onAborted = () => finish({ error: 400 });
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('aborted', onAborted);
    req.once('error', onAborted);
  });
}

function dshHome() {
  return process.env.DSH_HOME?.trim() || join(homedir(), '.dsh');
}

function profilePath() {
  return join(dshHome(), 'qx-pet-profiles.json');
}

function readProfiles() {
  try {
    const value = JSON.parse(readFileSync(profilePath(), 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      preserveCorruptFile(profilePath());
      return {};
    }
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    if (error instanceof SyntaxError) {
      preserveCorruptFile(profilePath());
      return {};
    }
    throw error;
  }
}

function writeProfiles(value) {
  const path = profilePath();
  writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

function desktopView(settings, desktop, positionOverride, motionPack) {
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

function motionDeckPath() {
  return join(dshHome(), 'qx-pet-motion-deck.json');
}

function readMotionDeck() {
  const path = motionDeckPath();
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      preserveCorruptFile(path);
      return cleanMotionDeck(null);
    }
    return cleanMotionDeck(parsed);
  } catch (error) {
    if (error instanceof SyntaxError) preserveCorruptFile(path);
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return cleanMotionDeck(null);
    throw error;
  }
}

function writeMotionDeck(deck) {
  const clean = cleanMotionDeck(deck);
  writeFileAtomic(motionDeckPath(), `${JSON.stringify(clean, null, 2)}\n`);
  return clean;
}

export function cleanAvoidZone(value) {
  const parts = [value?.x, value?.y, value?.w, value?.h];
  if (!parts.every(part => Number.isFinite(part) && part >= 0 && part <= 1)
    || parts[2] < 0.05 || parts[3] < 0.05
    || parts[0] + parts[2] > 1.00001 || parts[1] + parts[3] > 1.00001) return null;
  const [x, y, w, h] = parts.map(part => Math.round(part * 10000) / 10000);
  return { x, y, w: Math.min(1 - x, w), h: Math.min(1 - y, h) };
}

export function avoidPlacement(box, area, zone) {
  const clean = cleanAvoidZone(zone);
  if (!clean || !box || !area) return null;
  const width = Math.max(1, Math.round(Number(box.width) || 0));
  const height = Math.max(1, Math.round(Number(box.height) || 0));
  if (!Number.isFinite(Number(box.x)) || !Number.isFinite(Number(box.y))) return null;
  const pad = 9;
  const minX = area.left + pad;
  const maxX = area.left + area.width - pad - width;
  const minY = area.top + pad;
  const maxY = area.top + area.height - pad - height;
  if (minX > maxX || minY > maxY) return null;
  const blocked = {
    left: area.left + clean.x * area.width,
    right: area.left + (clean.x + clean.w) * area.width,
    top: area.top + clean.y * area.height,
    bottom: area.top + (clean.y + clean.h) * area.height,
  };
  const overlaps = (x, y) => x + width > blocked.left - 7 && x < blocked.right + 7
    && y + height > blocked.top - 7 && y < blocked.bottom + 7;
  const corners = [
    ['br', '右下角', maxX, maxY],
    ['bl', '左下角', minX, maxY],
    ['tr', '右上角', maxX, minY],
    ['tl', '左上角', minX, minY],
  ].map(([id, label, x, y]) => ({ id, label, x: Math.round(x), y: Math.round(y) }))
    .filter(point => !overlaps(point.x, point.y));
  if (!corners.length) return null;
  const source = { x: Number(box.x), y: Number(box.y) };
  const fallback = [...corners].sort((left, right) =>
    Math.hypot(left.x - source.x, left.y - source.y) - Math.hypot(right.x - source.x, right.y - source.y))[0];
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const fitted = {
    x: Math.round(clamp(source.x, minX, maxX)),
    y: Math.round(clamp(source.y, minY, maxY)),
  };
  const target = overlaps(fitted.x, fitted.y) ? fallback : fitted;
  return { point: { x: target.x, y: target.y }, fallback: fallback.label };
}

function mount(ctx) {
  const disposers = [];
  const streams = new Set();
  const store = settingsStore();
  const desktopStore = desktopPreferencesStore();
  let motionDeck = readMotionDeck();
  let packPreview;
  let avoidPreview;
  let avoidPreviewSerial = 0;
  let avoidSession;
  let avoidTimer;
  const controller = createDesktopController({
    pluginRoot,
    store,
    desktopStore,
    onOpenSettings: target => {
      if (!streams.size) return false;
      broadcast('open-settings', { target });
      return true;
    },
    onRequestDisplayMode: mode => {
      setTimeout(() => {
        void serializeMutation(async () => {
          try {
            await savePetSettings({ displayMode: mode });
          } catch (error) {
            broadcast('desktop-status', { ...controller.status(), error: error.message });
          }
        });
      }, 35);
    },
    onQuietOverride: () => overrideQuiet(),
    onManualPositionChange: () => {
      preciseUndo = undefined;
      resetAvoidState({ restorePosition: false });
    },
    getMotionPack: () => activeMotionPack(),
  });
  let revision = 0;
  let signature = '';
  let quietIgnoreUntil = 0;
  let profileSource = readProfiles();
  let profileUndo;
  let preciseUndo;
  let monitorSource = { dpi: 96, monitors: [] };
  let disposed = false;
  let closing;
  let mutationQueue = Promise.resolve();

  function serializeMutation(run) {
    const task = mutationQueue.then(run, run);
    mutationQueue = task.catch(() => {});
    return task;
  }

  async function refreshMonitors(force = false) {
    if (!controller.available()) return;
    try {
      const next = await desktopMonitors({ force });
      if (JSON.stringify(next) !== JSON.stringify(monitorSource)) {
        monitorSource = next;
        revision++;
      }
    } catch {
      // Keep the last known monitor layout when enumeration is temporarily unavailable.
    }
  }

  function preciseMonitors(snapshot = controller.snapshot()) {
    const hostReported = Number(snapshot?.width) > 0 && Number(snapshot?.height) > 0;
    const scale = hostReported && Number(snapshot?.dpr) > 0
      ? Number(snapshot.dpr)
      : Math.max(0.5, (Number(monitorSource.dpi) || 96) / 96);
    const convert = rect => {
      const left = Math.round(rect.left / scale);
      const top = Math.round(rect.top / scale);
      const right = Math.round((rect.left + rect.width) / scale);
      const bottom = Math.round((rect.top + rect.height) / scale);
      return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
    };
    return monitorSource.monitors.map((item, index) => {
      const bounds = convert(item.bounds);
      return {
        key: String(index),
        label: `${item.primary ? '主屏' : `屏幕 ${index + 1}`} · ${bounds.width}×${bounds.height}`,
        primary: item.primary,
        bounds,
        workArea: convert(item.workArea),
      };
    });
  }

  function currentPetBox(settings, desktop, snapshot, monitors, preferSnapshot = false) {
    const height = Number(snapshot.height) > 0 ? Number(snapshot.height) : settings.height;
    const width = Number(snapshot.width) > 0 ? Number(snapshot.width) : Math.max(80, Math.round(height * 0.692));
    if (!preferSnapshot && desktop.desktopPosition) return { ...desktop.desktopPosition, width, height };
    if (Number(snapshot.width) > 0) return { x: snapshot.x, y: snapshot.y, width, height };
    if (desktop.desktopPosition) return { ...desktop.desktopPosition, width, height };
    const target = monitors.find(item => item.primary) || monitors[0];
    const area = target.workArea;
    return {
      x: area.left + area.width - width - 12,
      y: area.top + area.height - height - 12,
      width,
      height,
    };
  }

  function activeMotionPack(deck = motionDeck) {
    return deck.packs.find(pack => pack.id === deck.active) ?? null;
  }

  function notifyMotionPack() {
    const pack = activeMotionPack();
    broadcast('motion-pack', pack);
    controller.sendMotionPack(pack);
  }

  function saveMotionDeck(action) {
    return serializeMutation(async () => {
      const next = writeMotionDeck(action(motionDeck));
      motionDeck = next;
      revision++;
      notifyMotionPack();
      await publishSettings(store.read());
      return motionDeck;
    });
  }

  function currentPackPreview(token) {
    if (!packPreview || typeof token !== 'string' || token !== packPreview.token) return null;
    if (Date.now() - packPreview.at > 10 * 60 * 1000) {
      packPreview = undefined;
      return null;
    }
    return packPreview;
  }

  function readPackPreview(value) {
    packPreview = undefined;
    const pack = readMotionPack(value);
    const preview = {
      pack,
      token: randomBytes(16).toString('hex'),
      at: Date.now(),
      played: false,
    };
    packPreview = preview;
    return {
      pack,
      token: preview.token,
      replaces: motionDeck.packs.some(item => item.id === pack.id),
    };
  }

  function beginPackAudition(token, move) {
    const preview = currentPackPreview(token);
    if (!preview || typeof move !== 'string' || !preview.pack.moves.some(item => item.move === move)) return false;
    preview.audition = { move, clock: Date.now() };
    return true;
  }

  function finishPackAudition(token, move, proof) {
    const preview = currentPackPreview(token);
    const elapsed = Date.now() - (preview?.audition?.clock || 0);
    if (!preview || preview.audition?.move !== move || elapsed < 125 || elapsed > 2400
      || proof?.move !== move || !Number.isInteger(proof?.draws)
      || proof.draws < 4 || proof.draws > 200) return false;
    preview.played = true;
    preview.audition = undefined;
    return true;
  }

  async function enablePackPreview(token) {
    const preview = currentPackPreview(token);
    if (!preview || !preview.played) {
      throw Object.assign(new Error('请先在小屋试演这个动作包。'), { status: 409 });
    }
    const result = await saveMotionDeck(deck => proposeDeck(deck, preview.pack));
    if (packPreview === preview) packPreview = undefined;
    return result;
  }

  async function activateMotionPack(id) {
    const value = id ?? null;
    if (value !== null && (typeof value !== 'string' || !motionDeck.packs.some(pack => pack.id === value))) {
      throw Object.assign(new Error('动作包不存在。'), { status: 409 });
    }
    return saveMotionDeck(deck => ({ ...deck, active: value }));
  }

  async function removeMotionPack(id) {
    if (typeof id !== 'string' || !motionDeck.packs.some(pack => pack.id === id)) return motionDeck;
    return saveMotionDeck(deck => ({
      packs: deck.packs.filter(pack => pack.id !== id),
      active: deck.active === id ? null : deck.active,
    }));
  }

  function resetAvoidState({ restorePosition = true } = {}) {
    const hadSession = Boolean(avoidSession);
    const changed = Boolean(avoidSession || avoidPreview);
    if (avoidTimer) clearTimeout(avoidTimer);
    avoidTimer = undefined;
    avoidPreview = undefined;
    avoidSession = undefined;
    if (restorePosition) controller.setTemporaryPosition(undefined);
    if (changed) revision++;
    return hadSession;
  }

  function armAvoidTimer(until) {
    if (avoidTimer) clearTimeout(avoidTimer);
    avoidTimer = undefined;
    if (!Number.isFinite(until)) return;
    const delay = Math.max(0, Math.min(0x7fffffff, until - Date.now()));
    avoidTimer = setTimeout(() => {
      avoidTimer = undefined;
      void serializeMutation(async () => {
        if (!avoidSession || avoidSession.until !== until) return;
        resetAvoidState();
        await publishSettings(store.read());
      }).catch(() => {});
    }, delay);
    avoidTimer.unref?.();
  }

  async function waitForDesktopSnapshot(timeout = 1200) {
    const deadline = Date.now() + timeout;
    for (;;) {
      const snapshot = controller.snapshot();
      if (Number(snapshot.width) > 0 && Number(snapshot.height) > 0) return snapshot;
      if (Date.now() >= deadline) return snapshot;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
  }

  function assertAvoidAvailable() {
    const settings = store.read();
    if (settings.displayMode !== 'desktop' || !controller.available() || !controller.status().running) {
      throw Object.assign(new Error('请先切换到“电脑任意位置”模式并显示桌宠。'), { status: 409 });
    }
    if (!settings.enabled || settings.hidden) {
      throw Object.assign(new Error('请先显示清宵桌宠，再设置临时避让。'), { status: 409 });
    }
    if (settings.locked) {
      throw Object.assign(new Error('请先解锁位置，再设置临时避让。'), { status: 409 });
    }
    return settings;
  }

  async function avoidLayout() {
    const initialSettings = store.read();
    if (avoidSession && (!controller.status().running || initialSettings.displayMode !== 'desktop')) {
      resetAvoidState({ restorePosition: false });
    }
    await refreshMonitors(false);
    const snapshot = controller.status().running
      ? await waitForDesktopSnapshot(700)
      : controller.snapshot();
    const monitors = preciseMonitors(snapshot);
    const settings = store.read();
    const active = Boolean(avoidSession);
    const available = active
      || (monitors.length > 0 && settings.displayMode === 'desktop' && controller.available()
        && controller.status().running && settings.enabled && !settings.hidden && !settings.locked);
    return {
      screens: monitors.map(monitor => ({
        key: monitor.key,
        label: monitor.label,
        width: monitor.workArea.width,
        height: monitor.workArea.height,
      })),
      active,
      available,
      ...(available ? {} : { reason: '请先切换到“电脑任意位置”模式并显示清宵。' }),
    };
  }

  async function previewAvoid(body) {
    assertAvoidAvailable();
    await refreshMonitors(true);
    const snapshot = await waitForDesktopSnapshot();
    assertAvoidAvailable();
    const settings = store.read();
    const monitors = preciseMonitors(snapshot);
    const monitor = monitors.find(item => item.key === String(body?.screen));
    if (!monitor) throw Object.assign(new Error('请选择当前仍连接的显示器。'), { status: 409 });
    if (!(Number(snapshot.width) > 0 && Number(snapshot.height) > 0)) {
      throw Object.assign(new Error('桌宠位置尚未稳定，请稍后再试。'), { status: 409 });
    }
    const box = currentPetBox(settings, desktopStore.read(), snapshot, monitors, true);
    const plan = avoidPlacement(box, monitor.workArea, body?.zone);
    if (!plan) {
      throw Object.assign(new Error('这块区域没留出能落脚的角，请缩小后再试。'), { status: 400 });
    }
    avoidPreview = {
      id: ++avoidPreviewSerial,
      screen: monitor.key,
      zone: cleanAvoidZone(body.zone),
      fallback: plan.fallback,
    };
    return { id: avoidPreview.id, fallback: plan.fallback };
  }

  async function applyAvoid(body) {
    const mode = body?.mode ?? body?.duration ?? 'ten';
    if (mode !== 'ten' && mode !== 'session') {
      throw Object.assign(new Error('无效的临时避让时限。'), { status: 400 });
    }
    assertAvoidAvailable();
    const draft = avoidPreview;
    if (!draft || Number(body?.id) !== draft.id) {
      throw Object.assign(new Error('落点预览已失效，请重新预览。'), { status: 409 });
    }
    await refreshMonitors(true);
    const snapshot = await waitForDesktopSnapshot();
    if (avoidPreview !== draft) {
      throw Object.assign(new Error('落点预览已失效，请重新预览。'), { status: 409 });
    }
    const settings = assertAvoidAvailable();
    const monitors = preciseMonitors(snapshot);
    const monitor = monitors.find(item => item.key === draft.screen);
    if (!monitor) throw Object.assign(new Error('所选显示器已断开，请重新预览。'), { status: 409 });
    const box = currentPetBox(settings, desktopStore.read(), snapshot, monitors, true);
    const plan = avoidPlacement(box, monitor.workArea, draft.zone);
    if (!plan || plan.fallback !== draft.fallback) {
      throw Object.assign(new Error('屏幕或位置有变化，请重新预览。'), { status: 409 });
    }
    const until = mode === 'session' ? null : Date.now() + deskDurations.avoid;
    avoidPreview = undefined;
    avoidSession = {
      screen: draft.screen,
      zone: draft.zone,
      fallback: plan.fallback,
      point: plan.point,
      until,
    };
    preciseUndo = undefined;
    controller.setTemporaryPosition(plan.point);
    armAvoidTimer(until);
    await publishSettings(settings);
    return { active: true, fallback: plan.fallback };
  }

  function placePrecisely(request, box, monitors) {
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const target = request.display !== undefined
      ? monitors.find(item => item.key === String(request.display))
      : monitors.find(item => center.x >= item.bounds.left && center.x < item.bounds.left + item.bounds.width
        && center.y >= item.bounds.top && center.y < item.bounds.top + item.bounds.height)
        || monitors.find(item => item.primary) || monitors[0];
    if (!target) throw Object.assign(new Error('该显示器已离开'), { status: 409 });
    const area = target.workArea;
    const minX = area.left + 12;
    const maxX = area.left + area.width - 12 - box.width;
    const minY = area.top + 12;
    const maxY = area.top + area.height - 12 - box.height;
    const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));
    let x = box.x;
    let y = box.y;
    if (request.direction !== undefined) {
      const directions = { up: [0, -1], left: [-1, 0], right: [1, 0], down: [0, 1] };
      if (typeof request.direction !== 'string' || !Object.hasOwn(directions, request.direction)) {
        throw Object.assign(new Error('无效移动'), { status: 400 });
      }
      const direction = directions[request.direction];
      const step = request.fine === true ? 1 : 8;
      x += direction[0] * step;
      y += direction[1] * step;
    } else {
      const anchor = request.anchor || 'cc';
      if (typeof anchor !== 'string' || !/^(tl|tc|tr|cl|cc|cr|bl|bc|br)$/.test(anchor)) {
        throw Object.assign(new Error('无效停靠点'), { status: 400 });
      }
      x = anchor.endsWith('l') ? minX : anchor.endsWith('r') ? maxX : (minX + maxX) / 2;
      y = anchor.startsWith('t') ? minY : anchor.startsWith('b') ? maxY : (minY + maxY) / 2;
    }
    return {
      x: Math.round(clamp(x, minX, maxX)),
      y: Math.round(clamp(y, minY, maxY)),
    };
  }

  async function applyPrecise(body) {
    const settings = store.read();
    if (settings.displayMode !== 'desktop' || !controller.available() || !controller.status().running) {
      throw Object.assign(new Error('精确摆放仅在“电脑任意位置”桌面模式可用'), { status: 409 });
    }
    if (settings.locked) throw Object.assign(new Error('请先解锁位置'), { status: 409 });
    if (body.undo === true) {
      if (!preciseUndo) throw Object.assign(new Error('没有可撤回的位置'), { status: 409 });
      resetAvoidState();
      const previous = preciseUndo;
      desktopStore.update({ desktopPosition: previous });
      preciseUndo = undefined;
      await publishSettings(settings);
      return state();
    }
    resetAvoidState();
    await refreshMonitors(true);
    if (!controller.status().running) {
      throw Object.assign(new Error('桌面窗口已停止，请重新切换桌面模式'), { status: 409 });
    }
    const snapshot = controller.snapshot();
    const monitors = preciseMonitors(snapshot);
    if (!monitors.length) throw Object.assign(new Error('没有读取到可用显示器'), { status: 503 });
    const desktop = desktopStore.read();
    const box = currentPetBox(settings, desktop, snapshot, monitors);
    const next = placePrecisely(body, box, monitors);
    desktopStore.update({ desktopPosition: next });
    preciseUndo = { x: Math.round(box.x), y: Math.round(box.y) };
    await publishSettings(settings);
    return state();
  }

  const add = (path, methods, handle) => {
    let dispose;
    try {
      dispose = ctx.webServer.register({
        kind: 'exact',
        path,
        auth: 'required',
        async handler(req, res, peer) {
          if (!loopback.has(req.socket.remoteAddress)) return json(res, 403, { ok: false });
          // DSH 0.3+ admits the peer before dispatch. The 0.2 carrier delegates this check to the handler.
          const rejection = typeof ctx.connection?.requestRejection === 'function'
            ? ctx.connection.requestRejection(req)
            : peer ? undefined : 401;
          if (rejection !== undefined) return json(res, rejection, { ok: false });
          if (!methods.includes(req.method)) {
            res.setHeader('Allow', methods.join(', '));
            return json(res, 405, { ok: false });
          }
          if (!['GET', 'HEAD'].includes(req.method) && rejectCrossSite(res, req)) return;
          try {
            await handle(req, res);
          } catch (error) {
            if (res.headersSent) res.destroy();
            else json(res, error.status || 500, { ok: false, message: error.message });
          }
        },
      });
    } catch (error) {
      if (/duplicate exact route/i.test(String(error?.message))) return;
      throw error;
    }
    disposers.push(dispose);
  };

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

  function state() {
    const settings = store.read();
    const desktop = desktopStore.read();
    const desktopStatus = controller.status();
    const snapshot = controller.snapshot();
    const monitors = preciseMonitors(snapshot);
    const precise = {
      monitors: monitors.map(({ key, label }) => ({ key, label })),
      undo: Boolean(preciseUndo),
    };
    const profiles = { ...presetsOf(profileSource), undo: Boolean(profileUndo) };
    const quiet = {
      active: quietWindow(settings.quietSchedule, new Date(), quietIgnoreUntil).active,
      ignoreUntil: quietIgnoreUntil,
    };
    const motion = {
      active: motionDeck.active,
      packs: motionDeck.packs.map(pack => ({ id: pack.id, name: pack.name })),
    };
    const avoid = {
      active: Boolean(avoidSession && desktopStatus.running),
      until: avoidSession?.until ?? null,
      fallback: avoidSession?.fallback ?? null,
    };
    const capabilities = {
      desktopMode: controller.available(),
      alwaysOnTop: controller.available(),
      autoHideFullscreen: controller.available(),
      startAtLogin: false,
      precise: controller.available() && desktopStatus.running && monitors.length > 0,
      profiles: true,
      diagnostics: true,
      prefCards: true,
      trial: true,
      motionPacks: true,
      avoid: controller.available() && desktopStatus.running && settings.displayMode === 'desktop'
        && settings.enabled && !settings.hidden && !settings.locked,
      touch: settings.displayMode === 'window' || desktopStatus.running,
    };
    const currentSignature = JSON.stringify([
      settings, desktop, desktopStatus, precise, profiles, quiet, motion, avoid,
      capabilities, snapshot, monitorSource,
    ]);
    if (currentSignature !== signature) {
      signature = currentSignature;
      revision++;
    }
    return {
      version,
      revision,
      dataPath: dshHome(),
      settings,
      desktop,
      precise,
      profiles,
      quiet,
      motion,
      avoid,
      capabilities,
      desktopStatus,
    };
  }

  async function syncDisplayMode() {
    const next = store.read();
    if (next.displayMode === 'desktop') {
      if (!controller.available()) throw new Error('当前宿主缺少独立桌面窗口组件（bin/QingxiaoPetHost.exe）');
      if (!controller.status().running) resetAvoidState({ restorePosition: false });
      await controller.start();
    }
    if (next.displayMode !== 'desktop') {
      resetAvoidState();
      if (controller.status().running) await controller.stop();
      preciseUndo = undefined;
    }
  }

  async function publishSettings(settings) {
    const desktop = desktopStore.read();
    const motionPack = activeMotionPack();
    const positionOverride = avoidSession?.point;
    broadcast('settings', {
      ...desktop,
      ...settings,
      ...(positionOverride === undefined ? {} : { position: positionOverride }),
      motionPack,
      capabilities: { desktopMode: controller.available(), startAtLogin: false },
    });
    controller.sendSettings(desktopView(settings, desktop, positionOverride, motionPack));
  }

  async function savePetSettings(input) {
    const previousSettings = store.read();
    const previousDesktop = desktopStore.read();
    let settingsChanged = false;
    let desktopChanged = false;
    try {
      const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
      const petChanges = {};
      const desktopChanges = {};
      for (const [key, value] of Object.entries(raw)) {
        if (desktopPreferenceKeys.has(key)) desktopChanges[key] = value;
        else petChanges[key] = value;
      }
      const next = Object.keys(petChanges).length ? store.update(petChanges) : previousSettings;
      settingsChanged = next !== previousSettings;
      if (Object.keys(desktopChanges).length) {
        desktopStore.update(desktopChanges);
        desktopChanged = true;
      }
      await syncDisplayMode();
      await publishSettings(next);
      return {
        ...next,
        ...desktopStore.read(),
        capabilities: { desktopMode: controller.available(), startAtLogin: false },
      };
    } catch (error) {
      if (desktopChanged) {
        try { desktopStore.update(previousDesktop); } catch {}
      }
      if (settingsChanged) {
        try { store.update(previousSettings); } catch {}
      }
      throw error;
    }
  }

  async function saveUi(body) {
    const previousSettings = store.read();
    const previousDesktop = desktopStore.read();
    let settingsChanged = false;
    let desktopChanged = false;
    try {
      let next = previousSettings;
      if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
        const clean = cleanPetSettings(body.settings);
        if (Object.keys(clean).length) {
          next = store.update(clean);
          settingsChanged = true;
        }
      }
      if (body.desktop && typeof body.desktop === 'object' && !Array.isArray(body.desktop)) {
        const nextDesktop = desktopStore.update(body.desktop);
        desktopChanged = JSON.stringify(nextDesktop) !== JSON.stringify(previousDesktop);
      }
      await syncDisplayMode();
      await publishSettings(next);
      return state();
    } catch (error) {
      if (desktopChanged) {
        try { desktopStore.update(previousDesktop); } catch {}
      }
      if (settingsChanged) {
        try { store.update(previousSettings); } catch {}
      }
      throw error;
    }
  }

  async function overrideQuiet() {
    return serializeMutation(async () => {
      const found = quietWindow(store.read().quietSchedule, new Date(), 0);
      if (found.end) {
        quietIgnoreUntil = found.end;
        broadcast('quiet-override', { until: quietIgnoreUntil });
        controller.sendQuietOverride(quietIgnoreUntil);
      }
      revision++;
      return state();
    });
  }

  function diagnostic() {
    const settings = store.read();
    return {
      version,
      displayMode: settings.displayMode,
      revision,
      desktop: controller.status(),
      localOnly: true,
    };
  }

  const dispose = () => {
    if (closing) return closing;
    disposed = true;
    if (avoidTimer) clearTimeout(avoidTimer);
    avoidTimer = undefined;
    avoidPreview = undefined;
    avoidSession = undefined;
    for (const stream of streams) stream.end('event: dispose\ndata: {}\n\n');
    streams.clear();
    const controllerClosing = controller.dispose().catch(() => {});
    for (const effect of disposers.reverse()) {
      try { effect(); } catch {}
    }
    closing = controllerClosing;
    return closing;
  };

  try {
    add(`${root}/health`, ['GET'], (_req, res) => json(res, 200, {
      ok: true,
      version,
      displayMode: store.read().displayMode,
      desktop: controller.status(),
    }));
    add(`${root}/standalone`, ['GET', 'HEAD'], serve('standalone.html'));
    for (const file of assetPaths) add(`${root}/assets/${file}`, ['GET', 'HEAD'], serve(file));
    for (const [path, file] of uiFiles) add(`${root}${path}`, ['GET', 'HEAD'], serveUi(file));

    add(`${root}/settings`, ['GET', 'PUT'], async (req, res) => {
      if (req.method === 'GET') {
        const settings = store.read();
        return json(res, 200, {
          ...desktopStore.read(),
          ...settings,
          ...(settings.displayMode === 'desktop' && avoidSession
            ? { position: avoidSession.point }
            : {}),
          motionPack: activeMotionPack(),
          capabilities: { desktopMode: controller.available(), startAtLogin: false },
        });
      }
      if (rejectNonJson(res, req)) return;
      if (Number(req.headers['content-length']) > 4096) return json(res, 413, { ok: false });
      const body = await readBody(req);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await serializeMutation(() => savePetSettings(body.value)));
    });
    add(`${root}/reaction`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 1024);
      if (body.error) return json(res, body.error, { ok: false });
      if (['idle', 'thinking', 'complete'].includes(body.value.state)) {
        controller.sendReaction(body.value.state);
      }
      return json(res, 200, { ok: true });
    });
    add(`${root}/events`, ['GET'], (_req, res) => {
      if (streams.size >= 16) return json(res, 429, { ok: false });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ version })}\n\n`);
      res.write(`event: motion-pack\ndata: ${JSON.stringify(activeMotionPack())}\n\n`);
      streams.add(res);
      const heartbeat = setInterval(() => {
        if (!res.writableNeedDrain) res.write(': heartbeat\n\n');
      }, 15000);
      res.once('close', () => {
        clearInterval(heartbeat);
        streams.delete(res);
      });
    });
    add(`${root}/ui/state`, ['GET'], (_req, res) => json(res, 200, state()));
    add(`${root}/ui/save`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 16384);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await serializeMutation(() => saveUi(body.value)));
    });
    add(`${root}/ui/restore`, ['POST'], async (_req, res) => {
      json(res, 200, await serializeMutation(async () => {
        const previousSettings = store.read();
        const previousDesktop = desktopStore.read();
        let settingsChanged = false;
        let desktopChanged = false;
        try {
          store.update(petDefaults);
          settingsChanged = true;
          desktopStore.update(desktopDefaults);
          desktopChanged = true;
          await syncDisplayMode();
        } catch (error) {
          if (desktopChanged) {
            try { desktopStore.update(previousDesktop); } catch {}
          }
          if (settingsChanged) {
            try { store.update(previousSettings); } catch {}
          }
          throw error;
        }
        profileUndo = undefined;
        preciseUndo = undefined;
        quietIgnoreUntil = 0;
        await publishSettings(store.read());
        return state();
      }));
    });
    add(`${root}/ui/reset-position`, ['POST'], async (_req, res) => {
      json(res, 200, await serializeMutation(async () => {
        resetAvoidState();
        if (store.read().displayMode === 'desktop') {
          desktopStore.update({ desktopPosition: null });
        } else {
          store.update({ position: null, corner: 'br' });
        }
        preciseUndo = undefined;
        await publishSettings(store.read());
        return state();
      }));
    });
    add(`${root}/ui/precise`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 2048);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await serializeMutation(() => applyPrecise(body.value)));
    });
    add(`${root}/ui/touch-zones`, ['GET'], async (_req, res) => {
      if (store.read().displayMode !== 'desktop' || !controller.status().running) {
        return json(res, 409, { ok: false, message: '桌面触点仅在桌面模式可用' });
      }
      const zones = await controller.waitForZones(1200);
      json(res, 200, { ok: true, zones });
    });
    add(`${root}/ui/touch`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      if (store.read().displayMode !== 'desktop' || !controller.status().running) {
        return json(res, 409, { ok: false, message: '桌面触点仅在桌面模式可用' });
      }
      const body = await readBody(req, 512);
      if (body.error) return json(res, body.error, { ok: false });
      const zone = body.value?.zone;
      if (!['head', 'body', 'charm'].includes(zone)) return json(res, 400, { ok: false });
      const handled = await controller.touch(zone);
      json(res, 200, { ok: true, handled: handled === true });
    });
    add(`${root}/ui/profile`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 2048);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await serializeMutation(async () => {
        const id = body.value.id;
        const operation = body.value.operation;
        if (!['reading', 'companion'].includes(id)) {
          throw Object.assign(new Error('无效的方案'), { status: 400 });
        }
        if (operation === 'apply') {
          const plan = planPreset(store.read(), presetsOf(profileSource)[id]);
          store.update(plan.apply);
          profileUndo = plan;
          await publishSettings(store.read());
        } else if (operation === 'store') {
          const nextProfiles = { ...profileSource, [id]: comfortFields(store.read()) };
          writeProfiles(nextProfiles);
          profileSource = nextProfiles;
          revision++;
        } else if (operation === 'undo') {
          if (profileUndo) {
            store.update(undoPreset(store.read(), profileUndo));
            profileUndo = undefined;
            await publishSettings(store.read());
          }
        } else {
          throw Object.assign(new Error('无效的方案操作'), { status: 400 });
        }
        return state();
      }));
    });
    add(`${root}/ui/quiet-override`, ['POST'], async (_req, res) => {
      json(res, 200, await overrideQuiet());
    });
    add(`${root}/ui/diagnostic/preview`, ['POST'], (_req, res) => json(res, 200, diagnostic()));
    add(`${root}/ui/diagnostic/clear`, ['POST'], (_req, res) => json(res, 200, { ...diagnostic(), cleared: true }));
    add(`${root}/ui/pref-card`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 2048);
      if (body.error) return json(res, body.error, { ok: false });
      const groups = Array.isArray(body.value.groups)
        ? body.value.groups.filter(group => ['appearance', 'response'].includes(group))
        : [];
      json(res, 200, makePreferenceCard({
        settings: store.read(),
        desktop: desktopStore.read(),
      }, groups));
    });
    add(`${root}/ui/motion-pack`, ['GET'], (_req, res) => json(res, 200, motionDeck));
    add(`${root}/ui/motion-pack/read`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 20000);
      if (body.error) return json(res, body.error, { ok: false });
      try {
        json(res, 200, readPackPreview(body.value.value));
      } catch (error) {
        json(res, error.status || 400, { ok: false, message: error.message });
      }
    });
    add(`${root}/ui/motion-pack/begin`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 1024);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, beginPackAudition(body.value.token, body.value.move));
    });
    add(`${root}/ui/motion-pack/played`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 2048);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, finishPackAudition(body.value.token, body.value.move, body.value.proof));
    });
    add(`${root}/ui/motion-pack/enable`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 1024);
      if (body.error) return json(res, body.error, { ok: false });
      try {
        json(res, 200, await enablePackPreview(body.value.token));
      } catch (error) {
        json(res, error.status || 400, { ok: false, message: error.message });
      }
    });
    add(`${root}/ui/motion-pack/activate`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 1024);
      if (body.error) return json(res, body.error, { ok: false });
      try {
        json(res, 200, await activateMotionPack(body.value.id));
      } catch (error) {
        json(res, error.status || 400, { ok: false, message: error.message });
      }
    });
    add(`${root}/ui/motion-pack/remove`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 1024);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await removeMotionPack(body.value.id));
    });
    add(`${root}/ui/avoid/layout`, ['GET'], async (_req, res) => json(res, 200, await avoidLayout()));
    add(`${root}/ui/avoid/preview`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 4096);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await serializeMutation(() => previewAvoid(body.value)));
    });
    add(`${root}/ui/avoid/apply`, ['POST'], async (req, res) => {
      if (rejectNonJson(res, req)) return;
      const body = await readBody(req, 2048);
      if (body.error) return json(res, body.error, { ok: false });
      json(res, 200, await serializeMutation(() => applyAvoid(body.value)));
    });
    add(`${root}/ui/avoid/cancel`, ['POST'], async (_req, res) => {
      json(res, 200, await serializeMutation(async () => {
        const active = resetAvoidState();
        if (active) await publishSettings(store.read());
        return true;
      }));
    });

    const cursor = desktopCursorAvailable ? desktopCursor() : null;
    if (cursor) disposers.push(cursor.dispose);
    add(`${root}/cursor`, ['GET'], (req, res) => {
      if (!cursor) {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (!String(req.headers.accept || '').includes('text/event-stream') || !isSameOriginRequest(req)) {
        return json(res, 403, { ok: false });
      }
      cursor.connect(res);
    });
    if (typeof ctx.on === 'function') {
      try {
        const off = ctx.on('webserver/index-inject', (rows) => rows.push({
          kind: 'script-src',
          placement: 'body',
          src: script,
        }));
        if (typeof off === 'function') disposers.push(off);
      } catch { /* 宿主没有注入通道时仍保留 API 与设置界面 */ }
    }

    if (store.read().displayMode === 'desktop') {
      if (controller.available()) {
        void serializeMutation(async () => {
          if (disposed) return;
          try {
            await controller.start();
          } catch {
            if (disposed) return;
            store.update({ displayMode: 'window' });
            broadcast('settings', store.read());
          }
        });
      } else {
        store.update({ displayMode: 'window' });
      }
    }
    void refreshMonitors(true);
    return dispose;
  } catch (error) {
    void dispose();
    throw error;
  }
}

export function mountPetRoutes(ctx) {
  const server = ctx.webServer;
  const state = installs.get(server) ?? { refs: 0, dispose: mount(ctx) };
  installs.set(server, state);
  state.refs++;
  let active = true;
  let closing;
  return () => {
    if (closing) return closing;
    if (!active) return;
    active = false;
    if (--state.refs !== 0) return;
    installs.delete(server);
    closing = state.dispose();
    return closing;
  };
}

export const apply = mountPetRoutes;
