import {planRehearsal,observation} from './assets/rehearsal.js';
import {studioLibrary} from './assets/studio-tools.js';

export function attachedRehearsal(doc,api,actor,form,frame){
  const $=id=>doc.getElementById(id),wrap=$('rehearsal-fold');
  if(!wrap)return {};
  const status=$('rehearsal-note'),choices=[...wrap.querySelectorAll('[data-beat]')];
  const go=$('rehearsal-go'),stop=$('rehearsal-stop'),note=$('rehearsal-text'),save=$('rehearsal-save');
  const lines=()=>choices.slice(0,Number($('rehearsal-count').value)).map(el=>el.value);
  // Native options, parent dialog keeps all focus and keyboard semantics.
  const available=[...Object.entries(studioLibrary??{}).map(([id,m])=>[id,m.name]),['rest','休止']]
      .filter(x=>x[0]!=='tidy'); // 仅贴边触发的动作仍需独立选择。
  for(const [i,el] of choices.entries()){
    el.replaceChildren(...available.map(([id,name])=>new Option(name,id)));
    el.value=['glance','nod','rest'][i];
  }
  let current,finished;
  function tell(s=''){status.textContent=s;}
  function duration(ms,signal){
    return new Promise((ok,fail)=>{
      if(signal.aborted){fail(new DOMException('停止','AbortError'));return;}
      const abort=()=>{clearTimeout(timer);fail(new DOMException('停止','AbortError'));};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);ok();},ms);
      signal.addEventListener('abort',abort,{once:true});
    });
  }
  function refresh(){
    choices[2].closest('label').hidden=$('rehearsal-count').value!=='3';
    finished=undefined;save.disabled=true;
    try{const a=planRehearsal(lines(),form());tell('总长 '+(a.reduce((sum,x)=>sum+x.duration,0)/1000).toFixed(1)+' 秒。');}
    catch(e){tell(e.message);}
  }
  function interrupt(reason=''){
    if(!current)return false;
    if(reason)tell(reason);
    current.abort();return true;
  }
  function reset(){
    interrupt();
    $('rehearsal-count').value='2';
    choices.forEach((el,i)=>{el.value=['glance','nod','rest'][i];});
    note.value='';
    save.disabled=true;
    refresh();
  }
  go.addEventListener('click',async()=>{
    if(current)return;
    try{
      const steps=lines(),phase=form(),planned=planRehearsal(steps,phase),stage=actor();
      if(!stage||stage.sleeping)throw Error('先唤醒小屋里的角色。');
      const job=current=new AbortController();
      go.disabled=true;stop.disabled=false;finished=undefined;save.disabled=true;
      stage.stop();stage.recording(true);
      try{
        for(const [i,m] of planned.entries()){
          if(m.id!=='rest'&&!stage.act(m.id))throw Error('动作被挡住了：请停止拖动，并检查减少动态设置。');
          tell('第 '+(i+1)+' 拍 · '+m.name);
          await duration(m.duration,job.signal);
          stage.stop();
        }
        tell('排练完成，没有改桌面上的桌宠。');
        finished={form:phase,steps};
        save.disabled=!note.value.trim();
      }finally{
        stage.stop();stage.recording(false);
        if(current===job){current=undefined;go.disabled=false;stop.disabled=true;}
      }
    }catch(e){if(e.name!=='AbortError')tell(e.message);}
  });
  stop.addEventListener('click',()=>interrupt('排练已停止。'));
  frame.addEventListener('qx-trial-interrupt',()=>interrupt('已停止排练，拖动优先。'));
  for(const e of [$('rehearsal-count'),...choices])e.addEventListener('change',()=>{interrupt('已停止排练。');refresh();});
  note.addEventListener('input',()=>{save.disabled=!finished||!note.value.trim();});
  save.addEventListener('click',async()=>{
    if(!finished)return;
    try{
      const body=observation({...finished,note:note.value});
      tell(await api.saveObservation(body)?'已保存这份观察。':'已取消，不创建文件。');
    }catch(e){tell(e.message.split('Error: ').at(-1));}
  });
  window.addEventListener('pagehide',()=>interrupt(),{once:true});
  refresh();
  return {interrupt,refresh,reset,get active(){return Boolean(current)}};
}

