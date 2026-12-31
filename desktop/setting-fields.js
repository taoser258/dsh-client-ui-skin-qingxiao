// The settings form is a draft, not an authoritative copy of the disk.
// These lists also prevent a stale dialog from moving the pet, changing the
// user's quiet-until value, or overwriting fields owned by a different host.
import { cleanTouchDisabled, validTouchStyle } from '/qx-pet/assets/tap-response.js';
import { cleanQuiet } from '/qx-pet/assets/quiet-schedule.js';

export const editable = Object.freeze({
  settings: ['form', 'corner', 'displayMode', 'gazeMode', 'animationMode', 'height', 'opacity', 'eyeFollow',
    'headFollow', 'sleepMinutes', 'locked', 'agentReactions', 'thinkingFeedback', 'completionFeedback',
    'quietSchedule', 'quietOnFocus', 'tapStyle', 'tapDisabled','tapAudio','tapVolume'],
  desktop: ['autoHideFullscreen', 'alwaysOnTop', 'startAtLogin', 'styleMode','sceneLight'],
});

export function fields(state, baseline) {
  const result = { settings: {}, desktop: {} };
  for (const [group, names] of Object.entries(editable)) {
    for (const key of names) {
      const value = state?.[group]?.[key];
      if (value === undefined) continue;
      const previous = baseline?.[group]?.[key];
      if(key==='quietSchedule'){
        const q=cleanQuiet(value), b=previous&&cleanQuiet(previous);
        if (!b||q.mode!==b.mode||q.from!==b.from||q.to!==b.to) result[group][key]=q;
        continue;
      }
      if(key==='tapDisabled'){
        if(!Array.isArray(value))continue;
        const selected=cleanTouchDisabled(value);
        if(!Array.isArray(previous)||selected.join()!==cleanTouchDisabled(previous).join())result[group][key]=selected;
        continue;
      }
      if(key==='tapStyle'&&!validTouchStyle(value))continue;
      if (value === previous) continue;
      if (group === 'desktop' && (key==='styleMode'?!['theme','contrast'].includes(value):typeof value !== 'boolean')) continue;
      result[group][key] = value;
    }
  }
  return result;
}

export function mergeDraft(saved, draft) {
  return {
    settings: { ...saved.settings, ...draft.settings },
    desktop: { ...saved.desktop, ...draft.desktop },
  };
}

export const hasChanges = patch => Object.keys(patch.settings).length + Object.keys(patch.desktop).length > 0;

