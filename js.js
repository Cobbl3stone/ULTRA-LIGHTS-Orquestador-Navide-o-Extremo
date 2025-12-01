/*******************************************************
 * ULTRA LIGHTS 3000 — JS (versión totalmente desquiciada)
 * - Mantiene la regla: las luces sólo pueden ser rojo o azul.
 * - Incluye: multi-bulb, modos, editor de secuencia, sonido,
 *   fake-network, debug, easter-egg, persistencia, performance.
 ******************************************************/

/* =======================
   CONFIG / STATE
   ======================= */
const CONFIG = {
  bulbCount: 36,
  colors: { red: "red", blue: "blue" }, // solo estos fondos lógicos
  defaultMode: "steady",
  defaultSpeed: 200 // ms
};

const state = {
  active: false,
  mode: CONFIG.defaultMode,
  speed: CONFIG.defaultSpeed,
  intervalId: null,
  bulbs: [], // elementos
  sequence: [], // pasos para modo march
  audioEnabled: false,
  audioCtx: null,
  secretBuffer: "",
  cpuSimLoad: 0
};

/* =======================
   UTIL (logger, persist, assert)
   ======================= */
const $ = id => document.getElementById(id);
const logLines = [];
function log(msg){
  const t = new Date().toLocaleTimeString();
  const line = `[${t}] ${msg}`;
  logLines.push(line);
  const el = $("debug-log");
  if (el) el.textContent = logLines.join("\n");
  // console.debug(line);
}
function persistSave(){
  const payload = {
    version: 1,
    config: { speed: state.speed, mode: state.mode, sequence: state.sequence }
  };
  localStorage.setItem("ultra-lights-config", JSON.stringify(payload));
  log("Configuración guardada en localStorage.");
}
function persistLoad(){
  const raw = localStorage.getItem("ultra-lights-config");
  if (!raw) { log("No hay configuración guardada."); return false; }
  try {
    const data = JSON.parse(raw);
    if (data.config) {
      state.speed = data.config.speed ?? state.speed;
      state.mode = data.config.mode ?? state.mode;
      state.sequence = data.config.sequence ?? state.sequence;
      $("speed").value = state.speed;
      $("mode-select").value = state.mode;
      renderSequence();
      updateUI();
      log("Configuración cargada desde localStorage.");
      return true;
    }
  } catch(e) {
    log("Error parsing config: " + e);
    return false;
  }
}

/* Safety: function to set bulb color — only acepta red o blue */
function setBulbColor(bulbEl, color) {
  // color must be exactly 'red' or 'blue' (strings from CONFIG.colors)
  if (color !== CONFIG.colors.red && color !== CONFIG.colors.blue) {
    console.warn("Intento de color no permitido:", color);
    return;
  }
  // remove both classes then add the correct one
  bulbEl.classList.remove("on-red", "on-blue");
  bulbEl.classList.add(color === CONFIG.colors.red ? "on-red" : "on-blue");
  bulbEl.dataset.state = color;
}

/* =======================
   DOM CREATION / RENDER
   ======================= */
function createBulbs(count){
  const container = $("lights");
  container.innerHTML = "";
  state.bulbs = [];
  for (let i=0;i<count;i++){
    const b = document.createElement("div");
    b.className = "bulb";
    b.tabIndex = 0;
    b.role = "button";
    b.ariaLabel = `Bombilla ${i+1}`;
    b.dataset.index = i;
    b.dataset.state = "off";
    const fil = document.createElement("div");
    fil.className = "filament";
    b.appendChild(fil);

    // click toggles that bulb between red/blue (keeps rule: toggle to the opposite of current)
    b.addEventListener("click", () => {
      const current = b.dataset.state;
      const next = current === CONFIG.colors.red ? CONFIG.colors.blue : CONFIG.colors.red;
      setBulbColor(b, next);
      log(`Usuario toggled bulb ${b.dataset.index} -> ${next}`);
    });
    b.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        b.click();
      }
    });

    container.appendChild(b);
    state.bulbs.push(b);
  }
}

/* =======================
   SEQUENCE EDITOR (very simple)
   ======================= */
function renderSequence(){
  const list = $("sequence-list");
  list.innerHTML = "";
  state.sequence.forEach((step, idx) => {
    const li = document.createElement("li");
    li.className = "sequence-step";
    li.draggable = true;
    li.dataset.idx = idx;
    li.innerHTML = `<strong>${idx+1}</strong> <small>${step.mode}@${step.speed}ms • pattern:${step.pattern}</small>`;
    // click to apply immediately
    li.addEventListener("click", ()=> runSequenceStep(step));
    // drag reorder (minimal)
    li.addEventListener("dragstart", e=>{
      e.dataTransfer.setData("text/plain", idx);
    });
    li.addEventListener("drop", e=>{
      e.preventDefault();
      const from = parseInt(e.dataTransfer.getData("text/plain"),10);
      const to = idx;
      const [item] = state.sequence.splice(from,1);
      state.sequence.splice(to,0,item);
      renderSequence();
    });
    li.addEventListener("dragover", e=> e.preventDefault());
    list.appendChild(li);
  });
}

/* Adds a random step (for convenience) */
function addRandomStep(){
  const patterns = ["all", "left-right", "random", "every-other"];
  const step = {
    mode: ["steady","pulse","march","flicker","rain"][Math.floor(Math.random()*5)],
    speed: parseInt($("speed").value,10),
    pattern: patterns[Math.floor(Math.random()*patterns.length)]
  };
  state.sequence.push(step);
  renderSequence();
  log("Paso añadido al editor (random).");
}

/* =======================
   PATTERNS / MODES
   ======================= */

/* helper to pick a random bulb index */
function randIndex() { return Math.floor(Math.random()*state.bulbs.length); }

/* sets all bulbs to a given color (red/blue) */
function setAll(color){
  state.bulbs.forEach(b => setBulbColor(b,color));
}

