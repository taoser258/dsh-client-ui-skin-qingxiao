import {studioMove,studioLibrary} from './studio-tools.js';

export const restBeat=420;
export function planRehearsal(steps,form){
  if(!Array.isArray(steps)||steps.length<2||steps.length>3)throw Error('排练只支持两到三拍。');
  if(steps.every(x=>x==='rest'))throw Error('至少需要一个动作。');
  const plan=steps.map(id=>{
    if(id==='rest')return {id,name:'休止',duration:restBeat};
    const m=studioMove(id,form);
    if(!m){
      const hint=Object.hasOwn(studioLibrary,id)?studioLibrary[id].name:'未知动作';
      throw Error(hint+'不适合这一形态。换成回看、点头或眨眼再试。');
    }
    return {id,name:m.name,duration:m.ms+100};
  });
  if(plan.reduce((total,x)=>total+x.duration,0)>4500)throw Error('选得太长，调整至 4.5 秒内。');
  return plan;
}
export function observation(value){
  const {form,steps,note}=value||{};
  if(!['base','heart-demon','ephemeral'].includes(form))throw Error('形态无效。');
  const checked=planRehearsal(steps,form);
  if(typeof note!=='string'||!note.trim()||note.trim().length>180)throw Error('请填写一条 180 字内的观察。');
  return {format:'qingxiao-rehearsal-note',version:1,form,beats:checked.map(m=>[m.id,m.duration]),note:note.trim()};
}

export function guestBudget(main,secondary){
  if(!main||!secondary||main.hidden||secondary.hidden)return 'wait';
  if(main.total>=50&&main.activeCadence===60&&main.draws<25 || secondary.total>=22&&secondary.draws<12)return 'over';
  if(main.draws>=15&&main.ms95>13||secondary.draws>=12&&secondary.ms95>12)return 'over';
  if(main.draws<30||secondary.draws<18)return 'wait';
  if(main.activeCadence===60&&main.fps<39||secondary.activeCadence===15&&secondary.fps<9)return 'over';
  return 'ok';
}

