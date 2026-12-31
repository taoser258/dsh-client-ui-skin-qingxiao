import './select-control.js';
import { fields, mergeDraft, hasChanges } from './setting-fields.js';
import { createPreview } from './settings-scene.js';
import { cleanQuiet, quietWindow } from '/qx-pet/assets/quiet-schedule.js';
import { touchCues } from '/qx-pet/assets/tap-response.js';
import { attachPrefCard } from './preferences-card-ui.js';
import { ambientScene } from '/qx-pet/assets/scene-light.js';
import { createTouchControl } from '/qx-pet/assets/touch-control.js';

const $ = id => document.getElementById(id);
const api = window.qingxiaoSettings;
const form = $('settings');
const field = name => form.elements.namedItem(name);
const pageParams = new URLSearchParams(location.search);
const draftScope = pageParams.get('embedded') === '1' && pageParams.get('surface') === 'section'
  ? 'section'
  : '';
const DRAFT_KEY = 'qingxiao-pet-settings-draft-v1:' + draftScope;
const DRAFT_LIFETIME = 24 * 60 * 60 * 1000;
const TARGET_KEY = 'qingxiao-pet:settings-target';
const touchChoices=Object.entries(touchCues).map(([id,name])=>{
  const label=document.createElement('label');
  const input=document.createElement('input');
  input.type='checkbox';input.name='tapCue';input.value=id;input.checked=true;
  label.append(input,name);
  $('tap-pref-grid').append(label);
  return input;
});
const controls = Array.from(form.elements).filter(control => control.name);
const touchPanel=createTouchControl({opener:$('desktop-touch-open'),panel:$('desktop-touch'),
  available:()=>api.touchZones(),touch:zone=>api.touch(zone),
});
const touchNotes={
  calm:'以眼神、眨眼和轻点头为主。',
  balanced:'保留不同触点的自然回应。',
  lively:'全身轻弹和抬袖优先；小尺寸保留清楚的动作。',
};
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const preview = createPreview();
const landscapeLight=ambientScene(document.querySelector('aside'));
const status = $('status');
const save = $('save');
const confirm = $('confirm');
const onOff = ['locked', 'agentReactions', 'thinkingFeedback', 'completionFeedback', 'quietOnFocus', 'tapAudio'];
const numbers = ['height', 'opacity', 'eyeFollow', 'headFollow', 'sleepMinutes','tapVolume'];
const desktopKeys = ['autoHideFullscreen', 'alwaysOnTop', 'startAtLogin','sceneLight'];
const desktopOnly = ['autoHideFullscreen', 'alwaysOnTop', 'startAtLogin'];
let lastMode = 'screen';
let clean;
let busy = true;
let dirty = false;
let closing = false;
let closeRequested = false;
let revision = -1;
let queuedState;
let extras={};
let announcedForm;
let pendingTarget = takeTarget();

function takeTarget(value = null) {
  let target = value;
  try {
    const stored = localStorage.getItem(TARGET_KEY);
    if (!target && stored) target = stored;
    if (stored) localStorage.removeItem(TARGET_KEY);
  } catch {}
  return String(target || '').trim();
}

function clearDraft() {
  if (!draftScope) return;
  try { sessionStorage.removeItem(DRAFT_KEY); } catch {}
}

function readDraft() {
  if (!draftScope) return null;
  try {
    const stored = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    if (!stored || stored.version !== 1 || !Number.isFinite(stored.at)
      || !stored.patch || typeof stored.patch !== 'object') return null;
    return stored;
  } catch {
    return null;
  }
}

