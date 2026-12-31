import './select-control.js';
import {parseTrial,trialQuery,trialForms} from './trial-state.js';
import {attachedRehearsal} from './trial-rehearsal.js';
import {attachTrialGuest} from './trial-guest.js';
import {attachMotionPacks} from './trial-packs.js';
import {attachAlbum} from './trial-album.js';
import {attachAvoidArea} from './trial-avoid.js';
import {ambientScene} from './assets/scene-light.js';
import {createTouchControl} from './assets/touch-control.js';

attachAvoidArea(document,window.qxTrialWindow);
if(new URL(location.href).searchParams.get('tool')==='avoid'){
  const fold=document.getElementById('avoid-fold');
  fold.open=true;
  requestAnimationFrame(()=>fold.scrollIntoView({block:'nearest'}));
}
const $=id=>document.getElementById(id);
if(!window.qxTrialWindow?.layout)$('avoid-fold')?.remove();
if(!window.qxTrialWindow?.packLibrary)$('pack-fold')?.remove();
for(const fold of document.querySelectorAll('aside details.trial-tools')){
  fold.addEventListener('toggle',()=>{
    if(fold.open)requestAnimationFrame(()=>fold.scrollIntoView({block:'nearest'}));
  });
}
const frame=$('model'),stage=$('stage'),speed=$('height'),choice=$('form');
const query=new URL(location.href).searchParams,initial=parseTrial(query);
const firstLight=query.get('scene')==='1',light=ambientScene(stage);
const surfaces=Object.freeze({light:'亮底',dark:'暗底',glass:'半透'});
const opts={...initial};
let generation=0,notReady;
function selectedStage(){
  return frame.contentWindow?.qingxiaoTrial;
}
let roomVisible=!document.hidden;
const rehearsal=attachedRehearsal(document,window.qxTrialWindow,selectedStage,()=>opts.form,frame);
const guest=attachTrialGuest(document,selectedStage,initial);
function visible(value){
  roomVisible=value===true&&!document.hidden;
  selectedStage()?.visibility(roomVisible);guest.visibility?.(roomVisible);
  if(!roomVisible){album.interrupt?.();rehearsal.interrupt?.('小屋已暂停。');}
}
const packs=attachMotionPacks(document,window.qxTrialWindow,selectedStage,()=>opts.form);
const album=attachAlbum(document,window.qxTrialWindow,selectedStage,()=>frame.contentDocument);
window.qxTrialWindow?.visible(visible);
document.addEventListener('visibilitychange',()=>visible(!document.hidden));
const keyboard=createTouchControl({opener:$('touch-open'),panel:$('trial-touch'),
  available:()=>selectedStage()?.zones()||[],
  touch:zone=>selectedStage()?.touch(zone)===true,
});
function renderControls(){
  choice.value=opts.form;
  document.body.dataset.trialForm=opts.form;
  packs.refresh?.();
  const value=String(opts.height);
  speed.value=value;
  const minimum=Number(speed.min), maximum=Number(speed.max);
  const percent=maximum>minimum?Math.max(0,Math.min(100,(Number(value)-minimum)/(maximum-minimum)*100)):0;
  speed.style.setProperty('--pct',percent.toFixed(1)+'%');
  $('height-value').value=value+' px';
  speed.setAttribute('aria-valuetext', value+' 像素');
  for(const b of document.querySelectorAll('[data-size]'))
    b.setAttribute('aria-pressed',String(b.dataset.size===value));
}
function changeSurface(value){
  if(!Object.hasOwn(surfaces,value))return;
  stage.dataset.surface=value;
  $('guest-stage').dataset.surface=value;
  $('surface-name').textContent=surfaces[value];
  document.querySelector(`[name="surface"][value="${value}"]`).checked=true;
}
function showState(){
  const model=selectedStage();
  $('sleep').disabled=$('touch-open').disabled=!model;
  $('sleep').textContent=model?.sleeping?'让她醒来':'让她休息';
  $('trial-sleeve').disabled=$('trial-scroll').disabled=!model||opts.form!=='base';
  $('trial-hit-note').textContent=model?.zones().includes('charm')?'青色是头部，蓝色是身体，浅金是玉饰。锁住仍能点。':'青色是头部，蓝色是身体；此尺寸玉饰并入身体。';
  $('stage-size').textContent=model?(model.height===opts.height ?
    trialForms[opts.form]+' · '+model.height+' px' : '当前场地 '+model.height+' px'):'';
}
function loadStage(){
  album.interrupt?.();
  rehearsal.interrupt?.('切换形态，排练已停止。');rehearsal.refresh?.();
  const episode=++generation;
  keyboard.close(false);
  renderControls();
  $('sleep').disabled=$('touch-open').disabled=true;
  $('stage-size').textContent='';
  stage.setAttribute('aria-busy','true');
  $('stage-status').textContent='正在准备角色…';
  $('stage-status').hidden=false;
  clearTimeout(notReady);
  frame.src='/qx-pet/trial-stage?'+trialQuery(opts);
  notReady=setTimeout(()=>episode===generation&&showError(),15000);
}
function showError(){
  stage.setAttribute('aria-busy','false');
  $('stage-status').textContent='角色没有画出来，可以重置再试。';
}
frame.addEventListener('qx-trial-error',()=>{clearTimeout(notReady);showError()});
frame.addEventListener('qx-trial-ready',()=>{
  if(!selectedStage())return;
  selectedStage().visibility(roomVisible);
  clearTimeout(notReady);
  stage.setAttribute('aria-busy','false');
  $('stage-status').hidden=true;
  selectedStage().overlay($('trial-hit').checked);
  selectedStage().lock($('trial-lock').checked);
  showState();
  // Acts only inside this in-memory frame. A tap can wake her without a
  // separate control command, so keep the visible sleep label in sync.
  const pet=frame.contentDocument.querySelector('[data-qx-pet-owner]');
  const v=new MutationObserver(showState);
  v.observe(pet,{attributes:true,attributeFilter:['data-sleeping']});
  frame.contentWindow.addEventListener('pagehide',()=>v.disconnect(),{once:true});
});
function resize(value){
  opts.height=Number(value);renderControls();
  selectedStage()?.resize(opts.height);
  showState();
  void keyboard.refresh();
}
choice.addEventListener('change',()=>{opts.form=choice.value;loadStage()});
speed.addEventListener('input',()=>resize(speed.value));
for(const b of document.querySelectorAll('[data-size]'))b.addEventListener('click',()=>resize(b.dataset.size));
for(const b of document.querySelectorAll('[name="surface"]'))b.addEventListener('change',()=>changeSurface(b.value));
$('sleep').addEventListener('click',()=>{
  const model=selectedStage();
  if(!model)return;
  if(model.sleeping)model.wake();else model.rest();
  showState();
});
$('reset').addEventListener('click',()=>{
  Object.assign(opts,initial);
  album.clear?.();guest.close?.('已还原，不保留来客。');
  rehearsal.reset?.();packs.resetPreview?.();
  $('trial-light').checked=firstLight;light.set(firstLight);
  $('trial-hit').checked=$('trial-lock').checked=false;$('trial-hit-note').hidden=true;
  $('trial-scene-note').textContent='';
  changeSurface('light');
  $('note').textContent='已还原打开时的状态。';
  loadStage();
});
$('trial-light').checked=firstLight;
light.set(firstLight);
$('trial-light').addEventListener('change',()=>light.set($('trial-light').checked));
$('trial-hit').addEventListener('change',()=>{
  const on=$('trial-hit').checked;
  $('trial-hit-note').hidden=!on;selectedStage()?.overlay(on);
});
$('trial-lock').addEventListener('change',()=>selectedStage()?.lock($('trial-lock').checked));
function playScene(name){
  const model=selectedStage();if(!model)return;
  if(name==='tidy'&&!model.edge())return;
  const played=model.act(name);
  if(played&&matchMedia('(max-width:650px)').matches)stage.scrollIntoView({block:'start'});
  $('trial-scene-note').textContent=played?'':'当前动作不可用，检查形态或系统减少动态。';
}
$('trial-sleeve').addEventListener('click',()=>playScene('tidy'));
$('trial-scroll').addEventListener('click',()=>playScene('scroll'));
function closeTrial(){window.qxTrialWindow?.close();}
$('close').addEventListener('click',closeTrial);
function handleRoomEscape(){
  if(!$('trial-touch').hidden){keyboard.close();return;}
  if(rehearsal.interrupt?.('Esc 已停止排练。'))return;
  closeTrial();
}
frame.addEventListener('qx-trial-escape',handleRoomEscape);
$('guest-model').addEventListener('qx-trial-escape',handleRoomEscape);
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
  if(CSS.supports('selector(select:open)')&&document.querySelector('select:open'))return;
  e.preventDefault();handleRoomEscape();
});
window.addEventListener('resize',()=>{showState();void keyboard.refresh()});
loadStage();

