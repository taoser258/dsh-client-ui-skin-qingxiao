import {sampleMotionPack,usablePackMove} from './assets/studio-packs.js';

export function attachMotionPacks(doc,api,actor,getForm){
  const $=id=>doc.getElementById(id),fold=$('pack-fold');
  if(!fold||!api?.packLibrary)return {};
  const input=$('pack-file'),list=$('pack-moves'),confirm=$('pack-confirm'),
    owned=$('pack-library'),info=$('pack-info'),selected=$('pack-current'),
    saved=$('pack-saved'),empty=$('pack-empty');
  let preview,played=false,known={packs:[],active:null},serial=0;
  function show(msg=''){info.textContent=msg;}
  function update(deck){
    known=deck;
    const point=deck.packs.some(p=>p.id===owned.value)?owned.value:(deck.active||'');
    owned.replaceChildren(new Option('选择已保存动作包',''),...deck.packs.map(p=>new Option(p.name,p.id)));
    if(deck.packs.some(p=>p.id===point))owned.value=point;
    const active=deck.packs.find(p=>p.id===deck.active);
    selected.textContent=active?'桌面正在使用：'+active.name:'桌面未启用动作包。';
    if(saved)saved.hidden=!deck.packs.length;
    if(empty)empty.hidden=Boolean(deck.packs.length);
    $('pack-turn-off').disabled=!active;
    actions();
  }
  function actions(){
    const off=!known.packs.some(p=>p.id===owned.value);
    $('pack-use').disabled=off||known.active===owned.value;
    $('pack-remove').disabled=off;
  }
  owned.addEventListener('change',actions);
  fold.addEventListener('toggle',async()=>{
    if(!fold.open)return;
    try{update(await api.packLibrary());}catch(e){show(e.message.split('Error: ').at(-1));}
  });
  function draw(){
    list.replaceChildren();
    if(!preview)return;
    const heading=doc.createElement('p');
    heading.textContent=preview.pack.name+(preview.replaces?' · 应用会替换同名 ID 的旧包':' · 新动作包，尚未存入');
    list.append(heading);
    for(const m of preview.pack.moves){
      const form=getForm(),cue=usablePackMove(m.move,form);
      const row=doc.createElement('div'),name=doc.createElement('span'),next=doc.createElement('button');
      row.className='pack-move';
      name.textContent=cue.name+(cue.replacing?'（此形态使用替补）':'')+' · '+m.duration+' ms';
      next.type='button';next.textContent='试演';
      next.addEventListener('click',async()=>{
        const rig=actor();
        if(!rig)return;
        if(m.move==='tidy'&&!cue.replacing&&!rig.edge()){show('可先在小屋停下拖动。');return;}
        const token=preview.token;
        if(!await api.packBegin(token,m.move)){show('试演请求已失效。');return;}
        const id=rig.act(m.move,{fallback:true});
        if(!id){show('动作没有开始：检查是否休息或启用减少动态。');return;}
        await new Promise(ok=>setTimeout(ok,205));
        if(preview?.token!==token)return;
        const proof=rig.studioProof?.();
        if(proof?.move===id&&await api.packPlayed(token,m.move,proof)){
          played=true;confirm.disabled=false;show('已见到实际试演首段，仍未应用到桌面。');
        }else show('没有画出足够的试演帧；保持小屋可见后重试。');
      });
      row.append(name,next);list.append(row);
    }
  }
  const cleanError=e=>e.message.split('Error: ').at(-1);
  async function readPackage(raw){
    preview=undefined;played=false;confirm.disabled=true;list.replaceChildren();show();
    const i=++serial;
    try{
      const result=await api.packRead(raw);
      if(i!==serial)return;
      preview=result;draw();show('先选任一动作试演。');
    }catch(e){if(i===serial)show(cleanError(e));}
  }
  input.addEventListener('change',async()=>{
    const file=input.files?.[0];input.value='';
    if(!file)return;
    if(file.size>9000){show('文件超出动作包限制。');return;}
    await readPackage(await file.text());
  });
  $('pack-sample').addEventListener('click',()=>void readPackage(sampleMotionPack()));
  confirm.addEventListener('click',async()=>{
    if(!preview||!played)return;
    confirm.disabled=true;
    try{
      update(await api.packEnable(preview.token));
      preview=undefined;played=false;list.replaceChildren();
      show('已启用到桌面回应，可随时暂停。');
    }
    catch(e){show(cleanError(e));}
  });
  $('pack-turn-off').addEventListener('click',async()=>{
    try{update(await api.packActivate(null));show('已暂停，已保存的本地包保留。');}
    catch(e){show(cleanError(e));}
  });
  $('pack-use').addEventListener('click',async()=>{
    try{update(await api.packActivate(owned.value));show('已切换已验证的本地包。');}
    catch(e){show(cleanError(e));}
  });
  $('pack-remove').addEventListener('click',async()=>{
    const id=owned.value,n=known.packs.find(p=>p.id===id)?.name;
    if(!n)return;
    try{update(await api.packRemove(id));show('已移除：'+n);}
    catch(e){show(cleanError(e));}
  });
  function resetPreview(){
    ++serial;
    preview=undefined;played=false;confirm.disabled=true;input.value='';
    list.replaceChildren();show();
  }
  return {refresh:draw,resetPreview};
}

