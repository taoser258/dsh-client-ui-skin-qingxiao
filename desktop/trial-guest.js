import {guestBudget} from './assets/rehearsal.js';
import {trialQuery} from './trial-state.js';

export function attachTrialGuest(doc,main,seed){
  const $=id=>doc.getElementById(id),frame=$('guest-model'),stage=$('guest-stage'),pair=$('studio-lanes');
  if(!frame)return {};
  const choice=$('guest-form'),on=$('guest-open'),off=$('guest-close'),note=$('guest-note');
  const mainView=()=>main()?.perf();
  const visit=()=>frame.contentWindow?.qingxiaoTrial;
  let checked,over=0,roomIsVisible=!doc.hidden,active=false;
  function tell(s=''){note.textContent=s;}
  function stopWatch(){if(checked!==undefined)clearInterval(checked);checked=undefined;over=0;}
  function watch(){
    if(!active||!roomIsVisible||checked!==undefined)return;
    checked=setInterval(()=>{
      const res=guestBudget(mainView(),visit()?.perf());
      if(res==='over'){over++;if(over>=2)close('渲染压力偏高，已收起来客。只保留主角。');}
      else over=0;
    },1350);
  }
  function open(){
    if(!['base','heart-demon','ephemeral'].includes(choice.value))return;
    active=true;on.disabled=true;off.disabled=false;
    pair.dataset.duo='true';stage.hidden=false;
    frame.src='/qx-pet/trial-stage?'+trialQuery({...seed,form:choice.value,height:120,opacity:100})+'&guest=1';
    tell('来客只在小屋里，分别点击或拖动。');
    watch();
  }
  function close(reason='来客已离开。'){
    stopWatch();
    if(!active)return;
    active=false;visit()?.visibility(false);
    pair.dataset.duo='false';stage.hidden=true;frame.removeAttribute('src');
    on.disabled=false;off.disabled=true;tell(reason);
  }
  function visibility(s){
    roomIsVisible=s===true;
    visit()?.visibility(roomIsVisible);
    if(roomIsVisible)watch();else stopWatch();
  }
  frame.addEventListener('qx-trial-ready',()=>visit()?.visibility(roomIsVisible));
  frame.addEventListener('qx-trial-error',()=>close('这个来客没有画出来，保留主角色。'));
  choice.addEventListener('change',()=>{if(active){close('正在换来客。');open();}});
  on.addEventListener('click',open);off.addEventListener('click',()=>close());
  window.addEventListener('pagehide',()=>close(),{once:true});
  return {close,visibility,get active(){return active}};
}

