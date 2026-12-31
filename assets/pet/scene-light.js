const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const blend=(a,b,v)=>a+(b-a)*v;
const mark=[
  [0,.78,.87,.10,-9],[310,.78,.87,.10,-9],
  [365,.95,1.08,.25,-4],[475,1,1.0,.025,0],
  [935,1,1.0,.025,0],[1060,.92,1.11,.24,-9],
  [1170,.80,.95,.13,-13],[1440,.78,.87,.10,-9],
];
export function skyAt(date){
  const minute=date.getHours()*60+date.getMinutes()+date.getSeconds()/60;
  if(!Number.isFinite(minute))return skyAt(new Date(2000,0,1,12));
  let a=mark[0],b=mark[1];
  for(let i=1;i<mark.length;i++){a=mark[i-1];b=mark[i];if(minute<=b[0])break;}
  const t=clamp((minute-a[0])/(b[0]-a[0]));
  const k=t*t*(3-2*t), vals=a.slice(1).map((v,i)=>+blend(v,b[i+1],k).toFixed(3));
  const [light,sat,heat,shift]=vals;
  return {light,sat,heat,shift,hour:date.getHours(),night:minute<345||minute>=1150};
}
/** Decorative stage only, never a filter over the character or form controls. */
export function ambientScene(host,{now=()=>new Date(),clock=window}={}){
  let enabled=false,timer;
  function update(){
    clock.clearTimeout(timer);timer=undefined;
    if(!enabled||host.ownerDocument.hidden)return;
    const v=skyAt(now());
    host.style.setProperty('--qx-scene-filter',`brightness(${v.light}) saturate(${v.sat}) sepia(${v.heat}) hue-rotate(${v.shift}deg)`);
    host.style.setProperty('--qx-scene-tint',String((1-v.light)*.66));
    host.style.setProperty('--qx-scene-warm',String(v.heat*.52));
    host.dataset.lightMode=v.night?'night':v.heat>.12?'warm':'day';
    timer=clock.setTimeout(update,60000);
  }
  function set(value){
    enabled=Boolean(value);host.dataset.ambientScene=String(enabled);
    if(!enabled){host.style.removeProperty('--qx-scene-filter');host.style.removeProperty('--qx-scene-tint');host.style.removeProperty('--qx-scene-warm');delete host.dataset.lightMode;}
    update();
  }
  host.ownerDocument.addEventListener('visibilitychange',update);
  clock.addEventListener('pagehide',()=>{
    clock.clearTimeout(timer);
    host.ownerDocument.removeEventListener('visibilitychange',update);
  },{once:true});
  return {set,update};
}

