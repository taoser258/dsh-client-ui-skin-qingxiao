import { touchTargets } from './tap-response.js';

/** A small, local toolbar. No page-level, Electron global or OS key listener. */
export function createTouchControl({opener,panel,available,touch,signal,onLayout=()=>{}}){
  const doc=panel.ownerDocument;
  const toolbar=doc.createElement('div');
  toolbar.className='qx-touch-choices';
  toolbar.setAttribute('role','toolbar');
  toolbar.setAttribute('aria-label','角色触点');
  const status=doc.createElement('p');
  status.className='qx-touch-status';
  status.setAttribute('role','status');
  status.hidden=true;
  const buttons=Object.keys(touchTargets).map(key=>{
    const button=doc.createElement('button');
    button.type='button';
    button.textContent=touchTargets[key];
    button.dataset.touchZone=key;
    button.tabIndex=-1;
    toolbar.append(button);
    return button;
  });
  panel.append(toolbar,status);
  opener.setAttribute('aria-expanded','false');
  if(panel.id)opener.setAttribute('aria-controls',panel.id);
  panel.tabIndex=-1;
  panel.hidden=true;
  let epoch=0, request=0, anchor='body';
  function tell(text=''){
    status.textContent=text;
    status.hidden=!text;
    onLayout();
  }
  function allowed(){return buttons.filter(b=>!b.disabled);}
  function choose(b,{focus=true}={}){
    if(!b)return;
    for(const button of buttons)button.tabIndex=button===b?0:-1;
    anchor=b.dataset.touchZone;
    if(focus)b.focus({preventScroll:true});
  }
  function update(items,{focus=false}={}){
    for(const b of buttons)b.disabled=!items.includes(b.dataset.touchZone);
    const possible=allowed();
    const current=possible.find(b=>b.dataset.touchZone===anchor)||possible[0];
    choose(current,{focus});
    for(const b of buttons)if(b.disabled)b.tabIndex=-1;
    if(!current&&focus)panel.focus({preventScroll:true});
    if(!current)tell('桌宠当前不可互动。');
    else if(!possible.some(b=>b.dataset.touchZone==='charm'))tell('这个尺寸不单独识别玉饰。');
    else tell();
  }
  async function refresh({focus=false}={}){
    const token=++epoch;
    if(panel.hidden)return;
    let items;
    try{items=await available();}catch{items=[];}
    if(token===epoch&&!panel.hidden)update(Array.isArray(items)?items:[],{focus});
  }
  function close(restore=true) {
    if(panel.hidden)return;
    epoch++;request++;
    panel.hidden=true;
    opener.setAttribute('aria-expanded','false');
    if(restore&&opener.isConnected)opener.focus({preventScroll:true});
    onLayout();
  }
  function open(){
    panel.hidden=false;
    opener.setAttribute('aria-expanded','true');
    for(const b of buttons){b.tabIndex=-1;b.disabled=true;}
    tell();
    panel.focus({preventScroll:true});
    void refresh({focus:true});
  }
  opener.addEventListener('click',()=>panel.hidden?open():close(),{signal});
  panel.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();close();return;
    }
    const possible=allowed(),i=possible.indexOf(e.target);
    if(i<0)return;
    if(e.key===' '||e.key==='Enter'){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)e.target.click();
      return;
    }
    const direction={ArrowLeft:-1,ArrowRight:1,Home:-i,End:possible.length-1-i}[e.key];
    if(direction===undefined)return;
    e.preventDefault();e.stopPropagation();
    choose(possible[(i+direction+possible.length)%possible.length]);
  },{signal});
  toolbar.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-touch-zone]');
    if(!b||b.disabled||panel.hidden)return;
    choose(b,{focus:false});
    const key=b.dataset.touchZone, serial=++request;
    let ok=false;
    try{ok=await touch(key);}catch{/* The stage may have closed or changed form. */}
    if(panel.hidden||serial!==request)return;
    if(!ok)tell('这个触点暂时不可用。');
    else if(!allowed().some(b=>b.dataset.touchZone==='charm'))tell('这个尺寸不单独识别玉饰。');
    else tell();
  },{signal});
  return {refresh,close,contains:node=>!panel.hidden&&panel.contains(node)};
}

