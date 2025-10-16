(() => {
  // ===== Canvas
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = 960, H = 540;
  canvas.width = W; canvas.height = H;

  // ===== UI refs
  const scoreEl = document.getElementById('score');
  const livesEl = document.getElementById('lives');
  const timeEl  = document.getElementById('time');
  const bestEl  = document.getElementById('best');
  const milestoneEl = document.getElementById('milestone');

  const startBtn = document.getElementById('start');
  const resetBtn = document.getElementById('reset');
  const pauseBtn = document.getElementById('pause');
  const muteBtn  = document.getElementById('mute');
  const diffSel  = document.getElementById('difficulty');
  const leftBtn  = document.getElementById('left');
  const rightBtn = document.getElementById('right');

  const startOv  = document.getElementById('startOverlay');
  const startOvBtn = document.getElementById('startOverlayBtn');
  const endOv    = document.getElementById('endOverlay');
  const endTitle = document.getElementById('endTitle');
  const finalScore = document.getElementById('finalScore');
  const finalBest  = document.getElementById('finalBest');
  const playAgain  = document.getElementById('playAgain');

  const floatLayer = document.getElementById('float-layer');

  // ===== Storage + Sound
  const LS = { BEST:'cw.best.v3', MUTE:'cw.mute.v1' };
  let muted = localStorage.getItem(LS.MUTE) === '1';
  function sfx(freq=880, dur=.06, type='triangle', vol=.03){
    if(muted) return;
    try{
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC(); const o = ac.createOscillator(); const g = ac.createGain();
      o.type=type; o.frequency.value=freq; g.gain.value=vol;
      o.connect(g); g.connect(ac.destination);
      const t=ac.currentTime; o.start(t); o.stop(t+dur);
    }catch{}
  }
  function renderMute(){ muteBtn.textContent = muted?'🔇':'🔊'; muteBtn.setAttribute('aria-pressed', muted?'true':'false'); }
  renderMute();
  muteBtn.addEventListener('click', ()=>{ muted=!muted; localStorage.setItem(LS.MUTE, muted?'1':'0'); renderMute(); });

  // ===== Game state
  const state = {
    running:false, paused:false,
    time:45, score:0, lives:3,
    best: parseInt(localStorage.getItem(LS.BEST)||'0',10),
    difficulty:'normal',
    bucket:{x:W/2,y:H-44,w:140,h:24,speed:480},
    drops:[], dir:0, spawn:0, confetti:[],
    nextMilestoneIndex:0
  };
  bestEl.textContent = state.best;

  // Difficulty profiles (time, spawn rate, bias, gravity, max speed)
  function params(){
    const map = {
      easy:   { time:60, spawn:0.95, bias:0.80, gravity:250, vmax:360 },
      normal: { time:45, spawn:0.75, bias:0.70, gravity:310, vmax:460 },
      hard:   { time:30, spawn:0.55, bias:0.60, gravity:360, vmax:540 }
    };
    return map[state.difficulty] || map.normal;
  }

  const MILESTONES = [10, 30, 60];

  // ===== Controls
  const keys = new Set(); let tLeft=false, tRight=false;
  window.addEventListener('keydown', e=>{
    if(['ArrowLeft','ArrowRight','a','d','A','D',' '].includes(e.key)) e.preventDefault();
    if(e.key===' ') return togglePause();
    if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a') keys.add('left');
    if(e.key==='ArrowRight'||e.key.toLowerCase()==='d') keys.add('right');
  });
  window.addEventListener('keyup', e=>{
    if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a') keys.delete('left');
    if(e.key==='ArrowRight'||e.key.toLowerCase()==='d') keys.delete('right');
  });
  function hold(btn,set){
    const s=ev=>{ev.preventDefault(); set(true);};
    const x=ev=>{ev.preventDefault(); set(false);};
    btn.addEventListener('touchstart',s,{passive:false});
    btn.addEventListener('touchend',x,{passive:false});
    btn.addEventListener('mousedown',s);
    btn.addEventListener('mouseup',x);
    btn.addEventListener('mouseleave',x);
  }
  hold(leftBtn,v=>tLeft=v); hold(rightBtn,v=>tRight=v);

  // Drag to move
  let dragging=false;
  canvas.addEventListener('pointerdown',ev=>{ dragging=true; moveTo(ev); });
  window.addEventListener('pointerup',()=> dragging=false);
  canvas.addEventListener('pointermove',ev=>{ if(dragging) moveTo(ev); });
  function moveTo(ev){
    const r=canvas.getBoundingClientRect(); const sx=W/r.width;
    const x=(ev.clientX - r.left)*sx;
    state.bucket.x = Math.max(state.bucket.w/2, Math.min(W - state.bucket.w/2, x));
  }

  // ===== Start/Reset/Pause/End
  function startGame(){
    state.difficulty = diffSel.value;
    const p = params();
    state.running=true; state.paused=false;
    state.time=p.time; state.score=0; state.lives=3;
    state.drops.length=0; state.confetti.length=0; state.spawn=0;
    state.bucket.x=W/2; state.nextMilestoneIndex=0;
    scoreEl.textContent='0'; livesEl.textContent='3'; timeEl.textContent=String(p.time);
    startOv.hidden=true; endOv.hidden=true; pauseBtn.setAttribute('aria-pressed','false');
    if(!looping) requestAnimationFrame(loop);
  }
  function resetGame(){ startGame(); }
  function togglePause(){ if(!state.running) return; state.paused=!state.paused; pauseBtn.setAttribute('aria-pressed', state.paused?'true':'false'); }
  function endGame(reason='Time!'){
    state.running=false; endTitle.textContent=reason;
    if(state.score>state.best){ state.best=state.score; localStorage.setItem(LS.BEST,String(state.best)); }
    finalScore.textContent=state.score; finalBest.textContent=state.best;
    endOv.hidden=false; launchConfetti(120);
  }
  startBtn.addEventListener('click',startGame);
  resetBtn.addEventListener('click',resetGame);
  pauseBtn.addEventListener('click',togglePause);
  startOvBtn.addEventListener('click',startGame);
  playAgain.addEventListener('click',startGame);

  // ===== Spawn & Physics
  function spawnDrop(bias=0.7){
    const good = Math.random() < bias;
    const r=18+Math.random()*8;
    const x=40+Math.random()*(W-80);
    const vx=(Math.random()*2-1)*40;
    const y=-30, vy=120+Math.random()*40;
    state.drops.push({x,y,vx,vy,r,good});
  }
  function overlapRectCircle(rect,c){
    const rx=rect.x-rect.w/2, ry=rect.y-rect.h/2;
    const cx=Math.max(rx,Math.min(c.x,rx+rect.w));
    const cy=Math.max(ry,Math.min(c.y,ry+rect.h));
    const dx=c.x-cx, dy=c.y-cy; return dx*dx + dy*dy < c.r*c.r;
  }

  function floatText(text,color,x,y){
    const el=document.createElement('div');
    el.className='floating'; el.textContent=text; el.style.color=color;
    floatLayer.appendChild(el);
    const r=canvas.getBoundingClientRect();
    el.style.transform=`translate(${(x/W)*r.width}px, ${(y/H)*r.height}px)`;
    el.animate([{opacity:1,transform:`translate(${(x/W)*r.width}px, ${(y/H)*r.height}px)`},
                {opacity:0,transform:`translate(${(x/W)*r.width}px, ${(y/H)*r.height-40}px)`}],
                {duration:700,easing:'ease-out'});
    setTimeout(()=>el.remove(),700);
  }

  function showMilestone(i){
    const msgs=["Great start — you filled a few cups!","Halfway there! Keep it up.","Amazing streak! Keep going!"];
    if(i>=msgs.length) return;
    milestoneEl.textContent=msgs[i]; milestoneEl.hidden=false;
    milestoneEl.animate([{opacity:0},{opacity:1}],{duration:180,fill:'forwards'});
    setTimeout(()=>{
      milestoneEl.animate([{opacity:1},{opacity:0}],{duration:220,fill:'forwards'});
      setTimeout(()=>{ milestoneEl.hidden=true; }, 230);
    }, 1100);
  }

  function launchConfetti(n=80){
    for(let i=0;i<n;i++){
      state.confetti.push({
        x:Math.random()*W,y:-10-Math.random()*H*.3,
        vx:(Math.random()*2-1)*120,vy:80+Math.random()*200,
        s:3+Math.random()*3,life:1+Math.random()*1.2
      });
    }
  }

  // ===== Loop
  let last=0, looping=false;
  function loop(ts){
    looping=true;
    const dt=Math.min(0.033,(ts-last)/1000||0); last=ts;
    if(state.running && !state.paused) update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function update(dt){
    const p=params();

    // Timer end condition
    state.time -= dt;
    if(state.time<=0){ timeEl.textContent='0'; endGame('Time!'); return; }
    timeEl.textContent=String(Math.ceil(state.time));

    // Move bucket
    state.dir=0; if(keys.has('left')||tLeft) state.dir-=1; if(keys.has('right')||tRight) state.dir+=1;
    state.bucket.x += state.dir * state.bucket.speed * dt;
    state.bucket.x = Math.max(state.bucket.w/2, Math.min(W - state.bucket.w/2, state.bucket.x));

    // Difficulty ramp
    const ramp=Math.min(1,(p.time - state.time)/(p.time*0.7));
    const gravity=p.gravity + ramp*120;
    const vmax   =p.vmax    + ramp*200;

    // Spawn
    state.spawn -= dt;
    if(state.spawn<=0){ spawnDrop(p.bias); state.spawn=Math.max(0.22, p.spawn - ramp*0.25); }

    // Drops
    for(let i=state.drops.length-1;i>=0;i--){
      const d=state.drops[i];
      d.vy=Math.min(d.vy + gravity*dt, vmax);
      d.y += d.vy*dt; d.x += d.vx*dt;
      if(d.x<12){ d.x=12; d.vx*=-1; }
      if(d.x>W-12){ d.x=W-12; d.vx*=-1; }

      if(overlapRectCircle(state.bucket,d)){
        if(d.good){
          state.score+=10; scoreEl.textContent=state.score;
          floatText('+10','#0f172a',d.x,d.y-10); sfx(880,.05,'triangle',.03);
        }else{
          state.score=Math.max(0,state.score-15); state.lives-=1;
          scoreEl.textContent=state.score; livesEl.textContent=state.lives;
          floatText('−15','#7f1d1d',d.x,d.y-10); sfx(200,.08,'sawtooth',.04);
        }
        if(state.nextMilestoneIndex < MILESTONES.length && state.score >= MILESTONES[state.nextMilestoneIndex]){
          showMilestone(state.nextMilestoneIndex); state.nextMilestoneIndex++;
        }
        if(state.lives<=0){ endGame('Out of lives!'); return; }
        state.drops.splice(i,1);
        continue;
      }

      if(d.y - d.r > H){
        if(d.good){
          state.lives-=1; livesEl.textContent=state.lives; sfx(180,.06,'square',.03);
          if(state.lives<=0){ endGame('Out of lives!'); return; }
        }
        state.drops.splice(i,1);
      }
    }

    // Confetti physics
    for(let i=state.confetti.length-1;i>=0;i--){
      const c=state.confetti[i];
      c.vy+=220*dt; c.x+=c.vx*dt; c.y+=c.vy*dt; c.life-=dt;
      if(c.y>H+20 || c.life<=0) state.confetti.splice(i,1);
    }
  }

  // ===== Draw
  function draw(){
    // light sky background inside canvas to match site
    ctx.clearRect(0,0,W,H);
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,'#E6F7FF');
    g.addColorStop(1,'#CBEFFF');
    ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
    ctx.fillStyle='rgba(14, 116, 144, .08)';  // subtle lines
    for(let i=0;i<8;i++) ctx.fillRect(0,100+i*40,W,2);

    drawBucket(state.bucket);
    for(const d of state.drops) drawDrop(d);
    for(const p of state.confetti){ ctx.fillStyle='rgba(255, 211, 0, .9)'; ctx.fillRect(p.x,p.y,p.s,p.s); }
  }

  function drawBucket(b){
    ctx.save(); ctx.translate(b.x,b.y);
    ctx.fillStyle='#ffffff'; ctx.strokeStyle='#1e293b'; ctx.lineWidth=2;
    roundRect(-b.w/2,-b.h/2,b.w,b.h,10,true,true);
    // handle
    ctx.beginPath(); ctx.moveTo(-b.w/2+14,-b.h/2);
    ctx.quadraticCurveTo(0,-b.h-26,b.w/2-14,-b.h/2);
    ctx.strokeStyle='#94a3b8'; ctx.lineWidth=2; ctx.stroke();
    // emblem ring
    ctx.strokeStyle='#94a3b8'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(0,2,13,0,Math.PI*2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-22,2); ctx.lineTo(-7,2); ctx.moveTo(7,2); ctx.lineTo(22,2); ctx.stroke();
    ctx.restore();
  }

  function drawDrop(d){
    ctx.save(); ctx.translate(d.x,d.y);
    ctx.shadowBlur=10; ctx.shadowColor=d.good?'#22c55e':'#ef4444';
    ctx.beginPath(); ctx.arc(0,0,d.r,0,Math.PI*2);
    ctx.fillStyle=d.good?'rgba(34,197,94,.9)':'rgba(239,68,68,.9)'; ctx.fill(); ctx.shadowBlur=0;

    if(d.good){ // cat ears
      ctx.fillStyle='rgba(34,197,94,.9)';
      ear(-d.r*0.55,-d.r*0.65, d.r*0.6);
      ear( d.r*0.55,-d.r*0.65,-d.r*0.6);
    }
    ctx.fillStyle='#0f172a'; ctx.strokeStyle='#0f172a';
    if(d.good){
      dot(-d.r*0.32,-d.r*0.15,d.r*0.12); dot(d.r*0.32,-d.r*0.15,d.r*0.12);
      ctx.lineWidth=3; ctx.beginPath(); ctx.arc(0,d.r*0.28,d.r*0.35,.15*Math.PI,.85*Math.PI); ctx.stroke();
    }else{
      ctx.lineWidth=4; ctx.beginPath();
      ctx.moveTo(-d.r*0.55,-d.r*0.15); ctx.lineTo(-d.r*0.2,-d.r*0.35);
      ctx.moveTo( d.r*0.55,-d.r*0.15); ctx.lineTo( d.r*0.2,-d.r*0.35);
      ctx.moveTo(-d.r*0.4,d.r*0.35);   ctx.lineTo( d.r*0.4,d.r*0.35); ctx.stroke();
    }
    ctx.restore();

    function ear(x,y,k){ ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+k*0.25, y - Math.sign(k)*d.r*0.35); ctx.lineTo(x+k*0.5,y); ctx.closePath(); ctx.fill(); }
    function dot(x,y,r){ ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill(); }
  }

  function roundRect(x,y,w,h,r,fill,stroke){
    if(w<2*r) r=w/2; if(h<2*r) r=h/2;
    ctx.beginPath();
    ctx.moveTo(x+r,y);
    ctx.arcTo(x+w,y,  x+w,y+h, r);
    ctx.arcTo(x+w,y+h,x,  y+h, r);
    ctx.arcTo(x,  y+h,x,  y,   r);
    ctx.arcTo(x,  y,  x+w,y,   r);
    ctx.closePath();
    if(fill) ctx.fill(); if(stroke) ctx.stroke();
  }

  // init overlays
  startOv.hidden=false; endOv.hidden=true;
})();km


