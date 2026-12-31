// Only these hand-authored, bounded poses may be referenced by a local pack.
export const studioLibrary = Object.freeze({
  glance:Object.freeze({name:'回看',pose:'tapLook',ms:690,needs:'gaze'}),
  nod:Object.freeze({name:'轻点头',pose:'tapNod',ms:780,needs:'face'}),
  blink:Object.freeze({name:'轻眨眼',pose:'tapBlink',ms:560,needs:'face'}),
  spring:Object.freeze({name:'全身轻弹',pose:'tapSpring',ms:620,needs:'body'}),
  tidy:Object.freeze({name:'靠边理袖',pose:'laneTidy',ms:1510,needs:'base-sleeve',fallback:'glance'}),
  scroll:Object.freeze({name:'袖间小卷',pose:'laneScroll',ms:1670,needs:'base-wrist',fallback:'glance'}),
});
export const studioSlots=Object.freeze(['foot','head','eyes','wrist']);
export function studioMove(id,form,{fallback=false}={}){
  if(typeof id!=='string'||!Object.hasOwn(studioLibrary,id))return;
  const m=studioLibrary[id];
  if(!m.needs.startsWith('base-')||form==='base')return {id,...m};
  if(fallback&&m.fallback)return {id:m.fallback,...studioLibrary[m.fallback],replacing:id};
}

