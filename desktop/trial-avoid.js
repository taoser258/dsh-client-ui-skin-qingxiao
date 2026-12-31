/**** A schematic, never a screenshot of the user's desktop. ****/
export function attachAvoidArea(dom,api){
  const $=id=>dom.getElementById(id), fold=$('avoid-fold');
  if(!fold||!api?.layout)return;
  const screens=$('avoid-screen'),m=$('avoid-map'),box=$('avoid-zone'),out=$('avoid-note'),
    check=$('avoid-preview'),apply=$('avoid-apply'),cancel=$('avoid-cancel');
  const clamp=(n,a=0,b=1)=>Math.min(Math.max(n,a),b);
  const message=(text='')=>{out.textContent=text;};
  let model,drag,region,plan,editing=0,request=0,available=false;
  function changed(){
    editing++;plan=undefined;apply.disabled=true;
    check.disabled=!available||!region||region.w<.05||region.h<.05||!model;
    message();
    box.hidden=!region;
    if(region)for(const [k,v] of Object.entries({left:region.x,top:region.y,width:region.w,height:region.h}))
      box.style[k]=(v*100)+'%';
  }
  function monitor(){
    const match=model?.screens?.find(d=>d.key===screens.value);
    if(!match||!available){region=undefined;changed();return;}
    // Use the chosen display's aspect ratio, but never read its pixels.
    m.style.aspectRatio=String(clamp(match.width/Math.max(1,match.height),1,3));
    region=undefined;changed();
  }
  async function load(){
    try{
      const found=await api.layout();const previous=screens.value;model=found;
      const list=Array.isArray(found?.screens)?found.screens:[];
      available=found?.available!==false&&list.length>0;
      fold.dataset.available=String(available);
      screens.replaceChildren(...list.map(d=>new Option(d.label,d.key)));
      if(list.some(d=>d.key===previous))screens.value=previous;
      screens.disabled=!available;
      m.tabIndex=available?0:-1;
      m.setAttribute('aria-disabled',String(!available));
      cancel.disabled=!found?.active;
      if(!available){
        region=undefined;plan=undefined;
        m.style.removeProperty('aspect-ratio');
        box.hidden=true;
        check.disabled=true;apply.disabled=true;
        message(found?.reason||'临时避让仅在“电脑任意位置”桌面桌宠运行时可用。');
        return;
      }
      monitor();
    }catch{
      available=false;
      fold.dataset.available='false';
      region=undefined;plan=undefined;box.hidden=true;
      m.style.removeProperty('aspect-ratio');
      screens.replaceChildren();screens.disabled=true;
      m.tabIndex=-1;m.setAttribute('aria-disabled','true');
      cancel.disabled=model?.active!==true;check.disabled=true;apply.disabled=true;
      message('当前读不到显示器，请稍后再试。');
    }
  }
  function at(event){
    const b=m.getBoundingClientRect();
    return {x:clamp((event.clientX-b.left)/b.width),y:clamp((event.clientY-b.top)/b.height)};
  }
  function draw(end){
    region={x:Math.min(drag.at.x,end.x),y:Math.min(drag.at.y,end.y),
      w:Math.abs(drag.at.x-end.x),h:Math.abs(drag.at.y-end.y)};
    changed();
  }
  fold.addEventListener('toggle',()=>{if(fold.open)void load();});
  screens.addEventListener('change',monitor);
  m.addEventListener('pointerdown',e=>{
    if(e.button!==0||!model||!available)return;
    m.focus({preventScroll:true});m.setPointerCapture(e.pointerId);drag={id:e.pointerId,at:at(e)};draw(drag.at);
  });
  m.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)draw(at(e));});
  for(const kind of ['pointerup','pointercancel','lostpointercapture'])
    m.addEventListener(kind,e=>{if(drag?.id===e.pointerId){if(kind==='pointerup')draw(at(e));drag=undefined;}});
  m.addEventListener('keydown',e=>{
    const dx=({ArrowLeft:-1,ArrowRight:1})[e.key]||0,dy=({ArrowUp:-1,ArrowDown:1})[e.key]||0;
    if(!model||!available||(!dx&&!dy)||e.ctrlKey||e.altKey||e.metaKey)return;
    e.preventDefault();
    if(!region)region={x:.34,y:.32,w:.31,h:.34};
    if(e.shiftKey){
      region.w=clamp(region.w+dx*.04,.05,1-region.x);region.h=clamp(region.h+dy*.04,.05,1-region.y);
    }else{
      region.x=clamp(region.x+dx*.04,0,1-region.w);region.y=clamp(region.y+dy*.04,0,1-region.h);
    }
    changed();
  });
  check.addEventListener('click',async()=>{
    if(!region||check.disabled)return;
    const epoch=editing,send=++request;apply.disabled=true;
    try{
      const result=await api.avoidPreview({screen:screens.value,zone:region});
      if(epoch!==editing||send!==request)return;
      plan=result;message('备用落点：'+result.fallback+'。只在下面确认后生效。');apply.disabled=false;
    }catch(e){if(epoch===editing&&send===request)message(e.message.split('Error: ').at(-1));}
  });
  apply.addEventListener('click',async()=>{
    if(!plan)return;
    apply.disabled=true;
    try{
      const x=await api.avoidApply(plan.id,$('avoid-duration').value);
      if(model)model.active=x.active===true;
      plan=undefined;cancel.disabled=!x.active;
      message(x.active?'临时避让已生效，未更改原停靠档案。':'当前没有适合的备用位置。');
    }catch(e){plan=undefined;message(e.message.split('Error: ').at(-1));}
  });
  cancel.addEventListener('click',async()=>{
    try{await api.avoidCancel();if(model)model.active=false;cancel.disabled=true;apply.disabled=true;plan=undefined;message('临时避让已结束。');}
    catch(e){message(e.message.split('Error: ').at(-1));}
  });
}