/* mode implementations — ALL must only set red or blue values */
const MODES = {
  steady: (tick) => {
    // simple toggling global: even tick -> red, odd -> blue
    const color = (tick % 2 === 0) ? CONFIG.colors.red : CONFIG.colors.blue;
    setAll(color);
  },
  pulse: (tick) => {
    // slow array: alternate halves
    const color = (Math.floor(tick/2) % 2 === 0) ? CONFIG.colors.red : CONFIG.colors.blue;
    // left half vs right half
    const half = Math.floor(state.bulbs.length/2);
    state.bulbs.forEach((b, i) => {
      const c = i < half ? color : (color === CONFIG.colors.red ? CONFIG.colors.blue : CONFIG.colors.red);
      setBulbColor(b, c);
    });
  },
  rain: (tick) => {
    // randomly pick a few bulbs to be red, others blue — still only red/blue
    const n = Math.max(1, Math.floor(state.bulbs.length * 0.12));
    // default to blue
    state.bulbs.forEach(b => setBulbColor(b, CONFIG.colors.blue));
    for (let i=0;i<n;i++){
      setBulbColor(state.bulbs[randIndex()], CONFIG.colors.red);
    }
  },
  march: (tick) => {
    // moving window of red across blue
    const size = Math.max(3, Math.floor(state.bulbs.length * 0.12));
    const start = tick % state.bulbs.length;
    state.bulbs.forEach((b, i) => {
      const inWindow = ((i - start + state.bulbs.length) % state.bulbs.length) < size;
      setBulbColor(b, inWindow ? CONFIG.colors.red : CONFIG.colors.blue);
    });
  },
  flicker: (tick) => {
    // high frequency random small changes but colors remain red/blue
    state.bulbs.forEach(b => {
      if (Math.random() < 0.12) {
        setBulbColor(b, Math.random() < 0.5 ? CONFIG.colors.red : CONFIG.colors.blue);
      }
    });
  }
};

/* run single step quickly (for sequence editor) */
function runSequenceStep(step){
  const originalMode = state.mode;
  const originalSpeed = state.speed;
  state.mode = step.mode;
  state.speed = step.speed;
  updateUI();
  log(`Ejecutando paso secuencia: ${JSON.stringify(step)}`);
  // execute few ticks then restore
  let localTick = 0;
  const id = setInterval(()=>{
    MODES[state.mode](localTick++);
    if (localTick > 8) {
      clearInterval(id);
      state.mode = originalMode;
      state.speed = originalSpeed;
      updateUI();
    }
  }, state.speed);
}

/* =======================
   MAIN LOOP / START STOP
   ======================= */
let tick = 0;
function startLoop(){
  if (state.intervalId) clearInterval(state.intervalId);
  state.intervalId = setInterval(()=>{
    // simulate CPU load if enabled (for fun)
    simulateCpuLoad();
    MODES[state.mode](tick++);
    updateUI();
    if (state.audioEnabled) audioTick();
  }, state.speed);
  state.active = true;
  log("Bucle principal iniciado. Mode: " + state.mode);
}
function stopLoop(){
  if (state.intervalId) { clearInterval(state.intervalId); state.intervalId = null; }
  state.active = false;
  log("Bucle principal detenido.");
}

/* =======================
   AUDIO (WebAudio test tones)
   ======================= */
function initAudio(){
  if (!window.AudioContext) return;
  state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  log("AudioContext inicializado.");
}
let lastTone = 0;
function audioTick(){
  // produce a short tone that depends on tick parity (red vs blue)
  if (!state.audioCtx) return;
  const now = state.audioCtx.currentTime;
  if (now - lastTone < 0.08) return; // throttle
  lastTone = now;
  const osc = state.audioCtx.createOscillator();
  const gain = state.audioCtx.createGain();
  // red -> low tone, blue -> high tone
  const color = (tick % 2 === 0) ? CONFIG.colors.red : CONFIG.colors.blue;
  osc.frequency.value = color === CONFIG.colors.red ? 220 : 440;
  gain.gain.value = 0.02;
  osc.connect(gain); gain.connect(state.audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.06);
}

/* =======================
   FAKE NETWORK / SYNC
   ======================= */
function fakeSync(){
  log("Iniciando simulación de sincronización remota...");
  // fake promise that resolves with a remote config (random)
  return new Promise((res) => {
    setTimeout(()=>{
      const remote = {
        mode: ["steady","pulse","rain","march","flicker"][Math.floor(Math.random()*5)],
        speed: [100,150,200,300,500][Math.floor(Math.random()*5)]
      };
      // apply gently
      state.mode = remote.mode;
      state.speed = remote.speed;
      $("mode-select").value = state.mode;
      $("speed").value = state.speed;
      updateUI();
      log("Sincronización completa. Remote:", JSON.stringify(remote));
      res(remote);
    }, 900 + Math.random()*1200);
  });
}

/* =======================
   PERFORMANCE / SIMULATED CPU
   ======================= */
function simulateCpuLoad(){
  // simulated varying load 0..100
  state.cpuSimLoad = Math.floor( (Math.sin(Date.now()/1000) + 1)/2 * 40 + Math.random()*20 );
  $("info-load").textContent = `${state.cpuSimLoad}%`;
}

/* =======================
   UI BINDINGS
   ======================= */
function updateUI(){
  $("info-active").textContent = state.active ? "Sí" : "No";
  $("info-mode").textContent = state.mode;
  $("info-speed").textContent = state.speed;
  const btn = $("btn-toggle");
  btn.textContent = state.active ? "Parar" : "Iniciar";
  btn.setAttribute("aria-pressed", String(state.active));
}

