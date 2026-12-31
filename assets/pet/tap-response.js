const clamp = (n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
const smooth = n=>(n=clamp(n),n*n*(3-2*n));
const lerp = (a,b,k)=>a+(b-a)*k;
export const tapLength=Object.freeze({tapSpring:620,tapNod:780,tapLook:690,tapWave:925,tapBlink:560});
export const isTapResponse=name => Object.hasOwn(tapLength,name);
export const isTouchMotion=name=>isTapResponse(name)||['head','body','charm','charmEcho'].includes(name);
export const touchStyles=Object.freeze({calm:'克制',balanced:'默认',lively:'活泼'});
export const touchCues=Object.freeze({
  tapSpring:'全身轻弹', head:'摸头回应', tapBlink:'轻眨眼', tapNod:'轻点头',
  tapLook:'回看', tapWave:'抬袖招手', charm:'玉饰回应',
});
export const touchTargets=Object.freeze({head:'头部',body:'身体',charm:'玉饰'});
export const validTouchStyle=style=>typeof style==='string'&&Object.hasOwn(touchStyles,style);
export const cleanTouchDisabled=value=>Object.keys(touchCues).filter(k=>Array.isArray(value)&&value.includes(k));
export const touchZones=(width,height)=>[
  'head','body',...(width*.133>=24&&height*.106>=24?['charm']:[]),
];
const pools={
  calm:{
    head:['tapBlink','tapLook'],
    body:['tapNod','tapLook','tapBlink'],
    compact:['tapNod','tapLook','tapBlink'],
    charm:['tapLook','tapBlink'],
  },
  balanced:{
    head:['head','tapBlink','tapLook','tapSpring'],
    body:['tapSpring','tapNod','tapLook','tapWave'],
    compact:['tapSpring','tapNod','tapLook','tapBlink'],
    charm:['charm','tapLook','tapBlink'],
  },
  lively:{
    head:['head','tapSpring','tapNod','tapBlink','tapLook'],
    body:['tapSpring','tapWave','tapNod','tapLook'],
    compact:['tapSpring','tapBlink','tapNod','tapLook'],
    charm:['charm','charmEcho','tapLook'],
  },
};
function shuffle(items,random){
  const data=[...items];
  for(let i=data.length-1;i>0;i--){
    const at=Math.min(i,Math.max(0,Math.floor(random()*(i+1))));
    [data[i],data[at]]=[data[at],data[i]];
  }
  return data;
}

/** Selects a large gesture only when asked. Input acknowledgement is separate;
 * this mixer owns no timer, cooldown or pending click. */
export function createTapResponses({ random=Math.random }={}){
  const queues=new Map();
  let previous='', priorSettings='';
  return {
    next(zone,{compact=false, style='balanced', disabled=[]}={}){
      const kind=zone==='body'&&compact?'compact':zone;
      if(!Object.hasOwn(touchTargets,zone))return '';
      style=validTouchStyle(style)?style:'balanced';
      const off=cleanTouchDisabled(disabled);
      const signature=style+'/'+off.join('/');
      if(signature!==priorSettings){queues.clear();priorSettings=signature;}
      const gestures=pools[style][kind].filter(n=>!off.includes(n==='charmEcho'?'charm':n));
      if(!gestures.length)return '';
      let q=queues.get(kind);
      if(!q){q=[...gestures];queues.set(kind,q);}
      if(!q.length)q.push(...shuffle(gestures,random));
      let i=q.findIndex(name=>name!==previous);
      // A sole remaining variant alternates with acknowledgement-only taps
      // instead of repeating an identical performance on every press.
      if(i<0){
        q.push(...shuffle(gestures.filter(name=>!q.includes(name)),random));
        i=q.findIndex(name=>name!==previous);
      }
      if(i<0){previous='';return '';}
      const [name]=q.splice(i,1);
      previous=name;
      return name;
    },
  };
}

/** Pure foot-anchored squash. One clear squash and release, one much smaller
 * recovery, no repeating bounce. No X expansion at the edge of the atlas. */
export function springScale(ms,form){
  const squash=form==='heart-demon'?.088:form==='ephemeral'?.106:.117;
  const marks=[[0,1],[122,1-squash],[159,1-squash*.91],[276,1.013],[381,.982],[490,.998],[581,1]];
  if(ms<=0||ms>=marks.at(-1)[0])return 1;
  for(let i=1;i<marks.length;i++){
    const [end,value]=marks[i];
    if(ms<=end){
      const [begin,from]=marks[i-1];
      return lerp(from,value,smooth((ms-begin)/(end-begin)));
    }
  }
  return 1;
}

export function squashFoot(y,scale,foot){
  return foot + (y-foot)*scale;
}
export function unwarpNormalizedY(y,warp){
  return warp ? squashFoot(y,1/warp.scale,warp.foot) : y;
}
export function tapWarp(scale,foot){
  if(typeof scale!=='number'||scale<.875||scale>1.025||
    typeof foot!=='number'||!Number.isFinite(foot)||foot<.8||foot>1.05||
    !Number.isFinite(scale)||Math.abs(1-scale)<.001)return;
  return {scale,foot};
}
