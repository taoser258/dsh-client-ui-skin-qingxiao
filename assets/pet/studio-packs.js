import { studioLibrary, studioMove, studioSlots } from './studio-tools.js';

const params=Object.freeze({
  glance:['ParamAngleX','ParamEyeBallX'],
  nod:['ParamAngleY','ParamEyeBallY'],
  blink:['ParamEyeLOpen','ParamEyeROpen'],
  spring:['stage:scale-y'],
  tidy:['sleeve:joint-arc'],
  scroll:['sleeve:wrist-anchor'],
});
const wants=Object.freeze({glance:'eyes',nod:'head',blink:'eyes',spring:'foot',tidy:'wrist',scroll:'wrist'});
const rootKeys=new Set(['format','version','id','name','moves']);
const stepKeys=new Set(['move','duration','parameters','slots','fallback']);
const namePattern=/^[\p{L}\p{N} ·._-]{1,44}$/u;
const idPattern=/^[a-z][a-z0-9-]{2,31}$/;
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o);
function okeys(o,expected){return plain(o)&&Object.keys(o).every(x=>expected.has(x));}
function validList(v,arr){return Array.isArray(v)&&v.length===arr.length&&v.every((x,i)=>x===arr[i]);}
export function readMotionPack(input){
  let value=input;
  if(typeof input==='string'){
    if(input.length>9000)throw Error('动作包太大。');
    try{value=JSON.parse(input);}catch{throw Error('不是可读的动作包 JSON。');}
  }
  if(!okeys(value,rootKeys)||value.format!=='qingxiao-motion-pack'||value.version!==1
    ||typeof value.id!=='string'||!idPattern.test(value.id)||typeof value.name!=='string'||!namePattern.test(value.name.trim())
    ||!Array.isArray(value.moves)||!value.moves.length||value.moves.length>6)throw Error('动作包格式不支持。只收本地声明式第 1 版。');
  const seen=new Set();
  const moves=value.moves.map(x=>{
    if(!okeys(x,stepKeys)||typeof x.move!=='string'||!Object.hasOwn(studioLibrary,x.move)||seen.has(x.move))
      throw Error('动作不在支持清单里，或重复引用。');
    const m=studioLibrary[x.move],slot=wants[x.move];
    if(x.duration!==m.ms||!validList(x.parameters,params[x.move])
      ||!validList(x.slots,[slot])||!studioSlots.includes(slot)||(x.fallback??null)!==(m.fallback??null))
      throw Error('时长、参数、锚点或替补动作不符合白名单。');
    seen.add(x.move);
    return {move:x.move,duration:m.ms,parameters:[...params[x.move]],slots:[slot],fallback:m.fallback??null};
  });
  return {format:value.format,version:1,id:value.id,name:value.name.trim(),moves};
}
export function sampleMotionPack(){
  const moves=['glance','nod','tidy','scroll'].map(move=>({
    move,duration:studioLibrary[move].ms,parameters:params[move],slots:[wants[move]],fallback:studioLibrary[move].fallback??null,
  }));
  return readMotionPack({format:'qingxiao-motion-pack',version:1,id:'quiet-study',name:'山居小调 · 样例',moves});
}
export function cleanMotionDeck(input){
  const source=Array.isArray(input?.packs)?input.packs.slice(0,8):[];
  const kept=new Map();
  for(const item of source)try{const p=readMotionPack(item);kept.set(p.id,p);}catch{}
  const active=kept.has(input?.active)?input.active:null;
  return {version:1,packs:[...kept.values()],active};
}
export function proposeDeck(input,pack){
  const deck=cleanMotionDeck(input),value=readMotionPack(pack),i=deck.packs.findIndex(p=>p.id===value.id);
  if(i>=0)deck.packs.splice(i,1,value);
  else if(deck.packs.length<8)deck.packs.push(value);
  else throw Error('已保存 8 个动作包，请先移除不使用的动作包。');
  deck.active=value.id;
  return deck;
}
export function usablePackMove(move,form,{ordinary=false}={}){
  if(ordinary&&move==='tidy')return {...studioMove('glance',form),replacing:'tidy'};
  return studioMove(move,form,{fallback:true});
}