function attachEvents(){
  // main buttons
  $("btn-toggle").addEventListener("click", ()=>{
    if (!state.active) {
      startLoop();
    } else {
      stopLoop();
    }
    updateUI();
  });
  $("btn-stop").addEventListener("click", ()=>{
    // emergency stop: stop and set all to blue (safe default)
    stopLoop();
    setAll(CONFIG.colors.blue);
    updateUI();
    log("Parada de emergencia activada -> todas a azul.");
  });

  // mode select & speed range
  $("mode-select").addEventListener("change", (e)=>{
    state.mode = e.target.value;
    log("Modo cambiado a " + state.mode);
    updateUI();
    if (state.active) { startLoop(); } // restart to apply new speed reliably
  });
  $("speed").addEventListener("input", (e)=>{
    state.speed = parseInt(e.target.value,10);
    log("Velocidad ajustada: " + state.speed + "ms");
    updateUI();
    if (state.active) { startLoop(); }
  });

  // sequence editor
  $("seq-add").addEventListener("click", addRandomStep);
  $("seq-clear").addEventListener("click", ()=>{
    state.sequence = [];
    renderSequence();
    log("Secuencia limpiada.");
  });
  $("seq-export").addEventListener("click", ()=>{
    const blob = new Blob([JSON.stringify(state.sequence, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "ultralights-sequence.json";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    log("Secuencia exportada como JSON.");
  });
  $("seq-import").addEventListener("click", async ()=>{
    const input = document.createElement("input");
    input.type = "file"; input.accept = "application/json";
    input.addEventListener("change", e=>{
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (Array.isArray(parsed)) {
            state.sequence = parsed;
            renderSequence();
            log("Secuencia importada.");
          } else log("JSON no válido para secuencia.");
        } catch(err) { log("Error importando JSON: " + err); }
      };
      reader.readAsText(f);
    });
    input.click();
  });

  // persist/load
  $("save-config").addEventListener("click", persistSave);
  $("load-config").addEventListener("click", persistLoad);
  $("fake-sync").addEventListener("click", ()=> fakeSync().then(r=> log("Fake-sync resuelto.")));

  // debug toggles (Shift + D)
  document.addEventListener("keydown", (e)=>{
    if (e.key === "D" && e.shiftKey) {
      const panel = $("debug-panel");
      panel.classList.toggle("oculto");
      panel.setAttribute("aria-hidden", panel.classList.contains("oculto") ? "true" : "false");
      log("Debug toggled");
    }
    if (e.key === " " && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
      e.preventDefault();
      $("btn-toggle").click();
    }
    // secret buffer for easter egg "SANTA"
    state.secretBuffer += e.key.toUpperCase();
    if (state.secretBuffer.includes("SANTA")) {
      $("easter-egg").classList.remove("oculto");
      log("Easter-egg SANTA activado!");
    }
    if (state.secretBuffer.length > 12) state.secretBuffer = state.secretBuffer.slice(-6);
  });

  // debug clear
  $("debug-clear").addEventListener("click", ()=>{
    logLines.length = 0;
    $("debug-log").textContent = "";
  });

  // sound toggles
  $("sound-enabled")?.addEventListener("change", (e)=>{
    state.audioEnabled = e.target.checked;
    if (state.audioEnabled && !state.audioCtx) initAudio();
    log("Audio " + (state.audioEnabled ? "habilitado" : "deshabilitado"));
  });
  $("sound-test")?.addEventListener("click", ()=>{
    if (!state.audioCtx) initAudio();
    state.audioEnabled = true;
    audioTick();
    log("Test de sonido ejecutado.");
  });

  // santa gift
  $("santa-gift")?.addEventListener("click", ()=>{
    alert("🎁 ¡Has recibido un abrazo navideño virtual! 🎁");
    log("Regalo de Santa abierto por el usuario.");
  });
}

/* =======================
   BOOTSTRAP & Init
   ======================= */
function init(){
  // create bulbs
  createBulbs(CONFIG.bulbCount);
  // default set: all blue
  setAll(CONFIG.colors.blue);
  // wire UI
  attachEvents();
  // render default sequence if empty
  state.sequence = [
    { mode:"steady", speed:200, pattern:"all" },
    { mode:"pulse",  speed:200, pattern:"halves" },
    { mode:"march",  speed:160, pattern:"wave" }
  ];
  renderSequence();
  updateUI();
  // small startup log
  log("ULTRA LIGHTS iniciado — regla: solo rojo/azul.");
  // try load persisted config (silently)
  persistLoad();
  // small performance tick
  setInterval(()=> simulateCpuLoad(), 400);
}

/* =======================
   EXPORTS & Helpers for console tinkering
   ======================= */
window.ULTRALIGHTS = {
  start: startLoop,
  stop: stopLoop,
  setMode: (m) => { if (MODES[m]) { state.mode = m; updateUI(); log("Modo cambiado por API: "+m);} },
  setSpeed: (s) => { state.speed = s; $("speed").value = s; updateUI(); if (state.active) startLoop(); },
  getState: () => JSON.parse(JSON.stringify({active:state.active, mode:state.mode, speed:state.speed}))
};

/* =======================
   ARRANQUE
   ======================= */
document.addEventListener("DOMContentLoaded", init);

/*******************************************************
 * MÓDULOS ADICIONALES — EDICIÓN ABSURDAMENTE COMPLEJA
 *******************************************************/

// === 1. Ruido de Perlin para micro-parpadeos (solo afecta intensidad) ===
function perlin(x) {
  return (Math.sin(x) + Math.sin(x * 0.5) * 0.5 + Math.sin(x * 2) * 0.25) / 1.75;
}
setInterval(() => {
  state.bulbs.forEach((b, i) => {
    const fil = b.querySelector(".filament");
    const p = Math.abs(perlin(Date.now() / (300 + i * 5)));
    fil.style.filter = `brightness(${80 + p * 40}%)`;
  });
}, 50);


// === 2. IA interna falsa predictora del próximo color ===
function fakeAI_predictColor() {
  // IA avanzada que usa… math.random(). Pero lo hacemos sonar inteligente.
  const prediction = Math.random() < 0.5 ? "red" : "blue";
  log("🤖 IA Predictiva: según mis cálculos avanzados, viene " + prediction.toUpperCase());
}
setInterval(fakeAI_predictColor, 5000);


// === 3. Motor de física para bombillas (rebote inútil) ===
const physicsState = state.bulbs.map(() => ({
  y: 0,
  velocity: 0,
  gravity: 0.2
}));

setInterval(() => {
  state.bulbs.forEach((b, i) => {
    const p = physicsState[i];
    p.velocity += p.gravity;
    p.y += p.velocity;

    if (p.y > 10) {
      p.y = 10;
      p.velocity *= -0.6;
    }
    b.style.transform = `translateY(${p.y}px)`;
  });
}, 30);


// === 4. Logs distribuidos (tres paneles espejo) ===
(function createMirrorLogs(){
  const mirror = document.createElement("pre");
  mirror.className = "debug-log";
  mirror.style.height = "120px";
  mirror.style.overflow = "auto";
  mirror.style.background = "rgba(255,255,255,0.02)";
  mirror.style.marginTop = "10px";
  document.querySelector(".panel-debug").appendChild(mirror);

  setInterval(() => {
    mirror.textContent = $("debug-log").textContent;
  }, 200);
})();


// === 5. Pantallazo azul visual aleatorio ===
setInterval(() => {
  if (Math.random() < 0.002) { // 0.2% chance
    const crash = document.createElement("div");
    crash.style.position = "fixed";
    crash.style.inset = "0";
    crash.style.background = "#0066ff";
    crash.style.zIndex = "999999";
    crash.style.color = "white";
    crash.style.fontFamily = "monospace";
    crash.style.padding = "40px";
    crash.innerHTML = `
      <h1>😵 ERROR 0x0000A5 — LIGHTS.EXE CRASHED</h1>
      <p>Recuperando sistema luminoso…</p>
    `;
    document.body.appendChild(crash);
    setTimeout(() => crash.remove(), 1500);
  }
}, 1000);


// === 6. Terminal interna con comandos falsos ===
function initTerminal() {
  const term = document.createElement("div");
  term.className = "panel";
  term.style.background = "#000";
  term.style.color = "#0f0";
  term.style.padding = "10px";
  term.style.fontFamily = "monospace";
  term.style.marginTop = "20px";

  const output = document.createElement("div");
  output.textContent = "ULTRALIGHTS TERMINAL v9.99\n";
  term.appendChild(output);

  const input = document.createElement("input");
  input.style.width = "100%";
  input.style.background = "#111";
  input.style.color = "#0f0";
  input.style.border = "none";
  input.style.padding = "6px";
  input.style.outline = "none";
  input.placeholder = "Escribe un comando (p.ej. 'lights status')";
  term.appendChild(input);

  document.querySelector(".right").appendChild(term);

  input.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const cmd = input.value.trim();
      output.textContent += "\n> " + cmd + "\n";
      handleTerminalCommand(cmd, output);
      input.value = "";
      output.scrollTop = output.scrollHeight;
    }
  });
}

