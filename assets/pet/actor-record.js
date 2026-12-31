export const recorderChoices=Object.freeze(['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm']);
export async function recordOnlyActor(view,{act,end,gesture='spring',duration=3000,signal}={}){
  if(!view||!view.width||!view.height||!view.isConnected)throw Error('角色还没有画出来。');
  if(signal?.aborted)throw new DOMException('已取消','AbortError');
  duration=Math.max(2300,Math.min(3900,Math.round(duration)));
  const doc=view.ownerDocument,win=doc.defaultView;
  const clip=doc.createElement('canvas');
  clip.width=Math.min(780,view.width+96);clip.height=Math.min(900,view.height+96);
  const cx=clip.getContext('2d',{alpha:false}),Recorder=win.MediaRecorder;
  if(!Recorder||!clip.captureStream)throw Error('当前环境不能本地录制。');
  const mime=recorderChoices.find(m=>Recorder.isTypeSupported(m));
  if(!mime)throw Error('当前环境不支持 WebM。');
  const stream=clip.captureStream(0),track=stream.getVideoTracks()[0];
  if(!track?.requestFrame){stream.getTracks().forEach(x=>x.stop());throw Error('当前版本不能逐帧截取角色。');}
  const recorder=new Recorder(stream,{mimeType:mime,videoBitsPerSecond:2100000}),frames=[];
  const render=()=>{
    cx.fillStyle='#edf1eb';cx.fillRect(0,0,clip.width,clip.height);
    const scale=Math.min(1,(clip.width-30)/view.width,(clip.height-30)/view.height);
    const width=view.width*scale,height=view.height*scale;
    cx.drawImage(view,(clip.width-width)/2,(clip.height-height)/2,width,height);
    track.requestFrame();
  };
  let canceled=false,settled=false,acted=false,round,time,deadline;
  return new Promise((resolve,reject)=>{
    function cleanup(){
      win.clearInterval(round);win.clearTimeout(deadline);
      signal?.removeEventListener('abort',cancel);
      stream.getTracks().forEach(t=>t.stop());
      if(acted)end?.();
    }
    function fail(error){
      if(settled)return;
      settled=true;cleanup();reject(error);
    }
    function cancel(){
      if(settled)return;
      canceled=true;
      if(recorder.state!=='inactive'){try{recorder.stop()}catch{}}
      fail(new DOMException('已取消','AbortError'));
    }
    signal?.addEventListener('abort',cancel,{once:true});
    recorder.ondataavailable=e=>{if(e.data.size)frames.push(e.data);};
    recorder.onerror=()=>fail(Error('录制未能正常完成。'));
    recorder.onstop=()=>{
      if(canceled||settled)return;
      if(!acted||!frames.length){fail(Error('动作未能完整录制，再试一次。'));return;}
      settled=true;cleanup();resolve(new Blob(frames,{type:'video/webm'}));
    };
    try{
      recorder.start(250);time=win.performance.now();render();
      round=win.setInterval(()=>{
        if(!view.isConnected||view.ownerDocument.hidden){cancel();return;}
        const t=win.performance.now()-time;
        if(t>=430&&!acted){
          if(!act?.(gesture)){cancel();return;}
          acted=true;
        }
        render();
        if(t>=duration&&recorder.state==='recording')recorder.stop();
      },1000/30);
      deadline=win.setTimeout(()=>fail(Error('录制超时。')),duration+2500);
    }catch{fail(Error('无法启动本地录制。'));}
  });
}

