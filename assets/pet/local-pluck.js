/** Original procedural muted string: no media file, voice or microphone. */
export function pluckSamples(rate=44100){
  const length=Math.max(64,Math.round(rate*.187)),buffer=new Float32Array(length);
  const tau=2*Math.PI;
  for(let i=0;i<length;i++){
    const t=i/rate, attack=Math.min(1,t/.007),end=Math.max(0,(length-i-1)/(rate*.029));
    const env=attack*attack*Math.exp(-21*t)*Math.min(1,end)**2;
    buffer[i]=.23*env*(Math.sin(tau*392*t)+.31*Math.sin(tau*789*t)*Math.exp(-14*t)+.11*Math.sin(tau*1179*t)*Math.exp(-30*t));
  }
  return buffer;
}
/** At most one current node; clicks do not create a queue. A 4 ms natural tail
 * avoids a hard cut, and the new attack is delayed by that tail, not mixed. */
export function localPluck(Context=globalThis.AudioContext){
  let ctx,source,gain,buffer,tag=0;
  function cut(fade=0){
    if(!source)return;
    const node=source, volume=gain;source=gain=undefined;
    if(fade){volume.gain.setTargetAtTime(0,ctx.currentTime,.001);node.stop(ctx.currentTime+fade);}
    else{
      node.onended=null;
      try{node.stop()}catch{}
      node.disconnect();volume.disconnect();
    }
  }
  function stop(){tag++;cut();}
  async function play(amount){
    if(!Context||!Number.isFinite(amount)||amount<=0)return false;
    let s;
    try{
      if(!ctx){
        ctx=new Context();
        const data=pluckSamples(ctx.sampleRate);
        buffer=ctx.createBuffer(1,data.length,ctx.sampleRate);buffer.copyToChannel(data,0);
      }
      s=++tag;
      if(ctx.state==='suspended')await ctx.resume();
      if(s!==tag||ctx.state!=='running')return false;
      const replacing=Boolean(source);
      cut(replacing?.004:0);
      const player=source=ctx.createBufferSource(),level=gain=ctx.createGain();
      player.buffer=buffer;level.gain.value=Math.min(1,amount);
      player.connect(level);level.connect(ctx.destination);
      player.onended=()=>{
        if(source===player){source=undefined;gain=undefined;}
        player.disconnect();level.disconnect();
      };
      player.start(ctx.currentTime+(replacing?.004:0));return true;
    }catch{if(s===tag)stop();return false;}
  }
  return {play,stop,close(){stop();if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});ctx=undefined;}};
}