function handleTerminalCommand(cmd, out) {
  switch (cmd) {
    case "lights status":
      out.textContent += "System OK. Running=" + state.active + " Mode=" + state.mode;
      break;
    case "lights restart":
      stopLoop();
      setTimeout(startLoop, 300);
      out.textContent += "Reiniciando luces...";
      break;
    case "sudo santa --root":
      out.textContent += "Otorgando privilegios navideños... 🎅";
      $("easter-egg").classList.remove("oculto");
      break;
    default:
      out.textContent += "Comando no reconocido.";
  }
}

initTerminal();


// === 7. Sistema de log emocional del árbol ===
setInterval(() => {
  const emotionalValue = Math.sin(Date.now()/10000);
  const mood =
    emotionalValue > 0.5 ? "Feliz 🎉" :
    emotionalValue > 0   ? "Tranquilo 🌙" :
    emotionalValue > -0.5 ? "Pensativo 🤔" :
    "Caótico 😵";
  log("🌲 Estado emocional del árbol: " + mood);
}, 8000);


// === 8. Motor fractal de duplicación de luces (solo visual) ===
setInterval(() => {
  if (Math.random() < 0.01) {
    const clone = $("lights").cloneNode(true);
    clone.style.opacity = "0.05";
    clone.style.transform = "scale(0.5) rotate(180deg)";
    clone.style.pointerEvents = "none";
    clone.style.position = "absolute";
    clone.style.top = "10%";
    clone.style.left = "10%";
    document.body.appendChild(clone);
    setTimeout(() => clone.remove(), 2000);
  }
}, 500);


// === 9. Partículas de nieve antigravedad ===
function spawnSnow() {
  const s = document.createElement("div");
  s.style.position = "fixed";
  s.style.left = Math.random()*100 + "vw";
  s.style.top = "100vh";
  s.style.width = "6px";
  s.style.height = "6px";
  s.style.borderRadius = "50%";
  s.style.background = "white";
  s.style.opacity = "0.7";
  s.style.pointerEvents = "none";
  document.body.appendChild(s);

  let y = 100;
  const interval = setInterval(() => {
    y -= 0.7 + Math.random()*0.4;
    s.style.top = y + "vh";
    if (y < -5) {
      clearInterval(interval);
      s.remove();
    }
  }, 16);
}
setInterval(() => {
  if (Math.random() < 0.4) spawnSnow();
}, 60);


// === 10. Pequeño holograma 3D simulado ===
(function hologram() {
  const holo = document.createElement("div");
  holo.textContent = "✨ HOLOGRAMA NAVIDEÑO ✨";
  holo.style.position = "fixed";
  holo.style.bottom = "4%";
  holo.style.right = "4%";
  holo.style.padding = "10px 18px";
  holo.style.background = "rgba(255,255,255,0.06)";
  holo.style.borderRadius = "10px";
  holo.style.transform = "perspective(400px) rotateX(25deg)";
  holo.style.backdropFilter = "blur(5px)";
  document.body.appendChild(holo);

  let angle = 0;
  setInterval(() => {
    angle += 1;
    holo.style.transform = `perspective(400px) rotateX(25deg) rotateY(${angle}deg)`;
  }, 30);
})();

/**********************************************************************
 * EDICIÓN APOCALIPSIS — TODAS LAS EXPANSIONES LOCAS QUE PEDISTE
 * (y varias que NADIE pidió)
 *
 * Este módulo:
 *  - Añade VR
 *  - Añade gamepad
 *  - Añade un servidor “fake” WebSocket
 *  - Añade una BIOS luminosa
 *  - Añade un minijuego interno
 *  - Añade raytracing falso
 *  - Añade destrucción eléctrica simulada
 *  - Añade control por voz FALSO pero convincente
 *  - Añade un bot multijugador imaginario
 *  - Añade un rally de benchmarks sin sentido
 *  - TODO mientras mantiene: rojo ↔ azul únicamente
 **********************************************************************/

// ==========================
// 0. CONFIG GLOBAL APOCALIPTICO
// ==========================
const APOC = {
  vrEnabled: false,
  gamepadConnected: false,
  electricChaosMode: true,
  voiceControlEnabled: true,
  biosEnabled: false,
  websocketSim: null,
  multiplayerGhost: null,
  minigameRunning: false,
  benchmarkMode: false,
};


// ==========================
// 1. MODO VR (FALSO PERO BEAUTIFUL)
// ==========================
function initVR() {
  const vrBtn = document.createElement("button");
  vrBtn.textContent = "Entrar en MODO VR";
  vrBtn.className = "btn primary";
  vrBtn.style.marginTop = "10px";

  vrBtn.addEventListener("click", () => {
    APOC.vrEnabled = !APOC.vrEnabled;
    vrBtn.textContent = APOC.vrEnabled ? "Salir del MODO VR" : "Entrar en MODO VR";
    document.body.style.transform = APOC.vrEnabled
      ? "perspective(600px) rotateX(12deg) rotateY(25deg) scale(1.1)"
      : "none";
    log("🕶️ VR " + (APOC.vrEnabled ? "ACTIVADO" : "DESACTIVADO"));
  });

  document.querySelector(".footer").appendChild(vrBtn);
}
initVR();


// ==========================
// 2. GAMEPAD INPUT — CONTROLAR LAS LUCES CON MANDO
// ==========================
window.addEventListener("gamepadconnected", () => {
  APOC.gamepadConnected = true;
  log("🎮 Gamepad conectado. Joystick listo para controlar luces.");
  alert("¡Gamepad detectado! Stick izquierdo = velocidad, X = toggle iluminacion.");
});

