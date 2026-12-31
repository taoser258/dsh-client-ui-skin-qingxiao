const BASE=Object.freeze({mode:'off',from:'22:00',to:'07:00'});
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function cleanQuiet(input) {
  return {
    mode:['off','weekdays','daily'].includes(input?.mode)?input.mode:'off',
    from:time.test(input?.from)?input.from:BASE.from,
    to:time.test(input?.to)?input.to:BASE.to,
  };
}
function minute(s){const [h,m]=s.split(':').map(Number);return h*60+m;}
const weekday=d=>d.getDay()>=1&&d.getDay()<=5;
function at(now,days,min){return new Date(now.getFullYear(),now.getMonth(),now.getDate()+days,Math.floor(min/60),min%60,0,0);}
export function quietWindow(input, now=new Date(), ignoreUntil=0){
  const s=cleanQuiet(input);
  if(s.mode==='off'||s.from===s.to)return {active:false,next:undefined};
  const from=minute(s.from),to=minute(s.to),today=now.valueOf();
  let active=false, end, next;
  for(let day=-1;day<=8;day++){
    const start=at(now,day,from);
    if(s.mode==='weekdays'&&!weekday(start))continue;
    const stop=at(now,day+(from>to?1:0),to);
    if(start<=now&&now<stop){
      active=ignoreUntil<stop.valueOf()&&ignoreUntil<=today;
      end=stop.valueOf();
    }
    for(const t of [start.valueOf(),stop.valueOf()]){
      if(t>today && (next===undefined||t<next))next=t;
    }
  }
  return {active,next,end};
}
