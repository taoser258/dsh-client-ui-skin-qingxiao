import {parseCard,compareCard,prefTitles} from './assets/preference-card.js';
import {touchCues,touchStyles} from './assets/tap-response.js';
const labels={base:'基础形态','heart-demon':'心魔',ephemeral:'昙体仙身',theme:'形态配色',contrast:'清晰对比'};
function display(key,value){
  if(key==='tapStyle')return touchStyles[value]||'默认';
  if(key==='tapDisabled')return value?.map(v=>touchCues[v]).join('、')||'无';
  if(typeof value==='boolean')return value?'开':'关';
  if(key==='height')return value+' px';
  if(key==='opacity')return value+'%';
  return labels[value]||String(value??'—');
}
export function attachPrefCard(doc,api,{payload,applyDraft}){
  const $=id=>doc.getElementById(id),input=$('pref-import'),list=$('pref-detail'),info=$('pref-note'),apply=$('pref-stage');
  if(!input)return;
  let draft;
  function reset(){
    draft=undefined;apply.disabled=true;$('pref-discard').disabled=true;
    list.replaceChildren();info.textContent='';
  }
  input.addEventListener('change',async()=>{
    const selected=input.files?.[0];input.value='';reset();
    if(!selected)return;
    if(selected.size>11000){info.textContent='偏好卡太大，未读取。';return;}
    try{
      const parsed=parseCard(await selected.text());
      const changes=compareCard(parsed,payload());draft=parsed;
      for(const x of changes){
        const row=doc.createElement('li');
        row.textContent=prefTitles[x.key]+'：'+display(x.key,x.old)+' → '+display(x.key,x.next);
        list.append(row);
      }
      info.textContent=changes.length?'导入只进入草稿，尚未应用。':'与当前草稿相同。';
      apply.disabled=!changes.length;$('pref-discard').disabled=false;
    }catch(e){info.textContent=e.message;}
  });
  apply.addEventListener('click',()=>{
    if(!draft)return;
    const changed=applyDraft(draft);
    reset();
    info.textContent=changed===false?'偏好与已应用设置一致，无需应用。':'偏好已进入草稿。检查后点「应用设置」。';
  });
  $('pref-discard').addEventListener('click',()=>{reset();info.textContent='已放弃导入，未更改偏好。';});
  $('pref-export').addEventListener('click',async()=>{
    const groups=[...doc.querySelectorAll('[data-card-group]:checked')].map(n=>n.dataset.cardGroup);
    if(!groups.length){info.textContent='请选择要导出的类别。';return;}
    try{info.textContent=await api.exportPreferenceCard(groups)?'已保存这份偏好卡。':'已取消导出。';}
    catch(e){info.textContent=e.message.split('Error: ').at(-1);}
  });
}

