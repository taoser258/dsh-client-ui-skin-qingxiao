import { isTapResponse, touchZones } from './tap-response.js';

const clamp=(n,a=-1,b=1)=>Math.max(a,Math.min(b,n));

export function createGaze() {
  let eyeX=0,eyeY=0,headX=0,headY=0,wantX=0,wantY=0,wait=0;
  const clean=n=>Math.abs(n)<.0015?0:n;
  const approach=(a,b,dt,tau)=>clean(b+(a-b)*Math.exp(-dt/tau));
  return {
    reset(){eyeX=eyeY=headX=headY=wantX=wantY=wait=0},
    step({x=0,y=0,eyes=1,head=1,dt,active=true}){
      dt=clamp(dt,0,100);
      const px=active?clamp(x):0,py=active?clamp(y):0;
      if(!active){wantX=wantY=wait=0}
      else if (Math.hypot(px-wantX,py-wantY)>.34 &&
        Math.hypot(eyeX-headX,eyeY-headY)<.13) {
        wantX=px;wantY=py;wait=48;
      }else if(wait<=0) {wantX=px;wantY=py;}
      wait=Math.max(0,wait-dt);
      eyeX=approach(eyeX,px*eyes,dt,active?29:68);eyeY=approach(eyeY,py*eyes,dt,active?29:68);
      headX=approach(headX,(wait?headX:wantX*head),dt,active?102:89);
      headY=approach(headY,(wait?headY:wantY*head),dt,active?102:89);
      return {eyeX,eyeY,headX,headY};
    },
  };
}

export function charmHit(x,y,w,h,opaque) {
  if(!opaque)return null;
  if(y<.48)return 'head';
  const target = {left:.474, right:.607, top:.492, bottom:.598};
  // At small sizes, do not ask the user to hunt for a tiny home-grown zone.
  if(touchZones(w,h).includes('charm')
    &&x>=target.left&&x<=target.right&&y>=target.top&&y<=target.bottom)return 'charm';
  return 'body';
}

export function poseIntent(data, ambient, frozen) {
  if(frozen||data.sleeping==='true'||data.action==='drag')return '';
  if(data.action==='studio')return data.demo||'';
  if(data.action==='preview')return data.preview||'';
  if(data.action==='reaction')return data.reaction==='thinking'?'Thinking':data.feedback==='look'?'Notice':'Nod';
  if(isTapResponse(data.action)||['head','land','charm','charmEcho','body'].includes(data.action))return data.action;
  return !data.reaction || data.reaction==='idle' ? ambient || '' : '';
}

// The DSH host has states, no stable task ID. Suppress re-emitted completion
// across quick idle transitions, but a genuinely new thinking episode can
// still produce its own result. Read no conversation content.
export function createFeedbackClock({clock=Date.now, long=7000, repeat=2400}={}) {
  let previous='idle', started=null, used=false, last=-Infinity;
  return {
    observe(raw,{show=true}={}){
      const now=clock();
      if(raw==='thinking'){
        if(previous!=='thinking'){started=now;used=false;}
        previous=raw;return show?{state:raw,style:''}:null;
      }
      if(raw==='complete'){
        const since=started===null?0:Math.max(0,now-started);
        const eligible=show&&!used&&previous!=='complete'&&(started!==null||now-last>=repeat);
        if(eligible){used=true;last=now;}
        previous=raw;
        return eligible?{state:raw,style:since>=long?'nod':'look'}:null;
      }
      if(previous==='complete')started=null;
      else if(started!==null&&now-started>5*60*1000)started=null;
      previous='idle';return null;
    },
  };
}

export const petAmbient = Object.freeze({
  base:{first:[6.7,8.5], next:[12,26], moves:['glance','stretch','soften'], waves:[3,5]},
  'heart-demon':{first:[8.5,10.2],next:[17,32],moves:['soften','glance','glance','stretch'],waves:[5,7]},
  ephemeral:{first:[7.25,9.2],next:[15,28],moves:['soften','stretch','glance','soften'],waves:[4,6]},
});
