export const deskDurations=Object.freeze({summon:20000,pass:300000,companion:25*60*1000,avoid:10*60*1000});
const allowed=new Set(Object.keys(deskDurations));
/** One absolute wall-clock alarm. No file, polling, or OS interaction. */
export function createDeskClock({now=Date.now,arm=setTimeout,disarm=clearTimeout,change=()=>{}}={}){
  const sessions=new Map();
  let timer,paused=false,closed=false,serial=0;
  const entries=()=>Object.fromEntries(sessions);
  function plan(){
    if(timer!==undefined){disarm(timer);timer=undefined;}
    if(closed||paused)return;
    let soon=Infinity;
    for(const x of sessions.values())soon=Math.min(soon,x.until??Infinity);
    if(soon!==Infinity)timer=arm(()=>{timer=undefined;tick();},Math.min(0x7fffffff,Math.max(0,soon-now())));
  }
  function tick(){
    if(paused||closed)return;
    const t=now();
    for(const [key,x] of [...sessions]){
      if(x.until!==null&&x.until<=t&&sessions.get(key)===x){
        sessions.delete(key);change(key,undefined,x,'expiry');
      }
    }
    plan();
  }
  return {
    active:key=>sessions.has(key),get:key=>sessions.get(key),entries,
    begin(key,data=null,duration=deskDurations[key]){
      if(closed||!allowed.has(key)||duration!==null&&(!Number.isSafeInteger(duration)||duration<=0||duration>day))return;
      tick();
      const old=sessions.get(key), x=Object.freeze({id:++serial,until:duration===null?null:now()+duration,data});
      sessions.set(key,x);change(key,x,old,'start');plan();return x;
    },
    clear(key,why='cancel'){
      const old=sessions.get(key);
      if(!old)return false;
      sessions.delete(key);change(key,undefined,old,why);plan();return true;
    },
    hold(value){paused=Boolean(value);if(paused)plan();else tick();},tick,
    close(){closed=true;sessions.clear();plan();},
  };
}
const day=24*60*60*1000;

