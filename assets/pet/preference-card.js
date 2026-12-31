import { cleanTouchDisabled,validTouchStyle } from './tap-response.js';

const own=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.hasOwn(o,k);
const validForm=s=>['base','heart-demon','ephemeral'].includes(s);
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const self=(g,k,b)=>own(g,k)?g[k]:b;
const FORMAT='qingxiao-preferences';
export const prefTitles=Object.freeze({
  form:'形态',height:'角色大小',opacity:'不透明度',styleMode:'界面对比',
  sceneLight:'随时间变色',tapStyle:'点击回应',tapDisabled:'关闭的动作',
});
function pick(state,groups) {
  const setting=state?.settings,desktop=state?.desktop;
  const out={settings:{},desktop:{}};
  if(groups.includes('appearance')){
    if(validForm(setting?.form))out.settings.form=setting.form;
    if(int(setting?.height,120,400))out.settings.height=setting.height;
    if(int(setting?.opacity,30,100))out.settings.opacity=setting.opacity;
    if(['theme','contrast'].includes(desktop?.styleMode))out.desktop.styleMode=desktop.styleMode;
    if(typeof desktop?.sceneLight==='boolean')out.desktop.sceneLight=desktop.sceneLight;
  }
  if(groups.includes('response')){
    if(validTouchStyle(setting?.tapStyle))out.settings.tapStyle=setting.tapStyle;
    if(Array.isArray(setting?.tapDisabled))out.settings.tapDisabled=cleanTouchDisabled(setting.tapDisabled);
  }
  return out;
}
export function makePreferenceCard(state,groups){
  return {format:FORMAT,version:1,...pick(state,Array.isArray(groups)?groups:[])};
}
export function parseCard(input){
  let x=input;
  if(typeof input==='string'){
    if(input.length>11000)throw Error('偏好卡太大。');
    try{x=JSON.parse(input);}catch{throw Error('不是可读的偏好卡。');}
  }
  if(self(x,'format')!==FORMAT||![0,1].includes(x.version))throw Error('暂不支持这版偏好卡，未写入任何设置。');
  if(x.version===0){
    // Early hand-made cards stored appearance/interaction on one level.
    x={settings:{...x.appearance,...x.interaction},desktop:{...x.appearance}};
  }
  const out=pick(x,['appearance','response']);
  if(!Object.keys(out.settings).length&&!Object.keys(out.desktop).length)throw Error('没有可导入的外观或触碰偏好。');
  return out;
}
export function compareCard(card,baseline){
  const changes=[];
  for(const group of ['settings','desktop'])for(const [key,next] of Object.entries(card[group]||{})){
    const old=baseline[group]?.[key];
    if(JSON.stringify(old)!==JSON.stringify(next))changes.push({group,key,old,next});
  }
  return changes;
}

