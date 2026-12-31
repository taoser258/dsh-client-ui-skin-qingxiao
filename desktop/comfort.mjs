const names=Object.freeze({reading:'阅读',companion:'陪伴'});
const standard={
  reading:{height:150,opacity:82,gazeMode:'window',eyeFollow:55,headFollow:26,animationMode:'low'},
  companion:{height:200,opacity:100,gazeMode:'screen',eyeFollow:100,headFollow:100,animationMode:'balanced'},
};
const integer=(v,min,max) => Number.isInteger(v)&&min<=v&&v<=max;
export function comfortFields(data) {
  const c={};
  if(!data||typeof data!=='object')return c;
  for(const [key,a,b] of [['height',120,400],['opacity',30,100],['eyeFollow',0,100],['headFollow',0,100]]){
    if(integer(data[key],a,b))c[key]=data[key];
  }
  if(['off','window','screen'].includes(data.gazeMode))c.gazeMode=data.gazeMode;
  if(['balanced','low','auto'].includes(data.animationMode))c.animationMode=data.animationMode;
  return c;
}
export const knownPreset=key=>Object.hasOwn(names,key);
export function presetsOf(input) {
  const safe={};
  for(const key of Object.keys(names))safe[key]={...standard[key],...comfortFields(input?.[key])};
  return safe;
}
export function planPreset(previous, requested) {
  const source=comfortFields(previous),values=comfortFields(requested);
  const apply={},undo={};
  for (const [k,v] of Object.entries(values)) if(source[k]!==v) {
    apply[k]=v;undo[k]=source[k];
  }
  return {apply,undo};
}
export function undoPreset(current, plan) {
  if(!plan)return {};
  const safe=comfortFields(current);
  return Object.fromEntries(Object.entries(plan.undo).filter(([k])=>safe[k]===plan.apply[k]));
}