function validDraftFor(state) {
  const stored = readDraft();
  if (!stored) return null;
  if (Date.now() - stored.at > DRAFT_LIFETIME) {
    clearDraft();
    return null;
  }
  const current = fields(state);
  let patchSource = stored.patch;
  if (stored.revision !== state.revision) {
    if (!stored.base || typeof stored.base !== 'object') {
      clearDraft();
      return null;
    }
    patchSource = { settings: {}, desktop: {} };
    for (const group of ['settings', 'desktop']) {
      for (const [key, value] of Object.entries(stored.patch[group] || {})) {
        const baseValue = stored.base[group]?.[key];
        const currentValue = current[group]?.[key];
        if (JSON.stringify(baseValue) === JSON.stringify(currentValue)) {
          patchSource[group][key] = value;
        }
      }
    }
  }
  const merged = {
    settings: { ...(state.settings || {}), ...(patchSource.settings || {}) },
    desktop: { ...(state.desktop || {}), ...(patchSource.desktop || {}) },
  };
  const patch = fields(merged, current);
  if (!hasChanges(patch)) {
    clearDraft();
    return null;
  }
  return patch;
}

function persistDraft(current) {
  if (!draftScope || !clean) return;
  const patch = fields(current || payload(), clean);
  if (!hasChanges(patch)) {
    clearDraft();
    return;
  }
  if (busy) return;
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
      version: 1,
      revision,
      at: Date.now(),
      base: JSON.parse(JSON.stringify(clean)),
      patch,
    }));
  } catch {}
}

