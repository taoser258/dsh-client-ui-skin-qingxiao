import { petAmbient, poseIntent } from './presence.js';
import { springScale, tapWarp } from './tap-response.js';

// Qingxiao v2 runtime rig extension. All dimensions below are authored in
// the original 610 × 887 model space, not screen pixels or a desktop DPI.
const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(n, b));
const ease = t => (t = clamp(t), t * t * (3 - 2 * t));
const between = (x, a, b) => ease((x - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;

// The auto-rig cuts this 610×887 painting across y=417. The horns, top
// ribbon, bangs and the blurred repair plate behind them were moving in
// *different* spaces. Sample the actual rotating upper plate, then attach
// every piece of the same silhouette to one field, including the occluded
// layer. Only the face and its native expression meshes move independently.
export function installSeam(model, pose) {
  const rig=model.internalModel, core=rig.coreModel;
  const source=core.getDrawableVertices;
  const ids=Array.from(core._model?.drawables?.ids || []);
  const canvas=core._model?.canvasinfo;
  const anchor=ids.indexOf('ArtMeshHeadwear');
  if(canvas?.CanvasWidth!==610 || canvas.CanvasHeight!==887 || anchor<0 || !source) {
    return {dispose(){}};
  }
  const seams=new Map([['ArtMeshBackHair',1.65],['ArtMeshBackHair2',1.6],
    ['ArtMeshTopwear2',1.6],['ArtMeshTopwear',1.15],['ArtMeshTopwear3',-.7]]);
  const crownIds=new Set(['ArtMeshHeadwear','ArtMeshHeadwearR','ArtMeshHeadwearL',
    'ArtMeshFrontHair','ArtMeshFrontHairR','ArtMeshFrontHairL','ArtMeshObjects2',
    'ArtMeshTopwear3','ArtMeshEarwearR','ArtMeshEarwearL']);
  const shoulderLink = new Set(['ArtMeshBackHair','ArtMeshBackHair2','ArtMeshObjects2','ArtMeshTopwear3']);
  const layers=ids.map((id,i)=>{
    const rest=new Float32Array(source.call(core,i));
    const working=new Float32Array(rest.length);
    const crown=crownIds.has(id);
    const skin=/^ArtMesh(?:Eye|Irides|Mouth|Face)/.test(id);
    const overlap=seams.get(id);
    const n=rest.length/2;
    const weight=new Float32Array(n),edge=new Float32Array(n),head=new Float32Array(n);
    const top=new Float32Array(n),free=new Float32Array(n),live=new Float32Array(n);
    const turn=new Float32Array(n),vertical=new Float32Array(n),lateral=new Float32Array(n);
    const yawAttach=new Float32Array(n), loose=new Float32Array(n);
    const depth=new Float32Array(n);
    for(let k=0;k<n;k++){
      const x=305+rest[2*k]*610,y=443.5-rest[2*k+1]*610;
      const roundness=clamp(Math.abs(x-334)/143)**2;
      depth[k]=skin ? 84-25*roundness : 66-10*roundness;
      if(id==='ArtMeshTopwear2'){
        const side=x<337?-1:1;
        edge[k]=side*3/610*(1-between(Math.abs(x-(side<0?282:394)),2,21))*(1-between(y,435,459));
      }
      if(overlap!==undefined){
        weight[k]=id==='ArtMeshTopwear3'?between(y,326,409)
          :1-between(y,421,id==='ArtMeshTopwear'?474:490);
      }
      // All layers use the same host-independent coordinates. The extreme
      // edges only taper the moving silhouette, not the ±13° gaze range.
      top[k]=1-between(y,416,511);
      head[k]=1-between(y,364,417);
      turn[k]=1-between(y,305,417);
      // The entire upper head moves as one assembly. Only the ribbon and
      // back-hair tails yield where they lay on the unmoving shoulders.
      yawAttach[k]=shoulderLink.has(id)?1-between(y,405,530):crown||skin?1:0;
      loose[k]=shoulderLink.has(id) ? between(y,427,568)*(1-between(y,730,860)) : 0;
      free[k]=.25+.75*between(y,12,166);
      live[k]=1-between(Math.abs(x-305),205,300);
      lateral[k]=1-between(y,327,443);
      vertical[k]=y<417 ? .28+.72*y/417 : 1-between(y,417,675);
    }
    return {rest,working,crown,skin,overlap,weight,edge,head,top,free,live,turn,vertical,lateral,yawAttach,depth,loose,stamp:-1};
  });
  const plate=layers[anchor].rest, row=[];
  let centreX=0, centreY=0;
  for(let j=0;j<plate.length;j+=2){
    const y=443.5-610*plate[j+1];
    if(y>413 && y<423){row.push(j);centreX+=plate[j];centreY+=plate[j+1];}
  }
  if(row.length<2)return {dispose(){}};
  centreX/=row.length;centreY/=row.length;
  let frame=0, prepared=-1,dx=0,dy=0,s=0,c=1,nativeS=0,nativeC=1;
  let yawSin=0,yawCos=1,rollSin=0,rollCos=1;
  function nextFrame(){frame++;}
  rig.on('beforeModelUpdate',nextFrame);
  function prepare(){
    if(prepared===frame)return;
    prepared=frame;
    const raw=source.call(core,anchor);
    dx=dy=0;
    for(const j of row){dx+=raw[j]-plate[j];dy+=raw[j+1]-plate[j+1];}
    dx/=row.length;dy/=row.length;
    // Orthogonal least-squares fit: preserve the SDK's rotation without
    // letting one bent vertex control either horn. No writes to WASM arrays.
    let dot=0,cross=0;
    for(let j=0;j<plate.length;j+=2){
      const ax=plate[j]-centreX,ay=plate[j+1]-centreY;
      const bx=raw[j]-centreX-dx,by=raw[j+1]-centreY-dy;
      dot+=ax*bx+ay*by;cross+=ax*by-ay*bx;
    }
    const norm=Math.hypot(dot,cross)||1;
    nativeS=cross/norm; nativeC=dot/norm;
    s=Math.sin(pose.roll*Math.PI/180);c=Math.cos(pose.roll*Math.PI/180);
    yawSin=Math.sin(pose.yaw);yawCos=Math.cos(pose.yaw);
    rollSin=Math.sin(pose.yawRoll);rollCos=Math.cos(pose.yawRoll);
  }
  function readLayer(i){
    const q=layers[i];if(!q)return source.call(core,i);
    if(q.stamp===frame)return q.working;
    prepare();
    const {rest,working,crown,skin,weight,overlap,edge,turn,yawAttach,depth,loose}=q;
    const raw=skin?source.call(core,i):rest;
    const pinned=pose.pin||0;
    for(let j=0,k=0;j<raw.length;j+=2,k++){
      const rx=rest[j],ry=rest[j+1],ax=rx-centreX,ay=ry-centreY;
      const shield=1-pinned*(1-turn[k]);
      let mx=0,my=0;
      if(crown){
        mx=dx*q.top[k]+((nativeC-1)*ax-nativeS*ay)*q.head[k];
        my=dy*q.top[k]+(nativeS*ax+(nativeC-1)*ay)*q.head[k];
      }else if(skin){
        mx=raw[j]-rx;my=raw[j+1]-ry;
      }else if(weight[k]){
        mx=dx*weight[k];my=dy*weight[k];
      }
      const pivot=rx-29/610;
      const lean=pose.lean*q.lateral[k]/610;
      const yaw=(pivot*(c-1)+Math.max(0,ry-26.5/610)*s)*q.head[k];
      const roll=-pivot*s*.76*q.head[k];
      const lift=pose.lift*q.vertical[k]/610;
      const safetyX=skin?1:q.live[k];
      const safetyY=skin?1:q.free[k];
      working[j]=rx+edge[k]+(mx+lean+yaw)*shield*safetyX;
      working[j+1]=ry+(weight[k]?(overlap/610)*weight[k]:0)+(my+roll+lift)*shield*safetyY;
      if(pose.ribbon) {
        working[j]+=pose.ribbon*loose[k]/610;
        working[j+1]+=.15*Math.abs(pose.ribbon)*loose[k]/610;
      }
      if (pose.noAmount) {
        // Neutral before projecting: no second X/Y/Z deformation from the
        // stock motion. The face keeps its genuine Cubism blink offsets.
        // Project a shallow turn about the upper neck, then rotate the whole
        // head a fraction of a degree. No point-dependent scaling of eyes,
        // jaw or horns. The rest pose is identical with the pivot at zero.
        const blend=pose.noAmount;
        const x=pivot*yawCos + yawSin*depth[k]/610;
        const y=ry-(443.5-380)/610;
        const dx2=x*rollCos-y*rollSin-pivot;
        const dy2=x*rollSin+y*rollCos-y;
        working[j]=lerp(working[j],rx+edge[k]+yawAttach[k]*dx2,blend);
        const filling=weight[k]?(overlap/610)*weight[k]:0;
        working[j+1]=lerp(working[j+1],ry+filling+yawAttach[k]*dy2,blend);
        if(skin){
          working[j]+=(raw[j]-rx)*blend;
          working[j+1]+=(raw[j+1]-ry)*blend;
        }
      }
    }
    q.stamp=frame;
    return working;
  }
  core.getDrawableVertices=readLayer;
  return {dispose(){
    rig.off('beforeModelUpdate',nextFrame);
    if(core.getDrawableVertices===readLayer)core.getDrawableVertices=source;
  }};
}


// Durations match the authored Cubism curves. A short tail settles the pose
// instead of interrupting a clip at its last expressive keyframe.
export const durations = Object.freeze({
  Greeting: 2670, Blink: 950, Nod: 1610, Shake: 1840, Thinking: 3240,
  Complete: 2310, Talk: 4110,
});
const channels = ['AngleX', 'AngleY', 'AngleZ', 'EyeLOpen', 'EyeROpen',
  'EyeBallX', 'EyeBallY', 'EyeLSmile', 'EyeRSmile', 'BrowLY', 'BrowRY',
  'MouthForm', 'MouthOpenY'];
const blankPose = () => ({ roll: 0, lift: 0, lean: 0, blush: 0, arm: 0, wrist: 0, lip: 0, smile: 0, pin: 0, noAmount: 0, yaw: 0, yawRoll: 0, ribbon:0, flower:0, petal:0, prop:0 });
function keys(t, ...pairs) {
  if (t <= pairs[0]) return pairs[1];
  for (let i = 2; i < pairs.length; i += 2) {
    if (t <= pairs[i]) return lerp(pairs[i - 1], pairs[i + 1], between(t, pairs[i - 2], pairs[i]));
  }
  return pairs[pairs.length - 1];
}
const envelope = (t, a, b, c, d) => between(t, a, b) * (1 - between(t, c, d));
const bob = (t, start, peak, end) => envelope(t, start, peak, peak, end);
const gestures = { glance: 2.82, wave: 2.60, stretch: 3.13, soften: 2.14, flower:2.78 };

export function createIdleClock(random = Math.random, form='base') {
  // Active time only; inactivity never queues catch-up events or wakes the pet.
  const spec=petAmbient[form]||petAmbient.base;
  const spread=range=>range[0]+random()*(range[1]-range[0]);
  let delay=spread(spec.first),running='',time=0,previous='',count=0;
  let untilWave=1,flowerWait=600+random()*55;
  function cancel() {
    if (running) delay = 8 + random() * 8;
    running = '';
    time = 0;
    delay = Math.max(4.5, delay);
  }
  return {
    cancel,
    step(dt, eligible) {
      if (!eligible) { cancel(); return { name: '', time: 0 }; }
      flowerWait-=Math.min(.1,dt);
      if (running) {
        time += dt;
        if (time > gestures[running]) {
          previous = running;
          running = '';
          time = 0;
          delay = count < 2 ? 8 + random() * 3 : spread(spec.next);
        }
      } else {
        delay -= dt;
        if (delay <= 0) {
          const pool = spec.moves.filter(x=>x!==previous);
          if(flowerWait<=0) {
            running='flower';
            flowerWait=600+random()*85;
          }else if (untilWave <= 0) {
            running = 'wave';
            untilWave = Math.round(spread(spec.waves));
          } else {
            running = count ? pool[Math.floor(random() * pool.length)] : 'glance';
            untilWave--;
          }
          count++; time = 0;
        }
      }
      return { name: running, time };
    },
  };
}


/** Secondary poses are expressed in model pixels, calibrated at 400 px height.
 * Live2D handles the facial performance; broad depth, roll and weight transfer
 * are continuous fields shared by every layer, not independent cutout jitter. */
export function choreograph(name, t, form, values, direction = 1) {
  const p = blankPose();
  const devil = form === 'heart-demon';
  const ice = form === 'ephemeral';
  const sign = devil ? -1 : 1;
  const vigor = devil ? 1.06 : ice ? .89 : 1;
  const c = (...pairs) => keys(t, ...pairs);
  const hold = (a,b,e,f) => envelope(t,a,b,e,f);
  const peak = (a,b,d) => bob(t,a,b,d);
  const eye = (v) => { values.EyeLOpen = values.EyeROpen = v; };
  if (name === 'head') {
    const u = t / (devil ? 1.47 : ice ? 1.87 : 1.67);
    const lean = envelope(u,0,.25,.57,1);
    const second = bob(u,.36,.58,.79);
    values.AngleX = sign * (-5.7 * lean + 3.8 * second);
    values.AngleY = -5.6 * lean + 3.4 * second;
    values.EyeBallX = -.13 * sign * lean;
    values.EyeBallY = -.18 * lean;
    values.EyeLSmile = values.EyeRSmile = .84 * lean;
    values.BrowLY = values.BrowRY = .17 * lean;
    eye(1 - envelope(u,.075,.205,.564,.82));
    p.roll = sign * (-4.7 * lean + 3.15 * second);
    p.lift = -11 * lean + 6 * second + 2.05 * bob(u,.68,.84,1);
    p.lean = -3.6 * sign * lean;
    p.blush = envelope(u,.12,.35,.65,.99);
    p.smile = .75 * lean;
  } else if (name === 'Greeting' || name === 'wave') {
    const automatic = name === 'wave';
    const raise = hold(.055,.64,1.77,2.46);
    const wave = hold(.45,.73,1.54,1.91);
    const flutter = Math.sin((t-.49) * Math.PI * (devil ? 3.54 : ice ? 2.96 : 3.24));
    p.arm = raise;
    p.wrist = wave * flutter * (automatic ? .82 : 1);
    p.roll = sign * c(0,0,.21,1.06,.68,-3.35,1.45,-2.15,1.8,-2.65,2.16,1.04,2.55,0);
    p.lean = c(0,0,.26,1.75,.69,-4.55,1.70,-3.4,2.24,1,2.55,0);
    p.lift = c(0,0,.21,-4,.64,6.8,1.12,2.8,1.57,5.1,2.10,-4.7,2.41,.53,2.55,0);
    p.blush = .49 * hold(.27,.67,1.73,2.36);
    p.smile = .74 * hold(.31,.65,1.73,2.24);
    if (automatic) {
      const look = hold(.04,.58,1.73,2.46);
      values.AngleY = lerp(values.AngleY, 3.2, look);
      values.AngleX = lerp(values.AngleX, 2.3 * sign, look);
      values.EyeBallX = lerp(values.EyeBallX, .05, look);
      values.EyeBallY = lerp(values.EyeBallY, .08, look);
      eye(Math.min(values.EyeLOpen,1 - hold(1.85,1.96,2.03,2.21)));
      p.roll *= .74; p.lift *= .64;
    }
  } else if (name === 'Blink') {
    p.lift = -.95 * peak(.1,.32,.55) + .66 * peak(.34,.57,.81);
    p.smile = .32 * peak(.14,.41,.74);
  } else if (name === 'Nod') {
    p.lift = c(0,0,.17,3.15,.455,-13.5,.564,-11.7,.795,4.8,1.02,-5.7,1.29,1.44,1.52,0);
    p.roll = sign * c(0,0,.465,.74,.77,-.63,1.05,.28,1.5,0);
    p.smile = .41 * hold(.15,.39,.92,1.48);
  } else if (name === 'Shake') {
    const aim = sign * c(0,0,.10,0,.39,-1,.46,-1,.81,.93,.89,.93,1.24,0,1.71,0);
    p.noAmount = hold(.012,.105,1.28,1.6);
    p.pin = p.noAmount;
    p.yaw = .270 * aim * (ice ? .95 : 1);
    p.yawRoll = .014 * aim;
    values.AngleX = values.AngleY = values.AngleZ = 0;
    values.EyeBallX = .13 * aim;
    values.EyeBallY = 0;
    values.BrowLY = values.BrowRY = -.08 * Math.abs(aim);
    values.MouthOpenY = 0;
    values.MouthForm = 0;
    eye(1 - hold(1.18,1.25,1.27,1.39));
  } else if (name === 'Thinking') {
    p.lean = sign * c(0,0,.21,-1.4,.78,4.65,1.69,3.57,2.23,2.08,2.64,2.84,3.12,0);
    p.roll = sign * c(0,0,.24,-.7,.91,4.75,1.60,4.19,2.12,2.60,2.61,3.38,3.12,0);
    p.lift = c(0,0,.26,-3.28,.86,6.1,1.58,5,2.04,2.3,2.5,3.93,3.1,0);
  } else if (name === 'Complete') {
    p.lift = c(0,0,.225,-10,.55,13.4,.89,2.1,1.16,6.2,1.52,-3.8,1.87,1.1,2.16,0);
    p.roll = sign * c(0,0,.27,-1.32,.65,3.2,1.17,2.42,1.63,-.75,2.14,0);
    p.lean = sign * c(0,0,.25,-1.42,.7,3.0,1.14,2.2,1.81,0);
    p.blush = .82 * hold(.33,.69,1.15,1.91);
    p.smile = .91 * hold(.21,.53,1.53,2.08);
  } else if (name === 'Talk') {
    p.roll = sign * c(0,0,.46,-1.7,.87,-.88,1.58,1.95,2.19,1.41,2.99,-.76,3.59,.88,3.98,0);
    p.lift = c(0,0,.2,2,.45,-3.1,.81,.34,1.23,2.57,1.7,-4.2,2.11,1.37,2.78,-2.47,3.18,2.8,3.59,-2.04,3.95,0);
    p.smile = .27 * hold(.15,.44,3.64,3.95);
  } else if (name === 'laneTidy' && form==='base') {
    const reach=hold(.12,.51,.88,1.36);
    const settle=peak(.58,.78,1.01);
    p.lean=-3.9*reach;
    p.roll=-2.6*reach;
    p.arm=.47*reach+.045*settle;
    p.wrist=-.19*reach+.22*settle;
    values.AngleY=-3.25*reach;
    values.EyeBallY=-.16*reach;
    p.smile=.24*peak(.61,.93,1.28);
  } else if(name==='laneScroll' && form==='base'){
    const raise=hold(.10,.52,1.10,1.54);
    p.arm=.64*raise;
    p.wrist=-.21*raise+.15*peak(.65,.92,1.12);
    p.lean=-1.55*raise;
    p.prop=hold(.39,.61,1.02,1.36);
    values.EyeBallY=-.17*raise;
    p.smile=.24*peak(.59,1,1.39);
  } else if (name === 'tapSpring') {
    const compression = peak(0,.12,.26);
    const relief = hold(.20,.32,.43,.57);
    eye(1-.68*compression);
    p.smile=.60*relief;
    p.blush=.28*relief;
  } else if (name === 'tapNod') {
    const nod=hold(.05,.24,.28,.68);
    values.AngleY=-5.8*nod;
    values.EyeBallY=-.19*nod;
    eye(1-.8*peak(.13,.25,.38));
    p.smile=.32*peak(.30,.49,.69);
    p.lift=-2.0*nod;
    p.pin=.78*nod;
  } else if (name === 'tapLook') {
    const d=Math.sign(direction)||1;
    const eyes=hold(.02,.145,.38,.65);
    const turn=hold(.10,.27,.43,.66);
    values.EyeBallX=.33*d*eyes;
    values.EyeBallY=.08*eyes;
    values.AngleX=3.9*d*turn;
    p.smile=.19*turn;
    p.roll=.84*d*turn;
  } else if (name === 'tapWave') {
    const greeting=hold(.05,.34,.49,.84);
    p.arm=.76*greeting;
    p.wrist=.53*c(0,0,.27,-.49,.41,.65,.55,-.48,.70,0);
    p.smile=.41*hold(.21,.38,.55,.83);
    values.EyeBallY=.12*greeting;
    p.pin=.75*greeting;
  } else if (name === 'tapBlink') {
    eye(1-hold(.055,.13,.18,.32));
    p.smile=.49*hold(.07,.26,.32,.53);
    p.blush=.29*hold(.06,.28,.36,.52);
  } else if (name === 'land') {
    const sign=Math.sign(direction)||1, strength=clamp(Math.abs(direction),.25,1);
    p.ribbon=sign*strength*c(0,0,.095,5.9,.22,2.1,.43,0);
    values.EyeBallX=.12*sign*strength*hold(.04,.14,.23,.42);
  } else if (name === 'charm' || name === 'charmEcho') {
    const echo=name==='charmEcho';
    const time=echo?.55:1.28;
    const glance=hold(.02,.17,echo?.22:.62,time);
    values.EyeBallY=-.30*glance;
    values.EyeBallX=.09*sign*glance;
    if(!echo) {
      values.AngleY=-4.1*glance;
      p.ribbon=.96*peak(.22,.58,.99);
      p.lift=-1.2*glance;
      p.smile=.19*glance;
    }
  } else if (name === 'Notice') {
    const eyeContact=hold(.02,.18,.54,.91);
    values.EyeBallX=.18*sign*eyeContact;
    values.EyeBallY=.11*eyeContact;
    p.smile=.16*eyeContact;
    p.lift=0;
  } else if (name === 'flower') {
    p.flower=hold(0,.37,1.86,2.63);
    p.petal=clamp(t/2.65);
    const regard=hold(.17,.60,1.55,2.32);
    values.EyeBallX=.35*regard;
    values.EyeBallY=c(.10,0,.46,.35,1.17,.13,1.66,-.17,2.32,0);
    if(!devil)values.AngleY=.9*regard;
    if(!devil&&!ice){
      p.arm=.39*hold(.96,1.31,1.56,2.21);
      p.wrist=.15*peak(1.30,1.57,1.95);
    }
    if(ice)p.smile=.2*peak(1.36,1.59,2.25);
  } else if (name === 'glance') {
    const a = hold(.085,.44,1.93,2.76);
    const b = hold(.1,.315,1.77,2.3);
    values.EyeBallX = lerp(values.EyeBallX, direction * c(0,0,.31,.43,1.18,.34,1.4,.17,2,.25,2.8,0), b);
    values.EyeBallY = lerp(values.EyeBallY, .21, b);
    values.AngleX = lerp(values.AngleX, 5.3 * direction, a);
    values.AngleY = lerp(values.AngleY, 2.9, a);
    p.roll = direction * 1.88 * hold(.18,.81,1.91,2.72);
    p.lift = 2.35 * a;
    p.lean = 1.6 * a * direction;
  } else if (name === 'stretch') {
    p.lift = c(0,0,.45,-3.1,1.35,7.2,1.86,6.25,2.75,-.48,3.1,0);
    p.roll = -direction * 2.1 * hold(.45,1.32,2.02,3.11);
    const f = hold(.23,1.05,2.01,2.92);
    values.AngleY = lerp(values.AngleY, 6.4, f);
    eye(Math.min(values.EyeLOpen, 1 - hold(.65,.89,1.72,2.13)));
    p.smile = .5 * f;
  } else if (name === 'soften') {
    p.roll = 2.44 * direction * hold(0,.55,1.11,2.12);
    p.blush = .53 * hold(.14,.63,1.12,2.08);
    p.lift = -4.5 * peak(.04,.71,1.74);
    p.smile = .62 * hold(.05,.44,1.17,2.07);
    eye(Math.min(values.EyeLOpen, 1 - hold(.31,.45,.75,1.05)));
  }
  p.lift *= vigor;
  p.lean *= vigor;
  p.roll *= vigor;
  p.lip = clamp(values.MouthOpenY);
  return p;
}


// Transform the *whole* rendered stage, not independent mesh pieces. The
// shape rebounds around its actual sole, with headroom clamped to avoid
// clipping the horns against the edge of the current WebGL viewport.
function makeTouchElastic(app,model,tell) {
  const holder=app.stage, core=model.internalModel.coreModel;
  const original={y:holder.y,scale:holder.scale.y};
  const ids=Array.from(core._model?.drawables?.ids || []);
  let floor=-.69,top=.68,sent=1;
  for(let i=0;i<ids.length;i++){
    const v=core.getDrawableVertices(i);
    for(let j=1;j<v.length;j+=2){
      if(/Footwear|Legwear/.test(ids[i]))floor=Math.min(floor,v[j]);
      top=Math.max(top,v[j]);
    }
  }
  function reset(){
    if(holder.scale.y!==original.scale)holder.scale.y=original.scale;
    if(holder.y!==original.y)holder.y=original.y;
    if(sent!==1){sent=1;tell?.(null)}
  }
  return {
    reset,
    apply(factor){
      const height=app.renderer?.screen.height;
      if(!height||factor===1){reset();return}
      // The model is 610 units per Cubism unit. Its local anchor is central.
      const pixels=610*model.scale.y;
      const foot=model.position.y-floor*pixels;
      const crown=model.position.y-top*pixels;
      const headroom=Math.max(0,crown-1.5);
      const safe=Math.min(factor,1+headroom/Math.max(1,foot-crown));
      holder.scale.y=original.scale*safe;
      holder.y=original.y+original.scale*foot*(1-safe);
      // Send only a small numeric shape hint, never a copy of the frame.
      const mark=Math.round(safe*500)/500;
      if(mark!==sent){
        sent=mark;
        tell?.(tapWarp(mark,foot/height)??null);
      }
    },
  };
}

export function installPerformance(opts) {
  const { model, root, app, settings, paused, isQuiet, reduced, occupied } = opts;
  const core = model.internalModel.coreModel;
  const rig = model.internalModel;
  const form = root.dataset.form;
  const stage = blankPose();
  const seam = installSeam(model, stage);
  const ornaments = buildAttachments({ app, model, form, stage });
  const elastic = makeTouchElastic(app,model,opts.tapFrame);
  const idle = createIdleClock(opts.random || Math.random, form);
  const zeros = blankPose();
  const poseKeys = Object.keys(zeros);
  let last = '', clock = 0, enter = 0, direction = 1, dt = 0;
  let cache, initial, from = blankPose(), duration = .125, serial = 0;
  let event = { name: '', time: 0 };
  let settling = .35, userSide=1, springTime=0;
  function setTapSide(n){userSide=n<0?-1:1}
  function land(displacement) {settling = Math.sign(displacement||1)*clamp(Math.abs(displacement)/245,.3,1);}
  const originalUpdate = core.update;
  function renderFace() {
    const result = originalUpdate.call(core);
    ornaments.sync();
    return result;
  }
  core.update = renderFace;
  function mark() { serial++; springTime=0; }
  function handoff() {
    if (root.dataset.ambient) delete root.dataset.ambient;
    idle.cancel();
    elastic.reset();
    springTime=0;
    event = { name: '', time: 0 };
  }
  function tick(delta,rawDelta=delta) {
    dt = clamp(delta / 1000, 0, .1);
    clock += dt;
    const data = root.dataset;
    const menu = document.querySelector('.qx-pet-form-menu:not([hidden])');
    if((data.action==='tapSpring'||data.action==='studio'&&data.demo==='tapSpring') && data.sleeping!=='true' && !paused() && !reduced() && !menu) {
      elastic.apply(springScale(springTime*1000,form));
      springTime+=Math.min(120,rawDelta)/1000;
    }else{
      elastic.reset();
      springTime=0;
    }
    const eligible = !paused() && !isQuiet() && !reduced() && !occupied() && !menu &&
      data.sleeping !== 'true' && !data.action && (!data.reaction || data.reaction === 'idle');
    const next = idle.step(dt * (settings.animationMode === 'low' ? .8 : 1), eligible);
    if (next.name !== event.name) {
      if (next.name) {
        data.ambient = next.name;
        direction = Math.random() < .5 ? -1 : 1;
      } else delete data.ambient;
    }
    event = next;
  }
  function applyPose() {
    const data = root.dataset;
    const asleep = data.sleeping === 'true';
    const frozen = reduced() || asleep || paused();
    const named = poseIntent(data,'', frozen);
    const name = poseIntent(data,event.name,frozen);
    const id = frozen ? 'frozen' : [name, data.reaction || '', serial].join('/');
    if (id !== last) {
      initial = cache;
      from = { ...stage };
      duration = from.arm > .05 ? .39 : name === 'Blink' ? .093 : .16;
      if (asleep || reduced()) duration = .001;
      enter = clock;
      last = id;
    }
    const t = clock - enter;
    const blend = between(t, 0, duration);
    const values = {};
    for (const ch of channels) values[ch] = core.getParameterValueById('Param' + ch);
    const p = frozen ? zeros : choreograph(name, event.name && !named ? event.time : t, form, values, name==='land'?settling:name==='tapLook'?userSide:direction);
    if (!frozen && !name && data.reaction === 'complete' && data.feedback==='nod') {
      p.smile = .43 * between(t,0,.28);
      p.blush = .32 * between(t,0,.28);
    }
    if (!frozen && !name && data.reaction === 'thinking') {
      p.roll = (form === 'heart-demon' ? -1 : 1) * 1.38 * between(t,0,.3);
      p.lift = 1.5 * between(t,0,.32);
    }
    if (!frozen && name === 'body') {
      p.roll = (form === 'heart-demon' ? -1 : 1) * 2.5 * bob(t,0,.27,.71);
      p.lift = -3.2 * bob(t,0,.22,.63);
    }
    if (!frozen && initial && blend < 1) {
      for (const ch of channels) values[ch] = lerp(initial[ch], values[ch], blend);
    }
    // Do not let the SDK's per-eye fallback make one eyelid lag after an
    // interrupted gesture. Both eyes share a single lid-open channel.
    values.EyeROpen = values.EyeLOpen = clamp((values.EyeLOpen + values.EyeROpen) * .5);
    for (const ch of channels) core.setParameterValueById('Param' + ch, values[ch]);
    cache = values;
    for (const key of poseKeys) {
      stage[key] = frozen ? 0 : blend < 1 ? lerp(from[key],p[key],blend) : p[key];
    }
  }
  rig.on('beforeModelUpdate',applyPose);
  return {
    tick, mark, handoff, land, setTapSide,
    dispose() {
      handoff();
      rig.off('beforeModelUpdate',applyPose);
      if (core.update === renderFace) core.update = originalUpdate;
      ornaments.dispose();
      seam.dispose();
    },
  };
}


// Locate a pixel on a deforming Cubism mesh by barycentric coordinates. This
// keeps the mouth pinned to the skin (the export baked a closed mouth into it)
// and the moving sleeve bound to its actual shoulder under every head pose.
function anchorAt(core, id, x, y) {
  const index = core.getDrawableIndex(id);
  const source = core.getDrawableVertices(index);
  const indices = core.getDrawableVertexIndices(index);
  const X = k => 305 + 610 * source[2*k];
  const Y = k => 443.5 - 610 * source[2*k+1];
  let best, bestScore = Infinity;
  for (let n=0; n<indices.length; n+=3) {
    const a=indices[n], b=indices[n+1], c=indices[n+2];
    const x0=X(a), y0=Y(a), ux=X(b)-x0, uy=Y(b)-y0, vx=X(c)-x0, vy=Y(c)-y0;
    const det = ux*vy - uy*vx;
    if (Math.abs(det) < .001) continue;
    const u=((x-x0)*vy-(y-y0)*vx)/det, v=((y-y0)*ux-(x-x0)*uy)/det;
    const w=1-u-v;
    const score = Math.max(0,-u,-v,-w);
    if (score < bestScore) { best={a,b,c,u,v,w}; bestScore=score; }
    if (score < .000001) break;
  }
  if (!best || bestScore > .5) return () => [x,y];
  const { a,b,c,u,v,w }=best;
  return () => {
    const data=core.getDrawableVertices(index);
    const f = d => data[2*a+d]*w + data[2*b+d]*u + data[2*c+d]*v;
    return [305+610*f(0), 443.5-610*f(1)];
  };
}

// Local, high-resolution vector fittings. Each texture is created once and
// reused by the renderer; no per-frame image reads, WebM or sprite sequences.
function makePiece(PIXI, parent, bounds, draw, density=3) {
  const [x,y,w,h]=bounds;
  const surface=document.createElement('canvas');
  surface.width=w*density; surface.height=h*density;
  const g=surface.getContext('2d');
  g.scale(density,density); g.translate(-x,-y);
  g.lineJoin='round'; g.lineCap='round';
  const path=(d,fill,stroke,width=1.7)=>{
    const shape=new Path2D(d);
    if(fill){g.fillStyle=fill; g.fill(shape);}
    if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke(shape);}
  };
  const grad=(a,b,c,d,...stops)=>{
    const value=g.createLinearGradient(a,b,c,d);
    stops.forEach((color,i)=>value.addColorStop(i/(stops.length-1),color));
    return value;
  };
  draw(g,path,grad);
  const s=new PIXI.Sprite(PIXI.Texture.from(surface));
  s.anchor.set(-x/w,-y/h);s.scale.set(1/density);
  parent.addChild(s);
  return s;
}

function buildAttachments({app,model,form,stage}) {
  const PIXI=globalThis.PIXI;
  const core=model.internalModel.coreModel;
  const data=core._model?.canvasinfo;
  if(data?.CanvasWidth!==610 || data.CanvasHeight!==887 || core.getDrawableIndex('ArtMeshFace')<0){
    return {sync(){},dispose(){}};
  }
  const devil=form==='heart-demon', ice=form==='ephemeral';
  // Soft, fully interior underlays close the tiny translucent cut lines in
  // the source PSD. They sit behind all drawables, never over colored eyes,
  // the visible mouth, finger contours or the outer silhouette.
  const lining=new PIXI.Container();
  lining.visible=false;
  app.stage.addChildAt(lining,0);
  const hairShade=devil?'#302c6c':ice?'#c1c6e8':'#6b8ac6';
  makePiece(PIXI,lining,[143,365,361,315],(g,path,grad)=>{
    path('M208 394 Q289 359 445 396 L452 440 Q459 473 498 522 L485 614 Q453 660 377 657 L258 655 Q172 632 155 558 Q190 493 215 459Z',
      grad(187,404,450,654,hairShade,hairShade,devil?'#413b80':ice?'#c9ceea':'#7392d6'));
    path('M235 419 Q248 395 284 410 L392 404 Q427 416 425 451 L265 464Z',hairShade);
  },1);
  makePiece(PIXI,lining,[262,259,214,137],(g,path)=>{
    // The split between bangs and face can expose subpixel pinholes around
    // (311, 308). Backfill only the deep interior, under every native mesh.
    path('M268 280 Q345 265 424 280 L422 348 Q339 360 268 345Z','#f9dfd7');
    path('M401 292 Q468 286 465 345 Q458 388 404 385Z','#f9dfd7');
  },1);
  const stageLayer=new PIXI.Container();
  stageLayer.visible=false;
  stageLayer.interactiveChildren=false;
  app.stage.addChild(stageLayer);
  const faceLayer=new PIXI.Container();
  stageLayer.addChild(faceLayer);
  const petalLayer=new PIXI.Container();
  petalLayer.visible=false;
  app.stage.addChild(petalLayer);
  const petal=makePiece(PIXI,petalLayer,[-12,-16,24,32],(g,path,grad)=>{
    const shape='M0 14 C-8 8 -12 -5 -5 -12 C-2 -14 0 -11 1 -8 C5 -13 10 -9 9 -3 C8 4 5 10 0 14Z';
    path(shape,grad(0,-10,0,12, ice?'#f3fcff':'#fff1e5',ice?'#d0edfc':'#f1b1b9',ice?'#99baca':'#b97089'),ice?'#a1c2d4':'#b6798b',1.1);
    path('M0 13Q1 4 -1 0',null,'#fffdf1',.8);
  },3);
  const sparks=Array.from({length:3},()=>new PIXI.Graphics().beginFill(0xe0f7ff).drawCircle(0,0,1.65).endFill());
  for(const spark of sparks)petalLayer.addChild(spark);
  const mouthX=devil?334.7:ice?334.9:335.2;
  const mouthY=devil?380.1:ice?381.8:383.8;
  const left=anchorAt(core,'ArtMeshFace',mouthX-10,mouthY);
  const right=anchorAt(core,'ArtMeshFace',mouthX+10,mouthY);
  const cheeks=[anchorAt(core,'ArtMeshFace',257,376),anchorAt(core,'ArtMeshFace',409,374)];
  const cheekSprites=cheeks.map(()=>makePiece(PIXI,stageLayer,[-34,-13,68,26],(g,path)=>{
    g.save(); g.scale(1,.39);
    const flush=g.createRadialGradient(0,0,2,0,0,33);
    flush.addColorStop(0,'rgba(255,113,122,.49)');
    flush.addColorStop(.58,'rgba(255,135,153,.29)');
    flush.addColorStop(1,'rgba(255,141,166,0)');
    g.fillStyle=flush;g.fillRect(-34,-34,68,68);g.restore();
    path('M-11 3l3 -6 M-3 3L0 -3 M5 3L8 -3',null,'rgba(220,108,127,.50)',1.3);
  },2));
  // The neutral lip is actually on ArtMeshFace. Retain that stroke as the
  // upper edge. A short crescent of muted colour opens below it, not a white
  // teeth bar, extra jaw or a separate sticker flying away from the chin.
  const mouth=makePiece(PIXI,faceLayer,[-17,-5,34,20],(g,path,grad)=>{
    const ink=devil?'#79344b':ice?'#87495e':'#854153';
    const top=devil?'M-10.1 .1 Q.2 3.4 10.1 .1':ice?'M-9 .4 Q0 1 9 .4':'M-9.4 .3 Q0 2 9.4 .3';
    const bowl=top+(devil?' C8.7 10 -7.9 11 -10.1 .1Z':ice?' C7.5 9 -7.5 9 -9 .4Z':' C7.4 10.6 -7.4 10.6 -9.4 .3Z');
    path(bowl,grad(0,1,0,9,ink,'#a85667','#db8e91'),ink,1.45);
    g.save();g.clip(new Path2D(bowl));
    path('M-8 9 Q-1 4.7 7 7.6 L7 11 L-7 11Z','rgba(250,172,168,.66)');
    g.restore();
  },4);


  const smile=makePiece(PIXI,faceLayer,[-17,-5,34,14],(g,path)=>{
    path(devil?'M-12 -1Q-1 6 12 -1':ice?'M-10 -.4 Q0 4.6 10 -.4':'M-10 -.4 Q0 5.5 10 -.4',
      devil?'#7f3249':'#935365',devil?'#70273f':'#834352',1.6);
  },4);
  const arm=buildSleeve(PIXI,stageLayer,core,form,model.textures[0].baseTexture.resource.source);
  function sync() {
    const showLip=stage.lip>.016, showSmile=stage.smile>.02 && !showLip;
    const showBlush=stage.blush>.01;
    const used=showLip||showSmile||showBlush||stage.arm>.001;
    petalLayer.visible=stage.flower>.008;
    if(petalLayer.visible){
      const t=stage.petal;
      const x=530-Math.sin(t*2.5)*38+Math.sin(t*14)*8,y=142+362*t;
      petalLayer.scale.copyFrom(model.scale);
      petalLayer.position.set(model.position.x-305*model.scale.x,model.position.y-443.5*model.scale.y);
      const dissolve=ice?between(t,.65,.91):0;
      petal.position.set(x,y);
      petal.rotation=t*5.3+Math.sin(t*11)*.32;
      petal.alpha=stage.flower*(1-dissolve);
      for(const [i,spark] of sparks.entries()){
        const n=i-1;
        spark.position.set(x+n*(5+dissolve*22),y-6-i*4-dissolve*13);
        spark.alpha=ice?dissolve*stage.flower*(1-t):0;
      }
    }
    lining.scale.copyFrom(model.scale);
    lining.position.set(model.position.x-305*model.scale.x,model.position.y-443.5*model.scale.y);
    lining.visible=true;
    lining.updateTransform();
    stageLayer.visible=used;
    arm.sync(stage);
    if(!used)return;
    stageLayer.scale.copyFrom(model.scale);
    stageLayer.position.set(model.position.x-305*model.scale.x,model.position.y-443.5*model.scale.y);
    const [lx,ly]=left(),[rx,ry]=right();
    faceLayer.position.set((lx+rx)/2,(ly+ry)/2);
    faceLayer.rotation=Math.atan2(ry-ly,rx-lx);
    faceLayer.scale.x=clamp(Math.hypot(rx-lx,ry-ly)/20,.9,1.14);
    mouth.visible=showLip;
    mouth.scale.y=(.14+.94*Math.pow(stage.lip,.83))/4;
    mouth.alpha=between(stage.lip,.012,.19);
    smile.visible=showSmile;smile.alpha=stage.smile;
    cheekSprites.forEach((s,i)=>{
      s.visible=showBlush; s.alpha=stage.blush*(devil&&i===1?.28:.87);
      if(showBlush){const [x,y]=cheeks[i]();s.position.set(x,y);s.rotation=faceLayer.rotation;}
    });
    stageLayer.updateTransform();
  }
  function dispose(){
    arm.dispose();
    app.stage.removeChild(lining);
    lining.destroy({children:true,texture:true,baseTexture:true});
    app.stage.removeChild(stageLayer);
    stageLayer.destroy({children:true,texture:true,baseTexture:true});
    app.stage.removeChild(petalLayer);
    petalLayer.destroy({children:true,texture:true,baseTexture:true});
  }
  return {sync,dispose};
}


// The source has a separate left palm but the cuff shares dress pixels and
// has a hole cut through the hair. Lifting those two raw drawables alone
// exposes a transparent second hand. An underpainting closes that negative
// space, then a three-link rig moves shoulder, bell cuff and palm in sequence.
// Only this short gesture replaces the palm; at rest the original art is used.
function buildSleeve(PIXI, parent, core, form, atlas) {
  const devil=form==='heart-demon', ice=form==='ephemeral';
  const hair=devil?['#221e55','#292765','#39377c','#494892','#57529a']
    :ice?['#a69fc8','#c1c2e6','#d8dcf7','#e3ecff','#eef7ff']
    :['#4b639f','#526eb1','#6687cd','#80a0e4','#92bcf3'];
  const silk=devil?['#8581ac','#c6c0dd','#eeeafb','#fff9ff']
    :ice?['#817f9d','#c9cfe2','#f2f4fb','#fffdfc']
    :['#8586a9','#c4c8da','#f5f7fc','#fffffd'];
  const edge=devil?'#43335f':ice?'#655d78':'#564a6a';
  // In the exported model the flower is already part of the cuff island.
  const shoulder=anchorAt(core,'ArtMeshTopwearL',410,485);
  const palmIndex=core.getDrawableIndex('ArtMeshHandwearL');
  const oldOpacity=core.getDrawableOpacity;
  let replacing=false;
  function opacity(i) { return replacing && i===palmIndex ? 0 : oldOpacity.call(core,i); }
  core.getDrawableOpacity=opacity;
  const group=new PIXI.Container();
  parent.addChild(group);
  const staticLayer=makePiece(PIXI,group,[-35,-18,145,169],(g,path,grad)=>{
    g.save(); g.translate(-410,-485);
    // Hair shadows and costume seam behind the lifted wrist, in painting space.
    const outline='M390 488 Q398 477 412 480 Q438 485 448 504 Q474 523 514 551 L514 617 Q477 633 434 616 L414 584 Q398 556 390 551 Q399 529 382 505Z';
    const light = devil ? '#6866b6' : ice ? '#e4ecff' : '#b5d1fa';
    path(outline,grad(399,527,496,586,hair[1],hair[2],hair[3],hair[3]));
    g.save();g.clip(new Path2D(outline));
    path('M396 493 C445 519 450 571 525 572 Q495 560 514 518 L425 468Z',
      grad(407,476,495,554,hair[2],hair[3],light));
    path('M406 512 C456 534 460 553 513 560 C470 563 446 523 406 512Z',
      grad(410,490,484,560,hair[1],hair[3],hair[4]));
    path('M402 542 Q449 577 493 630 L470 628 Q445 590 401 553Z',
      grad(406,530,472,609,hair[1],hair[1],hair[2]));
    path('M456 565 Q476 580 512 579 Q480 584 456 565Z',hair[2]);
    g.restore();
    // Feather only the side that meets the unobstructed locks of hair.
    g.save();g.globalCompositeOperation='destination-in';
    const fade = g.createLinearGradient(479,0,510,0);
    fade.addColorStop(0,'white'); fade.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=fade;g.fillRect(370,450,160,200);
    const fall = g.createLinearGradient(0,609,0,629);
    fall.addColorStop(0,'white');fall.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=fall;g.fillRect(370,450,160,200);g.restore();
    path('M389 545 Q397 545 407 558 L438 613 Q426 620 417 611 L394 570Z',
      grad(393,549,431,608,silk[1],silk[3],silk[2]),edge,1.6);
    path('M394 550 L429 609 Q412 597 405 583Z',silk[1]);
    g.restore();
  },2);
  // Recover the UV-to-painting transform from the actual isolated atlas
  // islands. All three v2 forms use an axis-aligned island, but not the same
  // top-left coordinate, so using fixed offsets would sample the wrong arm.
  function island(id) {
    const index=core.getDrawableIndex(id);
    const v=core.getDrawableVertices(index),uv=core.getDrawableVertexUvs(index);
    let u0=Infinity,v0=Infinity,x0=Infinity,y0=Infinity,u1=-Infinity,v1=-Infinity,x1=-Infinity,y1=-Infinity;
    for(let i=0;i<v.length;i+=2){
      const x=305+610*v[i],y=443.5-610*v[i+1],u=uv[i]*atlas.width,t=(1-uv[i+1])*atlas.height;
      u0=Math.min(u0,u); u1=Math.max(u1,u); v0=Math.min(v0,t); v1=Math.max(v1,t);
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
    }
    return (g,clip)=>{
      g.save();g.clip(new Path2D(clip));
      g.drawImage(atlas,u0,v0,u1-u0,v1-v0,x0,y0,x1-x0,y1-y0);g.restore();
    };
  }
  const cloth=island('ArtMeshTopwearL');
  const hand=island('ArtMeshHandwearL');
  const upperSkin=makePiece(PIXI,group,[-24,-11,55,46],(g,path,grad)=>{
    path('M-18 2 Q-18 -9 -7 -6 Q9 -1 16 14 L6 23 Q-6 23 -15 17Z',
      grad(-15,-4,4,20,'#f1aaa4','#ffdad0','#ffebe4'),edge,1.8);
  },2);
  const upper=new PIXI.Container();
  group.addChild(upper);
  const elbow=new PIXI.Container(); upper.addChild(elbow);
  elbow.position.set(4,40);
  const wrist=new PIXI.Container();elbow.addChild(wrist);
  wrist.position.set(29,42);
  // Match the resting hand's broad silhouette. A single convex palm and
  // round thumb meet one continuous wrist; the fingers are only short, soft
  // folds. No narrow spikes, dark zigzag outline or drawn-on fingernails.
  // Both the original island and the new palm ride this one wrist.
  // Keep the original silhouette until the cuff has covered the wrist seam.
  const restHand=makePiece(PIXI,wrist,[-25,-24,71,70],g=>{
    g.save();g.translate(-443,-567);
    hand(g,'M420 550 H483 V611 H420Z');
    g.restore();
  },2);
  // A hand-drawn rolled note behind the fingers, on the real wrist node.
  const scroll=form!=='base'?null:makePiece(PIXI,wrist,[-54,-37,105,78],(g,path,grad)=>{
    g.rotate(-.42);
    path('M-37 -4 Q-42 -6 -41 -16 Q-40 -21 -36 -20 L34 -20 Q39 -20 42 -12 L42 8 Q40 13 34 13 L-36 13 Q-41 12 -41 4 Q-41 -2 -37 -4Z',
      grad(-15,-22,-13,15,'#f8f1d8','#edd79d','#c9a56b','#a27941'),'#7c613e',2.6);
    path('M33 -17 Q36 -16 36 -9 L36 6 Q35 11 32 10 M-33 -17 Q-37 -17 -37 -8 L-37 6 Q-37 11 -32 11',
      null,'#ad8e52',2.4);
    path('M21 -20 L27 -20 L26 13 L20 13Z','#486f67','#365c56',1.4);
  },2);
  if(scroll)scroll.visible=false;
  const palm=makePiece(PIXI,wrist,[-25,-24,71,70],(g,path,grad)=>{
    const outline='M-13 -15 C-15 -5 -19 4 -14 15 C-12 21 -8 30 -3 33 C-1 35 2 35 4 33 Q5 31 5 29 Q12 34 18 34 C24 34 30 30 31 24 C32 19 27 16 22 13 C15 8 11 1 11 -15Z';
    const skin=grad(-7,-10,8,32,devil?'#dd9da5':'#e9aaa3','#ffdbcf','#ffede3','#ffe0d2');
    path(outline,skin);
    // Reuse only the central skin texels: the exported island includes
    // sharp fragments of the old cuff right along the finger boundary.
    g.save();g.clip(new Path2D(outline));g.globalAlpha=.29;
    g.translate(-443,-567);
    hand(g,'M436 579 Q445 573 457 583 Q464 589 462 594 Q454 596 443 589Z');
    g.restore();
    path(outline,null,devil?'#87546b':'#966672',1.75);
    path('M5 29 Q3 26.4 2.5 24.3',null,'rgba(173,91,95,.58)',1.25);
    path('M20.5 33.1 Q18.9 30.1 15.7 28 M27 30.5 Q25.6 27.3 22 25.3',
      null,'rgba(186,94,103,.57)',1.4);
  },3);


  // The exported sleeve includes the skirt tip on its left, so isolate only
  // the cuff. The original hem stays attached to the dress under the arm.
  const sleeve=makePiece(PIXI,upper,[-32,-16,111,129],(g,path,grad)=>{
    g.save();g.translate(-410,-485);
    const cuff='M390 491 Q403 475 412 484 Q424 501 434 521 L475 547 Q481 550 477 556 Q469 571 457 576 C448 574 442 567 436 571 Q428 582 420 584 Q402 568 393 549 Q387 533 390 491Z';
    path(cuff,grad(391,509,438,553,silk[1],silk[2],silk[3]));
    cloth(g,cuff);
    path(cuff,null,edge,1.6);
    path('M439 569 Q463 578 477 554 Q469 571 457 576 Q447 574 439 569Z',grad(439,567,454,576,silk[1],silk[0]),edge,1);
    g.restore();
  },2);
  // Bend a dense rectangular cuff mesh continuously across the elbow.
  // Its deformed wrist endpoint uses the same two-link transform as the hand.
  const fabric=new PIXI.SimplePlane(sleeve.texture,13,25);
  upper.removeChild(sleeve);
  sleeve.destroy();
  upper.addChild(fabric);
  const verts=fabric.geometry.getBuffer('aVertexPosition');
  const rest=new Float32Array(verts.data.length);
  for(let i=0;i<rest.length;i+=2){
    rest[i]=verts.data[i]*.5-32;rest[i+1]=verts.data[i+1]*.5-16;
  }
  const rosette=makePiece(PIXI,group,[-28,-20,66,55],(g,path)=>{
    g.translate(-410,-485);
    cloth(g,'M390 471 H428 V488 L416 492 L423 515 L406 513 L408 491 L390 500Z');
  },2);
  function sync(p) {
    const amount=clamp(p.arm);
    replacing=amount>.002;
    group.visible=replacing;
    if(!group.visible)return;
    const [x,y]=shoulder();
    group.position.set(x,y);
    // Use extension, not wall time: the same handoff runs backwards if
    // a reaction, drag or stop command interrupts the first part of a wave.
    const exchange=between(amount,.002,.114);
    group.rotation=p.roll*Math.PI/180*.61*exchange;
    staticLayer.rotation=-group.rotation*.18;
    const k=between(amount,.005,.998);
    staticLayer.alpha=exchange;
    upperSkin.alpha=rosette.alpha=exchange;
    fabric.alpha=between(amount,.004,.055);
    restHand.alpha=1-between(amount,.095,.148);
    palm.alpha=between(amount,.072,.116);
    palm.y=4.9*(1-between(amount,.12,.66));
    const a=(-61*k+4.2*p.wrist)*Math.PI/180;
    const b=(-43*k+10.5*p.wrist)*Math.PI/180;
    upper.rotation=a; elbow.rotation=b;
    wrist.rotation=(-8*k+16*p.wrist)*Math.PI/180;
    if(scroll){
      scroll.visible=p.prop>.018&&amount>.16;
      scroll.alpha=Math.min(1,Math.max(0,p.prop)*1.12);
      scroll.position.set(11,17);
    }
    // Bound the angular derivative so even the outermost triangles stay
    // positive at maximum flex: 1 - |b| * 75 / 82 > 0. A short smoothstep
    // here would fold the outside of the bell sleeve back over itself.
    for(let i=0;i<rest.length;i+=2){
      const dx=rest[i]-4,dy=rest[i+1]-40;
      const bend=b*clamp(rest[i+1]/82);
      const c=Math.cos(bend),s=Math.sin(bend);
      verts.data[i]=4+dx*c-dy*s;
      verts.data[i+1]=40+dx*s+dy*c;
    }
    verts.update();
  }
  return {sync,dispose(){if(core.getDrawableOpacity===opacity)core.getDrawableOpacity=oldOpacity;}};
}

// The v2 face contains two pink lid bands and pale lower rims beneath the
// moving eyes. Blend those areas into nearby skin once, before GPU upload.
export function harmonizeEyelids(model) {
  const core = model.internalModel.coreModel;
  const face = core.getDrawableIndex('ArtMeshFace');
  const atlas = model.textures[0];
  const source = atlas.baseTexture.resource.source;
  if (face < 0 || source.width !== 1024 || source.height !== 1024) return;
  const uv = core.getDrawableVertexUvs(face);
  const xs = [], ys = [];
  for (let i = 0; i < uv.length; i += 2) {
    xs.push(uv[i] * source.width);
    ys.push((1 - uv[i + 1]) * source.height);
  }
  const left = Math.floor(Math.min(...xs));
  const top = Math.floor(Math.min(...ys));
  const width = Math.ceil(Math.max(...xs)) - left;
  const height = Math.ceil(Math.max(...ys)) - top;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0);
  const facePixels = ctx.getImageData(left, top, width, height);
  const data = facePixels.data;
  const nose = 4 * (Math.round(height * .7) * width + Math.round(width * .54));
  const skin = data.slice(nose, nose + 3);
  const clamp = value => Math.min(1, Math.max(0, value));
  for (let y = 0; y < height; y++) {
    const v = y / height;
    const band = clamp((.095 - Math.abs(v - .55)) / .035);
    const rim = clamp((.064 - Math.abs(v - .764)) / .035);
    if (!band && !rim) continue;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const offset = 4 * (y * width + x);
      const red = data[offset], green = data[offset + 1], blue = data[offset + 2];
      if (!data[offset + 3]) continue;
      const distance = Math.min(Math.abs(u - .30), Math.abs(u - .864));
      // Keep hair, brows and the demon's cheek marking outside the blend.
      const upper = band * clamp((red - 234) / 12) * clamp((green - 186) / 18)
        * clamp((red - blue - 4) / 10);
      const lower = rim * clamp((.167 - distance) / .045)
        * clamp((red - 155) / 40) * clamp((green - 153) / 35);
      const weight = Math.max(upper, lower);
      for (let channel = 0; channel < 3; channel++) {
        data[offset + channel] += weight * (skin[channel] - data[offset + channel]);
      }
    }
  }
  ctx.putImageData(facePixels, left, top);
  model.textures[0] = globalThis.PIXI.Texture.from(canvas);
  atlas.destroy(true);
}