setInterval(() => {
  if (!APOC.gamepadConnected) return;
  const gp = navigator.getGamepads()[0];
  if (!gp) return;

  // izquierda/derecha = cambiar velocidad
  const axis = gp.axes[0];
  if (Math.abs(axis) > 0.2) {
    state.speed = Math.max(50, Math.min(1000, state.speed + axis * 5));
    $("speed").value = state.speed;
    updateUI();
  }

  // botón X = cambiar modo steady/pulse/rain/...
  if (gp.buttons[2].pressed) {
    const modes = Object.keys(MODES);
    const idx = modes.indexOf(state.mode);
    state.mode = modes[(idx + 1) % modes.length];
    $("mode-select").value = state.mode;
    updateUI();
    log("🎮 Gamepad: modo -> " + state.mode);
  }
}, 50);


// ==========================
// 3. SERVIDOR WEBSOCKET FALSO
// ==========================
function startFakeWebSocket() {
  APOC.websocketSim = setInterval(() => {
    if (Math.random() < 0.1) {
      log("🌐 Servidor remoto: 'Sincronizando navidad global...'");
    }
    if (Math.random() < 0.05) {
      log("🌐 Servidor remoto: 'Error 503 - demasiada festividad'");
    }
  }, 2000);
}
startFakeWebSocket();


// ==========================
// 4. MODO BIOS (COMPLETAMENTE INÚTIL)
// ==========================
function showBIOS() {
  if (APOC.biosEnabled) return;
  APOC.biosEnabled = true;

  const bios = document.createElement("div");
  bios.style.position = "fixed";
  bios.style.inset = "0";
  bios.style.background = "black";
  bios.style.color = "#0f0";
  bios.style.fontFamily = "monospace";
  bios.style.fontSize = "14px";
  bios.style.padding = "20px";
  bios.style.zIndex = 99999999;
  bios.innerHTML = "ULTRALIGHTS BIOS v0.3\nIniciando POST...\n";

  document.body.appendChild(bios);

  let step = 0;
  const lines = [
    "Detectando bombillas... OK",
    "Memoria RGB... OK (solo Rojo/Azul)",
    "Carga de tabla ACPI-NAVIDAD... OK",
    "Inicializando módulo HO-HO-HO... OK",
    "Buscando polvo mágico... NO DETECTADO",
    "Iniciando kernel festive-light-nx...",
    "Sistema listo. Pulsa ESC para continuar."
  ];

  const timer = setInterval(() => {
    if (step < lines.length) {
      bios.innerHTML += lines[step] + "\n";
      step++;
    }
  }, 600);

  document.addEventListener("keydown", function biosExit(e) {
    if (e.key === "Escape") {
      clearInterval(timer);
      bios.remove();
      APOC.biosEnabled = false;
      log("BIOS cerrada.");
      document.removeEventListener("keydown", biosExit);
    }
  });
}

setTimeout(() => {
  log("🧬 Iniciando modo BIOS en 10s...");
  setTimeout(showBIOS, 10000);
}, 2000);


// ==========================
// 5. MINIJUEGO: NAVIDAD SHOOTER
// ==========================
function startMinigame() {
  if (APOC.minigameRunning) return;
  APOC.minigameRunning = true;

  const game = document.createElement("canvas");
  game.width = 400;
  game.height = 300;
  game.style.position = "fixed";
  game.style.bottom = "20px";
  game.style.left = "50%";
  game.style.transform = "translateX(-50%)";
  game.style.border = "2px solid white";
  game.style.background = "rgba(0,0,0,0.5)";
  document.body.appendChild(game);

  const ctx = game.getContext("2d");
  let x = 200;
  let enemies = [];

  function draw() {
    ctx.clearRect(0, 0, 400, 300);
    ctx.fillStyle = "white";
    ctx.fillRect(x - 10, 260, 20, 20);

    enemies.forEach(e => {
      ctx.fillStyle = e.color === "red" ? "#f00" : "#00f";
      ctx.fillRect(e.x, e.y, 15, 15);
      e.y += 1;
    });

    enemies = enemies.filter(e => e.y < 300);

    if (Math.random() < 0.05) {
      enemies.push({
        x: Math.random() * 380,
        y: 0,
        color: Math.random() < 0.5 ? "red" : "blue"
      });
    }
  }

  const minigameLoop = setInterval(draw, 30);

  document.addEventListener("keydown", function mg(e) {
    if (e.key === "ArrowLeft") x -= 10;
    if (e.key === "ArrowRight") x += 10;
    if (e.key === "Escape") {
      clearInterval(minigameLoop);
      game.remove();
      APOC.minigameRunning = false;
      document.removeEventListener("keydown", mg);
      log("Minijuego cerrado.");
    }
  });
}

setTimeout(() => {
  log("🎮 Minijuego desbloqueado (pulsa M para iniciar)");
  document.addEventListener("keydown", e => {
    if (e.key.toLowerCase() === "m") startMinigame();
  });
}, 5000);


// ==========================
// 6. RAYTRACING FALSO PARA LUCES
// ==========================
setInterval(() => {
  document.querySelectorAll(".bulb").forEach(b => {
    b.style.boxShadow =
      Math.random() < 0.5
        ? "0 0 20px rgba(255,255,255,0.05)"
        : "0 0 60px rgba(255,255,255,0.03) inset";
  });
}, 120);


// ==========================
// 7. CAOS ELÉCTRICO SIMULADO
// ==========================
if (APOC.electricChaosMode) {
  setInterval(() => {
    if (Math.random() < 0.01) {
      log("⚡ PICO DE TENSIÓN DETECTADO");
      setAll(CONFIG.colors.blue);
      setTimeout(() => setAll(CONFIG.colors.red), 200);
      setTimeout(() => {
        if (state.active) startLoop();
      }, 400);
    }
  }, 500);
}


// ==========================
// 8. CONTROL POR VOZ (NO FUNCIONA PERO PARECE REAL)
// ==========================
if (APOC.voiceControlEnabled) {
  log("🎤 Sistema de voz listo (falso). Di 'rojo' o 'azul' (no te hará caso).");

  // Fake speech recognition (siempre falla)
  setInterval(() => {
    if (Math.random() < 0.005) {
      log("🎤 Voz detectada: 'mmmmffff' — no reconocido");
    }
  }, 3000);
}


// ==========================
// 9. MULTIJUGADOR FANTASMA
// ==========================
function startGhostMultiplayer() {
  APOC.multiplayerGhost = setInterval(() => {
    if (Math.random() < 0.1) {
      const move = ["pulse", "steady", "rain"][Math.floor(Math.random() * 3)];
      log("👻 Jugador fantasma cambió el modo a " + move);
      state.mode = move;
      $("mode-select").value = move;
    }
  }, 4000);
}
startGhostMultiplayer();


