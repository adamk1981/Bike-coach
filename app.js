// Bike Coach — Guided rides + TTS + Spotify ducking + split logging to Fit Tracker
(function() {
  // ---------- UTIL ----------
  const fmt = (sec) => { sec = Math.max(0, Math.floor(sec)); const m = Math.floor(sec/60), s = sec%60; return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`; };
  const FT_CARDIO_KEY = 'fittracker.cardio.v1';

  const speak = (text) => {
    if (voiceSelect.value !== 'on') return;
    try {
      if (!window.speechSynthesis) return;
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.0; u.pitch = 1.0;
      duck(true);
      u.onend = () => duck(false);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) {}
  };

  // ---------- PRESET RIDES ----------
  const RIDES = [
    { id:'quick20', name:'20-min HIIT', steps:[
      { label:'Warm-up', duration:300, rpm:'80–90', R:'2–3', cue:'Get comfy pace.' },
      { label:'Work', duration:60, rpm:'95–105', R:'6', cue:'Push hard.' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Work', duration:60, rpm:'95–105', R:'6' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Work', duration:60, rpm:'95–105', R:'6' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Work', duration:60, rpm:'95–105', R:'6' },
      { label:'Rest', duration:120, rpm:'70–80', R:'3' },
      { label:'Cool-down', duration:300, rpm:'70–80', R:'2', cue:'Nice and easy.' }
    ]},
    { id:'hills30', name:'30-min Hills', steps:[
      { label:'Warm-up', duration:300, rpm:'80–90', R:'2–3' },
      { label:'Climb', duration:180, rpm:'70–80', R:'7', cue:'Add resistance.' },
      { label:'Recover', duration:120, rpm:'75–85', R:'3' },
      { label:'Climb', duration:240, rpm:'65–75', R:'8' },
      { label:'Recover', duration:120, rpm:'75–85', R:'3' },
      { label:'Climb', duration:180, rpm:'70–80', R:'7' },
      { label:'Cool-down', duration:300, rpm:'70–80', R:'2' }
    ]},
    { id:'endurance45', name:'45-min Endurance', steps:[
      { label:'Warm-up', duration:420, rpm:'80–90', R:'2–3' },
      { label:'Cruise', duration:1200, rpm:'85–95', R:'4–5', cue:'Chat pace.' },
      { label:'Spin-up', duration:120, rpm:'100–110', R:'3' },
      { label:'Cruise', duration:900, rpm:'85–95', R:'4–5' },
      { label:'Cool-down', duration:360, rpm:'70–80', R:'2' }
    ]}
  ];

  // ---------- DOM ----------
  const rideSelect = document.getElementById('rideSelect');
  const voiceSelect = document.getElementById('voiceSelect');
  const musicAuto = document.getElementById('musicAuto');
  const rideSteps = document.getElementById('rideSteps');
  const startRide = document.getElementById('startRide');
  const pauseRide = document.getElementById('pauseRide');
  const resetRide = document.getElementById('resetRide');
  const phasePill = document.getElementById('phasePill');
  const mainTimer = document.getElementById('mainTimer');
  const rideProgress = document.getElementById('rideProgress');
  const nextCue = document.getElementById('nextCue');

  const addStepBtn = document.getElementById('addStep');
  const useCustomBtn = document.getElementById('useCustom');
  const customList = document.getElementById('customList');

  // Spotify DOM
  const spStatus = document.getElementById('spStatus');
  const spConnect = document.getElementById('spConnect');
  const spPlay = document.getElementById('spPlay');
  const spPause = document.getElementById('spPause');
  const spInput = document.getElementById('spInput');

  // Metrics DOM
  const metPower = document.getElementById('metPower');
  const metCad = document.getElementById('metCad');
  const metRes = document.getElementById('metRes');
  const logSplitBtn = document.getElementById('logSplit');
  const exportSplitsBtn = document.getElementById('exportSplits');
  const splitNotice = document.getElementById('splitNotice');

  // ---------- STATE ----------
  let currentRide = RIDES[0];
  let flatSteps = [];
  let idx = -1;
  let remain = 0;
  let total = 1;
  let timer = null;
  let sessionSplits = []; let sessionStartTs = 0; let sessionRideName = '';

  // ---------- INIT ----------
  function populate() {
    rideSelect.innerHTML = RIDES.map(r => `<option value="${r.id}">${r.name}</option>`).join('');
    renderSteps(RIDES[0].steps);
    renderCustomEditor([]);
  }

  function renderSteps(steps) {
    flatSteps = steps.slice();
    total = flatSteps.reduce((a,b)=>a+b.duration,0) || 1;
    rideProgress.max = total;
    rideSteps.innerHTML = flatSteps.map((s,i)=>{
      const line = `${s.label} — ${fmt(s.duration)} • RPM ${s.rpm || '—'} • R ${s.R || '—'}`;
      const next = flatSteps[i+1] ? `Next: ${flatSteps[i+1].label}` : 'Last step';
      return `<div class="step" data-i="${i}"><div>${line}<small>${s.cue || ''}</small></div><div class="pill">${next}</div></div>`;
    }).join('');
  }

  function renderCustomEditor(steps) {
    customList.innerHTML = steps.map((s,i)=>{
      return `<div class="step">
        <div style="flex:1; display:grid; grid-template-columns: 2fr 1fr 1fr 1fr; gap:8px;">
          <input data-k="label" data-i="${i}" placeholder="Label" value="${s.label||''}"/>
          <input data-k="duration" data-i="${i}" type="number" min="5" placeholder="sec" value="${s.duration||60}"/>
          <input data-k="rpm" data-i="${i}" placeholder="RPM" value="${s.rpm||''}"/>
          <input data-k="R" data-i="${i}" placeholder="R" value="${s.R||''}"/>
        </div>
        <button class="ghost" data-del="${i}">Delete</button>
      </div>`;
    }).join('');
  }

  addStepBtn.addEventListener('click', ()=>{
    const rows = Array.from(customList.querySelectorAll('input[data-k="label"]')).length;
    const s = { label: `Step ${rows+1}`, duration: 60, rpm:'', R:'' };
    const cur = getCustom();
    cur.push(s); renderCustomEditor(cur);
  });
  customList.addEventListener('input', (e)=>{
    const i = Number(e.target.getAttribute('data-i'));
    const k = e.target.getAttribute('data-k');
    if (i>=0 && k) {
      const cur = getCustom();
      let val = e.target.value;
      if (k==='duration') val = Number(val||0);
      cur[i][k]=val; renderCustomEditor(cur);
    }
  });
  customList.addEventListener('click', (e)=>{
    const del = e.target.getAttribute('data-del');
    if (del!=null) {
      const cur = getCustom(); cur.splice(Number(del),1); renderCustomEditor(cur);
    }
  });
  function getCustom(){
    const rows = Array.from(customList.querySelectorAll('.step'));
    return rows.map(row=>{
      const inputs = row.querySelectorAll('input');
      return { label: inputs[0].value || 'Step', duration: Number(inputs[1].value || 60), rpm: inputs[2].value || '', R: inputs[3].value || '' };
    });
  }
  useCustomBtn.addEventListener('click', ()=>{
    const steps = getCustom(); if (!steps.length) { alert('Add at least one step.'); return; }
    currentRide = { id:'custom', name:'Custom Ride', steps }; rideSelect.value = 'custom'; renderSteps(steps);
  });
  rideSelect.addEventListener('change', ()=>{
    const id = rideSelect.value; if (id==='custom') { renderSteps(currentRide.steps); return; }
    currentRide = RIDES.find(r=>r.id===id) || RIDES[0]; renderSteps(currentRide.steps);
  });

  // ---------- RIDE ENGINE ----------
  function pushCurrentSplit(label) {
    const obj = {
      ts: Date.now(),
      label: label || (flatSteps[idx] && flatSteps[idx].label) || 'Step',
      duration: (flatSteps[idx] && flatSteps[idx].duration) || 0,
      power_w: Number(metPower?.value || 0),
      cadence_rpm: Number(metCad?.value || 0),
      resistance: metRes?.value ? String(metRes.value) : (flatSteps[idx] && flatSteps[idx].R) || ''
    };
    sessionSplits.push(obj);
    if (splitNotice) splitNotice.textContent = `Logged: ${obj.label} • ${obj.duration}s @ ${obj.power_w||'—'}W / ${obj.cadence_rpm||'—'}rpm`;
  }

  function writeSessionToFitTracker() {
    const date = new Date().toISOString().slice(0,10);
    const payload = { ts: sessionStartTs || Date.now(), date, ride_name: sessionRideName || (currentRide && currentRide.name) || 'Ride', splits: sessionSplits };
    try { const arr = JSON.parse(localStorage.getItem(FT_CARDIO_KEY) || '[]'); arr.push(payload); localStorage.setItem(FT_CARDIO_KEY, JSON.stringify(arr)); } catch(e){}
  }

  function exportSplitsCSV() {
    const header = ['date','time','ride','label','duration_s','power_w','cadence_rpm','resistance'];
    const date = new Date().toISOString().slice(0,10);
    const rows = sessionSplits.map(s => [date, new Date(s.ts).toLocaleTimeString(), sessionRideName || (currentRide && currentRide.name) || 'Ride', s.label, s.duration, s.power_w, s.cadence_rpm, s.resistance]);
    const csv = [header, ...rows].map(r => r.join(',')).join('\\n');
    const blob = new Blob([csv], {type: 'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'bike-coach-splits.csv'; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function start() {
    if (timer) return;
    if (!sessionStartTs) sessionStartTs = Date.now(); sessionRideName = (currentRide && currentRide.name) || 'Ride';
    if (idx < 0) { idx = 0; remain = flatSteps[0].duration; phasePill.textContent = flatSteps[0].label; cueStep(flatSteps[0]); }
    timer = setInterval(tick, 1000);
    if (musicAuto.value==='on' && Spotify.ready()) { Spotify.ensureDevice().then(()=>Spotify.autoPlay(spInput.value).catch(()=>{})); }
  }
  function pause() { if (!timer) return; clearInterval(timer); timer=null; }
  function reset() { pause(); idx=-1; remain=0; phasePill.textContent='Ready'; mainTimer.textContent='00:00'; rideProgress.value=0; nextCue.textContent='Next: —'; sessionSplits=[]; sessionStartTs=0; if (splitNotice) splitNotice.textContent=''; }
  function remainingTotal() { if (idx<0) return total; let r = remain; for (let i=idx+1;i<flatSteps.length;i++) r+=flatSteps[i].duration; return r; }

  function tick() {
    remain -= 1;
    const elapsed = total - (remainingTotal());
    rideProgress.value = elapsed;
    mainTimer.textContent = fmt(remain);
    if (remain<=0) {
      idx += 1;
      if (idx>=flatSteps.length) { finish(); return; }
      try { pushCurrentSplit((flatSteps[idx-1] && flatSteps[idx-1].label) || 'Step'); } catch(e){}
      const step = flatSteps[idx];
      remain = step.duration;
      phasePill.textContent = step.label;
      cueStep(step);
    } else {
      if (remain%60===0 && remain>0) { speak(`${remain/60} minute${remain===60?'':'s'} left`); }
    }
  }
  function finish() {
    pause();
    try { pushCurrentSplit((flatSteps[idx-1] && flatSteps[idx-1].label) || 'Step'); } catch(e){}
    try { writeSessionToFitTracker(); } catch(e){}
    phasePill.textContent = 'Done 🎉'; mainTimer.textContent = '00:00'; nextCue.textContent = 'Great job!'; speak('Ride complete. Nice work!');
  }
  function cueStep(step) {
    const next = flatSteps[idx+1];
    nextCue.textContent = next ? `Next: ${next.label} — ${fmt(next.duration)} • RPM ${next.rpm||'—'} • R ${next.R||'—'}` : 'Last step';
    const msg = `${step.label}. ${step.cue || ''} RPM ${step.rpm || 'as written'}, resistance ${step.R || 'to feel right'}.`;
    speak(msg);
  }

  // ---------- MUSIC DUCKING ----------
  let duckLevel = 0.3, preDuckVol = 1.0, duckTimer = null;
  async function duck(on) {
    if (!Spotify.ready()) return;
    try {
      const p = Spotify.getPlayer(); if (!p) return;
      if (on) { if (duckTimer) clearTimeout(duckTimer); preDuckVol = await p.getVolume(); await p.setVolume(duckLevel); }
      else { duckTimer = setTimeout(async()=>{ try { await p.setVolume(preDuckVol); } catch(e){} }, 150); }
    } catch(e){}
  }

  // Buttons
  startRide.addEventListener('click', start);
  pauseRide.addEventListener('click', pause);
  resetRide.addEventListener('click', reset);
  logSplitBtn.addEventListener('click', () => pushCurrentSplit());
  exportSplitsBtn.addEventListener('click', exportSplitsCSV);

  // ---------- SPOTIFY UI ----------
  function updateSpStatus() { spStatus.textContent = Spotify.ready() ? 'Connected' : 'Disconnected'; spStatus.style.background = Spotify.ready() ? 'linear-gradient(180deg,#198754,#0f6b40)' : 'transparent'; }
  spConnect.addEventListener('click', async () => { try { await Spotify.loginWithPKCE(); } catch(e){ alert('Spotify auth failed.'); } updateSpStatus(); });
  spPlay.addEventListener('click', async ()=>{ if (!Spotify.ready()) { alert('Connect Spotify first.'); return; } await Spotify.ensureDevice(); await Spotify.autoPlay(spInput.value).catch(()=>alert('Play failed.')); });
  spPause.addEventListener('click', async()=>{ try { await Spotify.pause(); } catch(e){} });

  // First render
  populate(); updateSpStatus();
})();