attachPrefCard(document,api,{payload,applyDraft(patch){
  if(busy||!clean)return;
  for(const key of ['form','height','opacity','tapStyle'])if(Object.hasOwn(patch.settings,key)){
    const el=field(key);
    if(el.type==='range'){
      const step=key==='height'?10:5;
      el.step=patch.settings[key]%step===0?String(step):'1';
    }
    el.value=String(patch.settings[key]);
  }
  if(Array.isArray(patch.settings.tapDisabled))for(const x of touchChoices)x.checked=!patch.settings.tapDisabled.includes(x.value);
  if(Object.hasOwn(patch.desktop,'sceneLight'))field('sceneLight').checked=patch.desktop.sceneLight;
  if(Object.hasOwn(patch.desktop,'styleMode'))field('styleMode').value=patch.desktop.styleMode;
  refresh();
  return dirty;
}});
function tell(message, error = false) {
  status.textContent = message;
  status.dataset.state = error ? 'error' : '';
}
function payload() {
  const settings = {
    form: field('form').value,
    corner: field('corner').value,
    displayMode: field('displayMode').value,
    gazeMode: field('followCursor').checked ? field('gazeMode').value : 'off',
    animationMode: field('animationMode').value,
    tapStyle:field('tapStyle').value,
    tapDisabled:touchChoices.filter(x=>!x.checked).map(x=>x.value),
    quietSchedule:cleanQuiet({mode:field('quietMode').value,from:field('quietFrom').value,to:field('quietTo').value}),
  };
  for (const key of numbers) settings[key] = Number(field(key).value);
  for (const key of onOff) settings[key] = field(key).checked;
  const desktop = Object.fromEntries(desktopKeys.map(key => [key, field(key).checked]));
  desktop.styleMode=field('styleMode').value;
  return { settings, desktop };
}
function access() {
  const unavailable = busy || !clean;
  const caps = extras.capabilities || {};
  const desktopAvailable = caps.desktopMode !== false;
  const desktopMode = field('displayMode').value === 'desktop' && desktopAvailable;
  const gazeControls = ['followCursor', 'gazeMode', 'eyeFollow', 'headFollow'];
  for (const control of controls) {
    const gaze = ['gazeMode', 'eyeFollow', 'headFollow'].includes(control.name);
    const feedback = ['thinkingFeedback', 'completionFeedback'].includes(control.name);
    const quietTime=['quietFrom','quietTo'].includes(control.name);
    control.disabled = unavailable || control.name==='tapVolume'&&!field('tapAudio').checked || quietTime&&field('quietMode').value==='off' || (gaze && !field('followCursor').checked) || (desktopMode && gazeControls.includes(control.name)) ||
      (feedback && !field('agentReactions').checked) || (desktopOnly.includes(control.name) && (!desktopMode || caps[control.name] === false));
  }
  for (const radio of form.querySelectorAll('input[name="displayMode"]')) {
    radio.disabled = unavailable || (radio.value === 'desktop' && !desktopAvailable);
  }
  for (const box of form.querySelectorAll('input[type="checkbox"][role="switch"]')) {
    box.setAttribute('aria-checked', String(box.checked));
  }
  save.disabled = unavailable || !dirty;
  $('discard-draft').hidden = !(draftScope && dirty);
  $('discard-draft').disabled = unavailable;
  $('restore').disabled = unavailable;
  $('reset-position').disabled = unavailable;
  $('open-trial').disabled = unavailable;
  $('desktop-touch-open').disabled = unavailable || caps.touch === false;
  if ($('desktop-touch-open').disabled) touchPanel.close(false);
  form.setAttribute('aria-busy', String(busy));
  ancillary();
}
function refresh() {
  const current = payload();
  dirty = Boolean(clean) && hasChanges(fields(current, clean));
  persistDraft(current);
  for (const input of form.querySelectorAll('[type=range]')) {
    const n = Number(input.value);
    const text = n + (input.id === 'height' ? ' px' : '%');
    $(input.id + '-value').textContent = text;
    input.setAttribute('aria-valuetext', input.id === 'height' ? n + ' 像素' : text);
    input.style.setProperty('--pct', (n - input.min) / (input.max - input.min) * 100 + '%');
  }
  access();
  document.body.dataset.style=current.desktop.styleMode;
  landscapeLight.set(current.desktop.sceneLight);
  $('tap-style-note').textContent=touchNotes[current.settings.tapStyle]||'';
  preview.update(current.settings);
  tell(dirty ? '尚未应用' : '');
}
function applyState(state, preserve = false, incoming = null) {
  const pending = incoming
    ? fields({
      settings: { ...(state.settings || {}), ...(incoming.settings || {}) },
      desktop: { ...(state.desktop || {}), ...(incoming.desktop || {}) },
    }, state)
    : preserve && clean
      ? fields(payload(), clean)
      : { settings: {}, desktop: {} };
  const {version, dataPath} = state;
  revision = state.revision ?? revision;
  clean = fields(state);
  extras={profiles:state.profiles,precise:state.precise,quiet:state.quiet,capabilities:state.capabilities||{},desktopStatus:state.desktopStatus};
  const {settings, desktop} = mergeDraft(clean, pending);
  for (const key of ['form', 'corner', 'animationMode']) field(key).value = settings[key];
  for (const radio of form.querySelectorAll('input[name="displayMode"]')) {
    radio.checked = radio.value === (settings.displayMode === 'desktop' && state.capabilities?.desktopMode !== false ? 'desktop' : 'window');
  }
  field('tapStyle').value=settings.tapStyle||'balanced';
  for(const x of touchChoices)x.checked=!(settings.tapDisabled||[]).includes(x.value);
  void touchPanel.refresh();
  for (const key of numbers) {
    const input = field(key);
    // Existing data can contain whole pixel/percentage values between the
    // usual slider stops. Don't round them during an unrelated save.
    if (input.type === 'range') {
      const step = key === 'height' ? 10 : 5;
      input.step = settings[key] % step === 0 ? String(step) : '1';
    }
    input.value = String(settings[key]);
  }
  for (const key of onOff) field(key).checked = settings[key];
  for (const key of desktopKeys) field(key).checked = desktop[key];
  field('styleMode').value=desktop.styleMode||'theme';
  const quiet=cleanQuiet(settings.quietSchedule);
  field('quietMode').value=quiet.mode;
  field('quietFrom').value=quiet.from;
  field('quietTo').value=quiet.to;
  if (settings.gazeMode !== 'off') lastMode = settings.gazeMode;
  field('followCursor').checked = settings.gazeMode !== 'off';
  field('gazeMode').value = lastMode;
  $('version').textContent = version;
  $('location').textContent = dataPath;
  refresh();
  if (preserve && dirty) tell('已保留未应用的修改');
}
function receiveState(state) {
  if (state.revision <= revision) return;
  if (busy) {
    if (!queuedState || state.revision > queuedState.revision) queuedState = state;
    return;
  }
  applyState(state, true);
}
function unlock() {
  busy = false;
  const latest = queuedState;
  queuedState = undefined;
  if (latest && latest.revision > revision) receiveState(latest);
  access();
  if (closeRequested) {
    closeRequested = false;
    queueMicrotask(() => void requestClose());
  }
}
const stopChanges = api.onChange?.(receiveState);
window.addEventListener('pagehide', () => stopChanges?.(), {once:true});
async function changeSettings(action) {
  if (busy || !clean || confirm.open || (action === 'save' && !dirty)) return;
  const requested = fields(payload(), clean);
  // The host persists "off" instead of the selected scope. Keep the
  // current choice in this window until the user switches tracking on.
  lastMode = field('gazeMode').value;
  const focus = document.activeElement;
  busy = true;
  access();
  try {
    if (action === 'move') {
      // The host commits only position here. Reapplying its full response
      // would overwrite unrelated, as-yet-unapplied form values.
      await api.resetPosition();
      tell(dirty ? '已移回，修改待应用' : '已移回右下角');
    } else if (action === 'restore') {
      tell('正在恢复…');
      applyState(await api.restore());
      tell('已恢复默认');
    } else {
      tell('正在应用…');
      applyState(await api.save(requested));
      tell('已应用');
    }
  } catch (error) {
    tell(error?.message || (action === 'move' ? '移动失败，请重试' :
      action === 'restore' ? '恢复失败，请重试' : '应用失败，请重试'), true);
  } finally {
    unlock();
    if (document.activeElement === document.body && focus !== document.body) {
      (focus.disabled ? tabs.find(tab => tab.ariaSelected === 'true') : focus)?.focus({ preventScroll: true });
    }
  }
}
function ask(title, detail, yes) {
  if (confirm.open) return Promise.resolve(false);
  $('question').textContent = title;
  $('detail').textContent = detail;
  $('accept').textContent = yes;
  confirm.returnValue = '';
  return new Promise(resolve => {
    confirm.addEventListener('close', () => resolve(confirm.returnValue === 'yes'), { once: true });
    confirm.showModal();
  });
}
async function requestClose() {
  if (closing) return;
  // The native DSH settings section persists as an inline page; there is no
  // child modal for this frame to dismiss on its own.
  if (draftScope === 'section') return;
  if (busy) {
    closeRequested = true;
    return;
  }
  if (confirm.open) return;
  closeRequested = false;
  if (dirty && !await ask('放弃未应用的修改？', '关闭后，桌宠会保留上一次应用的设置。', '放弃修改')) return;
  clearDraft();
  closing = true;
  api.close();
}
if (window.parent !== window) {
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== window.parent
      || event.data?.type !== 'qx-pet:request-close') return;
    window.parent.postMessage({ type: 'qx-pet:close-request-received' }, location.origin);
    void requestClose();
  });
}
function selectTab(tab) {
  if(tab.id!=='tab-react')touchPanel.close(false);
  for (const item of tabs) {
    const selected = item === tab;
    item.tabIndex = selected ? 0 : -1;
    item.ariaSelected = String(selected);
    const panel = $(item.getAttribute('aria-controls'));
    panel.hidden = !selected;
    if (selected) panel.scrollTop = 0;
  }
  tab.focus({ preventScroll: true });
}
function focusTarget(target) {
  if (!target || !clean) return false;
  const detailTargets = {
    precision: ['tab-look', 'precision'],
    comfort: ['tab-system', 'comfort'],
    'prefs-card': ['tab-system', 'prefs-card'],
    diagnostic: ['tab-system', 'diagnostic'],
  };
  const tabTargets = {
    appearance: 'tab-look', display: 'tab-look', look: 'tab-look',
    standby: 'tab-rest', rest: 'tab-rest',
    interaction: 'tab-react', react: 'tab-react',
    desktop: 'tab-system', system: 'tab-system',
  };
  const detail = detailTargets[target];
  const tab = $(detail ? detail[0] : tabTargets[target]);
  if (!tab) return false;
  selectTab(tab);
  if (!detail) return true;
  const fold = $(detail[1]);
  fold.open = true;
  fold.scrollIntoView({ block: 'nearest' });
  fold.querySelector('summary')?.focus({ preventScroll: true });
  return true;
}
for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const index = tabs.indexOf(tab);
    const dest = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (dest === undefined) return;
    event.preventDefault();
    selectTab(tabs[(dest + tabs.length) % tabs.length]);
  });
}
form.addEventListener('submit', event => {
  event.preventDefault();
  void changeSettings('save');
});
form.addEventListener('input', refresh);
form.addEventListener('change', refresh);
$('reset-position').addEventListener('click', () => void changeSettings('move'));
$('restore').addEventListener('click', async () => {
  if (!busy && await ask('恢复默认设置？', '桌宠位置会回到主屏右下角，形态、互动与桌面设置也会重置。', '恢复默认')) {
    void changeSettings('restore');
  }
});
$('close').addEventListener('click', () => void requestClose());
$('discard-draft').addEventListener('click', async () => {
  if (busy || !clean || !dirty) return;
  const focus = document.activeElement;
  busy = true;
  access();
  try {
    const state = await api.get();
    clearDraft();
    applyState(state);
    tell('已放弃未应用的修改');
  } catch (error) {
    tell(error?.message || '放弃失败，请重试', true);
  } finally {
    unlock();
    if (focus !== document.body && focus?.isConnected && !focus.hidden) focus.focus({ preventScroll: true });
    else tabs.find(tab => tab.ariaSelected === 'true')?.focus({ preventScroll: true });
  }
});
$('open-trial').addEventListener('click',()=>{
  if(!busy&&clean){
    const draft=payload();api.openTrial({...draft.settings,trialScene:draft.desktop.sceneLight});
  }
});
const stopTrialReturn=api.onTrialReturn(()=>{
  if(!closing)$('open-trial').focus({preventScroll:true});
});
window.addEventListener('pagehide',stopTrialReturn,{once:true});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || confirm.open) return;
  if (event.key === 'Escape') {
    // First Escape belongs to the browser's open top-layer select. Let it
    // collapse and restore native focus without dismissing this window.
    if (CSS.supports('selector(select:open)') && form.querySelector('select:open')) return;
    event.preventDefault();
    if (!$('desktop-touch').hidden) {
      touchPanel.close();
      return;
    }
    void requestClose();
  }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    if (!event.repeat) void changeSettings('save');
  }
});
window.addEventListener('beforeunload', event => {
  if (closing || (!dirty && !busy)) return;
  event.preventDefault();
  event.returnValue = false;
  if (!busy) setTimeout(requestClose, 0);
});
window.addEventListener('storage', event => {
  if (event.key !== TARGET_KEY || !event.newValue) return;
  const target = String(event.newValue).trim();
  if (!focusTarget(target)) pendingTarget = target;
});
access();
api.get().then(state => {
  const draft = validDraftFor(state);
  applyState(state, false, draft);
  if (draft) tell('已恢复未应用的修改');
}).catch(() => {
  tell('读取失败，请重新打开', true);
}).finally(() => {
  unlock();
  if (pendingTarget) {
    const target = pendingTarget;
    pendingTarget = undefined;
    focusTarget(target);
  }
});