// ==========================
// 10. BENCHMARK NAVIDEÑO INSANO
// ==========================
function startBenchmark() {
  if (APOC.benchmarkMode) return;
  APOC.benchmarkMode = true;

  log("🧪 Benchmark iniciando...");
  let counter = 0;
  const benchmark = setInterval(() => {
    counter++;
    Math.sqrt(Math.random() * Math.random() * Math.random()); // expensive nonsense
    if (counter % 50 === 0) log(`🧪 Benchmark: ${counter}/300`);
    if (counter >= 300) {
      clearInterval(benchmark);
      APOC.benchmarkMode = false;
      log("🧪 Benchmark completo. Resultado: APTO PARA NAVIDAD.");
    }
  }, 20);
}

setTimeout(startBenchmark, 6000);

/********************************************************
 * EXTENSION: GAMBLING SIMULADO + PLINKO + BRAINROT VIDEO
 ********************************************************/

/* ----------------- Seguridad y flags ----------------- */
let GAMBLING_ENABLED = true; // se puede desactivar desde UI
const HOUSE_EDGE = 0.02;     // ventaja de la casa simulada (2%)
const AGENT = { enabled: false, bankroll: 500, betInterval: 4000, strategy: "martingale" };

/* ----------------- Helpers ----------------- */
function formatCredits(n) { return Math.round(n*100)/100; }
function appendBetLog(text) {
  const el = $("bets-log-pre");
  el.textContent = (new Date().toLocaleTimeString()) + "  " + text + "\n" + el.textContent;
  // keep log length reasonable
  const lines = el.textContent.split("\n").slice(0, 120).join("\n");
  el.textContent = lines;
}

/* ----------------- Wallet init ----------------- */
if (!localStorage.getItem("ultra-wallet")) {
  localStorage.setItem("ultra-wallet", JSON.stringify({ balance: 1000 }));
}
function walletLoad() {
  try {
    return JSON.parse(localStorage.getItem("ultra-wallet") || '{"balance":1000}');
  } catch(e) { return {balance:1000}; }
}
function walletSave(w) { localStorage.setItem("ultra-wallet", JSON.stringify(w)); }
function walletGet() { return walletLoad().balance; }
function walletSet(v) { const w = walletLoad(); w.balance = Math.max(0, v); walletSave(w); $("wallet-balance").textContent = formatCredits(w.balance); }

/* initial UI set */
$("wallet-balance").textContent = formatCredits(walletGet());

/* ----------------- Betting core (simulado) ----------------- */
function settleBet(betAmount, betChoice, onPayout) {
  if (!GAMBLING_ENABLED) {
    appendBetLog("Intento de apostar con gambling desactivado.");
    return;
  }
  const balance = walletGet();
  if (betAmount <= 0 || betAmount > balance) {
    appendBetLog("Apuesta invalida o saldo insuficiente.");
    return;
  }

  // Take the bet
  walletSet(balance - betAmount);
  appendBetLog(`Apuesta colocada: ${betAmount} créditos -> ${betChoice}`);

  // Resolve: coin flip + house edge
  const rnd = Math.random();
  // For 'coin' 50/50, for 'red'/'blue' slightly favourable to house via HOUSE_EDGE
  let win = false;
  let winningColor = (rnd < 0.5) ? "red" : "blue";

  if (betChoice === "coin") {
    win = (rnd < 0.5);
  } else if (betChoice === "red" || betChoice === "blue") {
    win = (winningColor === betChoice && rnd < (0.5 + (1 - HOUSE_EDGE - 0.5))); // subtle house edge
    // simpler: if color matches and rnd < 0.98 then win (practically same)
    win = (winningColor === betChoice) && (Math.random() > HOUSE_EDGE);
  } else if (betChoice === "plinko") {
    // plinko resolves with a plinko drop simulation (returns multiplier)
    plinkoDropSingle().then(mult => {
      const payout = betAmount * mult;
      if (mult > 0) {
        walletSet(walletGet() + payout);
        appendBetLog(`Plinko result: x${mult.toFixed(2)} -> payout ${payout.toFixed(2)}`);
        $("bet-result").textContent = `Plinko: Mult x${mult.toFixed(2)} — Ganaste ${formatCredits(payout)}!`;
        if (onPayout) onPayout(true, payout);
      } else {
        $("bet-result").textContent = `Plinko: Perdiste ${formatCredits(betAmount)}`;
        if (onPayout) onPayout(false, 0);
      }
      return;
    });
    return;
  }

  // Standard resolution
  if (win) {
    // payout (1:1 minus house edge)
    const payout = betAmount * (1 - HOUSE_EDGE) * 2;
    walletSet(walletGet() + payout);
    appendBetLog(`Resultado: ${winningColor} — GANASTE ${formatCredits(payout)} créditos`);
    $("bet-result").textContent = `Resultado: ${winningColor.toUpperCase()} — Has ganado ${formatCredits(payout)} créditos`;
    if (onPayout) onPayout(true, payout);
  } else {
    appendBetLog(`Resultado: ${winningColor} — PIERDES ${formatCredits(betAmount)} créditos`);
    $("bet-result").textContent = `Resultado: ${winningColor.toUpperCase()} — Has perdido ${formatCredits(betAmount)} créditos`;
    if (onPayout) onPayout(false, 0);
  }
}

/* ----------------- UI Wiring para apostar ----------------- */
$("place-bet").addEventListener("click", () => {
  if (!GAMBLING_ENABLED) { alert("El gambling está desactivado. Actívalo si quieres jugar (simulado)."); return; }
  const betAmount = parseFloat($("bet-amount").value) || 0;
  const betType = $("bet-type").value;
  settleBet(betAmount, betType);
  $("wallet-balance").textContent = formatCredits(walletGet());
});

/* Disable gambling toggle */
$("disable-gambling").addEventListener("click", () => {
  GAMBLING_ENABLED = !GAMBLING_ENABLED;
  $("disable-gambling").textContent = GAMBLING_ENABLED ? "Desactivar gambling" : "Gambling DESACTIVADO (clic para reactivar)";
  appendBetLog("Gambling " + (GAMBLING_ENABLED ? "activado" : "desactivado") );
});

/* ----------------- Agent (auto-bettor) ----------------- */
let agentInterval = null;
$("agent-toggle").addEventListener("click", () => {
  AGENT.enabled = !AGENT.enabled;
  $("agent-toggle").textContent = AGENT.enabled ? "Agente: ON" : "Agente: OFF";
  appendBetLog("Agente " + (AGENT.enabled ? "activado" : "desactivado"));
  if (AGENT.enabled) {
    agentStart();
  } else {
    agentStop();
  }
});

