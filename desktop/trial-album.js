import { recordOnlyActor } from './assets/actor-record.js';

export function attachAlbum(dom,api,actor,child){
  const $=id=>dom.getElementById(id),photos=$('album-list'),photo=$('album-photo'),video=$('album-video'),
    note=$('album-note'),save=$('album-save'),record=$('album-record'),cancel=$('album-stop'),
    content=$('album-content'),empty=$('album-empty');
  if(!photos||!api?.saveOutput)return {};
  let items=[],chosen,writing=false,aborter,next=0;
  const forms={base:'基础形态','heart-demon':'心魔',ephemeral:'昙体仙身'};
  const tick=new Intl.DateTimeFormat('zh-CN',{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  function bytesFromDataUrl(url){
    const raw=atob(String(url).split(',')[1]||'');
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return bytes;
  }
  function title(stage,kind){return (forms[stage?.form]||'角色')+' · '+tick.format(new Date())+' · '+kind;}
  function status(s=''){note.textContent=s;}
  function toss(item){if(item?.kind==='webm')URL.revokeObjectURL(item.url);}
  function choose(id){
    if(content)content.hidden=!items.length;
    if(empty)empty.hidden=Boolean(items.length);
    chosen=items.find(i=>i.id===id);
    if(!chosen){
      photo.hidden=video.hidden=true;photo.removeAttribute('src');video.removeAttribute('src');
      save.disabled=true;photos.value='';return;
    }
    photos.value=String(id);
    if(chosen.kind==='png'){video.hidden=true;video.removeAttribute('src');photo.src=chosen.url;photo.hidden=false;}
    else{photo.hidden=true;photo.removeAttribute('src');video.src=chosen.url;video.hidden=false;}
    save.disabled=writing;
  }
  function add(item){
    item.id=++next;
    items.push(item);
    if(items.length>4)toss(items.shift());
    photos.replaceChildren(...items.map(i=>new Option(i.label,String(i.id))));
    choose(item.id);
  }
  function clear(){
    aborter?.abort();
    for(const i of items)toss(i);
    items=[];photos.replaceChildren();choose(undefined);status();
  }
  $('album-shot').addEventListener('click',()=>{
    const stage=actor();
    const data=stage?.capture();
    if(!data||!data.startsWith('data:image/png;base64,')){status('角色还没有准备好。');return;}
    add({kind:'png',url:data,label:title(stage,'定格')});
    status('已拍下透明定格，还没有存到磁盘。');
  });
  photos.addEventListener('change',()=>choose(Number(photos.value)));
  record.addEventListener('click',async()=>{
    if(aborter)return;
    const stage=actor(),view=child()?.querySelector('canvas:not(.qx-touch-map)');
    if(!stage||!view||stage.sleeping||stage.active||matchMedia('(prefers-reduced-motion: reduce)').matches){
      status('请在角色醒着、动作结束且未启用减少动态时录制。');return;
    }
    const project=aborter=new AbortController();
    stage.recording(true);
    record.disabled=true;cancel.disabled=false;status('正在录制，只拍角色。');
    try{
      const blob=await recordOnlyActor(view,{
        act:id=>!!stage.act(id),end:()=>stage.stop(),gesture:$('album-gesture').value,signal:aborter.signal,
      });
      if(project.signal.aborted)return;
      add({kind:'webm',data:blob,url:URL.createObjectURL(blob),label:title(stage,'短片')});
      status('已录好约 3 秒，还没有存到磁盘。');
    }catch(error){
      if(!project.signal.aborted)status(error.name==='AbortError'?'动作未能录完，未创建文件。':error.message);
    }finally{stage.recording(false);if(project===aborter){record.disabled=false;cancel.disabled=true;aborter=undefined;}}
  });
  cancel.addEventListener('click',()=>{aborter?.abort();status('已取消，未创建文件。');});
  save.addEventListener('click',async()=>{
    if(writing||!chosen)return;
    const last=chosen;writing=true;save.disabled=true;
    try{
      const body=last.kind==='png'?bytesFromDataUrl(last.url):
        new Uint8Array(await last.data.arrayBuffer());
      const done=await api.saveOutput(last.kind,body);
      status(done?'已保存到你选择的位置。':'已取消，没有创建文件。');
    }catch(e){status(e.message.split('Error: ').at(-1));}
    finally{writing=false;save.disabled=!chosen;}
  });
  window.addEventListener('pagehide',clear,{once:true});
  return {clear,interrupt:()=>aborter?.abort()};
}

