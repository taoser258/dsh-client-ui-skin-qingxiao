import { durations, harmonizeEyelids, installPerformance } from '/qx-pet/assets/motion-studio.js';

const names = { base: '基础形态', 'heart-demon': '心魔', ephemeral: '昙体仙身' };
const $ = id => document.getElementById(id);

async function loadRuntime() {
  for (const vendor of ['pixi-6.5.10.min.js', 'live2dcubismcore.min.js', 'pixi-live2d-display-0.4.0.min.js']) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => reject(Error('Preview runtime unavailable'));
      script.src = '/qx-pet/assets/vendor/' + vendor;
      document.head.append(script);
    });
  }
  return globalThis.PIXI;
}

export function createPreview() {
  const host = $('preview');
  const art = $('landscape');
  const gestures = Array.from(document.querySelectorAll('[data-motion]'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const cache = new Map();
  let renderer, runtime, current, loading, frameId, previous = 0;
  let settings = {}, paintKey, active = true;
  const dpi = () => Math.min(devicePixelRatio, 2);
  const paused = () => !active || document.hidden || !host.clientWidth;

  function reflect() {
    const disabled = !current || !!loading || reduced.matches;
    host.disabled = disabled;
    $('gestures').disabled = disabled;
    $('motion-note').textContent = reduced.matches ? '系统已开启减少动态效果' : '';
    $('motion-note').hidden = !reduced.matches;
    const motion = current?.root.dataset.preview || '';
    if (motion) host.dataset.motion = motion;
    else delete host.dataset.motion;
    for (const control of gestures) control.setAttribute('aria-pressed', String(control.dataset.motion === motion));
  }
  function stop(view) {
    view.performer.handoff();
    const { motionManager, coreModel: core } = view.model.internalModel;
    motionManager.stopAllMotions();
    // Cubism keeps the last saved parameter set. Idle animates only breath
    // and lids, so an interrupted Talk/Thinking would otherwise keep a
    // half-open mouth or a tilted head, even after changing forms.
    core.loadParameters();
    for (const id of view.resetIds) {
      core.setParameterValueById(id, core.getParameterDefaultValue(core.getParameterIndex(id)));
    }
    core.saveParameters();
  }
  function rest(view) {
    if (!view) return;
    stop(view);
    delete view.root.dataset.action;
    delete view.root.dataset.preview;
    view.remaining = 0;
    void view.model.motion('Idle', 0);
    reflect();
  }
  function play(group) {
    if (!current || reduced.matches || loading || paused()) return;
    const view = current;
    stop(view);
    view.performer.mark();
    view.root.dataset.action = group === 'head' ? 'head' : 'preview';
    view.root.dataset.preview = group;
    view.remaining = durations[group] || ({ base: 1670, 'heart-demon': 1470, ephemeral: 1870 })[view.form];
    void view.model.motion(group === 'head' ? 'Idle' : group, 0);
    reflect();
  }
  function render(delta) {
    if (!current || paused()) return;
    const { model, stage, performer } = current;
    if (current.remaining > 0 && (current.remaining -= delta) <= 0) rest(current);
    performer.tick(delta);
    model.update(delta);
    renderer.render(stage);
  }
  function tick(now) {
    frameId = 0;
    if (!current || reduced.matches || paused()) return;
    const interval = settings.animationMode === 'low' ? 1000 / 15 : 1000 / 30;
    if (now - previous >= interval - .6) {
      const delta = previous ? Math.min(85, now - previous) : 16;
      previous = now;
      render(delta);
    }
    frameId = requestAnimationFrame(tick);
  }
  function layout() {
    cancelAnimationFrame(frameId);
    // The painting is static. Resize the CSS box, not every ink stroke,
    // when the user drags the window edge across a monitor.
    if (art.clientWidth && settings.form && paintKey !== settings.form) {
      paint(art, settings.form);
      paintKey = settings.form;
    }
    if (paused() || !settings.form) return;
    if (current?.form !== settings.form && loading !== settings.form) void change(settings.form);
    if (!current) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (renderer.width !== Math.round(w * dpi()) || renderer.height !== Math.round(h * dpi())) {
      renderer.resolution = dpi();
      renderer.resize(w, h);
    }
    // Size changes remain legible at both ends of the 120–400 px range.
    const fit = Math.min((w - 8) / 610, (h - 8) / 887);
    const ratio = .72 + .28 * Math.sqrt((settings.height - 120) / 280);
    current.model.scale.set(fit * ratio);
    current.model.position.set(w / 2, h * .51);
    renderer.view.style.opacity = String(settings.opacity / 100);
    render(1);
    previous = 0;
    if (!reduced.matches) frameId = requestAnimationFrame(tick);
  }
  async function getView(form) {
    const PIXI = await (runtime ||= loadRuntime());
    if (!renderer) {
      renderer = new PIXI.Renderer({
        width: 1, height: 1, backgroundAlpha: 0, antialias: true,
        resolution: dpi(), autoDensity: true, preserveDrawingBuffer: true,
      });
      host.prepend(renderer.view);
    }
    const path = '/qx-pet/assets/model/v2/' + form + '/qingxiao-' + form + '-production-v01-610.model3.json';
    const model = await PIXI.live2d.Live2DModel.from(path, {
      autoInteract: false, autoUpdate: false, motionPreload: 'ALL',
    });
    harmonizeEyelids(model);
    model.internalModel.breath?.setParameters([]);
    model.anchor.set(.5);
    const stage = new PIXI.Container();
    stage.addChild(model);
    const root = document.createElement('span');
    root.dataset.form = form;
    const performer = installPerformance({
      app: { stage }, model, root, settings, reduced: () => reduced.matches, paused,
      // This is a local audition, not the host: no automatic waves, gaze
      // polling, sound, DSH state subscriptions or writes on this page.
      isQuiet: () => true, occupied: () => true,
    });
    const resetIds = Array.from(model.internalModel.coreModel._model.parameters.ids)
      .filter(id => /^Param(?:Angle|BodyAngle|Mouth|Brow|Eye)/.test(id));
    return { form, model, stage, performer, root, resetIds, remaining: 0 };
  }
  async function change(form) {
    loading = form;
    host.setAttribute('aria-busy', 'true');
    reflect();
    try {
      if (!cache.has(form)) cache.set(form, getView(form));
      const view = await cache.get(form);
      if (!active || settings.form !== form) return;
      if (current?.remaining) rest(current);
      current = view;
      loading = null;
      host.dataset.form = form;
      $('loading').hidden = true;
      rest(current);
      layout();
    } catch (error) {
      cache.delete(form);
      if (!active || settings.form !== form) return;
      console.error('无法载入形态预览', error);
      current = null;
      loading = null;
      delete host.dataset.form;
      if (renderer) renderer.view.style.opacity = '0';
      $('loading').hidden = false;
      $('loading').textContent = '预览不可用';
    } finally {
      if (settings.form === form) {
        host.removeAttribute('aria-busy');
        reflect();
      }
    }
  }
  host.addEventListener('click', () => play('Greeting'));
  for (const button of gestures) button.addEventListener('click', () => play(button.dataset.motion));
  const resize = new ResizeObserver(layout);
  resize.observe(host);
  window.addEventListener('resize', layout);
  document.addEventListener('visibilitychange', layout);
  reduced.addEventListener('change', () => {
    if (current?.remaining) rest(current);
    reflect();
    layout();
  });
  window.addEventListener('pagehide', () => {
    active = false;
    resize.disconnect();
    cancelAnimationFrame(frameId);
    for (const pending of cache.values()) {
      void pending.then(view => {
        view.performer.dispose();
        view.stage.destroy({ children: true, texture: true, baseTexture: true });
      }).catch(() => {});
    }
    renderer?.destroy(true);
  }, { once: true });
  reflect();
  return {
    update(next) {
      Object.assign(settings, next);
      // A→B→A before loading finishes must not leave the buttons disabled.
      if (loading && current?.form === next.form) {
        loading = null;
        host.removeAttribute('aria-busy');
        reflect();
      }
      document.body.dataset.form = next.form;
      $('form-name').textContent = names[next.form];
      layout();
    },
  };
}

// A small painted stage, not a downloaded background. The clouds, water,
// ridge washes, pines and pavilion are built once per form. Everything is in
// the same 360 x 620 coordinate system as the character's standing plane.
const gardens = {
  base: {
    sky:['#86bac6','#eff7e8','#fff1d0'], haze:'#f6f9ed', glow:'#ffddb2', light:'#fff7df',
    far:'#97bdc1', mid:'#568b95', night:'#24586a', ink:'#133e4e', reed:'#317474',
    water:['#d1eee8','#78b8b4','#26727c','#0c3b4b'], petal:'#fff6da', bud:'#b8884a',
  },
  'heart-demon': {
    sky:['#3b355e','#9a82ae','#f6b29f'], haze:'#e1cae4', glow:'#f69580', light:'#ffe6c8',
    far:'#b28fa9', mid:'#816c9c', night:'#42355e', ink:'#281f42', reed:'#89485f',
    water:['#edc8db','#b086ae','#684f83','#2b1e49'], petal:'#ff806c', bud:'#f1b588',
  },
  ephemeral: {
    sky:['#89a8d2','#d9e8fc','#f0f7ff'], haze:'#edf6ff', glow:'#d8e9ff', light:'#fffbea',
    far:'#afc3e7', mid:'#7898bd', night:'#486992', ink:'#223c61', reed:'#7095be',
    water:['#e7faff','#acd6ee','#6294b6','#1c385e'], petal:'#f6fcff', bud:'#c6a77e',
  },
};

function paint(canvas, form) {
  const c = gardens[form];
  const autumn = form === 'heart-demon', snow = form === 'ephemeral';
  const scale = 3;
  canvas.width = 360 * scale;
  canvas.height = 620 * scale;
  const g = canvas.getContext('2d', { alpha:false });
  g.scale(scale, scale);
  let seed = 0x4be0923;
  const rand = (n = 1) => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296) * n;
  function ramp(y1,y2,...colors) {
    const grad = g.createLinearGradient(0,y1,0,y2);
    colors.forEach((color,i) => grad.addColorStop(i/(colors.length-1),color));
    return grad;
  }
  function wash(x,y,w,h,color,a = 1) {
    g.save();
    g.translate(x,y); g.scale(w,h); g.globalAlpha = a;
    const grad = g.createRadialGradient(0,0,0,0,0,1);
    grad.addColorStop(0,color);grad.addColorStop(1,color+'00');
    g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore();
  }
  function line(path,color,width = 1) {
    g.strokeStyle = color;g.lineWidth=width;g.stroke(typeof path==='string' ? new Path2D(path) : path);
  }
  function fill(path,color) {
    g.fillStyle=color;g.fill(typeof path==='string' ? new Path2D(path) : path);
  }
  function oval(x,y,w,h,angle,color) {
    g.beginPath();g.ellipse(x,y,w,h,angle,0,Math.PI*2);g.fillStyle=color;g.fill();
  }
  const yLake = 434;
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = ramp(0,219,...c.sky);g.fillRect(0,0,360,620);
  wash(70,80,160,176,c.haze,.56);
  const sun = autumn ? [235,95,44] : snow ? [226,84,40] : [232,96,36];
  const [mx,my,mr] = sun;
  wash(mx,my,mr*3,mr*3,c.glow,.91);
  oval(mx,my,mr,mr,0,c.light);
  if (autumn) {
    oval(mx+8,my-7,mr*.98,mr*.98,0,'#67537c');
    wash(mx-22,my+32,34,22,c.glow,.86);
  }
  for(let i=0;i<20;i++) {
    const x=rand(420)-26,y=rand(157)+19;
    wash(x,y,30+rand(135),2+rand(9),c.light,.12+rand(.31));
  }

  // A receding set of split rock planes. Passes are clipped to the ridge
  // silhouette so dry-brush streaks don't extend into the sky.
  function ridge(points, base, topColor, lowColor, roughness, opacity=1) {
    const nodes=[];
    const split=(x,y,u,v,t) => {
      if(u-x<1.6){nodes.push([x,y]);return}
      const a=(x+u)/2,b=(y+v)/2+(rand(2)-1)*Math.min(1,(u-x)/9)*t;
      split(x,y,a,b,t*.71);split(a,b,u,v,t*.71);
    };
    for(let i=1;i<points.length;i++)split(...points[i-1],...points[i],roughness);
    nodes.push(points.at(-1));
    const path=new Path2D();
    path.moveTo(...nodes[0]);for(const n of nodes)path.lineTo(...n);
    path.lineTo(nodes.at(-1)[0],base);path.lineTo(nodes[0][0],base);path.closePath();
    const peak=Math.min(...nodes.map(p=>p[1]));
    g.save();g.globalAlpha=opacity;
    fill(path,ramp(peak,base,topColor,lowColor,c.haze+'80'));
    g.clip(path);
    for(const [x,y] of nodes){
      const side=x<180?-1:1, run=6+rand(24), fall=(base-y)*(.15+rand(.95));
      const highlight=rand()>.43;
      g.globalAlpha=opacity*(.04+rand(highlight?.27:.18));
      const mark = new Path2D();
      mark.moveTo(x,y-.5);mark.lineTo(x+rand(8),y+rand(6));
      mark.quadraticCurveTo(x+side*run*.4,y+fall*.52,x+side*run,y+fall);
      mark.lineTo(x+side*run*.4,y+fall*.4);mark.closePath();
      fill(mark,highlight?c.haze:c.ink);
      if(rand()>.71) {
        const scratch=new Path2D();scratch.moveTo(x,y);
        scratch.lineTo(x+side*run*.3,y+fall*.4);scratch.lineTo(x+side*run*.13,y+fall*.84);
        line(scratch,highlight?c.light:c.ink,.5+rand(1.1));
      }
    }
    g.restore();
    if(snow){
      const crest=new Path2D();crest.moveTo(...nodes[0]);for(const n of nodes)crest.lineTo(...n);
      line(crest,'#f7fcffac',1.1);
    }
  }
  ridge([[-5,98],[18,124],[46,106],[69,142],[88,95],[103,98],[121,74],[141,109],[150,95],[166,136],[191,116],[203,126],[239,155],[269,110],[291,140],[329,86],[365,55]],255,c.far,c.haze,8,.78);
  ridge([[-4,132],[10,117],[20,127],[36,158],[52,139],[76,123],[101,183],[149,200],[167,173],[212,222],[241,161],[258,186],[298,110],[307,136],[316,124],[344,119],[364,144]],310,c.mid,c.far,11,.71);
  for(let i=0;i<17;i++)wash(rand(360),137+rand(120),40+rand(100),3+rand(18),c.haze,.26+rand(.6));

  function pine(x,y,s,mirror=1,color=c.ink) {
    g.save();g.translate(x,y);g.scale(s*mirror,s);
    fill('M-2 2 Q-2 -10 -10 -18 L-13 -29 Q-6 -17 3 -16 L11 -24 Q8 -16 0 -13 L2 1Z',color);
    for(const [u,v,r] of [[-12,-27,8],[8,-24,11],[-3,-34,12],[-21,-19,14],[14,-15,10]]){
      line('M0 -12 Q'+u+' '+(v+9)+' '+u+' '+v,color,1.1);
      for(let i=0;i<13;i++)oval(u+rand(2*r)-r,v+rand(3.5),1+rand(4.5),.8+rand(2.3),rand(.6)-.3,color);
      if(snow)oval(u,v,r*.8,1.2,0,c.light+'d8');
    }
    g.restore();
  }

  function pavilion(x,y,s) {
    g.save();g.translate(x,y);g.scale(s,s);
    fill('M-20 1L-11 -20H11L21 1Z',c.night);
    for(let i=0;i<3;i++){
      const h=-i*14, r=30-i*5;
      g.fillStyle=c.ink;g.fillRect(-r*.47,h-13,r*.94,13);
      for(let j=-2;j<=2;j++) {
        g.fillStyle=autumn?'#ffd8a0':c.light+'97';g.fillRect(j*4-1,h-10,2,6);
      }
      const roof=new Path2D();
      roof.moveTo(-r,h-17);roof.quadraticCurveTo(-r*.6,h-9,0,h-25);
      roof.quadraticCurveTo(r*.7,h-9,r,h-17);roof.quadraticCurveTo(r*.6,h-10,0,h-11);
      roof.quadraticCurveTo(-r*.64,h-10,-r,h-17);roof.closePath();
      fill(roof,c.ink);line(roof,snow?c.light:c.bud,.6);
    }
    fill('M-1 -50L0 -66L1 -50Z',c.ink);
    line('M-18 0 H18 M-19 3 H19',c.ink,2);
    if(autumn)wash(0,-10,22,9,c.glow,.65);
    g.restore();
  }

  ridge([[-12,189],[5,171],[18,183],[33,179],[47,184],[61,240],[78,256],[95,322],[147,352],[198,324],[267,284],[286,238],[298,233],[308,195],[321,188],[338,188],[357,157],[367,152]],386,c.night,c.mid,7,.93);
  pavilion(327,188,.69);
  pine(21,180,.49,-1,c.night);pine(39,181,.24,1,c.night);pine(307,206,.32,-1);
  for(let i=0;i<17;i++)wash(rand(380)-10,249+rand(96),23+rand(160),4+rand(18),c.haze,.34+rand(.54));
  for(const [x,y,w,n] of [[28,201,1.7,4],[306,228,2.1,6],[344,197,1.4,3]]) {
    for(let i=0;i<n;i++){
      g.fillStyle=ramp(y,y+130,c.haze+'00',c.haze+'ac',c.haze+'00');
      g.fillRect(x+rand(10),y+rand(28),rand(w),107+rand(57));
    }
  }

  ridge([[-7,272],[24,297],[37,335],[58,325],[84,372],[110,366],[136,407],[226,417],[275,386],[292,364],[314,361],[326,311],[365,281]],441,c.mid,c.night,6,.91);
  wash(165,326,154,186,c.haze,.96);wash(187,380,203,66,c.haze,.71);
  for(let k=0;k<2;k++){
    g.save();if(k){g.translate(360,0);g.scale(-1,1)}
    const y=k?360:386;
    for(let i=0;i<14;i++){const x=-7+rand(92);pine(x,y+x*.57+rand(7),.11+rand(.32),1,c.night)}
    ridge([[-4,y-8],[12,y+1],[41,y+20],[67,y+32],[92,y+41],[114,436]],444,c.night,c.ink,3);
    g.restore();
  }
  for(const [x,y,s] of [[154,103,.66],[174,84,.45],[182,96,.31]]) {
    g.save();g.translate(x,y);g.scale(s,s);
    fill('M-14 -6 Q-5 -5 0 0 Q4 -5 14 -4 Q6 -4 1 3 Q-3 -2 -14 -6Z',c.night);
    g.restore();
  }

  // Lake with a broken mirror of the actual skyline, moonlight and ripples.
  g.fillStyle=ramp(yLake,620,...c.water);g.fillRect(0,yLake,360,620-yLake);
  // Snapshot the band once. Sampling the same canvas repeatedly while
  // writing to it can force a GPU readback for every individual ripple.
  const band = document.createElement('canvas');
  band.width = canvas.width;
  band.height = 190 * scale;
  const start = yLake * scale - band.height;
  band.getContext('2d').drawImage(canvas,0,-start);
  g.save();g.globalAlpha=.18;
  for(let y=1;y<108;y+=2){
    const sy=Math.max(0,yLake-2-y*1.7);
    g.drawImage(band,0,sy*scale-start,360*scale,scale*2,rand(7)-3.5,yLake+y,360,2);
  }
  g.restore();
  wash(155,455,133,83,c.light,.4);wash(235,460,33,104,c.glow,.54);
  for(let i=0;i<780;i++){
    const x=rand(378)-9, y=yLake+rand(168);
    g.fillStyle=rand()>.45?c.light+'65':c.ink+'20';
    g.fillRect(x,y,1+rand(1)**3*33,.21+rand(.74));
  }
  for(let i=0;i<86;i++){
    const y=438+rand(98);
    g.fillStyle=c.light+'a7';g.fillRect(227+rand(34)-16,y,1+rand(14),.8);
  }
  for(const radius of [42,67,96,131]){
    g.beginPath();g.ellipse(180,492,radius,radius*.091,0,.24,2.8);
    g.strokeStyle='#fff9dacf';g.lineWidth=radius===67?1.3:.72;g.stroke();
  }
  g.fillStyle=ramp(490,602,c.ink+'00',c.ink+'32',c.ink+'ef');
  g.fillRect(0,490,360,130);

  // Ink boughs and plum blossoms are asymmetric to keep the live silhouette clear.
  function twig(x,y,s,rotation,flower) {
    g.save();g.translate(x,y);g.rotate(rotation);g.scale(s,s);
    const leaf = new Path2D('M0 0 Q2 -7 19 -13 Q11 -2 0 0Z');
    const bough = 'M-4 -5 Q24 4 39 15 L77 21 Q97 25 129 52 L96 32 L75 26 L38 19 L-5 2Z';
    fill(bough,c.ink);
    line('M32 15 Q55 26 63 59 M63 21 Q81 12 100 18 M99 33 Q113 31 119 38',c.ink,1.7);
    for(let i=0;i<14;i++){
      const u=rand(118),v=u*.34+rand(8)-3;
      g.save();g.translate(u,v);g.rotate(rand(2.65)-1.14);
      g.scale(.6+rand(1.3),.82+rand(.6));fill(leaf,i%3===0?c.ink:c.reed);g.restore();
    }
    for(const [u,v,t] of [[38,17,1.1],[53,45,.75],[67,23,.56],[96,16,.7],[112,40,.7],[119,38,.43]]){
      g.save();g.translate(u,v);g.rotate(rand(2));g.scale(t,t);
      for(let i=0;i<5;i++){
        g.rotate(1.2566);
        fill('M0 0 C-9 -3 -6 -12 0 -9 C6 -11 8 -3 0 0',flower);
        line('M0 0 L0 -5',c.bud,.47);
      }
      oval(0,0,2,2,0,c.bud);g.restore();
    }
    g.restore();
  }
  g.save();g.translate(360,0);g.scale(-1,1);twig(-9,12,.79,.22,c.petal);g.restore();
  twig(-15,515,.87,.38,c.petal);
  for(let i=0;i<24;i++){
    const x=rand(360), y=rand(453);
    if(x>53&&x<306&&y>127)continue;
    oval(x,y,.8+rand(1.2),1.7+rand(2.3),rand(3),c.petal+'ce');
  }
  // Twin rippling silk threads lead into the qin strings on the controls.
  for(let j=0;j<3;j++) {
    g.save();g.translate(0,3*j);
    line('M-15 487 C47 484 59 530 173 535 C273 540 301 505 375 490',j===1?'#efce8aaa':'#f3fcff80',j===1?.8:.5);
    g.restore();
  }
}
