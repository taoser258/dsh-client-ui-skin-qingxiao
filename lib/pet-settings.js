import { cleanTouchDisabled, validTouchStyle } from '../assets/pet/tap-response.js';
import { cleanQuiet } from '../assets/pet/quiet-schedule.js';
import { randomUUID } from 'node:crypto';
import {
  closeSync, constants, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, rmSync, writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const petDefaults = Object.freeze({
  enabled: true, height: 200, corner: 'br', displayMode: 'window', agentReactions: true, form: 'base',
  position: null, locked: false, opacity: 100,
  gazeMode: 'screen', eyeFollow: 100, headFollow: 100, sleepMinutes: 3, animationMode: 'balanced',
  quietUntil: 0, quietOnFocus: true, hidden: false, quietSchedule: cleanQuiet(),
  thinkingFeedback: true, completionFeedback: true,
  tapStyle:'balanced',tapDisabled:Object.freeze([]),tapAudio:false,tapVolume:25,
});
const corners = new Set(['br', 'bl', 'tr', 'tl']);
const forms = new Set(['base', 'heart-demon', 'ephemeral']);
const gazeModes = new Set(['off', 'window', 'screen']);
const sleepOptions = new Set([0, 1, 3, 5, 10]);

function writeAllSync(fd, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const written = writeSync(fd, buffer, offset, buffer.length - offset);
    if (!Number.isInteger(written) || written <= 0) {
      const error = new Error('无法完整写入文件');
      error.code = 'EIO';
      throw error;
    }
    offset += written;
  }
}

function replaceFile(temp, target) {
  try {
    renameSync(temp, target);
    return;
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    let targetIsFile = false;
    try { targetIsFile = lstatSync(target).isFile(); } catch (caught) {
      if (caught.code !== 'ENOENT') throw caught;
    }
    if (!targetIsFile) throw error;
  }
  const backup = `${target}.${process.pid}.${randomUUID()}.bak`;
  let movedTarget = false;
  let replaced = false;
  try {
    renameSync(target, backup);
    movedTarget = true;
    renameSync(temp, target);
    replaced = true;
  } catch (error) {
    if (movedTarget) {
      try {
        rmSync(target, { force: true });
        renameSync(backup, target);
        movedTarget = false;
      } catch {}
    }
    throw error;
  } finally {
    if (movedTarget && replaced) {
      try { rmSync(backup, { force: true }); } catch {}
    }
  }
}

export function writeFileAtomic(target, content, { mode = 0o600 } = {}) {
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = openSync(temp, 'wx', mode);
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
    writeAllSync(fd, buffer);
    try { fsyncSync(fd); } catch {}
    closeSync(fd);
    fd = undefined;
    replaceFile(temp, target);
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
    try { rmSync(temp, { force: true }); } catch {}
  }
}

export function preserveCorruptFile(path) {
  try {
    if (!existsSync(path)) return null;
    const current = readFileSync(path);
    const backup = `${path}.corrupt`;
    try {
      copyFileSync(path, backup, constants.COPYFILE_EXCL);
      return backup;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    try {
      if (readFileSync(backup).equals(current)) return backup;
    } catch {}
    const rotated = `${backup}-${Date.now()}-${randomUUID().slice(0, 8)}`;
    copyFileSync(path, rotated, constants.COPYFILE_EXCL);
    return rotated;
  } catch (error) {
    return null;
  }
}

function defaultSettings() {
  return {
    ...petDefaults,
    quietSchedule: { ...petDefaults.quietSchedule },
    tapDisabled: [...petDefaults.tapDisabled],
  };
}

export function sanitize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const clean = {};
  if (typeof value.enabled === 'boolean') clean.enabled = value.enabled;
  if (Number.isInteger(value.height) && value.height >= 120 && value.height <= 400) clean.height = value.height;
  if (corners.has(value.corner)) clean.corner = value.corner;
  if (value.displayMode === 'window' || value.displayMode === 'desktop') clean.displayMode = value.displayMode;
  if (typeof value.agentReactions === 'boolean') clean.agentReactions = value.agentReactions;
  if (forms.has(value.form)) clean.form = value.form;
  if (typeof value.locked === 'boolean') clean.locked = value.locked;
  if (Number.isInteger(value.opacity) && value.opacity >= 30 && value.opacity <= 100) clean.opacity = value.opacity;
  if (value.position === null) clean.position = null;
  const point = value.position;
  if (point && [point.x, point.y].every(axis => Number.isInteger(axis) && axis >= 0 && axis <= 32767)) {
    clean.position = { x: point.x, y: point.y };
  }
  if (gazeModes.has(value.gazeMode)) clean.gazeMode = value.gazeMode;
  if (Number.isInteger(value.eyeFollow) && value.eyeFollow >= 0 && value.eyeFollow <= 100) clean.eyeFollow = value.eyeFollow;
  if (Number.isInteger(value.headFollow) && value.headFollow >= 0 && value.headFollow <= 100) clean.headFollow = value.headFollow;
  if (sleepOptions.has(value.sleepMinutes)) clean.sleepMinutes = value.sleepMinutes;
  if (['balanced','low','auto'].includes(value.animationMode)) clean.animationMode = value.animationMode;
  if (Number.isSafeInteger(value.quietUntil) && value.quietUntil >= 0 && value.quietUntil <= 8640000000000000) {
    clean.quietUntil = value.quietUntil;
  }
  if (value.quietSchedule && typeof value.quietSchedule === 'object') clean.quietSchedule = cleanQuiet(value.quietSchedule);
  if (typeof value.quietOnFocus === 'boolean') clean.quietOnFocus = value.quietOnFocus;
  if (typeof value.hidden === 'boolean') clean.hidden = value.hidden;
  if (validTouchStyle(value.tapStyle)) clean.tapStyle = value.tapStyle;
  if(typeof value.tapAudio==='boolean')clean.tapAudio=value.tapAudio;
  if(Number.isInteger(value.tapVolume)&&value.tapVolume>=0&&value.tapVolume<=100)clean.tapVolume=value.tapVolume;
  if (Array.isArray(value.tapDisabled)) clean.tapDisabled = cleanTouchDisabled(value.tapDisabled);
  if (typeof value.thinkingFeedback === 'boolean') clean.thinkingFeedback = value.thinkingFeedback;
  if (typeof value.completionFeedback === 'boolean') clean.completionFeedback = value.completionFeedback;
  return clean;
}

export function settingsStore(path = join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'qx-pet.json')) {
  const read = () => {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        preserveCorruptFile(path);
        return defaultSettings();
      }
      return {
        ...petDefaults,
        quietSchedule: { ...petDefaults.quietSchedule },
        tapDisabled: [...petDefaults.tapDisabled],
        ...sanitize(parsed),
      };
    } catch (error) {
      if (error.code === 'ENOENT') return defaultSettings();
      if (error instanceof SyntaxError) {
        preserveCorruptFile(path);
        return defaultSettings();
      }
      throw error;
    }
  };
  return {
    read,
    update(input) {
      const value = { ...read(), ...sanitize(input) };
      writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
      return value;
    },
  };
}