function ancillary(){
  const disabled=busy || !clean;
  const caps=extras.capabilities||{};
  const desktopMode=field('displayMode').value==='desktop' && caps.desktopMode!==false;
  const gazeNote=$('gaze-mode-note');
  if(gazeNote){
    gazeNote.hidden=!desktopMode;
    gazeNote.textContent=desktopMode?'电脑任意位置模式下暂不启用鼠标视线跟随。':'';
  }
  const place=$('position-display');
  const list=extras.precise?.monitors||[];
  const stamp=JSON.stringify(list);
  if(place.dataset.source!==stamp){
    const selected=place.value;
    for(const option of [...place.options])option.remove();
    for(const {key,label} of list)place.add(new Option(label,String(key)));
    if([...place.options].some(o=>o.value===selected))place.value=selected;
    place.dataset.source=stamp;
  }
  const locked=clean?.settings.locked===true;
  for(const element of $('precision').querySelectorAll('button,select')){
    element.disabled=disabled||locked||!desktopMode||caps.precise!==true||!list.length||(element.id==='position-undo'&&!extras.precise?.undo);
  }
  if(locked)$('position-note').textContent='位置已锁定；先关闭锁定并应用。';
  else if(!desktopMode)$('position-note').textContent='精确摆放仅在“电脑任意位置”桌面模式可用。';
  else if(caps.precise!==true)$('position-note').textContent=extras.desktopStatus?.running?'尚未读取到可用显示器，稍候再试。':'桌面宿主尚未就绪，稍候再试。';
  else if($('position-note').textContent.startsWith('位置已锁定')||$('position-note').textContent.startsWith('精确摆放仅在')||$('position-note').textContent.startsWith('尚未读取')||$('position-note').textContent.startsWith('桌面宿主尚未'))$('position-note').textContent='';
  $('display-mode-note').textContent=desktopMode
    ? '电脑任意位置：启动透明置顶的独立桌宠窗口；拖动定位、精确摆放、置顶和全屏隐藏可用。独立开机启动暂未支持。'
    : caps.desktopMode===false
      ? '当前宿主不支持独立桌面窗口，只能在 DSH 窗口内显示。'
      : 'DSH 窗口内：只在 DSH 工作区显示；切到桌面模式会关闭页内桌宠并启动独立窗口。';
  const desktopNote=$('desktop-capabilities-note');
  const desktopError=extras.desktopStatus?.error;
  desktopNote.textContent=!desktopMode
    ? '置顶、全屏隐藏和开机启动属于“电脑任意位置”模式。'
    : desktopError
      ? '桌面宿主错误：'+desktopError
      : caps.startAtLogin===false
        ? '开机启动需随 DSH 启动，独立开机启动暂未支持。'
        : '桌面宿主会自动应用置顶与全屏隐藏设置。';
  field('startAtLogin').title=caps.startAtLogin===false?'独立开机启动暂未支持，请随 DSH 启动。':'';
  const touchButton=$('desktop-touch-open');
  touchButton.textContent=desktopMode?'键盘互动 · 桌面桌宠':'键盘互动 · DSH 窗口内';
  touchButton.title=caps.touch===false?'当前窗口暂不支持键盘互动。':'让桌宠回应头部、身体和玉饰触点。';
  const choice=$('comfort-choice'), profile=extras.profiles?.[choice.value];
  const descriptors={
    height:['大小',' px'],opacity:['不透明度','%'],gazeMode:['范围',''],
    eyeFollow:['视线','%'],headFollow:['头部','%'],animationMode:['帧率',''],
  };
  const labels={off:'关闭',window:'窗口',screen:'屏幕',low:'省电',balanced:'流畅',auto:'随电源'};
  const source=clean?.settings;
  const sum=profile&&source?Object.entries(profile).filter(([k,v])=>source[k]!==v&&descriptors[k])
    .map(([k,v])=>descriptors[k][0]+' '+(labels[v]||v)+descriptors[k][1]):[];
  $('comfort-diff').textContent=sum.length?sum.join('、'):'与当前已应用设置相同';
  $('comfort-apply').disabled=disabled||!profile||!sum.length;
  $('comfort-store').disabled=disabled||!profile;
  $('comfort-undo').disabled=disabled||!extras.profiles?.undo;
  $('quiet-override').disabled=disabled||!quietWindow(source?.quietSchedule,new Date(),extras.quiet?.ignoreUntil||0).active;
}
const restoreFocus=focus=>{
  if(document.activeElement===document.body&&focus!==document.body){
    (focus.disabled?tabs.find(t=>t.ariaSelected==='true'):focus)?.focus({preventScroll:true});
  }
};
async function extraRequest(action, message, detail) {
  if(busy || !clean || confirm.open)return;
  const focus=document.activeElement;
  busy=true;access();
  try {
    const s=await action();
    applyState(s,true);
    if(detail)detail.textContent=message;
    else tell(dirty?'已生效，其他修改待应用':message);
  }catch(error){
    if(detail)detail.textContent=String(error.message).includes('解锁')?'请先关闭位置锁定':'未保存，请重试';
    else tell('未保存，请重试',true);
  }finally{unlock();restoreFocus(focus)}
}
$('precision').addEventListener('click',event=>{
  const b=event.target.closest('button');
  if(!b||b.disabled||!b.dataset.anchor&&!b.dataset.step&&b.id!=='position-undo')return;
  const cmd=b.dataset.anchor?{anchor:b.dataset.anchor,display:Number($('position-display').value)}
    : b.dataset.step?{direction:b.dataset.step,fine:event.shiftKey}:{undo:true};
  void extraRequest(()=>api.precise(cmd),'位置已调整',$('position-note'));
});
$('comfort-choice').addEventListener('change',ancillary);
for(const op of ['apply','store','undo']){
  $('comfort-'+op).addEventListener('click',async()=>{
    if(op==='store'&&!(await ask('保存当前设置为这组？','仅包含已应用的大小、不透明度、跟随与帧率。','保存方案')))return;
    void extraRequest(()=>api.profile($('comfort-choice').value,op),op==='undo'?'已撤回':op==='store'?'已保留这组':'方案已应用');
  });
}
const stopProfile=api.onProfileTarget?.(id=>{
  if(!['reading','companion'].includes(id))return;
  selectTab($('tab-system'));
  $('comfort').open=true;
  $('comfort-choice').value=id;
  $('comfort').scrollIntoView({block:'nearest'});
  ancillary();
  $('comfort-choice').focus({preventScroll:true});
});
$('quiet-override').addEventListener('click',()=>void extraRequest(()=>api.quietOverride(),'本时段内暂时恢复'));
const timer=setInterval(()=>{if(!document.hidden)ancillary()},10000);
const diagnostic=$('diagnostic-data');
const showDiagnostic=async (action)=>{
  try{
    const data=await action();
    diagnostic.textContent=JSON.stringify(data,null,2);
    diagnostic.hidden=false;
    $('diagnostic-export').disabled=false;
  }catch{tell('自检暂不可用',true)}
};
$('diagnostic-preview').addEventListener('click',()=>void showDiagnostic(()=>api.diagnosticPreview()));
$('diagnostic-clear').addEventListener('click',()=>void showDiagnostic(()=>api.diagnosticClear()));
$('diagnostic-export').addEventListener('click',async()=>{
  if($('diagnostic-export').disabled)return;
  $('diagnostic-export').disabled=true;
  try {if(await api.diagnosticExport())tell('已另存自检文件')}
  catch {tell('自检文件未保存',true)}
  finally {$('diagnostic-export').disabled=false}
});
const announcer=new MutationObserver(()=>{
  const host=$('preview');
  const next=host.dataset.form;
  if(!next || next===announcedForm || host.getAttribute('aria-busy')==='true')return;
  announcedForm=next;
  $('preview-announcement').textContent='正在预览'+$('form-name').textContent+'。';
});
announcer.observe($('preview'),{attributes:true,attributeFilter:['data-form','aria-busy']});
window.addEventListener('pagehide',()=>{announcer.disconnect();clearInterval(timer);stopProfile?.()},{once:true});