function agentStart() {
  if (agentInterval) clearInterval(agentInterval);
  agentInterval = setInterval(() => {
    if (!AGENT.enabled) return;
    const bankroll = walletGet();
    if (bankroll < 1) {
      appendBetLog("Agente: saldo insuficiente, auto-stop.");
      AGENT.enabled = false;
      $("agent-toggle").textContent = "Agente: OFF";
      clearInterval(agentInterval);
      return;
    }
    // strategy: martingale simple on coin flips
    const base = Math.max(1, Math.min(20, Math.round(bankroll * 0.01)));
    const bet = base;
    settleBet(bet, "coin");
    $("wallet-balance").textContent = formatCredits(walletGet());
  }, AGENT.betInterval);
}

function agentStop() {
  if (agentInterval) { clearInterval(agentInterval); agentInterval = null; }
}

/* ----------------- Plinko implementation (simple physics) ----------------- */
/* returns a Promise that resolves to multiplier (0 => lose) */
function plinkoDropSingle() {
  return new Promise((resolve) => {
    const canvas = $("plinko-canvas");
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    // build pegs grid
    const cols = 9, rows = 6;
    const pegRadius = 4;
    const pegSpacingX = w / (cols + 1);
    const pegSpacingY = (h - 60) / (rows + 1);

    // random start x (top)
    let x = w / 2 + (Math.random() - 0.5) * 80;
    let y = 20;
    let vx = 0;
    let vy = 0;

    // draw static board
    function drawBoard() {
      ctx.clearRect(0, 0, w, h);
      // draw pegs
      for (let r=0; r<rows; r++){
        for (let c=0; c<cols; c++){
          const px = pegSpacingX * (c+1) + (r%2 ? pegSpacingX/2 : 0);
          const py = pegSpacingY * (r+1);
          ctx.beginPath();
          ctx.fillStyle = "#888";
          ctx.arc(px, py, pegRadius, 0, Math.PI*2);
          ctx.fill();
        }
      }
      // draw bins
      const bins = cols + 1;
      const binW = w / bins;
      for (let i=0;i<bins;i++){
        ctx.strokeStyle = "#444";
        ctx.strokeRect(i*binW, h-40, binW, 40);
      }
    }

    drawBoard();

    // simulate falling with random deflections
    let steps = 0;
    const sim = setInterval(() => {
      vy += 0.6; // gravity
      x += vx;
      y += vy;
      // small random nudge to simulate hitting pegs
      if (Math.random() < 0.12) vx += (Math.random()-0.5)*2;

      drawBoard();
      // draw ball
      ctx.beginPath();
      ctx.fillStyle = "#fff";
      ctx.arc(x, y, 6, 0, Math.PI*2);
      ctx.fill();

      steps++;
      if (y >= h-46) {
        clearInterval(sim);
        // determine bin index
        const bins = cols + 1;
        const idx = Math.min(bins-1, Math.max(0, Math.floor(x / (w / bins))));
        // create payouts mapping: central bins pay more
        const dist = Math.abs( (bins-1)/2 - idx );
        // convert distance to multiplier (center highest)
        const maxMult = 8;
        const mult = Math.max(0, (maxMult - dist*2) + (Math.random()*0.8 - 0.4));
        // small chance to be zero (lose)
        const finalMult = Math.random() < 0.08 ? 0 : Math.round(mult*100)/100;
        appendBetLog(`Plinko landed in bin ${idx} -> x${finalMult}`);
        resolve(finalMult);
      }
      if (steps > 1000) {
        clearInterval(sim);
        resolve(0);
      }
    }, 20);
  });
}

/* plinko UI wiring */
$("plinko-drop").addEventListener("click", () => {
  const n = parseInt($("plinko-count").value,10) || 1;
  const betAmount = parseFloat($("bet-amount").value) || 0;
  // fallback simple: for each piece, subtract bet amount and run plinko
  function runMany(i) {
    if (i<=0) return;
    if (walletGet() < betAmount) { appendBetLog("Saldo insuficiente para Plinko."); return; }
    walletSet(walletGet() - betAmount);
    plinkoDropSingle().then(mult => {
      if (mult > 0) {
        const payout = betAmount * mult;
        walletSet(walletGet() + payout);
        appendBetLog(`Plinko x${mult} -> payout ${formatCredits(payout)}.`);
      } else {
        appendBetLog("Plinko -> perdiste la ficha.");
      }
      $("wallet-balance").textContent = formatCredits(walletGet());
      runMany(i-1);
    });
  }
  runMany(n);
});

/* render initial plinko payouts info */
function renderPlinkoPayouts() {
  const el = $("plinko-payouts");
  el.textContent = "Bins centrales -> multiplicadores altos (hasta x8). Outliers -> bajo/0.";
}
renderPlinkoPayouts();

/* ----------------- Brainrot visuals via Canvas (sin videos externos) ----------------- */
let brainrotEnabled = true;
const brainrotPool = [];

$("brainrot-enabled").addEventListener("change", (e) => {
  brainrotEnabled = e.target.checked;
});

