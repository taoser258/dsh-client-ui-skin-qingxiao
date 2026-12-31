import {cleanTouchDisabled,validTouchStyle} from '/qx-pet/assets/tap-response.js';

export const trialForms=Object.freeze({base:'基础形态','heart-demon':'心魔',ephemeral:'昙体仙身'});
const integer=(n,min,max,fallback)=>Number.isInteger(n)&&n>=min&&n<=max?n:fallback;

export function cleanTrial(value){
  return {
    form:typeof value?.form==='string'&&Object.hasOwn(trialForms,value.form)?value.form:'base',
    height:integer(value?.height,120,400,200),
    opacity:integer(value?.opacity,30,100,100),
    tapStyle:validTouchStyle(value?.tapStyle)?value.tapStyle:'balanced',
    tapDisabled:cleanTouchDisabled(value?.tapDisabled),
  };
}

export function parseTrial(params){
  return cleanTrial({
    form:params.get('form'),
    height:Number(params.get('height')),
    opacity:Number(params.get('opacity')),
    tapStyle:params.get('tapStyle'),
    tapDisabled:params.getAll('off'),
  });
}

export function trialQuery(value){
  const {form,height,opacity,tapStyle,tapDisabled}=cleanTrial(value);
  const q=new URLSearchParams({form,height,opacity,tapStyle});
  for(const key of tapDisabled)q.append('off',key);
  return q.toString();
}