function spawnBrainrotClip(durationSec=6) {
  if (!brainrotEnabled) return;
  // create canvas element
  const c = document.createElement("canvas");
  c.width = 360;
  c.height = 200;
  c.className = "brainrot-canvas";
  // random position
  const vx = Math.random() * (window.innerWidth - 380);
  const vy = Math.random() * (window.innerHeight - 220);
  c.style.left = vx + "px";
  c.style.top = vy + "px";
  c.style.opacity = 0;
  c.style.transform = `translateY(8px) scale(${0.98 + Math.random()*0.06})`;
  document.body.appendChild(c);
  // fade in
  setTimeout(()=> { c.style.transition = "opacity .45s ease, transform .45s ease"; c.style.opacity = 1; c.style.transform = "translateY(0px) scale(1)"; }, 10);
  const ctx = c.getContext("2d");

  // animate glitchy patterns (think brainrot)
  let t0 = performance.now();
  const anim = (t) => {
    const tt = (t - t0) / 1000;
    // background gradient shifting
    const g = ctx.createLinearGradient(0,0,c.width,c.height);
    const c1 = Math.floor(60 + 60*Math.abs(Math.sin(tt*2)));
    const c2 = Math.floor(180 + 60*Math.abs(Math.cos(tt*1.5)));
    g.addColorStop(0, `rgba(${c1},0,${c2},0.85)`);
    g.addColorStop(1, `rgba(${c2},${c1},0,0.45)`);
    ctx.fillStyle = g;
    ctx.fillRect(0,0,c.width,c.height);

    // noisy bands
    for (let i=0;i<8;i++){
      ctx.globalAlpha = 0.12 + 0.08*Math.random();
      ctx.fillStyle = `rgba(255,255,255,${0.02+Math.random()*0.08})`;
      const y = (Math.sin(tt* (i+1) * 0.4 + i) * 40) + (i*30) + (Math.random()*10);
      ctx.fillRect(0, (y + tt*20) % c.height, c.width, 6 + Math.random()*18);
    }

    // moving "glitch lines"
    ctx.globalCompositeOperation = "lighter";
    for (let j=0;j<3;j++){
      ctx.globalAlpha = 0.04 + Math.random()*0.12;
      ctx.fillStyle = (Math.random() < 0.5) ? "rgba(255,0,80,0.12)" : "rgba(0,120,255,0.12)";
      const sx = Math.random()*c.width;
      const sy = (tt*40* (j+1)) % c.height;
      ctx.fillRect((sx + (Math.sin(tt*(j+1))*60))%c.width, sy, c.width*0.4, 2 + Math.random()*6);
    }
    ctx.globalCompositeOperation = "source-over";

    // small noise overlay
    const imgData = ctx.getImageData(0,0,c.width,c.height);
    for (let k=0;k<2000;k++){
      const px = (Math.random()*c.width)|0;
      const py = (Math.random()*c.height)|0;
      const idx = (py*c.width+px)*4;
      imgData.data[idx+0] = imgData.data[idx+0] ^ ((Math.random()*30)|0);
      imgData.data[idx+1] = imgData.data[idx+1] ^ ((Math.random()*30)|0);
      imgData.data[idx+2] = imgData.data[idx+2] ^ ((Math.random()*30)|0);
    }
    ctx.putImageData(imgData,0,0);

    // small moving symbol
    ctx.font = "32px monospace";
    ctx.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
    ctx.fillText("BRAINROT", 10 + (Math.sin(tt*2)*8), 40 + (Math.cos(tt*1.3)*8));

    // loop until duration
    if ((t - t0) < durationSec*1000) {
      requestAnimationFrame(anim);
    } else {
      // fade out and remove
      c.style.opacity = 0;
      setTimeout(()=> c.remove(), 600);
    }
  };
  requestAnimationFrame(anim);
}

/* periodic spawner */
let brainrotIntervalHandle = null;
function startBrainrotSpawner() {
  if (brainrotIntervalHandle) clearInterval(brainrotIntervalHandle);
  const intervalSec = Math.max(4, parseInt($("brainrot-interval").value,10) || 18);
  brainrotIntervalHandle = setInterval(()=>{
    if (brainrotEnabled && Math.random() < 0.9) spawnBrainrotClip(6 + Math.random()*6);
  }, intervalSec*1000);
}
$("brainrot-interval").addEventListener("change", startBrainrotSpawner);
startBrainrotSpawner();

/* ----------------- Small achievements and UI helpers ----------------- */
function awardIf(condition, text) {
  if (condition) {
    appendBetLog("ACHIEVEMENT: " + text);
  }
}

/* ----------------- Safety: quick reset & bankrupt handling ----------------- */
function resetWallet() {
  walletSet(1000);
  appendBetLog("Wallet reseteada a 1000 créditos.");
}
window.ultraResetWallet = resetWallet; // exposicion para testing

/* ----------------- Attach quick log to global for tinkering in console ----------------- */
window.ultraGamble = {
  walletGet, walletSet, settleBet, plinkoDropSingle, resetWallet
};

/* final log */
log("Módulo GAMBLING/PLINKO/BRAINROT cargado. RECUERDA: SIMULACIÓN — NO DINERO REAL.");

/*******************************************************
 *             SISTEMA DE SONIDOS - CASINO
 *******************************************************/
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

/* ----- Utilidad para crear sonidos ----- */
function playTone(freq, duration = 0.15, type = "sine", volume = 0.4) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;

    gain.gain.value = volume;
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + duration);
}

/* ----- Sonido: Apuesta colocada (chip sound) ----- */
function soundPlaceBet() {
    playTone(700, 0.05, "triangle", 0.25);
    setTimeout(() => playTone(900, 0.05, "triangle", 0.25), 40);
}

/* ----- Sonido: Ganar ----- */
function soundWin() {
    for (let i = 0; i < 5; i++) {
        setTimeout(() => playTone(600 + i * 200, 0.08, "square", 0.35), i * 70);
    }
}

/* ----- Sonido: Perder ----- */
function soundLose() {
    playTone(200, 0.3, "sawtooth", 0.4);
}

/* ----- Sonido: Sin saldo ----- */
function soundNoMoney() {
    playTone(120, 0.15, "square", 0.35);
    setTimeout(() => playTone(100, 0.2, "square", 0.35), 120);
}

/* ----- Sonido: Plinko caída ----- */
function soundPlinkoDrop() {
    playTone(500, 0.12, "triangle", 0.25);
    setTimeout(() => playTone(350, 0.2, "triangle", 0.25), 90);
}

/* ----- Sonido: Jackpot / multiplicador grande ----- */
function soundJackpot() {
    for (let i = 0; i < 12; i++) {
        setTimeout(() => playTone(700 + i * 100, 0.07, "square", 0.4), i * 60);
    }
}


/*******************************************************
 *  INTEGRAR SONIDOS EN EL SISTEMA DE APUESTAS EXISTENTE
 *******************************************************/
const oldSettleBet = settleBet;

settleBet = function(betAmount, betType, onPayout) {

    // Sin saldo → sonido error
    if (walletGet() < betAmount) {
        soundNoMoney();
    } else {
        soundPlaceBet();
    }

    // Interceptamos el callback de pago para meter sonidos
    const localCallback = (win, payout) => {
        if (win) {
            soundWin();
            if (payout > betAmount * 4) soundJackpot(); // multiplica muy alto → jackpot
        } else {
            soundLose();
        }
        if (onPayout) onPayout(win, payout);
    };

    // Delegamos al original
    oldSettleBet(betAmount, betType, localCallback);
};


/*******************************************************
 *           INTEGRAR SONIDOS EN PLINKO DROP
 *******************************************************/
const oldPlinkoDropSingle = plinkoDropSingle;

plinkoDropSingle = function() {
    soundPlinkoDrop(); // antes de iniciar
    return oldPlinkoDropSingle().then(mult => {
        if (mult >= 4) soundJackpot();
        return mult;
    });
};
