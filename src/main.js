import "./style.css";
import "./intro.js";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  WEAPONS,
  CHARACTERS,
  applyCharacter,
  calcDamageFalloff,
  HEADSHOT_MULT,
  RAPID_FIRE_MULT,
  enemiesPerWave,
  waveSpeedMult,
  waveAccuracyMult,
  POWERUP_COSTS,
  isNight,
  getDarkness,
  pnoise,
  difficultyMult,
  normalizeLoadout,
  DEFAULT_LOADOUT,
  cashFromScore,
  Economy,
  deserializeSave,
  SAVE_STORAGE_KEY,
  LEGACY_CASH_STORAGE_KEY,
  graphicsPreset,
  placeAlongRoads,
  isBossWave,
  bossHealth,
  BOSS_SPECIAL,
  isEnemyUnlocked,
  unlockedEnemyTypes,
  enemyPayout,
  EXPLODER,
  radialDamage,
  streakTier,
  streakTone,
} from "./game-logic.js";
import { createRouter } from "./screens.js";

/* ======= MOBILE DETECTION ======= */
const isMobile = 'ontouchstart' in window;

/* ======= HELPER: position mesh and add to group ======= */
function addMesh(parent, mesh, x, y, z, rx, ry, rz){
  if(x!==undefined) mesh.position.set(x,y||0,z||0);
  if(rx!==undefined) mesh.rotation.set(rx,ry||0,rz||0);
  parent.add(mesh); return mesh;
}

/* ======= WEAPONS (data lives in game-logic.js) ======= */

/* ======= AUDIO ENGINE (from audio agent) ======= */
let audioCtx = null, masterGain = null, noiseBuffer = null, ambientNode = null;

function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.5;
  masterGain.connect(audioCtx.destination);
  const bufLen = audioCtx.sampleRate * 2;
  noiseBuffer = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
}

function makeNoise(duration, gainVal, filterFreq, filterType) {
  if (!audioCtx) return;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const g = audioCtx.createGain();
  const t = audioCtx.currentTime;
  g.gain.setValueAtTime(gainVal, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  if (filterFreq) {
    const f = audioCtx.createBiquadFilter();
    f.type = filterType || 'lowpass';
    f.frequency.value = filterFreq;
    src.connect(g); g.connect(f); f.connect(masterGain);
  } else {
    src.connect(g); g.connect(masterGain);
  }
  src.start(t); src.stop(t + duration);
  return { src, gain: g };
}

function makeTone(freq, duration, gainVal, type, startOffset) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  const t = audioCtx.currentTime + (startOffset || 0);
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.001, audioCtx.currentTime);
  g.gain.setValueAtTime(gainVal, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + duration);
  return { osc, gain: g };
}

function playGunshot(weaponIdx) {
  if (!audioCtx) return;
  if (weaponIdx === 0) {
    makeNoise(0.1, 0.6, 3000, 'lowpass');
    makeTone(150, 0.08, 0.35, 'sine');
  } else if (weaponIdx === 1) {
    makeNoise(0.2, 0.8, 1200, 'lowpass');
    makeTone(80, 0.2, 0.5, 'sine');
    makeNoise(0.15, 0.4, 5000, 'highpass');
  } else if (weaponIdx === 2) {
    makeNoise(0.05, 0.9, 6000, 'highpass');
    makeTone(200, 0.4, 0.3, 'sine');
    const t = audioCtx.currentTime;
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    const f = audioCtx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 800; f.Q.value = 2;
    src.connect(g); g.connect(f); f.connect(masterGain);
    src.start(t + 0.05); src.stop(t + 0.85);
  } else {
    makeNoise(0.06, 0.4, 4000, 'lowpass');
    makeTone(220, 0.05, 0.25, 'sine');
  }
}

function playReload() { if (!audioCtx) return; makeTone(3500, 0.06, 0.3, 'sine'); makeTone(4200, 0.06, 0.35, 'sine', 0.2); }
function playImpact() { if (!audioCtx) return; makeNoise(0.08, 0.35, 2000, 'highpass'); }
function playEnemyDeath() { if (!audioCtx) return; makeTone(60, 0.25, 0.4, 'sine'); makeNoise(0.15, 0.3, 1500, 'lowpass'); }
function playHeadshot() { if (!audioCtx) return; makeTone(1200, 0.15, 0.45, 'sine'); makeTone(1800, 0.1, 0.2, 'sine'); }
function playDamage() { if (!audioCtx) return; makeTone(80, 0.3, 0.4, 'sine'); makeNoise(0.1, 0.2, 200, 'lowpass'); }

function playWaveStart() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(200, t);
  osc.frequency.exponentialRampToValueAtTime(800, t + 0.5);
  g.gain.setValueAtTime(0.25, t);
  g.gain.setValueAtTime(0.25, t + 0.4);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + 0.7);
}

let lastFootstepTime = 0;
function getFootstepSurface(){
  const px=camera.position.x, pz=camera.position.z;
  const wdx=px-20,wdz=pz-(-20);
  if(Math.sqrt(wdx*wdx+wdz*wdz)<7) return 'water';
  for(const [bx,bz,bw,bh,bd] of buildingData){
    const dx=Math.abs(px-bx)-bw/2, dz=Math.abs(pz-bz)-bd/2;
    if(dx<2&&dx>-bw/2&&dz<2&&dz>-bd/2) return 'concrete';
  }
  const dirtZ=Math.sin(px*0.3)*5;
  if(Math.abs(pz-dirtZ)<3&&px>-30&&px<30) return 'dirt';
  return 'grass';
}
function playFootstep() {
  if (!audioCtx) return;
  const now = performance.now();
  const isSprinting=keys.shift&&!keys.c, isCrouching=keys.c;
  const interval=isSprinting?280:isCrouching?600:400;
  if (now - lastFootstepTime < interval) return;
  lastFootstepTime = now;
  const pv=0.8+Math.random()*0.4;
  const surface=getFootstepSurface();
  if(surface==='water'){makeNoise(0.12,0.15*pv,400,'lowpass');makeTone(60*pv,0.1,0.08,'sine');}
  else if(surface==='dirt'){makeNoise(0.06,0.12*pv,800,'bandpass');makeTone(120*pv,0.05,0.06,'sine');}
  else if(surface==='concrete'){makeNoise(0.04,0.14*pv,2000,'highpass');makeTone(200*pv,0.03,0.1,'sine');}
  else{makeTone((100+Math.random()*60)*pv,0.08,0.12,'sine');makeNoise(0.05,0.08,600,'lowpass');}
}

function playAmbient() {
  if (!audioCtx || ambientNode) return;
  ambientNode = audioCtx.createBufferSource();
  ambientNode.buffer = noiseBuffer;
  ambientNode.loop = true;
  const g = audioCtx.createGain();
  g.gain.value = 0.04;
  const f = audioCtx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 400; f.Q.value = 1;
  ambientNode.connect(g); g.connect(f); f.connect(masterGain);
  ambientNode.start();
  ambientNode._gain = g; ambientNode._filter = f;
}

function updateAmbientFilter() {
  if (ambientNode && ambientNode._filter) {
    ambientNode._filter.frequency.value = S.weather === 'rain' ? 800 : 400;
    if (ambientNode._gain) ambientNode._gain.gain.value = S.weather === 'rain' ? 0.07 : 0.04;
  }
}

/* ======= STATE ======= */
const S = {
  score:0, kills:0, wave:1, health:100, maxHealth:100,
  weaponIdx:0, ammo:30, reloading:false, gameOver:false, started:false,
  zoomed:false, thermalActive:false, rapidFire:false, shieldActive:false,
  thermalUnlocked:false, droneUnlocked:false, rapidUnlocked:false, shieldUnlocked:false,
  enemiesPerWave:5, baseSpeed:0.06, lastShot:0,
  weather:'sunny', weatherTimer:0, weatherDuration:50,
  sensitivity:0.002, masterVolume:0.5,
  paused:false,
  shotsFired:0, shotsHit:0, damageDealt:0, damageTaken:0,
  killStreak:0, bestKillStreak:0, startTime:0,
  waveTransition:false, waveCountdown:0,
  recoilIndex:0, recoilResetTimer:0, headshots:0,
  grenades:3, maxGrenades:3, grenadeTimer:0,
  timeOfDay:18.3, timeRate:1/300,
  flashlightOn:false, flashlightBattery:100, flashlightAutoEnabled:false,
  // Character stat multipliers (1.0 = baseline). Set on DEPLOY via applyCharacter.
  speedMult:1, damageMult:1, reloadMult:1, characterId:CHARACTERS[0].id,
  // Run config chosen in the menus. mode/difficulty come from mode-select;
  // loadout is [primaryIdx, secondaryIdx] and in-game weapon switch cycles only
  // these two. Defaults keep the original behaviour if a run starts unconfigured.
  mode:'survival', difficulty:'vice', loadout:[...DEFAULT_LOADOUT], cash:0,
  // Folded meta-upgrade effects for the run. Starts at identity so an empty
  // save changes nothing; refreshed from the persistent save at each run start.
  upgrades: Economy.ownedEffects(null)
};
// Expose the live state object for debugging and automated smoke checks.
window.WZ_STATE = S;

// The persistent meta-progression save (cash + owned upgrade ids). Loaded once
// on boot, refreshed from storage at each run start, and rewritten when cash is
// banked at game over. Pure logic lives in game-logic.js; this owns storage.
function loadSaveFromStorage(){
  let raw=null, legacy=0;
  try{
    raw=localStorage.getItem(SAVE_STORAGE_KEY);
    legacy=parseInt(localStorage.getItem(LEGACY_CASH_STORAGE_KEY),10)||0;
  }catch(e){ /* storage unavailable */ }
  return deserializeSave(raw, legacy);
}
function persistSave(save){
  try{
    localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
    localStorage.removeItem(LEGACY_CASH_STORAGE_KEY);
  }catch(e){ /* storage may be unavailable */ }
}
let metaSave = loadSaveFromStorage();
S.cash = metaSave.cash;
function weapon(){ return WEAPONS[S.weaponIdx]; }
// Effective magazine size for the current weapon after the Extended Mag
// upgrade. Rounded and never below 1 so a clip always holds something. Every
// place that fills the clip (reload, weapon switch, run start) reads this so
// the upgrade applies uniformly.
function magSize(){ return Math.max(1, Math.round(weapon().maxAmmo * (S.upgrades?.magazineMult || 1))); }

/* ======= WEAPON SWITCH ANIMATION STATE ======= */
const switchAnim = { active:false, startTime:0, phase:'down', weaponIdx:0 };

/* ======= LAST KILLER TRACKING ======= */
let lastKillerType = 'Soldier';

/* ======= RELOAD ANIMATION STATE ======= */
const reloadAnim = { active:false, startTime:0, duration:1500, phase:-1 };

/* ======= GRENADE SYSTEM STATE ======= */
const grenades = [];
const grenadeTrails = [];
let grenadeThrowAnim = { active:false, startTime:0, duration:300 };

/* ======= MOVEMENT STATE ======= */
const keys = { w:false, a:false, s:false, d:false, shift:false, space:false, c:false };
let velocityY = 0, grounded = true, bobPhase = 0, crouchY = 1.7, currentFOV = 75;

/* ======= PERFORMANCE MONITOR ======= */
let fpsFrames = 0, fpsLastTime = performance.now(), fpsValue = 60, fpsVisible = false;
let frameCount = 0;

/* ======= OBJECT POOLS ======= */
const pools = { tracers:[], hitParticles:[], shells:[], bloodDecals:[] };
function poolGet(pool) { for(let i=0;i<pool.length;i++) if(!pool[i].active) { pool[i].active=true; pool[i].mesh.visible=true; return pool[i]; } return null; }
function poolRelease(item) { item.active=false; item.mesh.visible=false; item.mesh.position.set(0,-999,0); }

/* ======= LOD ARRAYS ======= */
const treeRefs = [];
const flowerGroups = [];
const grassGroups = [];

/* ======= VISUAL FX STATE (from VFX agent) ======= */
let screenShake = 0;
let timeScale = 1.0;
let timeScaleTarget = 1.0;
let timeScaleLerpSpeed = 0;
let mouseDeltaX = 0, mouseDeltaY = 0;
let smoothMouseDX = 0, smoothMouseDY = 0;

/* ======= SHOOTING FEEL VARIABLES ======= */
let crosshairSpread = 0;
let crosshairFreezeTimer = 0;
let crosshairTintTimer = 0;
let crosshairTintColor = '';
let crosshairKillScale = 1.0;
let rapidFireShake = 0;
let lastFireTime = 0;
let sustainedFireTimer = 0;

const bloodDecals = [];
const MAX_DECALS = 50;
const fireflies = [];
const debrisParticles = [];
let lensFlareGroup = null;

/* ======= THREE SETUP ======= */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87CEEB);
const camera = new THREE.PerspectiveCamera(75, innerWidth/innerHeight, 0.1, 600);
camera.position.set(0,1.7,0);
const baseFOV = 75;

const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.5;
// Manual reset so render stats accumulate across every composer pass in a
// frame; WZ_RENDERINFO then reports the true per-frame draw-call total.
renderer.info.autoReset = false;
document.body.prepend(renderer.domElement);

/* ======= POST-PROCESSING: BLOOM + CHROMATIC ABERRATION ======= */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// strength is set live by the quality preset; radius 0.45 spreads the glow,
// threshold 0.7 lets the bright neon trim/windows bloom while ordinary lit
// surfaces stay crisp instead of washing out.
const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.45, 0.7);
composer.addPass(bloomPass);
// Graphics-quality bloom baseline, set by the settings screen (low/med/high).
// The day/night loop scales around this so quality stays in effect.
let qualityBloom = 0.45;

const ChromaticAberrationShader = {
  uniforms: {
    tDiffuse: { value: null },
    amount: { value: 0.0 }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float amount;
    varying vec2 vUv;
    void main() {
      float r = texture2D(tDiffuse, vUv + vec2(amount, 0.0)).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - vec2(amount, 0.0)).b;
      gl_FragColor = vec4(r, g, b, 1.0);
    }
  `
};
const aberrationPass = new ShaderPass(ChromaticAberrationShader);
composer.addPass(aberrationPass);
let chromaticAmount = 0;

// Film grain + vignette + color grading post-process
const FilmGrainShader = {
  uniforms:{tDiffuse:{value:null},uTime:{value:0},uGrainStrength:{value:0.06},uVignette:{value:0.4},uContrast:{value:1.08},uSaturation:{value:1.1}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`
    uniform sampler2D tDiffuse; uniform float uTime,uGrainStrength,uVignette,uContrast,uSaturation;
    varying vec2 vUv;
    float rand(vec2 co){return fract(sin(dot(co,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec4 col=texture2D(tDiffuse,vUv);
      // Film grain
      float grain=(rand(vUv*uTime)-0.5)*uGrainStrength;
      col.rgb+=grain;
      // Vignette
      float d=distance(vUv,vec2(0.5));
      col.rgb*=smoothstep(0.8,0.3,d*uVignette*2.0);
      // Contrast
      col.rgb=(col.rgb-0.5)*uContrast+0.5;
      // Saturation
      float lum=dot(col.rgb,vec3(0.299,0.587,0.114));
      col.rgb=mix(vec3(lum),col.rgb,uSaturation);
      // Faint warm-magenta grade: lift the reds/blues a touch and ease green
      // down so the whole frame leans Vice-City neon without tinting skin.
      col.r+=0.018; col.b+=0.006; col.g-=0.004;
      gl_FragColor=vec4(clamp(col.rgb,0.0,1.0),1.0);
    }
  `
};
const filmPass = new ShaderPass(FilmGrainShader);
composer.addPass(filmPass);

// Live render stats for perf measurement and automated checks. Reads the
// renderer's per-frame counters after the last composer render.
window.WZ_RENDERINFO = () => ({
  calls: renderer.info.render.calls,
  tris: renderer.info.render.triangles,
  programs: renderer.info.programs?.length,
});

// Live render-config probe for the quality-preset checks: reports the active
// pixel ratio, shadow-map size, whether shadows are enabled and bloom strength.
window.WZ_CFG = () => ({
  pixelRatio: renderer.getPixelRatio(),
  shadowMapSize: sunLight.shadow.mapSize.x,
  shadows: renderer.shadowMap.enabled,
  bloom: bloomPass.strength,
});

let yaw=0, pitch=0;
const euler = new THREE.Euler(0,0,0,'YXZ');
document.addEventListener('mousemove', e=>{
  if(!S.started||S.gameOver||S.paused) return;
  mouseDeltaX = e.movementX;
  mouseDeltaY = e.movementY;
  const sens = S.zoomed ? S.sensitivity*0.4 : S.sensitivity;
  yaw -= e.movementX*sens;
  pitch -= e.movementY*sens;
  pitch = Math.max(-Math.PI/2.2, Math.min(Math.PI/2.2, pitch));
  euler.set(pitch, yaw, 0);
  camera.quaternion.setFromEuler(euler);
});

/* ======= LIGHTING ======= */
const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
scene.add(ambientLight);
const sunLight = new THREE.DirectionalLight(0xfffaed, 2.2);
sunLight.position.set(60,100,40);
sunLight.castShadow = true;
// 2048 is the default/medium map; the quality preset overrides this live.
// The frustum is tightened to the part of the arena the player actually moves
// through so the shadow texels land where they matter.
sunLight.shadow.mapSize.set(2048,2048);
sunLight.shadow.camera.far = 200;
sunLight.shadow.camera.left = sunLight.shadow.camera.bottom = -70;
sunLight.shadow.camera.right = sunLight.shadow.camera.top = 70;
sunLight.shadow.bias = -0.001;
scene.add(sunLight);
const hemiLight = new THREE.HemisphereLight(0x88ccff, 0x556B2F, 0.7);
scene.add(hemiLight);
scene.add(new THREE.DirectionalLight(0xaaccff, 0.4)).position.set(-40,30,-20);

// Sun
const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(7,16,16), new THREE.MeshBasicMaterial({color:0xff9a3c}));
sunMesh.material.toneMapped = false;
sunMesh.position.set(60,100,40); scene.add(sunMesh);
const sunGlow = new THREE.Mesh(new THREE.SphereGeometry(16,16,16), new THREE.MeshBasicMaterial({color:0xff6a8c,transparent:true,opacity:0.22}));
sunGlow.position.copy(sunMesh.position); scene.add(sunGlow);

for(let i=0;i<8;i++){
  const fg = new THREE.Mesh(new THREE.CircleGeometry(0.5+Math.random(),8), new THREE.MeshBasicMaterial({color:0xffffcc,transparent:true,opacity:0.08+Math.random()*0.06,side:THREE.DoubleSide}));
  fg.position.set(sunMesh.position.x+(Math.random()-0.5)*15, sunMesh.position.y+(Math.random()-0.5)*10, sunMesh.position.z+(Math.random()-0.5)*15);
  scene.add(fg);
}

/* ======= SKY ======= */
const skyMat = new THREE.ShaderMaterial({
  uniforms:{ topColor:{value:new THREE.Color(0x0066ee)}, bottomColor:{value:new THREE.Color(0x99ccff)}, offset:{value:20}, exponent:{value:0.35} },
  vertexShader:`varying vec3 vWP; void main(){vec4 wp=modelMatrix*vec4(position,1.0);vWP=wp.xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform vec3 topColor;uniform vec3 bottomColor;uniform float offset;uniform float exponent;varying vec3 vWP;
    void main(){float h=normalize(vWP+offset).y;gl_FragColor=vec4(mix(bottomColor,topColor,max(pow(max(h,0.0),exponent),0.0)),1.0);}`,
  side:THREE.BackSide
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(250,32,32), skyMat));

// Default atmospheric fog (soft distance haze)
scene.fog = new THREE.FogExp2(0x99bbdd, 0.003);

// God rays placeholder — volumetric light scatter via radial screen overlay
const godRayMat = new THREE.ShaderMaterial({
  transparent:true, depthWrite:false,
  uniforms:{
    sunScreenPos:{value:new THREE.Vector2(0.5,0.5)},
    intensity:{value:0.0}
  },
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`,
  fragmentShader:`
    uniform vec2 sunScreenPos; uniform float intensity;
    varying vec2 vUv;
    void main(){
      vec2 delta=vUv-sunScreenPos;
      float d=length(delta);
      float falloff=max(0.0,1.0-d*1.5);
      vec2 dir=normalize(delta);
      float rays=0.0;
      for(int i=0;i<8;i++){
        float t=float(i)/8.0*0.3;
        vec2 samplePos=vUv-dir*t;
        float samp=max(0.0,1.0-length(samplePos-sunScreenPos)*2.0);
        rays+=samp;
      }
      rays/=8.0;
      float glow=falloff*falloff*0.3+rays*0.2;
      gl_FragColor=vec4(1.0,0.95,0.8,glow*intensity);
    }
  `
});
const godRayQuad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),godRayMat);
godRayQuad.frustumCulled=false;
const godRayScene=new THREE.Scene();godRayScene.add(godRayQuad);
const godRayCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);

/* ======= STARS ======= */
const starsGeo=new THREE.BufferGeometry();const starsCount=200;const starsPos2=new Float32Array(starsCount*3);
for(let i=0;i<starsCount;i++){const theta=Math.random()*Math.PI*2;const phi=Math.acos(Math.random()*0.8+0.2);const r=200;starsPos2[i*3]=r*Math.sin(phi)*Math.cos(theta);starsPos2[i*3+1]=r*Math.cos(phi);starsPos2[i*3+2]=r*Math.sin(phi)*Math.sin(theta);}
starsGeo.setAttribute('position',new THREE.BufferAttribute(starsPos2,3));
const starsMat=new THREE.PointsMaterial({color:0xffffff,size:0.8,transparent:true,opacity:0});
const starsMesh=new THREE.Points(starsGeo,starsMat);scene.add(starsMesh);

/* ======= MOON ======= */
const moonMesh=new THREE.Mesh(new THREE.SphereGeometry(4,16,16),new THREE.MeshBasicMaterial({color:0xddddcc,transparent:true,opacity:0}));
moonMesh.position.set(-60,-50,-40);scene.add(moonMesh);
const moonGlow=new THREE.Mesh(new THREE.SphereGeometry(6,16,16),new THREE.MeshBasicMaterial({color:0xaaaacc,transparent:true,opacity:0}));
moonGlow.position.copy(moonMesh.position);scene.add(moonGlow);

/* ======= FLASHLIGHT ======= */
const flashlightSpot=new THREE.SpotLight(0xfff8e0,0,40,0.5,0.3,1);
flashlightSpot.visible=false;camera.add(flashlightSpot);flashlightSpot.position.set(0,0,0);
flashlightSpot.target.position.set(0,0,-1);camera.add(flashlightSpot.target);
function toggleFlashlight(){
  if(S.flashlightBattery<=0&&!S.flashlightOn)return;S.flashlightOn=!S.flashlightOn;
  flashlightSpot.visible=S.flashlightOn;flashlightSpot.intensity=S.flashlightOn?3:0;
  document.getElementById('flashlight-hud').style.display=S.flashlightOn?'block':'none';
  if(S.flashlightOn&&S.thermalActive){S.thermalActive=false;document.getElementById('thermal-overlay').style.opacity='0';
    enemies.forEach(e=>{if(e.alive)e.model.traverse(c=>{if(c.isMesh&&c.material&&c.material.emissive){c.material.emissive.setHex(0x000000);c.material.emissiveIntensity=0;}});});}
}
function updateFlashlight(delta){
  if(S.flashlightOn){S.flashlightBattery-=2*delta;if(S.flashlightBattery<=0){S.flashlightBattery=0;S.flashlightOn=false;flashlightSpot.visible=false;flashlightSpot.intensity=0;document.getElementById('flashlight-hud').style.display='none';}}
  else{S.flashlightBattery=Math.min(100,S.flashlightBattery+1*delta);}
  if(S.flashlightOn){document.getElementById('battery-fill').style.width=S.flashlightBattery+'%';document.getElementById('battery-fill').style.background=S.flashlightBattery>30?'linear-gradient(90deg,#ffcc00,#ffee44)':'linear-gradient(90deg,#ff4444,#ff8844)';}
}

/* ======= DAY/NIGHT CYCLE (isNight/getDarkness in game-logic.js) ======= */
function lerpColor(c1,c2,t){return new THREE.Color(c1.r+(c2.r-c1.r)*t,c1.g+(c2.g-c1.g)*t,c1.b+(c2.b-c1.b)*t);}
let currentDarkness=0;
function updateDayNightCycle(delta){
  S.timeOfDay+=S.timeRate*delta;if(S.timeOfDay>=24)S.timeOfDay-=24;if(S.timeOfDay<0)S.timeOfDay+=24;
  const tod=S.timeOfDay,darkness=getDarkness(tod);currentDarkness=darkness;
  const sunAngle=((tod-6)/12)*Math.PI,sunY=Math.sin(sunAngle)*100,sunX=Math.cos(sunAngle)*80;
  sunMesh.position.set(sunX,Math.max(sunY,-50),40);sunGlow.position.copy(sunMesh.position);sunLight.position.copy(sunMesh.position);
  moonMesh.position.set(-sunX,Math.max(-sunY,-50),-40);moonGlow.position.copy(moonMesh.position);
  moonMesh.material.opacity=darkness*0.9;moonGlow.material.opacity=darkness*0.12;
  starsMat.opacity=darkness*0.8;sunMesh.visible=sunY>-10;sunGlow.visible=sunY>-10;
  let topCol,botCol,bgCol,sI,aI,hI,xp,sC;
  // Vice City palette — 80s Miami: warm teal daytime, neon-magenta sunset,
  // and a purple city night instead of black.
  const dayTop=new THREE.Color(0x1aa6e8),dayBot=new THREE.Color(0xffc8a8),dayBg=new THREE.Color(0x5fc8e8);
  const nightTop=new THREE.Color(0x1a0b3e),nightBot=new THREE.Color(0x5e2a7e),nightBg=new THREE.Color(0x2a1248);
  const dawnBot=new THREE.Color(0xff6b9d),dawnBg=new THREE.Color(0xff8e6b);
  const duskBot=new THREE.Color(0xff4d8d),duskBg=new THREE.Color(0xff7e5f);
  if(tod>=7&&tod<=17){topCol=dayTop;botCol=dayBot;bgCol=dayBg;sI=2.2;aI=0.9;hI=0.7;xp=1.5;sC=0xfffaed;}
  else if(tod>=5&&tod<7){const t=(tod-5)/2;topCol=lerpColor(nightTop,dayTop,t);botCol=lerpColor(dawnBot,dayBot,t);bgCol=lerpColor(dawnBg,dayBg,t);sI=0.3+t*1.9;aI=0.15+t*0.75;hI=0.2+t*0.5;xp=0.8+t*0.7;sC=t<0.5?0xffaa66:0xfffaed;}
  else if(tod>17&&tod<19){const t=(tod-17)/2;topCol=lerpColor(dayTop,nightTop,t);botCol=lerpColor(dayBot,duskBot,t*0.95);bgCol=lerpColor(dayBg,duskBg,t*0.7);sI=2.2-t*2.0;aI=0.9-t*0.7;hI=0.7-t*0.4;xp=1.6-t*0.35;sC=0xff6a33;}
  else{topCol=nightTop;botCol=nightBot;bgCol=nightBg;sI=0.1;aI=0.15;hI=0.1;xp=0.5;sC=0x4466aa;}
  if(S.weather==='cloudy'){sI*=0.5;aI*=0.8;}else if(S.weather==='rain'){sI*=0.3;aI*=0.6;}else if(S.weather==='golden'){sC=0xffaa44;xp*=1.1;}
  const wFD=S.weather==='rain'?0.009:S.weather==='cloudy'?0.005:0;
  scene.fog=wFD>0?new THREE.FogExp2(bgCol,wFD):(darkness>0.3?new THREE.FogExp2(bgCol,0.003*darkness):null);
  skyMat.uniforms.topColor.value.copy(topCol);skyMat.uniforms.bottomColor.value.copy(botCol);scene.background.copy(bgCol);
  sunLight.intensity=sI;sunLight.color.setHex(sC);ambientLight.intensity=aI;hemiLight.intensity=hI;renderer.toneMappingExposure=xp;
  const hrs=Math.floor(tod),mns=Math.floor((tod-hrs)*60),ap=hrs>=12?'PM':'AM',h12=hrs%12||12;
  const tStr=h12+':'+String(mns).padStart(2,'0')+' '+ap;
  const ind=document.getElementById('weather-indicator');
  const wE=S.weather==='rain'?'\uD83C\uDF27\uFE0F':S.weather==='cloudy'?'\u2601\uFE0F':S.weather==='golden'?'\uD83C\uDF05':'';
  const tE=isNight(tod)?'\uD83C\uDF19':'\u2600\uFE0F';
  ind.textContent=tE+' '+tStr+(wE?'  '+wE:'');
  bloomPass.strength=qualityBloom*(isNight(tod)?1.55:1.0);
  if(isNight(tod)&&!S.flashlightAutoEnabled){S.flashlightAutoEnabled=true;if(!S.flashlightOn&&S.flashlightBattery>0){S.flashlightOn=true;flashlightSpot.visible=true;flashlightSpot.intensity=3;document.getElementById('flashlight-hud').style.display='block';}}
  if(!isNight(tod))S.flashlightAutoEnabled=false;
  enemies.forEach(e=>{if(!e.alive)return;if(!e._eyeGlows){e._eyeGlows=[];e.model.traverse(c=>{if(c.isMesh&&c.geometry&&c.geometry.parameters&&c.geometry.parameters.radius===0.025)e._eyeGlows.push(c);});}
    e._eyeGlows.forEach(eye=>{if(darkness>0.3&&!S.thermalActive){if(!eye.material.emissive)eye.material.emissive=new THREE.Color();eye.material.emissive.setHex(e.type==='boss'?0xff0000:0xff4400);eye.material.emissiveIntensity=darkness*1.5;}else if(!S.thermalActive){if(eye.material.emissive)eye.material.emissiveIntensity=0;}});
  });
}

/* ======= CLOUDS ======= */
const clouds=[];
function mkCloud(x,y,z){
  const g=new THREE.Group();
  const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,transparent:true,opacity:0.88});
  for(let i=0;i<6+Math.random()*5;i++){
    const s=2.5+Math.random()*4;
    const p=new THREE.Mesh(new THREE.SphereGeometry(s,8,8),m.clone());
    p.position.set((Math.random()-0.5)*10,(Math.random()-0.5)*2,(Math.random()-0.5)*8);
    p.scale.y=0.5+Math.random()*0.2;
    g.add(p);
  }
  g.position.set(x,y,z); scene.add(g); clouds.push(g);
}
for(let i=0;i<18;i++) mkCloud((Math.random()-0.5)*300, 35+Math.random()*35, (Math.random()-0.5)*300);

/* ======= PROCEDURAL GROUND SHADER ======= */
const groundGeo = new THREE.PlaneGeometry(250,250,200,200);
const gPA = groundGeo.attributes.position;
for(let i=0;i<gPA.count;i++){
  const x=gPA.getX(i), y=gPA.getY(i), d=Math.sqrt(x*x+y*y);
  if(d>10) gPA.setZ(i, (Math.sin(x*0.1)*Math.cos(y*0.1)*0.8 + (Math.random()-0.5)*0.5) * Math.min(d/40,1));
}
groundGeo.computeVertexNormals();

// Procedural noise texture for ground
const gndCanvas = document.createElement('canvas');
gndCanvas.width = gndCanvas.height = 512;
const gndCtx = gndCanvas.getContext('2d');
const gndImgData = gndCtx.createImageData(512,512);
// pnoise (simplex-like noise via layered sine) lives in game-logic.js
for(let py=0;py<512;py++) for(let px=0;px<512;px++){
  const nx=px/512*12, ny=py/512*12;
  const n=pnoise(nx,ny);
  const n2=pnoise(nx*2.5+100,ny*2.5+100);
  // Blend grass/dirt/dark grass
  let r,g,b;
  if(n2<0.35){ // Dirt patches
    r=140+n*30; g=120+n*20; b=85+n*15;
  } else if(n<0.4){ // Dark grass
    r=45+n*30; g=80+n*50; b=30+n*20;
  } else if(n<0.7){ // Medium grass
    r=60+n*40; g=120+n*40; b=40+n*20;
  } else { // Light grass
    r=80+n*30; g=145+n*30; b=55+n*15;
  }
  // Micro detail
  const detail=(Math.random()-0.5)*12;
  const i4=(py*512+px)*4;
  gndImgData.data[i4]=Math.max(0,Math.min(255,r+detail));
  gndImgData.data[i4+1]=Math.max(0,Math.min(255,g+detail));
  gndImgData.data[i4+2]=Math.max(0,Math.min(255,b+detail));
  gndImgData.data[i4+3]=255;
}
gndCtx.putImageData(gndImgData,0,0);
const groundTex = new THREE.CanvasTexture(gndCanvas);
groundTex.wrapS=groundTex.wrapT=THREE.RepeatWrapping;
groundTex.repeat.set(8,8);
groundTex.anisotropy=renderer.capabilities.getMaxAnisotropy();

// Normal map from height
const nrmCanvas = document.createElement('canvas');
nrmCanvas.width = nrmCanvas.height = 512;
const nrmCtx = nrmCanvas.getContext('2d');
const nrmImg = nrmCtx.createImageData(512,512);
for(let py=0;py<512;py++) for(let px=0;px<512;px++){
  const getH=(x,y)=>{const i4=((y&511)*512+(x&511))*4;return(gndImgData.data[i4]+gndImgData.data[i4+1]+gndImgData.data[i4+2])/(3*255);};
  const dx=getH(px-1,py)-getH(px+1,py);
  const dy=getH(px,py-1)-getH(px,py+1);
  const i4=(py*512+px)*4;
  nrmImg.data[i4]=(dx*4+0.5)*255;
  nrmImg.data[i4+1]=(dy*4+0.5)*255;
  nrmImg.data[i4+2]=200;
  nrmImg.data[i4+3]=255;
}
nrmCtx.putImageData(nrmImg,0,0);
const groundNrm = new THREE.CanvasTexture(nrmCanvas);
groundNrm.wrapS=groundNrm.wrapT=THREE.RepeatWrapping;
groundNrm.repeat.set(8,8);

const groundMat = new THREE.MeshStandardMaterial({
  map:groundTex, normalMap:groundNrm, normalScale:new THREE.Vector2(0.8,0.8),
  roughness:0.92, metalness:0.01
});
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x=-Math.PI/2; ground.receiveShadow=true; scene.add(ground);

for(let i=0;i<30;i++){
  const pg=new THREE.CircleGeometry(0.8+Math.random()*1.5,6);
  const pm=new THREE.MeshStandardMaterial({color:0x8B7355,roughness:0.95});
  const p=new THREE.Mesh(pg,pm); p.rotation.x=-Math.PI/2;
  p.position.set(i*2-30+Math.random()*2,0.015,Math.sin(i*0.3)*5+Math.random()*2);
  scene.add(p);
}

/* ======= INSTANCING / MERGE HELPERS ======= */
// Shared scratch objects + helpers used by the city, nature and decoration
// builders to batch repeated meshes into merged geometry or InstancedMeshes.
const _q=new THREE.Quaternion(), _p=new THREE.Vector3(), _s=new THREE.Vector3();
const _e=new THREE.Euler();
function pushXf(arr, px,py,pz, sx,sy,sz, ry, color){
  _p.set(px,py,pz); _e.set(0,ry||0,0); _q.setFromEuler(_e); _s.set(sx,sy,sz);
  arr.push({m:new THREE.Matrix4().compose(_p,_q,_s), c:color});
}
// Bake a flat colour into a geometry's vertex-colour attribute so many
// differently-coloured pieces can share one vertexColors material when merged.
function applyVertexColor(geo, color){
  const n=geo.attributes.position.count;
  const c=new Float32Array(n*3);
  for(let i=0;i<n;i++){ c[i*3]=color.r; c[i*3+1]=color.g; c[i*3+2]=color.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c,3));
}
// Build an InstancedMesh from a list of {m:Matrix4, c?:Color} transforms.
// When any entry carries a colour the mesh gets a per-instance colour buffer.
function makeInstanced(geo, mat, xfs){
  const mesh=new THREE.InstancedMesh(geo, mat, xfs.length);
  let hasColor=false;
  for(let i=0;i<xfs.length;i++){
    mesh.setMatrixAt(i, xfs[i].m);
    if(xfs[i].c){ mesh.setColorAt(i, xfs[i].c); hasColor=true; }
  }
  mesh.instanceMatrix.needsUpdate=true;
  if(hasColor && mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
  scene.add(mesh);
  return mesh;
}

/* ======= NATURE ======= */
// Trees were 50 little groups of trunk + leaf blobs (~250 meshes). Each tree's
// pieces are now baked (with their colour) into one geometry and the whole set
// merged into a single mesh. Same shapes/placement; one draw call for the lot.
const treeGeos=[];
function mkTree(x,z,type){
  const trunkH=2+Math.random()*2;
  const tg=new THREE.CylinderGeometry(0.15+Math.random()*0.1, 0.25+Math.random()*0.15, trunkH, 8);
  tg.translate(0,trunkH/2,0); applyVertexColor(tg, new THREE.Color().setHSL(0.07,0.5,0.25+Math.random()*0.1));
  treeGeos.push(tg.translate(x,0,z));
  if(type===0){
    for(let i=0;i<4;i++){
      const s=2.2-i*0.5+Math.random()*0.5;
      const lg=new THREE.SphereGeometry(s,8,8); lg.scale(1,0.65,1); lg.translate(x,trunkH+i*0.9+0.5,z);
      applyVertexColor(lg, new THREE.Color().setHSL(0.28+Math.random()*0.08,0.6+Math.random()*0.3,0.25+Math.random()*0.15));
      treeGeos.push(lg);
    }
  } else if(type===1){
    for(let i=0;i<5;i++){
      const s=2.5-i*0.45;
      const lg=new THREE.ConeGeometry(s,1.8,8); lg.translate(x,trunkH+i*1.2,z);
      applyVertexColor(lg, new THREE.Color().setHSL(0.32,0.7,0.18+Math.random()*0.1));
      treeGeos.push(lg);
    }
  } else {
    for(let i=0;i<3;i++){
      const s=1+Math.random()*1;
      const lg=new THREE.SphereGeometry(s,6,6);
      lg.translate(x+(Math.random()-0.5)*1.5, trunkH+0.8+Math.random()*0.5, z+(Math.random()-0.5)*1.5);
      applyVertexColor(lg, new THREE.Color().setHSL(0.3,0.5+Math.random()*0.3,0.2+Math.random()*0.12));
      treeGeos.push(lg);
    }
  }
}
for(let i=0;i<50;i++){
  const angle=Math.random()*Math.PI*2, dist=15+Math.random()*60;
  mkTree(Math.cos(angle)*dist, Math.sin(angle)*dist, Math.floor(Math.random()*3));
}
const treeMesh=new THREE.Mesh(mergeGeometries(treeGeos),
  new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.85}));
treeMesh.castShadow=true; scene.add(treeMesh);

// Flowers and grass used to be 200 + 300 little groups (~1300 meshes). Each is
// now a single InstancedMesh: one for stems, heads, grass blades. Per-instance
// colour keeps the speckled meadow look; placement matches the old loops.
const flowerColors=[0xff6b6b,0xffd93d,0x6bcbff,0xff6bff,0xffa500,0xff69b4,0xffaaaa,0xaaffaa,0xffffaa,0xee88ff];
{
  const stemXf=[], headXf=[];
  for(let i=0;i<200;i++){
    const fc=new THREE.Color(flowerColors[Math.floor(Math.random()*flowerColors.length)]);
    const x=(Math.random()-0.5)*90, z=(Math.random()-0.5)*90;
    pushXf(stemXf, x,0.1,z, 1,1,1, 0, null);
    pushXf(headXf, x,0.22,z, 1,1,1, 0, fc);
  }
  makeInstanced(new THREE.CylinderGeometry(0.012,0.015,0.28,4),
    new THREE.MeshStandardMaterial({color:0x3a7a3a}), stemXf);
  const headMat=new THREE.MeshStandardMaterial({vertexColors:true,emissive:0xffffff,emissiveIntensity:0.1});
  makeInstanced(new THREE.SphereGeometry(0.08,6,6), headMat, headXf);
}
{
  const bladeXf=[];
  for(let i=0;i<300;i++){
    const cx=(Math.random()-0.5)*100, cz=(Math.random()-0.5)*100;
    const col=new THREE.Color().setHSL(0.28+Math.random()*0.06,0.5,0.3+Math.random()*0.15);
    for(let j=0;j<3;j++){
      const h=(0.3+Math.random()*0.4)/0.5; // scale relative to the 0.5-tall template
      _p.set(cx+(Math.random()-0.5)*0.15, (0.5*h)/2, cz+(Math.random()-0.5)*0.15);
      _e.set(0,Math.random()*Math.PI,(Math.random()-0.5)*0.4); _q.setFromEuler(_e); _s.set(1,h,1);
      bladeXf.push({m:new THREE.Matrix4().compose(_p,_q,_s), c:col});
    }
  }
  makeInstanced(new THREE.ConeGeometry(0.03,0.5,3),
    new THREE.MeshStandardMaterial({vertexColors:true}), bladeXf);
}

// Scatter rocks — one InstancedMesh (was 30 separate meshes).
{
  const rockXf=[];
  for(let i=0;i<30;i++){
    const sc=0.3+Math.random()*0.8;
    _p.set((Math.random()-0.5)*80, 0.15, (Math.random()-0.5)*80);
    _e.set(Math.random(),Math.random(),Math.random()); _q.setFromEuler(_e);
    _s.set(sc, sc*(0.5+Math.random()*0.3), sc);
    rockXf.push({m:new THREE.Matrix4().compose(_p,_q,_s),
      c:new THREE.Color().setHSL(0,0,0.35+Math.random()*0.2)});
  }
  const rockMesh=makeInstanced(new THREE.DodecahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.95}), rockXf);
  rockMesh.castShadow=true;
}

// Animated water shader with waves and reflections
const waterGeo=new THREE.PlaneGeometry(12,12,40,40);
const waterUniforms={
  uTime:{value:0},
  uColor1:{value:new THREE.Color(0x1a6688)},
  uColor2:{value:new THREE.Color(0x44bbdd)},
  uFoamColor:{value:new THREE.Color(0xddeeff)}
};
const waterMat=new THREE.ShaderMaterial({
  uniforms:waterUniforms, transparent:true, side:THREE.DoubleSide,
  vertexShader:`
    uniform float uTime;
    varying vec2 vUv; varying float vHeight; varying vec3 vNorm;
    void main(){
      vUv=uv;
      vec3 pos=position;
      float w1=sin(pos.x*2.0+uTime*1.5)*0.12;
      float w2=sin(pos.y*3.0-uTime*2.0)*0.08;
      float w3=sin(pos.x*1.5+pos.y*2.5+uTime*1.2)*0.06;
      pos.z=w1+w2+w3;
      vHeight=pos.z;
      // Approximate normal from wave derivatives
      float dx=cos(pos.x*2.0+uTime*1.5)*2.0*0.12+cos(pos.x*1.5+pos.y*2.5+uTime*1.2)*1.5*0.06;
      float dy=cos(pos.y*3.0-uTime*2.0)*3.0*0.08+cos(pos.x*1.5+pos.y*2.5+uTime*1.2)*2.5*0.06;
      vNorm=normalize(vec3(-dx,1.0,-dy));
      gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.0);
    }
  `,
  fragmentShader:`
    uniform vec3 uColor1,uColor2,uFoamColor; uniform float uTime;
    varying vec2 vUv; varying float vHeight; varying vec3 vNorm;
    void main(){
      vec3 col=mix(uColor1,uColor2,vUv.y*0.5+0.5);
      // Specular highlight
      float spec=pow(max(0.0,vNorm.y),12.0)*0.4;
      col+=vec3(spec);
      // Foam at wave peaks
      float foam=smoothstep(0.12,0.18,vHeight);
      col=mix(col,uFoamColor,foam*0.6);
      // Ripple pattern
      float ripple=sin(vUv.x*30.0+uTime*2.0)*sin(vUv.y*30.0-uTime*1.5)*0.5+0.5;
      col+=vec3(ripple*0.02);
      // Edge transparency (circular)
      float d=length(vUv-0.5)*2.0;
      float alpha=smoothstep(1.0,0.7,d)*0.75;
      gl_FragColor=vec4(col,alpha);
    }
  `
});
const water=new THREE.Mesh(waterGeo,waterMat);
water.rotation.x=-Math.PI/2; water.position.set(20,0.08,-20); scene.add(water);
{
  const shoreXf=[];
  for(let i=0;i<20;i++){
    const a=i/20*Math.PI*2, sc=0.4+Math.random()*0.3;
    _p.set(20+Math.cos(a)*6.3, 0.15, -20+Math.sin(a)*6.3);
    _q.identity(); _s.set(sc,sc*0.5,sc);
    shoreXf.push({m:new THREE.Matrix4().compose(_p,_q,_s)});
  }
  makeInstanced(new THREE.DodecahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({color:0x777777,roughness:0.9}), shoreXf);
}

const butterflies=[];
for(let i=0;i<12;i++){
  const bm=new THREE.MeshBasicMaterial({color:flowerColors[Math.floor(Math.random()*flowerColors.length)],transparent:true,opacity:0.8,side:THREE.DoubleSide});
  const wing1=new THREE.Mesh(new THREE.PlaneGeometry(0.15,0.1),bm);
  const wing2=new THREE.Mesh(new THREE.PlaneGeometry(0.15,0.1),bm.clone());
  wing1.position.x=0.07; wing2.position.x=-0.07;
  const bg=new THREE.Group(); bg.add(wing1); bg.add(wing2);
  bg.position.set((Math.random()-0.5)*40, 1+Math.random()*2, (Math.random()-0.5)*40);
  scene.add(bg);
  butterflies.push({group:bg, wing1, wing2, phase:Math.random()*Math.PI*2, cx:bg.position.x, cz:bg.position.z});
}

// Fireflies near water (VFX agent)
for(let i=0;i<20;i++){
  const fm = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 4, 4),
    new THREE.MeshBasicMaterial({color:0xccff66, transparent:true, opacity:0.0})
  );
  const px = 20 + (Math.random()-0.5)*14;
  const pz = -20 + (Math.random()-0.5)*14;
  fm.position.set(px, 0.3 + Math.random()*1.5, pz);
  scene.add(fm);
  fireflies.push({mesh:fm, phase:Math.random()*Math.PI*2, baseX:px, baseZ:pz, baseY:fm.position.y, speed:0.5+Math.random()*1.5});
}

// Sun lens flare (VFX agent)
lensFlareGroup = new THREE.Group();
for(let i=0;i<6;i++){
  const fSize = 0.02 + Math.random()*0.04;
  const fMat = new THREE.MeshBasicMaterial({color:0xffffcc, transparent:true, opacity:0, depthWrite:false, depthTest:false});
  const fMesh = new THREE.Mesh(new THREE.CircleGeometry(fSize, 8), fMat);
  fMesh.position.z = -0.5 - i*0.08;
  fMesh.position.x = (Math.random()-0.5)*0.1;
  fMesh.position.y = (Math.random()-0.5)*0.1;
  fMesh.renderOrder = 999;
  lensFlareGroup.add(fMesh);
}
camera.add(lensFlareGroup);

/* ======= BUILDINGS ======= */
// Vice City block grid: 5x5 of city blocks with roads between them, the
// centre kept open as the spawn plaza. Each block gets 1-2 towers inset
// from the streets. Kept in the [bx,bz,bw,bh,bd] tuple format the
// collision, minimap and spawn code already depend on.
const buildingData=[];
const GRID=40, ROAD=12, SPAN=2;
for(let gx=-SPAN; gx<=SPAN; gx++) for(let gz=-SPAN; gz<=SPAN; gz++){
  if(gx===0&&gz===0) continue;            // open plaza at the centre
  const cx=gx*GRID, cz=gz*GRID;
  const towers = Math.random()<0.45 ? 2 : 1;
  for(let k=0;k<towers;k++){
    const bw=7+Math.random()*9, bd=7+Math.random()*9;
    const bh=10+Math.random()*30;
    const room=(GRID-ROAD)/2;
    const ox=(Math.random()-0.5)*Math.max(0,(room-bw))*1.1;
    const oz=(Math.random()-0.5)*Math.max(0,(room-bd))*1.1;
    buildingData.push([cx+ox, cz+oz, bw, bh, bd]);
  }
}
// Miami pastel art-deco bodies; neon trim colours glow through the bloom.
// The whole city used to be thousands of separate meshes (a body, roof, neon
// band, two corner strips and a fistful of window quads PER building, plus a
// dash mesh every few metres). That was the main draw-call cost. Now the
// static opaque parts (bodies, roofs, asphalt) are merged into a single mesh
// each, and every repeated emissive/glass quad is an InstancedMesh sharing one
// geometry. The look is identical; collision still reads buildingData.
const bColors=[0x7fd8d0,0xffb3c6,0xffe5b4,0xc8b6ff,0xa0e7e5,0xffc6a0,0xe8c1ff];
const neonColors=[0xff2e88,0x00e5ff,0xffa028,0xf15bb5,0x29ffd6];

// Geometry templates reused by every building.
const bandGeo=new THREE.BoxGeometry(1,0.35,1);          // scaled per band
const stripGeo=new THREE.BoxGeometry(0.18,1,0.18);      // scaled per strip
const winGeo=new THREE.PlaneGeometry(1,1.3);
const _roofCol=new THREE.Color(0xe8dcc8);

// Accumulators: merged static geometry + per-instance transforms/colours.
const bodyGeos=[], roofGeos=[];
const bandXf=[], stripXf=[], litXf=[], glassXf=[];     // {m:Matrix4, c?:Color}

buildingData.forEach(([bx,bz,bw,bh,bd])=>{
  const bodyCol=new THREE.Color(bColors[Math.floor(Math.random()*bColors.length)]);
  const bg=new THREE.BoxGeometry(bw,bh,bd); bg.translate(bx,bh/2,bz);
  applyVertexColor(bg, bodyCol); bodyGeos.push(bg);
  // flat art-deco cap
  const rg=new THREE.BoxGeometry(bw+0.6,0.5,bd+0.6); rg.translate(bx,bh+0.25,bz);
  applyVertexColor(rg, _roofCol); roofGeos.push(rg);
  // glowing neon band near the roofline + two vertical corner strips
  const nc=new THREE.Color(neonColors[Math.floor(Math.random()*neonColors.length)]);
  pushXf(bandXf, bx,bh-1.6,bz, bw+0.15,1,bd+0.15, 0, nc);
  for(const sx of [-1,1]) pushXf(stripXf, bx+sx*bw/2, bh*0.5, bz+bd/2, 1, bh*0.8, 1, 0, nc);
  // lit windows (some glowing neon, some dark glass) — same placement as before
  for(let f=0;f<Math.floor(bh/3);f++) for(let wi=0;wi<2;wi++){
    if(Math.random()<0.25) continue;
    const lit=Math.random()<0.3;
    const side=Math.random()>0.5?1:-1;
    const arr=lit?litXf:glassXf;
    if(Math.random()>0.5) pushXf(arr, bx+(wi-0.5)*2.5, f*3+2.5, bz+bd/2*side+0.02*side, 1,1,1, 0, lit?nc:null);
    else pushXf(arr, bx+bw/2*side+0.02*side, f*3+2.5, bz+(wi-0.5)*2.5, 1,1,1, Math.PI/2, lit?nc:null);
  }
});

// One merged mesh for all building bodies, one for all roofs.
const cityBodyMesh=new THREE.Mesh(mergeGeometries(bodyGeos),
  new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.6,metalness:0.1}));
cityBodyMesh.castShadow=true; cityBodyMesh.receiveShadow=true; scene.add(cityBodyMesh);
const cityRoofMesh=new THREE.Mesh(mergeGeometries(roofGeos),
  new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.6}));
cityRoofMesh.castShadow=true; scene.add(cityRoofMesh);

// Instanced neon bands + corner strips (basic, tone-mapping off so they bloom).
const neonBandMat=new THREE.MeshBasicMaterial(); neonBandMat.toneMapped=false; neonBandMat.vertexColors=true;
makeInstanced(bandGeo, neonBandMat, bandXf);
const neonStripMat=new THREE.MeshBasicMaterial(); neonStripMat.toneMapped=false; neonStripMat.vertexColors=true;
makeInstanced(stripGeo, neonStripMat, stripXf);
// Instanced lit windows (neon-coloured per building) and dark glass panes.
const litMat=new THREE.MeshBasicMaterial({transparent:true,opacity:0.5,vertexColors:true}); litMat.toneMapped=false;
makeInstanced(winGeo, litMat, litXf);
const glassMat=new THREE.MeshStandardMaterial({color:0x223355,roughness:0.1,metalness:0.7,transparent:true,opacity:0.6});
makeInstanced(winGeo, glassMat, glassXf);

// Street grid: dark asphalt strips with a dashed centre line, laid where
// the roads run between the blocks. Roads merge into one mesh; the dashes
// (one mesh every 6m before) become a single InstancedMesh.
const roadAt=[-60,-20,20,60], roadLen=GRID*(2*SPAN+1);
const roadGeos=[], dashXf=[];
const dashGeo=new THREE.PlaneGeometry(0.4,2);
for(const r of roadAt){
  for(const axis of ['x','z']){
    const rg=new THREE.PlaneGeometry(ROAD,roadLen);
    if(axis==='x'){ rg.rotateX(-Math.PI/2); rg.translate(r,0.02,0); }
    else { rg.rotateX(-Math.PI/2); rg.rotateZ(Math.PI/2); rg.translate(0,0.02,r); }
    roadGeos.push(rg);
    // Dashes lie flat (rotateX -PI/2); z-running ones turn 90deg to follow the road.
    for(let d=-roadLen/2+3; d<roadLen/2; d+=6){
      if(axis==='x') _e.set(-Math.PI/2,0,0); else _e.set(-Math.PI/2,Math.PI/2,0);
      _p.set(axis==='x'?r:d, 0.03, axis==='x'?d:r); _q.setFromEuler(_e); _s.set(1,1,1);
      dashXf.push({m:new THREE.Matrix4().compose(_p,_q,_s)});
    }
  }
}
const roadMesh=new THREE.Mesh(mergeGeometries(roadGeos),
  new THREE.MeshStandardMaterial({color:0x14141c,roughness:0.85,metalness:0.1}));
roadMesh.receiveShadow=true; scene.add(roadMesh);
const dashMat=new THREE.MeshBasicMaterial({color:0xffd23f}); dashMat.toneMapped=false;
makeInstanced(dashGeo, dashMat, dashXf);

// Palm trees lining the streets — the Vice City signature. One palm's trunk +
// fronds are merged into a single geometry, then the whole palm is instanced.
const palmPos=[];
for(const r of roadAt) for(let d=-roadLen/2+8; d<roadLen/2; d+=22){
  palmPos.push([r+ROAD/2+1.5, d]); palmPos.push([d, r+ROAD/2+1.5]);
}
{
  const PH=5; // shared palm height; per-palm scale jitters the look
  const trunkG=new THREE.CylinderGeometry(0.18,0.28,PH,7); trunkG.translate(0,PH/2,0);
  applyVertexColor(trunkG, new THREE.Color(0x8a6b4a));
  const frondGs=[];
  for(let i=0;i<7;i++){
    const fr=new THREE.PlaneGeometry(0.5,3.2); fr.translate(0,1.4,0);
    fr.rotateX(-0.5-Math.random()*0.3); fr.rotateY((i/7)*Math.PI*2); fr.translate(0,PH,0);
    applyVertexColor(fr, new THREE.Color(0x2f9e5a)); frondGs.push(fr);
  }
  const palmGeo=mergeGeometries([trunkG, ...frondGs]);
  const palmMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.85,side:THREE.DoubleSide});
  const palmXf=palmPos.map(([x,z])=>{ const sc=0.85+Math.random()*0.45;
    _p.set(x,0,z); _e.set(0,Math.random()*Math.PI*2,0); _q.setFromEuler(_e); _s.set(1,sc,1);
    return {m:new THREE.Matrix4().compose(_p,_q,_s)}; });
  const palmMesh=makeInstanced(palmGeo, palmMat, palmXf);
  palmMesh.castShadow=true;
}

// Sandbag rings around the plaza — the cylinders become one InstancedMesh.
{
  const bagXf=[];
  for(let i=0;i<10;i++){
    const a=(i/10)*Math.PI*2+0.3;
    const cx=Math.cos(a)*12, cz=Math.sin(a)*12;
    for(let r=0;r<2;r++) for(let j=0;j<(r?3:4);j++){
      const lx=j*0.6-(r?0.6:0.9), ly=0.25+r*0.45;
      _p.set(cx+Math.cos(a)*lx, ly, cz+Math.sin(a)*lx);
      _e.set(0,a,Math.PI/2); _q.setFromEuler(_e); _s.set(1,1,1);
      bagXf.push({m:new THREE.Matrix4().compose(_p,_q,_s)});
    }
  }
  const bagGeo=new THREE.CylinderGeometry(0.25,0.3,0.8,8);
  const bagMesh=makeInstanced(bagGeo, new THREE.MeshStandardMaterial({color:0x9a8a6a,roughness:0.95}), bagXf);
  bagMesh.castShadow=true;
}

/* ======= VICE CITY DECORATION (instanced, decoration only) =======
   Parked cars, street lights and neon billboards. All instanced/merged so the
   added cost is a handful of draw calls. None of these collide: they're set
   clear of the spawn plaza and off the building footprints, and are NOT added
   to buildingData (which collision + minimap read), so they stay decorative. */
const _halfGrid=roadLen/2;
// reject a point that sits inside any building footprint (with a little margin)
function insideAnyBuilding(x,z,pad){
  for(const [bx,bz,bw,bd] of buildingData.map(b=>[b[0],b[1],b[2],b[4]])){
    if(Math.abs(x-bx)<bw/2+pad && Math.abs(z-bz)<bd/2+pad) return true;
  }
  return false;
}

// --- Street lights: thin pole + glowing emissive head, down each kerb. ---
{
  const POLE_H=4.2;
  const poleGeo=new THREE.CylinderGeometry(0.07,0.09,POLE_H,5); poleGeo.translate(0,POLE_H/2,0);
  const armGeo=new THREE.BoxGeometry(0.06,0.06,0.9); armGeo.translate(0,POLE_H-0.1,0.45);
  const lampGeo=mergeGeometries([poleGeo, armGeo]);
  const headGeo=new THREE.SphereGeometry(0.18,8,8); headGeo.translate(0,POLE_H-0.1,0.9);
  const poleXf=[], headXf=[];
  const lightPts=placeAlongRoads({roads:roadAt, half:_halfGrid, spacing:18, offset:ROAD/2+1.2, skipRadius:18, startPad:9});
  const warmHead=new THREE.Color(0xffd27f);
  for(const {x,z,axis} of lightPts){
    if(insideAnyBuilding(x,z,1.5)) continue;
    const ry=axis==='x'? (x>=0?-Math.PI/2:Math.PI/2) : (z>=0?0:Math.PI);
    pushXf(poleXf, x,0,z, 1,1,1, ry, null);
    pushXf(headXf, x,0,z, 1,1,1, ry, warmHead);
  }
  makeInstanced(lampGeo, new THREE.MeshStandardMaterial({color:0x2a2a33,roughness:0.6,metalness:0.5}), poleXf);
  const headMat=new THREE.MeshBasicMaterial({vertexColors:true}); headMat.toneMapped=false;
  makeInstanced(headGeo, headMat, headXf);
}

// --- Parked cars: low-poly body + roof + 4 wheels merged, instanced. ---
{
  const bodyG=new THREE.BoxGeometry(1.7,0.55,3.6); bodyG.translate(0,0.55,0);
  const roofG=new THREE.BoxGeometry(1.5,0.5,1.8); roofG.translate(0,1.05,-0.2);
  applyVertexColor(bodyG, new THREE.Color(0xffffff)); applyVertexColor(roofG, new THREE.Color(0xeeeeee));
  const wheels=[];
  for(const wx of [-0.85,0.85]) for(const wz of [-1.2,1.2]){
    const w=new THREE.CylinderGeometry(0.36,0.36,0.3,10); w.rotateZ(Math.PI/2); w.translate(wx,0.36,wz);
    applyVertexColor(w, new THREE.Color(0x111111)); wheels.push(w);
  }
  const carGeo=mergeGeometries([bodyG, roofG, ...wheels]);
  const carMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.35,metalness:0.4});
  const carColors=[0xff2e88,0x00e5ff,0xffa028,0x29ffd6,0xf15bb5,0xffffff,0x222233];
  const carPts=placeAlongRoads({roads:roadAt, half:_halfGrid, spacing:34, offset:ROAD/2-2.2, skipRadius:24, startPad:14});
  const carXf=[]; let ci=0;
  for(const {x,z,axis} of carPts){
    if(carXf.length>=26) break;
    if(insideAnyBuilding(x,z,2.2)) continue;
    const ry=axis==='x'?Math.PI/2:0;
    const tint=new THREE.Color(carColors[(ci++*3+1)%carColors.length]);
    pushXf(carXf, x,0,z, 1,1,1, ry, null);
    // per-instance colour tints the whole car (body+roof+wheels) toward a neon hue
    carXf[carXf.length-1].c=tint;
  }
  makeInstanced(carGeo, carMat, carXf);
}

// --- Neon billboards: a few upright emissive signs beside buildings. ---
{
  const signGeo=new THREE.PlaneGeometry(3.4,1.7);
  const frameGeo=new THREE.BoxGeometry(3.7,2.0,0.12);
  applyVertexColor(frameGeo, new THREE.Color(0x14141c));
  const signColors=[0xff2e88,0x00e5ff,0xffa028,0xf15bb5,0x29ffd6,0xffd23f];
  const signXf=[], frameXf=[];
  // hand-placed near a ring of buildings, raised up the facade, facing the plaza
  const spots=[[-40,-20,0],[40,-20,Math.PI],[-20,40,Math.PI/2],[20,-60,-Math.PI/2],
    [-60,20,Math.PI/2],[60,40,-Math.PI/2],[20,60,0],[-20,-60,Math.PI]];
  spots.forEach(([x,z,ry],i)=>{
    // nudge the sign forward along the frame's facing so it sits on the front
    const fx=x+Math.sin(ry)*0.09, fz=z+Math.cos(ry)*0.09;
    pushXf(frameXf, x,9,z, 1,1,1, ry, null);
    pushXf(signXf, fx,9,fz, 1,1,1, ry, new THREE.Color(signColors[i%signColors.length]));
  });
  makeInstanced(frameGeo, new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.7}), frameXf);
  const signMat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}); signMat.toneMapped=false;
  makeInstanced(signGeo, signMat, signXf);
}

/* ======= WEATHER ======= */
const weatherTypes=['sunny','cloudy','rain','golden'];
let rainDrops=null, rainGeo2=null;
function mkRain(){
  if(rainDrops)return;
  const n=4000; rainGeo2=new THREE.BufferGeometry();
  const p=new Float32Array(n*3);
  for(let i=0;i<n;i++){p[i*3]=(Math.random()-0.5)*120;p[i*3+1]=Math.random()*50;p[i*3+2]=(Math.random()-0.5)*120;}
  rainGeo2.setAttribute('position',new THREE.BufferAttribute(p,3));
  rainDrops=new THREE.Points(rainGeo2,new THREE.PointsMaterial({color:0xaaddff,size:0.15,transparent:true,opacity:0.45}));
  scene.add(rainDrops);
}
function rmRain(){if(rainDrops){scene.remove(rainDrops);rainDrops.geometry.dispose();rainDrops.material.dispose();rainDrops=rainGeo2=null;}}
function setWeather(t){
  S.weather=t; rmRain(); sunLight.color.setHex(0xfffaed);
  const ind=document.getElementById('weather-indicator');
  if(t==='sunny'){scene.background.setHex(0x87CEEB);scene.fog=new THREE.FogExp2(0x99bbdd,0.003);sunLight.intensity=2.2;ambientLight.intensity=0.9;renderer.toneMappingExposure=1.5;skyMat.uniforms.topColor.value.setHex(0x0066ee);skyMat.uniforms.bottomColor.value.setHex(0x99ccff);ind.textContent='\u2600\ufe0f Sunny';}
  else if(t==='cloudy'){scene.background.setHex(0x9ab0c4);scene.fog=new THREE.FogExp2(0x9ab0c4,0.005);sunLight.intensity=0.9;ambientLight.intensity=0.65;renderer.toneMappingExposure=1.0;skyMat.uniforms.topColor.value.setHex(0x667788);skyMat.uniforms.bottomColor.value.setHex(0x9ab0c4);ind.textContent='\u2601\ufe0f Cloudy';}
  else if(t==='rain'){scene.background.setHex(0x6a7a8a);scene.fog=new THREE.FogExp2(0x6a7a8a,0.009);sunLight.intensity=0.5;ambientLight.intensity=0.5;renderer.toneMappingExposure=0.8;skyMat.uniforms.topColor.value.setHex(0x445566);skyMat.uniforms.bottomColor.value.setHex(0x6a7a8a);mkRain();ind.textContent='\ud83c\udf27\ufe0f Rain';}
  else{scene.background.setHex(0xffcc77);scene.fog=new THREE.FogExp2(0xffcc77,0.004);sunLight.intensity=1.8;sunLight.color.setHex(0xffaa44);ambientLight.intensity=0.75;renderer.toneMappingExposure=1.7;skyMat.uniforms.topColor.value.setHex(0xff7744);skyMat.uniforms.bottomColor.value.setHex(0xffcc88);ind.textContent='\ud83c\udf05 Golden Hour';}
  clouds.forEach(c=>c.children.forEach(p=>{p.material.color.setHex(t==='rain'?0x889999:t==='golden'?0xffddaa:t==='cloudy'?0xcccccc:0xffffff);p.material.opacity=t==='sunny'?0.85:0.95;}));
  updateAmbientFilter();
}

/* ======= ENEMIES ======= */
const enemies=[], enemyPool=[];

// Distinct colour per enemy type so threats read at a glance. The base grunt
// keeps the original olive randomisation; the Phase D roster each get a strong
// signature tint applied to the uniform.
function enemyUniformColor(type){
  switch(type){
    case 'heavy': case 'boss': return 0x5a2020; // dark red armour
    case 'ranged': return 0x2a4a8a; // blue marksman
    case 'exploder': return 0xcc6600; // orange, the fuse colour
    case 'shielded': return 0x445566; // steel grey
    case 'swarm': return 0x6a3a6a; // purple, the cluster colour
    default: return [0x556b2f,0x4a5a4a,0x5a5a3a][Math.floor(Math.random()*3)];
  }
}

function mkEnemyModel(type){
  const g=new THREE.Group();
  const heavy=type==='heavy';
  const fast=type==='fast';
  const boss=type==='boss';
  const skin=[0xdeb887,0xc68c53,0xf5deb3,0xd2a679][Math.floor(Math.random()*4)];
  const uniform=enemyUniformColor(type);
  const matU=new THREE.MeshStandardMaterial({color:uniform,roughness:0.7});
  const matS=new THREE.MeshStandardMaterial({color:skin,roughness:0.55});
  const matB=new THREE.MeshStandardMaterial({color:0x222222,roughness:0.9});
  if(boss){ matU.color.setHex(0x881111); matU.emissive = new THREE.Color(0x330000); matU.emissiveIntensity = 0.3; }
  for(let s of[-1,1]){
    const boot=new THREE.Mesh(new THREE.BoxGeometry(0.14,0.1,0.24),matB.clone());
    boot.position.set(s*0.15,0.05,0.04); boot.name='boot'+(s>0?'R':'L'); boot.castShadow=true; g.add(boot);
  }
  for(let s of[-1,1]){
    const shin=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.08,0.45,6),matU.clone());
    shin.position.set(s*0.15,0.32,0); shin.name='shin'+(s>0?'R':'L'); shin.castShadow=true; g.add(shin);
  }
  for(let s of[-1,1]){
    const thigh=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.08,0.4,6),matU.clone());
    thigh.position.set(s*0.15,0.62,0); thigh.name='thigh'+(s>0?'R':'L'); thigh.castShadow=true; g.add(thigh);
  }
  const torso=new THREE.Mesh(new THREE.BoxGeometry(0.48,0.5,0.28),matU.clone());
  torso.position.y=1.05; torso.castShadow=true; torso.name='torso'; g.add(torso);
  if(heavy||boss){
    const vest=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.42,0.32),new THREE.MeshStandardMaterial({color:boss?0x551111:0x333333,roughness:0.85}));
    vest.position.y=1.05; g.add(vest);
  }
  for(let s of[-1,1]){
    const sh=new THREE.Mesh(new THREE.SphereGeometry(0.09,6,6),matU.clone());
    sh.position.set(s*0.3,1.3,0); g.add(sh);
  }
  for(let s of[-1,1]){
    const ua=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.055,0.35,6),matU.clone());
    ua.position.set(s*0.32,1.1,0); ua.name='uArm'+(s>0?'R':'L'); ua.castShadow=true; g.add(ua);
  }
  for(let s of[-1,1]){
    const fa=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.055,0.3,6),(s>0?matS:matU).clone());
    fa.position.set(s*0.35,0.88,-0.1); fa.name='fArm'+(s>0?'R':'L'); g.add(fa);
  }
  for(let s of[-1,1]){
    const h=new THREE.Mesh(new THREE.SphereGeometry(0.04,5,5),matS.clone());
    h.position.set(s*0.35,0.72,-0.14); h.name='hand'+(s>0?'R':'L'); g.add(h);
  }
  g.add((function(){const _m=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.09,0.1,8),matS.clone());_m.position.set(0,1.35,0);return _m;})());
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.17,10,10),matS.clone());
  head.position.y=1.52; head.castShadow=true; g.add(head);
  for(let s of[-0.06,0.06]){
    const eye=new THREE.Mesh(new THREE.SphereGeometry(0.025,6,6),new THREE.MeshBasicMaterial({color:boss?0xff0000:0xffffff}));
    eye.position.set(s,1.54,-0.15); g.add(eye);
    const pupil=new THREE.Mesh(new THREE.SphereGeometry(0.012,4,4),new THREE.MeshBasicMaterial({color:boss?0xff0000:0x222222}));
    pupil.position.set(s,1.54,-0.175); g.add(pupil);
  }
  const helmet=new THREE.Mesh(new THREE.SphereGeometry(0.2,10,8,0,Math.PI*2,0,Math.PI*0.55),
    new THREE.MeshStandardMaterial({color:(heavy||boss)?0x3a2020:0x4a6a3a,roughness:0.6,metalness:0.3}));
  helmet.position.y=1.6; g.add(helmet);
  const gunG=new THREE.Group();
  const gunBody=new THREE.Mesh(new THREE.BoxGeometry(0.045,0.055,0.45),new THREE.MeshStandardMaterial({color:0x1a1a1a,metalness:0.85,roughness:0.25}));
  gunG.add(gunBody);
  const gunBarrel=new THREE.Mesh(new THREE.CylinderGeometry(0.014,0.018,0.22,6),new THREE.MeshStandardMaterial({color:0x111111,metalness:0.9,roughness:0.2}));
  gunBarrel.rotation.x=Math.PI/2; gunBarrel.position.z=-0.33; gunG.add(gunBarrel);
  const gunStock=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.08,0.15),new THREE.MeshStandardMaterial({color:0x5a4a3a,roughness:0.9}));
  gunStock.position.set(0,-0.02,0.28); gunG.add(gunStock);
  const gunMag=new THREE.Mesh(new THREE.BoxGeometry(0.035,0.12,0.06),new THREE.MeshStandardMaterial({color:0x1a1a1a,metalness:0.7}));
  gunMag.position.set(0,-0.07,0.05); gunG.add(gunMag);
  gunG.position.set(0.35,0.95,-0.25); gunG.name='enemyGun'; g.add(gunG);
  const mf=new THREE.Mesh(new THREE.SphereGeometry(0.07,4,4),new THREE.MeshBasicMaterial({color:0xffaa33,transparent:true,opacity:0}));
  mf.material.toneMapped = false;
  mf.position.set(0.35,0.95,-0.58); mf.name='muzzle'; g.add(mf);

  // Shielded: a front riot plate that blocks frontal damage until flanked or
  // headshot. Tagged 'shieldPlate' so the hit code can detect and ignore body
  // hits while the shield is up.
  if(type==='shielded'){
    const plate=new THREE.Mesh(new THREE.BoxGeometry(0.6,0.9,0.06),
      new THREE.MeshStandardMaterial({color:0x8899aa,metalness:0.6,roughness:0.4,emissive:new THREE.Color(0x113355),emissiveIntensity:0.4}));
    plate.position.set(0,1.0,-0.32); plate.name='shieldPlate'; plate.castShadow=true; g.add(plate);
  }
  // Exploder: a glowing core that pulses faster as the fuse burns. Tagged so the
  // fuse tell can flash it.
  if(type==='exploder'){
    const core=new THREE.Mesh(new THREE.SphereGeometry(0.16,10,10),
      new THREE.MeshBasicMaterial({color:0xff6600}));
    core.material.toneMapped=false; core.position.set(0,1.05,0); core.name='exploderCore'; g.add(core);
  }
  return g;
}

function animEnemy(e,delta){
  const p=e.animPhase;
  const walk=Math.sin(p), walk2=Math.cos(p);
  e.model.traverse(c=>{
    if(!c.name) return;
    const n=c.name;
    if(n==='shinR'){c.position.z=walk*0.12; c.position.y=0.32+Math.abs(walk)*0.02;}
    else if(n==='shinL'){c.position.z=-walk*0.12; c.position.y=0.32+Math.abs(walk2)*0.02;}
    else if(n==='thighR'){c.position.z=walk*0.1; c.rotation.x=walk*0.25;}
    else if(n==='thighL'){c.position.z=-walk*0.1; c.rotation.x=-walk*0.25;}
    else if(n==='bootR'){c.position.z=0.04+walk*0.08;}
    else if(n==='bootL'){c.position.z=0.04-walk*0.08;}
    else if(n==='uArmR'){c.rotation.x=-0.4+walk*0.15;}
    else if(n==='uArmL'){c.rotation.x=walk*0.35;}
    else if(n==='fArmR'){c.rotation.x=-0.5;}
    else if(n==='torso'){c.rotation.z=walk*0.03;}
  });
  e.model.position.y=Math.abs(Math.sin(p))*0.05;
}

function getSpawnPosition(forceType){
  if(forceType!=='boss' && Math.random()<0.3 && buildingData.length>0){
    const b=buildingData[Math.floor(Math.random()*buildingData.length)];
    const [bx,bz,bw,bh,bd]=b; const side=Math.floor(Math.random()*4);
    let px,pz;
    if(side===0){px=bx-bw/2-1.5;pz=bz+(Math.random()-0.5)*bd;}
    else if(side===1){px=bx+bw/2+1.5;pz=bz+(Math.random()-0.5)*bd;}
    else if(side===2){px=bx+(Math.random()-0.5)*bw;pz=bz-bd/2-1.5;}
    else{px=bx+(Math.random()-0.5)*bw;pz=bz+bd/2+1.5;}
    return {x:px,z:pz};
  }
  const a=Math.random()*Math.PI*2; const dist=48+Math.random()*15;
  return {x:Math.cos(a)*dist, z:Math.sin(a)*dist};
}

function spawnEnemyAt(pos, type){
  let model;
  // Pool is type-aware: only reuse a model built for the same type so distinct
  // silhouettes (shield plate, exploder core, boss bulk) never bleed across
  // types. A mismatched pooled model is left in the pool for its own type.
  const idx=enemyPool.findIndex(m=>m.userData.enemyType===type);
  if(idx>=0){model=enemyPool.splice(idx,1)[0];model.visible=true;}
  else{model=mkEnemyModel(type);model.userData.enemyType=type;scene.add(model);}
  model.position.set(pos.x,0,pos.z);
  // Boss scales up with its tier so a wave-25 boss looms larger than wave-5.
  const bossScale=type==='boss'?2.0+Math.floor(S.wave/5-1)*0.25:1;
  const sc=type==='heavy'?1.25:type==='fast'?0.7:type==='swarm'?0.6:type==='shielded'?1.1:type==='boss'?bossScale:1;
  model.scale.setScalar(sc); model.rotation.set(0,0,0); model.position.y=0;
  model.traverse(c=>{if(c.material){c.material.transparent=false;c.material.opacity=1;}});
  // Reset per-type child state that the run mutates, so a pooled model starts clean.
  model.traverse(c=>{
    if(c.name==='exploderCore'){c.scale.setScalar(1);c.material.color.setHex(0xff6600);}
    if(c.isMesh&&c.material&&c.material.emissive&&!S.thermalActive){c.material.emissiveIntensity=(type==='boss')?0.3:0;}
  });
  const dist=Math.max(Math.sqrt(pos.x*pos.x+pos.z*pos.z),20);
  const baseSpd=dist/(10*60);
  const waveSpd=waveSpeedMult(S.wave);
  const typeSpeedMult=type==='fast'?1.8:type==='heavy'?0.8:type==='boss'?0.6
    :type==='swarm'?1.5:type==='exploder'?1.6:type==='ranged'?0.7:type==='shielded'?0.7:1;
  // Difficulty scalar (rookie 0.8 / vice 1.0 / insane 1.3) folds into both
  // enemy hp and movement speed so the chosen difficulty has a visible effect.
  const diff=difficultyMult(S.difficulty);
  // Boss HP follows the pure curve (steep with tier); everyone else keeps the
  // flat per-type values scaled by difficulty.
  const baseHp=type==='boss'?bossHealth(S.wave,1)
    :type==='heavy'?200:type==='fast'?60:type==='shielded'?160:type==='ranged'?70:type==='exploder'?50:type==='swarm'?30:100;
  const hp=type==='boss'?bossHealth(S.wave,diff):Math.round(baseHp*diff);
  const pts=enemyPayout(type).score;
  enemies.push({
    model, health:hp, maxHealth:hp,
    speed:baseSpd*(0.9+Math.random()*0.2)*typeSpeedMult*waveSpd*diff,
    type, animPhase:Math.random()*Math.PI*2,
    alive:true, attackTimer:0, points:pts,
    strafeDir:Math.random()>0.5?1:-1, strafeTimer:0,
    dodgeTimer:2+Math.random()*3,
    shootTimer:0.5+Math.random()*2, shooting:false,
    hitFlashTimer:0,
    // Phase D per-type state. Boss special attack telegraph + cooldown; exploder
    // fuse; shielded plate (front armour up until flanked/headshot).
    specialTimer:type==='boss'?BOSS_SPECIAL.cooldown:0,
    windupTimer:0, fuseTimer:0, shieldUp:type==='shielded'
  });
}

// Weighted pick of a regular enemy type from the roster unlocked on this wave.
// Rarer/spikier threats get lower weights so the wave still reads as mostly
// grunts with the occasional specialist. Always returns a type unlocked for the
// current wave (falls back to 'normal').
function pickEnemyType(wave){
  const weights={normal:1.0,fast:0.35,heavy:0.2,ranged:0.3,swarm:0.25,shielded:0.15,exploder:0.18};
  const pool=unlockedEnemyTypes(wave).filter(t=>isEnemyUnlocked(t,wave));
  let total=0; for(const t of pool) total+=weights[t]||0.1;
  let r=Math.random()*total;
  for(const t of pool){ r-=(weights[t]||0.1); if(r<=0) return t; }
  return 'normal';
}

function spawnEnemy(forceType){
  let type=forceType||pickEnemyType(S.wave);
  const pos=getSpawnPosition(forceType);
  spawnEnemyAt(pos, type);

  // Swarm enemies arrive in a cluster of 3-4 weak bodies, not alone.
  if(type==='swarm'&&!forceType){
    const extra=2+Math.floor(Math.random()*2);
    for(let i=0;i<extra;i++){
      spawnEnemyAt({x:pos.x+(Math.random()-0.5)*4, z:pos.z+(Math.random()-0.5)*4}, 'swarm');
      enemiesSpawned++;
    }
  } else if(type!=='boss'&&!forceType&&Math.random()<0.1){
    // 10% chance squad pair (non-swarm, non-boss).
    spawnEnemyAt({x:pos.x+(Math.random()-0.5)*3, z:pos.z+(Math.random()-0.5)*3}, type);
    enemiesSpawned++;
  }

  // Boss spawns with 2 heavy guards
  if(type==='boss'){
    const a1=Math.atan2(pos.z,pos.x)+0.3, a2=Math.atan2(pos.z,pos.x)-0.3;
    const gDist=4;
    spawnEnemyAt({x:pos.x+Math.cos(a1)*gDist, z:pos.z+Math.sin(a1)*gDist}, 'heavy');
    spawnEnemyAt({x:pos.x+Math.cos(a2)*gDist, z:pos.z+Math.sin(a2)*gDist}, 'heavy');
    enemiesSpawned+=2;
  }
}

// Test/debug hook: force-spawn an enemy of a given type at a fixed distance so
// automated smoke checks can reach a boss without grinding five waves. Kept tiny
// and only used by headless verification; it routes through the normal spawn so
// pooling/HP/payout paths are exercised exactly as in a real run.
window.WZ_SPAWN = (type) => { if (S.started && !S.gameOver) spawnEnemy(type); };
// Debug snapshot of the live enemy roster for headless verification.
window.WZ_ENEMIES = () => enemies.filter((e) => e.alive).map((e) => e.type);

/* ======= WEAPON MODELS ======= */
const weaponModels=[];
function mkWeaponModel(idx){
  const g=new THREE.Group();
  const dark=new THREE.MeshStandardMaterial({color:0x222222,metalness:0.9,roughness:0.2});
  const grip=new THREE.MeshStandardMaterial({color:0x3a3528,roughness:0.9});
  if(idx===0){
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.07,0.1,0.55),dark);_m.position.set(0,0,0);return _m;})());
    const b=new THREE.Mesh(new THREE.CylinderGeometry(0.022,0.028,0.3,8),dark);b.rotation.x=Math.PI/2;b.position.z=-0.4;g.add(b);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.035,0.16,0.07),new THREE.MeshStandardMaterial({color:0x1a1a1a,metalness:0.7}));_m.position.set(0,-0.1,0.05);return _m;})());
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.12,0.05),grip);_m.position.set(0,-0.08,0.18);return _m;})());
    const stock=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.1,0.18),grip);stock.position.set(0,0.01,0.36);g.add(stock);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.035,0.08),dark);_m.position.set(0,0.07,-0.15);return _m;})());
    g.add((function(){const _m=new THREE.Mesh(new THREE.SphereGeometry(0.006,4,4),new THREE.MeshBasicMaterial({color:0xff0000}));_m.position.set(0,0.09,-0.15);return _m;})());
  } else if(idx===1){
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.08,0.09,0.65),dark);_m.position.set(0,0,0);return _m;})());
    const b=new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.035,0.25,8),dark);b.rotation.x=Math.PI/2;b.position.z=-0.43;g.add(b);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.15,0.06),grip);_m.position.set(0,-0.1,0.15);return _m;})());
    const stock=new THREE.Mesh(new THREE.BoxGeometry(0.07,0.12,0.22),new THREE.MeshStandardMaterial({color:0x5a4030,roughness:0.85}));stock.position.set(0,0,0.4);g.add(stock);
    g.add((function(){const _m=new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.5,6),dark);_m.position.set(0,-0.06,-0.1);_m.rotation.set(Math.PI/2,0,0);return _m;})());
  } else if(idx===2){
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.08,0.8),dark);_m.position.set(0,0,0);return _m;})());
    const b=new THREE.Mesh(new THREE.CylinderGeometry(0.018,0.022,0.4,8),dark);b.rotation.x=Math.PI/2;b.position.z=-0.58;g.add(b);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.03,0.12,0.06),new THREE.MeshStandardMaterial({color:0x1a1a1a,metalness:0.7}));_m.position.set(0,-0.08,0.1);return _m;})());
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.12,0.05),grip);_m.position.set(0,-0.08,0.2);return _m;})());
    const stock=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.1,0.25),grip);stock.position.set(0,0,0.5);g.add(stock);
    const scope=new THREE.Mesh(new THREE.CylinderGeometry(0.025,0.025,0.18,8),dark);scope.rotation.x=Math.PI/2;scope.position.set(0,0.07,-0.1);g.add(scope);
    const lens=new THREE.Mesh(new THREE.CircleGeometry(0.025,8),new THREE.MeshBasicMaterial({color:0x4488ff,transparent:true,opacity:0.4}));
    lens.position.set(0,0.07,-0.19);g.add(lens);
  } else if(idx===3){
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.08,0.4),dark);_m.position.set(0,0,0);return _m;})());
    const b=new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.024,0.18,8),dark);b.rotation.x=Math.PI/2;b.position.z=-0.28;g.add(b);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.03,0.14,0.05),new THREE.MeshStandardMaterial({color:0x1a1a1a,metalness:0.7}));_m.position.set(0,-0.09,0);return _m;})());
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.045,0.1,0.04),grip);_m.position.set(0,-0.07,0.12);return _m;})());
    const stock=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.06,0.12),dark);stock.position.set(0,0.01,0.25);g.add(stock);
  } else if(idx===4){
    // Pistol — compact slide + short barrel + grip
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.07,0.22),dark);_m.position.set(0,0,0);return _m;})());
    const b=new THREE.Mesh(new THREE.CylinderGeometry(0.015,0.018,0.1,8),dark);b.rotation.x=Math.PI/2;b.position.z=-0.16;g.add(b);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.045,0.13,0.05),grip);_m.position.set(0,-0.09,0.06);_m.rotation.x=0.2;return _m;})());
  } else if(idx===5){
    // Marksman DMR — long precision rifle with a scope
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.055,0.08,0.7),dark);_m.position.set(0,0,0);return _m;})());
    const b=new THREE.Mesh(new THREE.CylinderGeometry(0.016,0.02,0.34,8),dark);b.rotation.x=Math.PI/2;b.position.z=-0.5;g.add(b);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.12,0.05),grip);_m.position.set(0,-0.08,0.18);return _m;})());
    const stock=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.1,0.22),grip);stock.position.set(0,0,0.42);g.add(stock);
    const scope=new THREE.Mesh(new THREE.CylinderGeometry(0.022,0.022,0.2,8),dark);scope.rotation.x=Math.PI/2;scope.position.set(0,0.07,-0.05);g.add(scope);
  } else {
    // Minigun — fat body with a rotating-barrel cluster
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.12,0.45),dark);_m.position.set(0,0,0);return _m;})());
    const cluster=new THREE.Group();
    for(let bi=0;bi<6;bi++){
      const bar=new THREE.Mesh(new THREE.CylinderGeometry(0.014,0.014,0.4,6),dark);
      bar.rotation.x=Math.PI/2;
      bar.position.set(Math.cos(bi/6*Math.PI*2)*0.04, Math.sin(bi/6*Math.PI*2)*0.04, -0.4);
      cluster.add(bar);
    }
    g.add(cluster);
    g.add((function(){const _m=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.14,0.07),grip);_m.position.set(0,-0.1,0.14);return _m;})());
  }
  return g;
}
for(let i=0;i<WEAPONS.length;i++){
  const m=mkWeaponModel(i);
  m.visible=i===0;
  m.position.set(0.3,-0.3,-0.5);
  camera.add(m);
  weaponModels.push(m);
}
scene.add(camera);

// Muzzle flash - multi-sprite with additive blending (VFX agent)
const mFlashPos = new THREE.Vector3(0.3,-0.24,-1.05);
const mFlashSprites = [];
for(let i=0;i<3;i++){
  const size = 0.15 + i*0.06;
  const colors = [0xffffff, 0xffcc44, 0xff8822];
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({color:colors[i],transparent:true,opacity:0,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false})
  );
  m.position.copy(mFlashPos);
  m.rotation.z = (Math.PI/3)*i;
  camera.add(m);
  mFlashSprites.push(m);
}
const mFlash = mFlashSprites[0];
const mFlash2 = mFlashSprites[1];
const mFlash3 = mFlashSprites[2];
mFlash.material.toneMapped = false;
mFlash2.material.toneMapped = false;
mFlash3.material.toneMapped = false;

/* ======= OBJECT POOL INITIALIZATION ======= */
(function initPools(){
  const tracerGeo = new THREE.CylinderGeometry(0.008,0.008,3,4);
  tracerGeo.rotateX(Math.PI/2);
  for(let i=0;i<30;i++){
    const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({color:0xffdd44,transparent:true,opacity:0.85}));
    m.material.toneMapped = false;
    m.visible=false; m.position.set(0,-999,0); scene.add(m);
    pools.tracers.push({mesh:m, active:false, dir:new THREE.Vector3(), life:0, pooled:true});
  }
  const hitGeo = new THREE.SphereGeometry(0.04,4,4);
  for(let i=0;i<100;i++){
    const m = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({color:0xff8844,transparent:true,opacity:1}));
    m.visible=false; m.position.set(0,-999,0); scene.add(m);
    pools.hitParticles.push({mesh:m, active:false, vel:new THREE.Vector3(), life:0, pooled:true});
  }
  const shellGeo = new THREE.CylinderGeometry(0.008,0.008,0.03,4);
  for(let i=0;i<20;i++){
    const m = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({color:0xddaa44,metalness:0.9,roughness:0.2}));
    m.visible=false; m.position.set(0,-999,0); scene.add(m);
    pools.shells.push({mesh:m, active:false, vel:new THREE.Vector3(), life:0, spin:0});
  }
  const decalGeo = new THREE.CircleGeometry(0.1,6);
  for(let i=0;i<50;i++){
    const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({color:0x660000,transparent:true,opacity:0.85,depthWrite:false}));
    m.rotation.x=-Math.PI/2; m.visible=false; m.position.set(0,-999,0); scene.add(m);
    pools.bloodDecals.push({mesh:m, active:false, life:0, maxLife:10});
  }
})();

/* ======= SHELL CASINGS ======= */
const shells=[];
function ejectShell(){
  const s = poolGet(pools.shells);
  if(!s) return; // pool exhausted
  const wp=new THREE.Vector3(); camera.getWorldPosition(wp);
  const wd=new THREE.Vector3(); camera.getWorldDirection(wd);
  const right=new THREE.Vector3().crossVectors(wd,camera.up).normalize();
  s.mesh.position.copy(wp).add(right.multiplyScalar(0.4)).add(new THREE.Vector3(0,-0.1,0));
  s.mesh.rotation.set(Math.random()*Math.PI,Math.random()*Math.PI,Math.random()*Math.PI);
  s.vel.set((Math.random()-0.3)*0.08, 0.06+Math.random()*0.04, (Math.random()-0.5)*0.04).applyQuaternion(camera.quaternion);
  s.life=2; s.spin=Math.random()*0.3;
  shells.push(s);
}

/* ======= TRACERS & PARTICLES ======= */
const tracers=[], hitParticles=[];
function mkTracer(origin,dir,color){
  const nightOp=0.85+currentDarkness*0.15;
  const t = poolGet(pools.tracers);
  if(!t){
    const g=new THREE.CylinderGeometry(0.008,0.008,3,4);g.rotateX(Math.PI/2);
    const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:color||0xffdd44,transparent:true,opacity:nightOp}));
    m.position.copy(origin);m.lookAt(origin.clone().add(dir));
    scene.add(m);tracers.push({mesh:m,dir:dir.clone(),life:0.25,pooled:false});
    return;
  }
  t.mesh.material.color.setHex(color||0xffdd44);
  t.mesh.material.opacity=nightOp;
  t.mesh.position.copy(origin);t.mesh.lookAt(origin.clone().add(dir));
  t.dir.copy(dir); t.life=0.25; t.pooled=true;
  tracers.push(t);
}

/* ======= ENEMY PROJECTILES (PHASE D) =======
   Slow, visible, dodgeable orbs fired by ranged enemies and the boss burst.
   Pooled and capped so a long run can never leak meshes or grow unbounded. */
const enemyProjectiles=[];
const enemyProjPool=[];
const MAX_ENEMY_PROJ=60;
function mkEnemyProjectile(origin,dir,speed,dmg,color){
  if(enemyProjectiles.length>=MAX_ENEMY_PROJ) return; // hard cap, degrade safely
  let p;
  if(enemyProjPool.length>0){ p=enemyProjPool.pop(); p.mesh.visible=true; }
  else{
    const m=new THREE.Mesh(new THREE.SphereGeometry(0.18,8,8),
      new THREE.MeshBasicMaterial({color:color||0xff5522,transparent:true,opacity:0.95}));
    m.material.toneMapped=false; scene.add(m);
    p={mesh:m,vel:new THREE.Vector3(),life:0,dmg:0};
  }
  p.mesh.material.color.setHex(color||0xff5522);
  p.mesh.position.copy(origin);
  p.vel.copy(dir).normalize().multiplyScalar(speed);
  p.life=4; p.dmg=dmg;
  enemyProjectiles.push(p);
}
function updateEnemyProjectiles(delta){
  const pp=camera.position;
  for(let i=enemyProjectiles.length-1;i>=0;i--){
    const p=enemyProjectiles[i];
    p.mesh.position.addScaledVector(p.vel, delta*60);
    p.life-=delta;
    // Hit the player: dodgeable, so only a tight radius and only when not shielded.
    const dx=p.mesh.position.x-pp.x, dy=p.mesh.position.y-pp.y, dz=p.mesh.position.z-pp.z;
    const hit=(dx*dx+dy*dy+dz*dz)<1.1;
    if(hit && !S.shieldActive && !S.gameOver){
      const dmg=p.dmg*(S.upgrades?.damageTakenMult||1);
      S.health-=dmg; S.damageTaken+=dmg; resetKillStreak();
      showDamage(); playDamage(); pulseDamageVignette(); updateHUD();
      screenShake=0.6;
      if(S.health<=0){ lastKillerType='ranged'; gameOver(); }
    }
    if(p.life<=0 || hit || p.mesh.position.y<0){
      p.mesh.visible=false; enemyProjPool.push(p);
      enemyProjectiles.splice(i,1);
    }
  }
}
function clearEnemyProjectiles(){
  for(const p of enemyProjectiles){ p.mesh.visible=false; enemyProjPool.push(p); }
  enemyProjectiles.length=0;
}

function mkHitFX(pos,kill){
  const n=kill?30:10;
  for(let i=0;i<n;i++){
    const p = poolGet(pools.hitParticles);
    if(!p){
      // fallback
      const m=new THREE.Mesh(new THREE.SphereGeometry(0.025+Math.random()*0.05,4,4),new THREE.MeshBasicMaterial({color:kill?0xff3333:0xff8844,transparent:true,opacity:1}));
      m.position.copy(pos);scene.add(m);
      hitParticles.push({mesh:m,vel:new THREE.Vector3((Math.random()-0.5)*0.2,Math.random()*0.2,(Math.random()-0.5)*0.2),life:1.2,pooled:false});
      continue;
    }
    p.mesh.material.color.setHex(kill?0xff3333:0xff8844);
    p.mesh.material.opacity=1;
    p.mesh.position.copy(pos);
    p.vel.set((Math.random()-0.5)*0.2,Math.random()*0.2,(Math.random()-0.5)*0.2);
    p.life=1.2; p.pooled=true;
    hitParticles.push(p);
  }
  // Smoke puff + sparks on hit
  if(typeof spawnSmoke==='function') spawnSmoke(pos, kill?5:2);
  if(typeof spawnSparks==='function') spawnSparks(pos, kill?8:3);
}
function mkExplosion(pos){
  screenShake = 1.0;
  const flashEl = document.getElementById('screen-flash');
  flashEl.style.transition='none'; flashEl.style.opacity='0.8';
  setTimeout(()=>{ flashEl.style.transition='opacity 0.1s'; flashEl.style.opacity='0'; },100);

  const fl=new THREE.Mesh(new THREE.SphereGeometry(5,16,16),new THREE.MeshBasicMaterial({color:0xff8844,transparent:true,opacity:0.9}));
  fl.material.toneMapped = false;
  fl.position.copy(pos);scene.add(fl);
  const shockGeo = new THREE.TorusGeometry(1, 0.3, 8, 32);
  const shockMat = new THREE.MeshBasicMaterial({color:0xffaa44,transparent:true,opacity:0.8,side:THREE.DoubleSide});
  const shock = new THREE.Mesh(shockGeo, shockMat);
  shock.position.copy(pos); shock.position.y = 0.5; shock.rotation.x = -Math.PI/2;
  scene.add(shock);
  const rn=new THREE.Mesh(new THREE.RingGeometry(1,2,32),new THREE.MeshBasicMaterial({color:0xff4400,transparent:true,opacity:0.7,side:THREE.DoubleSide}));
  rn.material.toneMapped = false;
  rn.position.copy(pos);rn.position.y=0.1;rn.rotation.x=-Math.PI/2;scene.add(rn);
  for(let i=0;i<60;i++){
    const m=new THREE.Mesh(new THREE.SphereGeometry(0.1+Math.random()*0.25,4,4),new THREE.MeshBasicMaterial({color:new THREE.Color().setHSL(0.04+Math.random()*0.08,1,0.5),transparent:true,opacity:1}));
    m.position.copy(pos);scene.add(m);
    hitParticles.push({mesh:m,vel:new THREE.Vector3((Math.random()-0.5)*0.5,Math.random()*0.4+0.15,(Math.random()-0.5)*0.5),life:2});
  }
  for(let i=0;i<25;i++){
    const dColor = Math.random()>0.5 ? 0x665544 : 0x888888;
    const dm = new THREE.Mesh(new THREE.BoxGeometry(0.08+Math.random()*0.15, 0.08+Math.random()*0.15, 0.08+Math.random()*0.15),
      new THREE.MeshBasicMaterial({color:dColor,transparent:true,opacity:1}));
    dm.position.copy(pos);
    dm.rotation.set(Math.random()*Math.PI,Math.random()*Math.PI,Math.random()*Math.PI);
    scene.add(dm);
    debrisParticles.push({mesh:dm, vel:new THREE.Vector3((Math.random()-0.5)*0.4, 0.2+Math.random()*0.35, (Math.random()-0.5)*0.4), life:3, spin:Math.random()*0.2});
  }
  const st=performance.now();
  (function a(){const t=(performance.now()-st)/1000;if(t<0.7){
    fl.scale.setScalar(1+t*6);fl.material.opacity=0.9*(1-t*1.5);
    rn.scale.setScalar(1+t*30);rn.material.opacity=0.7*(1-t*1.5);
    shock.scale.setScalar(1+t*40);shock.material.opacity=0.8*(1-t*1.5);
    requestAnimationFrame(a);
  }else{
    scene.remove(fl);scene.remove(rn);scene.remove(shock);
    fl.geometry.dispose();fl.material.dispose();rn.geometry.dispose();rn.material.dispose();
    shock.geometry.dispose();shock.material.dispose();
  }})();
}

/* ======= BLOOD DECALS (VFX agent) ======= */
function mkBloodDecal(hitPos){
  const count = 3 + Math.floor(Math.random()*3);
  for(let i=0;i<count;i++){
    const d = poolGet(pools.bloodDecals);
    if(d){
      d.mesh.material.color.setHSL(0, 0.8, 0.2+Math.random()*0.15);
      d.mesh.material.opacity=0.85;
      d.mesh.position.set(hitPos.x + (Math.random()-0.5)*0.5, 0.02, hitPos.z + (Math.random()-0.5)*0.5);
      d.life=10; d.maxLife=10;
      bloodDecals.push(d);
    } else {
      // fallback if pool exhausted
      if(bloodDecals.length >= MAX_DECALS){
        const old = bloodDecals.shift();
        scene.remove(old.mesh); old.mesh.geometry.dispose(); old.mesh.material.dispose();
      }
      const size = 0.08 + Math.random()*0.12;
      const geo = new THREE.CircleGeometry(size, 6);
      const mat = new THREE.MeshBasicMaterial({color:new THREE.Color().setHSL(0, 0.8, 0.2+Math.random()*0.15), transparent:true, opacity:0.85, depthWrite:false});
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI/2;
      m.position.set(hitPos.x + (Math.random()-0.5)*0.5, 0.02, hitPos.z + (Math.random()-0.5)*0.5);
      scene.add(m);
      bloodDecals.push({mesh:m, life:10, maxLife:10, pooled:false});
    }
  }
}

/* ======= KILL SLOW-MO (VFX agent) ======= */
function triggerSlowMo(){
  timeScale = 0.3;
  timeScaleTarget = 1.0;
  setTimeout(()=>{ timeScaleLerpSpeed = 5.0; }, 200);
}

/* ======= HIT DIRECTION INDICATOR (VFX agent) ======= */
function showHitDirection(enemyPos){
  const hdEl = document.getElementById('hit-direction');
  const dx = enemyPos.x - camera.position.x;
  const dz = enemyPos.z - camera.position.z;
  const enemyAngle = Math.atan2(dx, dz);
  const relAngle = enemyAngle - yaw;
  const deg = (relAngle * 180 / Math.PI);
  hdEl.style.transform = 'rotate('+deg+'deg)';
  hdEl.style.opacity = '1';
  setTimeout(()=>{ hdEl.style.opacity = '0'; }, 1000);
}

/* ======= PICKUPS SYSTEM ======= */
const pickups = [];
const MAX_PICKUPS = 4;

function mkPickup(type){
  const g = new THREE.Group();
  const lightColor = type === 'ammo' ? 0xddaa22 : 0x44ff44;
  const emissiveColor = type === 'ammo' ? 0xddaa22 : 0x22aa44;
  if(type === 'ammo'){
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.35), new THREE.MeshStandardMaterial({color:0xddaa22,roughness:0.5,metalness:0.3,emissive:new THREE.Color(emissiveColor),emissiveIntensity:0.5}));
    g.add(box);
    const line1 = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.04,0.01), new THREE.MeshBasicMaterial({color:0x886611}));
    line1.position.set(0,0.05,-0.18); g.add(line1);
    const line2 = new THREE.Mesh(new THREE.BoxGeometry(0.2,0.04,0.01), new THREE.MeshBasicMaterial({color:0x886611}));
    line2.position.set(0,-0.05,-0.18); g.add(line2);
  } else {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.35), new THREE.MeshStandardMaterial({color:0x22aa44,roughness:0.5,metalness:0.3,emissive:new THREE.Color(emissiveColor),emissiveIntensity:0.5}));
    g.add(box);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.28,0.08,0.01), new THREE.MeshBasicMaterial({color:0xffffff}));
    crossH.position.z = -0.18; g.add(crossH);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.08,0.28,0.01), new THREE.MeshBasicMaterial({color:0xffffff}));
    crossV.position.z = -0.18; g.add(crossV);
  }
  // Add PointLight to pickup
  const pLight = new THREE.PointLight(lightColor, 1.5, 8);
  pLight.position.set(0, 0.3, 0);
  g.add(pLight);
  // Add vertical beacon
  const beaconMat = new THREE.MeshBasicMaterial({color:lightColor, transparent:true, opacity:0.15});
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 6, 6), beaconMat);
  beacon.position.set(0, 3, 0);
  g.add(beacon);

  let px, pz, tries = 0;
  do {
    px = (Math.random()-0.5)*90;
    pz = (Math.random()-0.5)*90;
    tries++;
  } while(tries < 20 && buildingData.some(([bx,bz,bw,bh,bd])=>{
    return Math.abs(px-bx)<bw/2+1 && Math.abs(pz-bz)<bd/2+1;
  }));
  g.position.set(px, 0.8, pz);
  scene.add(g);
  const pickup = { group:g, type, phase:Math.random()*Math.PI*2 };
  pickups.push(pickup);
  return pickup;
}

function initPickups(){
  while(pickups.length < MAX_PICKUPS){
    mkPickup(Math.random() > 0.5 ? 'ammo' : 'health');
  }
}

function updatePickups(delta){
  const time = performance.now() * 0.001;
  for(const p of pickups){
    p.phase += delta * 2;
    p.group.position.y = 0.8 + Math.sin(p.phase) * 0.15;
    p.group.rotation.y += delta * 1.5;
    // Pulse emissive intensity
    const pulseIntensity = 0.3 + Math.sin(time * 3) * 0.3;
    p.group.traverse(c => {
      if(c.isMesh && c.material && c.material.emissive && c.material.emissiveIntensity !== undefined && c.material.color){
        c.material.emissiveIntensity = pulseIntensity;
      }
    });
  }
  for(let i = pickups.length - 1; i >= 0; i--){
    const p = pickups[i];
    const dx = camera.position.x - p.group.position.x;
    const dz = camera.position.z - p.group.position.z;
    const dist = Math.sqrt(dx*dx + dz*dz);
    if(dist < 2){
      const pickupPos = p.group.position.clone();
      if(p.type === 'ammo'){
        S.ammo = magSize();
        showPickupText(pickupPos, '+AMMO', '#ddaa22');
        showPickupScreenFlash('ammo');
      } else {
        S.health = Math.min(S.maxHealth, S.health + 30);
        showPickupText(pickupPos, '+30 HP', '#44ff44');
        showHeal();
        showPickupScreenFlash('health');
      }
      showPickupRing(pickupPos, p.type);
      scene.remove(p.group);
      pickups.splice(i, 1);
      updateHUD();
    }
  }
  while(pickups.length < MAX_PICKUPS){
    mkPickup(Math.random() > 0.5 ? 'ammo' : 'health');
  }
}

function showPickupRing(worldPos, type){
  const v = worldPos.clone().project(camera);
  if(v.z > 1) return;
  const x = (v.x * 0.5 + 0.5) * innerWidth;
  const y = (-v.y * 0.5 + 0.5) * innerHeight;
  const el = document.createElement('div');
  el.className = 'pickup-ring';
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.borderColor = type === 'ammo' ? '#ddaa22' : '#44ff44';
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), 600);
}

function showPickupScreenFlash(type){
  if(type === 'ammo'){
    const el = document.getElementById('ammo-flash-overlay');
    el.style.opacity = '0.5';
    setTimeout(()=>{ el.style.opacity = '0'; }, 150);
  } else {
    // Health already uses showHeal(), add a brief green tint
    const el = document.getElementById('heal-overlay');
    el.style.opacity = '0.5';
    setTimeout(()=>{ el.style.opacity = '0'; }, 150);
  }
}

function showPickupText(worldPos, text, color){
  const v = worldPos.clone();
  v.project(camera);
  const x = (v.x * 0.5 + 0.5) * innerWidth;
  const y = (-v.y * 0.5 + 0.5) * innerHeight;
  const el = document.createElement('div');
  el.className = 'pickup-text';
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.color = color;
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), 1200);
}

/* ======= SHOOTING ======= */
const raycaster=new THREE.Raycaster();
let weaponRecoil=0, weaponBob=0, recoilReturn=0;

// calcDamageFalloff lives in game-logic.js

function showDmgNumber(worldPos, dmg, isHeadshot){
  const v = worldPos.clone();
  v.project(camera);
  if(v.z > 1) return;
  const x = (v.x * 0.5 + 0.5) * innerWidth;
  const y = (-v.y * 0.5 + 0.5) * innerHeight;
  const el = document.createElement('div');
  el.className = 'dmg-number' + (isHeadshot ? ' headshot' : '');
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.color = isHeadshot ? '#ffd700' : '#ff4444';
  el.textContent = (isHeadshot ? '\u2620 ' : '') + Math.round(dmg);
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), 1000);
}

function shoot(){
  if(S.reloading||S.ammo<=0||S.gameOver||S.paused)return;
  const now=performance.now();
  const w=weapon();
  // Match Trigger shortens the interval between shots (mult < 1 = faster), on
  // top of the rapid-fire powerup. fireRate is an interval, so we multiply.
  const rate=(S.rapidFire?w.fireRate*0.4:w.fireRate)*(S.upgrades?.fireRateMult||1);
  if(now-S.lastShot<rate)return;

  // Recoil reset: if more than 300ms since last shot, reset recoil index
  if(now - S.lastShot > 300) S.recoilIndex = 0;

  S.lastShot=now;
  S.recoilResetTimer = 300;
  S.ammo--;
  S.shotsFired++;
  updateHUD();
  weaponRecoil=w.recoil;
  screenShake = w.recoil * 2;
  playGunshot(S.weaponIdx);

  // Camera punch: nudge pitch down on each shot
  pitch -= 0.008;
  pitch = Math.max(-Math.PI/2.2, Math.min(Math.PI/2.2, pitch));
  euler.set(pitch, yaw, 0);
  camera.quaternion.setFromEuler(euler);

  // Dynamic crosshair spread
  crosshairSpread = 8;

  // Sustained fire micro-shake tracking
  const timeSinceLast = now - lastFireTime;
  lastFireTime = now;
  if(timeSinceLast < 200) {
    sustainedFireTimer = Math.min(sustainedFireTimer + 0.002, 0.008);
  } else {
    sustainedFireTimer = 0.002;
  }

  const nightFlashMult=1+currentDarkness*0.5;
  mFlashSprites.forEach((sprite,i)=>{
    sprite.material.opacity = (1.0 - i*0.15)*nightFlashMult;
    sprite.scale.setScalar((1.5 + Math.random()*1.0)*nightFlashMult);
    sprite.rotation.z = Math.random()*Math.PI*2;
  });
  setTimeout(()=>{ mFlashSprites.forEach(s=>{ s.material.opacity=0; }); },40);

  // Muzzle point light
  const muzzleLight = new THREE.PointLight(0xffaa44, 2, 5);
  const muzzleWorldPos = new THREE.Vector3();
  mFlash.getWorldPosition(muzzleWorldPos);
  muzzleLight.position.copy(muzzleWorldPos);
  scene.add(muzzleLight);
  setTimeout(()=>{ scene.remove(muzzleLight); muzzleLight.dispose(); }, 40);

  ejectShell();

  // Get recoil pattern offset for this shot
  const pattern = w.recoilPattern;
  const patIdx = S.recoilIndex % pattern.length;
  const rp = pattern[patIdx];
  S.recoilIndex++;

  // Base recoil from pattern + 30% random jitter on top
  let recoilX = rp.x + (Math.random() - 0.5) * Math.abs(rp.x) * 0.6;
  let recoilY = rp.y + (Math.random() - 0.5) * Math.abs(rp.y) * 0.6;

  // Crouching reduces recoil by 40%
  if(keys.c){ recoilX *= 0.6; recoilY *= 0.6; }
  // ADS/zoomed reduces recoil by 30%
  if(S.zoomed){ recoilX *= 0.7; recoilY *= 0.7; }

  const pellets=w.pellets||1;
  for(let p=0;p<pellets;p++){
    let spreadX, spreadY;
    if(pellets > 1){
      // Shotgun: random spread per pellet + pattern recoil offset
      // Shotgun special: pellet spread increases with distance (applied via wider base spread)
      spreadX = (Math.random()-0.5)*w.spread + recoilX;
      spreadY = (Math.random()-0.5)*w.spread + recoilY;
    } else {
      // Single-bullet weapons: pattern recoil is the spread
      spreadX = recoilX;
      spreadY = recoilY;
    }
    const spread=new THREE.Vector2(spreadX, spreadY);
    raycaster.setFromCamera(spread,camera);
    const origin=new THREE.Vector3();mFlash.getWorldPosition(origin);
    mkTracer(origin,raycaster.ray.direction,w.tracerColor);

    const allM=[];
    enemies.filter(e=>e.alive).forEach(e=>e.model.traverse(c=>{if(c.isMesh)allM.push(c);}));
    const hits=raycaster.intersectObjects(allM,false);
    if(hits.length>0){
      const hp=hits[0].point, ho=hits[0].object;
      for(const e of enemies){
        if(!e.alive)continue;
        let found=false;
        e.model.traverse(c=>{if(c===ho)found=true;});
        if(found){
          // Base damage with rapid fire bonus and the character damage mult
          // Base damage * rapid-fire bonus * character mult * Hollow Points
          // upgrade. The upgrade composes with the character multiplier.
          let dmg=(S.rapidFire?w.damage*RAPID_FIRE_MULT:w.damage)*S.damageMult*(S.upgrades?.damageMult||1);

          // Damage falloff by distance
          const hitDist = camera.position.distanceTo(hp);
          dmg = calcDamageFalloff(dmg, hitDist, w);

          // Shotgun special: extra spread penalty at range
          if(pellets > 1 && hitDist > w.optimalRange){
            const spreadMult = 1 + hitDist / 10;
            dmg *= Math.max(0.3, 1 / spreadMult);
          }

          // Headshot detection: check hit object name or hit point height
          let isHeadshot = false;
          const hitObjName = ho.name ? ho.name.toLowerCase() : '';
          const headThreshold = e.model.position.y + 1.4 * (e.model.scale.y || 1);
          if(hitObjName.includes('head') || hitObjName.includes('helmet') || hitObjName.includes('eye') || hitObjName.includes('pupil') || hp.y > headThreshold){
            isHeadshot = true;
            dmg *= HEADSHOT_MULT;
            S.headshots++;
          }

          // Shielded enemies carry a front riot plate. A direct plate hit (or a
          // body hit while the player is roughly in front) is blocked down to a
          // chip until you flank around or land a headshot, which bypass it.
          if(e.type==='shielded' && e.shieldUp && !isHeadshot){
            const toPlayer=new THREE.Vector3(camera.position.x-e.model.position.x,0,camera.position.z-e.model.position.z).normalize();
            const facing=new THREE.Vector3(Math.sin(e.model.rotation.y),0,Math.cos(e.model.rotation.y));
            const frontal=facing.dot(toPlayer)>0.45;
            if(hitObjName.includes('shield') || frontal){
              // Blocked: spark off the plate, tiny chip damage, no blood.
              dmg *= 0.12;
              if(typeof spawnSparks==='function') spawnSparks(hp,6);
              if(audioCtx) makeTone(2200,0.05,0.2,'square');
              showHitMarker(false,false);
              e.health -= dmg; S.shotsHit++; S.damageDealt += dmg;
              crosshairFreezeTimer = 60; crosshairTintColor = '#88aaff'; crosshairTintTimer = 60;
              break;
            }
          }

          e.health -= dmg;
          S.shotsHit++;
          S.damageDealt += dmg;
          mkHitFX(hp,e.health<=0);
          mkBloodDecal(hp);
          showHitMarker(e.health<=0, isHeadshot);
          showDmgNumber(hp, dmg, isHeadshot);
          // Big-hit punch: heavy single hits flash the screen faintly and kick
          // the shake harder so weight scales with damage.
          if(dmg>=80){ flashScreen(0.18); screenShake=Math.max(screenShake,0.5); }

          // Hit confirmation: freeze crosshair spread and tint white
          crosshairFreezeTimer = 80;
          crosshairTintColor = '#ffffff';
          crosshairTintTimer = 80;

          // Headshot kill feed notification
          if(isHeadshot){
            const hsFeed = document.createElement('div');
            hsFeed.className = 'kill-msg';
            hsFeed.style.borderLeftColor = '#ffd700';
            hsFeed.style.color = '#ffd700';
            hsFeed.textContent = '\u2620 HEADSHOT';
            document.getElementById('kill-feed').appendChild(hsFeed);
            setTimeout(()=>hsFeed.remove(), 4500);
          }

          // Hit flash: set emissive white for 80ms
          e.hitFlashTimer = 0.08;
          e.model.traverse(c=>{if(c.isMesh&&c.material&&c.material.emissive){c.material.emissive.setHex(0xffffff);c.material.emissiveIntensity=0.8;}});
          if(e.health<=0){
            playHeadshot(); playEnemyDeath(); killEnemy(e); triggerSlowMo();
            // Kill confirmation: red tint and scale pulse
            crosshairTintColor = '#ff4444';
            crosshairTintTimer = 200;
            crosshairKillScale = 1.3;
          } else { playImpact(); }
          break;
        }
      }
    }
  }
  if(S.ammo<=0)reload();
}

function showHitMarker(kill, isHeadshot){
  const ch=document.getElementById('crosshair');
  if(isHeadshot) ch.style.filter='drop-shadow(0 0 12px #ffd700)';
  else ch.style.filter=kill?'drop-shadow(0 0 10px #ff4444)':'drop-shadow(0 0 5px #fff)';
  setTimeout(()=>{ch.style.filter='none';},isHeadshot?250:150);
}

/* ======= KILL STREAK SYSTEM ======= */
function checkKillStreak(){
  // Escalating announcer: only fire when the streak count crosses a named tier,
  // and play a tone that rises with the tier.
  const tier=streakTier(S.killStreak);
  if(tier){
    showStreakAnnounce(tier);
    playStreakTone(streakTone(S.killStreak));
  }
  document.getElementById('streak-display').textContent = S.killStreak;
}

function showStreakAnnounce(text){
  const el = document.getElementById('streak-announce');
  el.textContent = text;
  el.style.opacity = '1';
  setTimeout(()=>{ el.style.opacity = '0'; }, 2000);
}

function resetKillStreak(){
  S.killStreak = 0;
  document.getElementById('streak-display').textContent = '0';
}

function killEnemy(e){
  e.alive=false;S.kills++;
  S.killStreak++;
  if(S.killStreak > S.bestKillStreak) S.bestKillStreak = S.killStreak;
  const streakBonus = S.killStreak >= 3 ? S.killStreak * 10 : 0;
  const pts=e.points + streakBonus;
  S.score+=pts;
  // Base 25 HP on-kill leech, plus the Adrenaline perk's flat bonus.
  const killHeal=25+(S.upgrades?.healPerKill||0);
  S.health=Math.min(S.maxHealth, S.health+killHeal);
  showHeal();
  const nameMap = {boss:'BOSS',heavy:'Heavy Soldier',fast:'Scout',normal:'Soldier',
    ranged:'Marksman',exploder:'Bomber',shielded:'Shieldbearer',swarm:'Swarmer'};
  addKillFeed(nameMap[e.type]||'Soldier',pts,S.kills);
  checkKillStreak();

  // Killing a boss is the spectacle payout: big bonus cash banked immediately,
  // a longer slow-mo beat, a screen flash and the boss bar torn down.
  if(e.type==='boss'){
    const cashReward=enemyPayout('boss').cash;
    metaSave={cash:metaSave.cash+cashReward, owned:metaSave.owned};
    persistSave(metaSave); S.cash=metaSave.cash;
    timeScale=0.2; timeScaleTarget=1.0; setTimeout(()=>{ timeScaleLerpSpeed=2.5; },600);
    flashScreen(0.7); screenShake=1.2;
    if(audioCtx){ makeTone(110,0.6,0.5,'sawtooth'); makeTone(55,0.9,0.4,'sine',0.1); }
    showBossAnnounce('BOSS DOWN');
    hideBossBar();
  }

  const ds=performance.now();const sr=e.model.rotation.x;
  (function da(){const t=(performance.now()-ds)/700;if(t<1){e.model.rotation.x=sr+t*(Math.PI/2);e.model.position.y=-t*0.5;e.model.traverse(c=>{if(c.material){c.material.transparent=true;c.material.opacity=1-t*0.6;}});requestAnimationFrame(da);}else{setTimeout(()=>{e.model.visible=false;enemyPool.push(e.model);const i=enemies.indexOf(e);if(i>-1)enemies.splice(i,1);},600);}})();
  updateHUD();updatePowerups();
}

function reload(){
  if(S.reloading||S.ammo===magSize())return;
  S.reloading=true;
  // Quick Hands shortens reloads (mult < 1) and composes with the character's
  // own reload multiplier — both scale the same base duration.
  const reloadDur=weapon().reloadTime*S.reloadMult*(S.upgrades?.reloadMult||1);
  document.getElementById('ammo').textContent='...';
  reloadAnim.active=true;
  reloadAnim.startTime=performance.now();
  reloadAnim.duration=reloadDur;
  reloadAnim.phase=-1;
  setTimeout(()=>{S.ammo=magSize();S.reloading=false;reloadAnim.active=false;updateHUD();
    // Ammo flash animation on reload complete
    const ammoEl=document.getElementById('ammo');
    ammoEl.classList.remove('ammo-flash');
    void ammoEl.offsetWidth;
    ammoEl.classList.add('ammo-flash');
    setTimeout(()=>ammoEl.classList.remove('ammo-flash'),200);
  },reloadDur);
}

/* ======= HELPER: isInsideBuilding ======= */
function isInsideBuilding(x, z, padding){
  for(const [bx,bz,bw,bh,bd] of buildingData){
    if(x > bx - bw/2 - padding && x < bx + bw/2 + padding &&
       z > bz - bd/2 - padding && z < bz + bd/2 + padding){
      return true;
    }
  }
  return false;
}

/* ======= HELPER: getNearbyBuildings (performance: skip distant) ======= */
function getNearbyBuildings(px, pz, range){
  const result = [];
  for(const b of buildingData){
    const dx = px - b[0], dz = pz - b[1];
    if(Math.abs(dx) < range + b[2]/2 && Math.abs(dz) < range + b[4]/2){
      result.push(b);
    }
  }
  return result;
}

/* ======= HELPER: raycast forward for building AABB ======= */
function rayHitsBuilding(ox, oz, dx, dz, dist, padding, nearby){
  for(const b of nearby){
    const [bx,bz,bw,bh,bd] = b;
    const minX = bx - bw/2 - padding, maxX = bx + bw/2 + padding;
    const minZ = bz - bd/2 - padding, maxZ = bz + bd/2 + padding;
    const steps = 6;
    for(let i = 1; i <= steps; i++){
      const t = (i / steps) * dist;
      const px = ox + dx * t;
      const pz = oz + dz * t;
      if(px > minX && px < maxX && pz > minZ && pz < maxZ){
        return b;
      }
    }
  }
  return null;
}

/* ======= HELPER: push entity out of buildings ======= */
function pushOutOfBuildings(ex, ez, padding, nearby){
  let px = ex, pz = ez;
  for(const [bx,bz,bw,bh,bd] of nearby){
    const minX = bx - bw/2 - padding, maxX = bx + bw/2 + padding;
    const minZ = bz - bd/2 - padding, maxZ = bz + bd/2 + padding;
    if(px > minX && px < maxX && pz > minZ && pz < maxZ){
      const dLeft = px - minX, dRight = maxX - px;
      const dTop = pz - minZ, dBottom = maxZ - pz;
      const minDist = Math.min(dLeft, dRight, dTop, dBottom);
      if(minDist === dLeft) px = minX;
      else if(minDist === dRight) px = maxX;
      else if(minDist === dTop) pz = minZ;
      else pz = maxZ;
    }
  }
  return { x: px, z: pz };
}

/* ======= PHASE D: SPECIAL ATTACKS ======= */
// Exploder detonation: a visible blast that hurts the player within radius
// (falloff) and chips nearby enemies, then the exploder dies. No HP reward path
// abuse: it dies via killEnemy so the payout/streak logic stays unified.
function detonateExploder(e){
  if(!e.alive) return;
  const pos=e.model.position.clone(); pos.y=0.5;
  mkExplosion(pos); flashScreen(0.45);
  if(audioCtx) playGrenadeExplosion();
  const pd=Math.hypot(camera.position.x-pos.x, camera.position.z-pos.z);
  if(pd<EXPLODER.radius && !S.shieldActive && !S.gameOver){
    const dmg=radialDamage(EXPLODER.damage, pd, EXPLODER.radius)*(S.upgrades?.damageTakenMult||1);
    if(dmg>0){
      S.health-=dmg; S.damageTaken+=dmg; resetKillStreak();
      showDamage(); playDamage(); pulseDamageVignette(); screenShake=0.9; updateHUD();
      if(S.health<=0){ lastKillerType='exploder'; gameOver(); }
    }
  }
  killEnemy(e);
}

// Boss slam: a big radial shockwave centred on the boss after the windup tell.
// Dodgeable by being outside the radius. Damage falls off to the edge.
function bossSlam(e){
  if(!e.alive) return;
  if(e._bossBaseScale===undefined) e._bossBaseScale=e.model.scale.x;
  e.model.scale.setScalar(e._bossBaseScale);
  // Drop the windup glow back to the boss's resting ember.
  if(!S.thermalActive) e.model.traverse(c=>{if(c.isMesh&&c.material&&c.material.emissive){c.material.emissive.setHex(0x330000);c.material.emissiveIntensity=0.3;}});
  const pos=e.model.position.clone(); pos.y=0.4;
  mkExplosion(pos); flashScreen(0.5); screenShake=1.0;
  if(audioCtx) playGrenadeExplosion();
  const pd=Math.hypot(camera.position.x-pos.x, camera.position.z-pos.z);
  if(pd<BOSS_SPECIAL.slamRadius && !S.shieldActive && !S.gameOver){
    const dmg=radialDamage(BOSS_SPECIAL.slamDamage, pd, BOSS_SPECIAL.slamRadius)*(S.upgrades?.damageTakenMult||1);
    if(dmg>0){
      S.health-=dmg; S.damageTaken+=dmg; resetKillStreak();
      showDamage(); playDamage(); pulseDamageVignette(); updateHUD();
      showHitDirection(e.model.position);
      if(S.health<=0){ lastKillerType='boss'; gameOver(); }
    }
  }
}

/* ======= ENEMY AI ======= */
function updateEnemies(delta){
  const pp=camera.position.clone();pp.y=0;
  for(let ei=0;ei<enemies.length;ei++){
    const e=enemies[ei];
    if(!e.alive)continue;

    // Hit flash timer
    if(e.hitFlashTimer > 0){
      e.hitFlashTimer -= delta;
      if(e.hitFlashTimer <= 0){
        e.model.traverse(c=>{if(c.isMesh&&c.material&&c.material.emissive){
          if(!S.thermalActive){c.material.emissive.setHex(0x000000);c.material.emissiveIntensity=0;}
        }});
      }
    }

    // Initialize pathfinding state if missing
    if(e.stuckTimer === undefined){
      e.stuckTimer = 0;
      e.lastPosX = e.model.position.x;
      e.lastPosZ = e.model.position.z;
      e.stuckCheckTimer = 0;
      e.cornerPeekTimer = 0;
      e.isPeeking = false;
    }

    const toP=pp.clone().sub(e.model.position);toP.y=0;
    const dist=toP.length();
    const dir=toP.clone().normalize();

    // --- Exploder: rush, then a telegraphed fuse before a radial blast ---
    if(e.type==='exploder'){
      if(e.fuseTimer>0){
        e.fuseTimer-=delta;
        // Tell: pulse the glowing core faster as the fuse burns down.
        const f=1-(e.fuseTimer/EXPLODER.fuse);
        e.model.traverse(c=>{if(c.name==='exploderCore'){c.scale.setScalar(1+Math.sin(performance.now()*0.02*(1+f*4))*0.4*f);c.material.color.setHex(f>0.5?0xff2200:0xff8800);}});
        if(e.fuseTimer<=0){ detonateExploder(e); continue; }
      } else if(dist<EXPLODER.triggerDist){
        e.fuseTimer=EXPLODER.fuse;
        if(audioCtx) makeTone(900,0.12,0.25,'square');
      }
    }

    // --- Boss: telegraphed special (radial slam) on a cooldown ---
    if(e.type==='boss'){
      if(e.windupTimer>0){
        // Remember the resting scale once, then pulse around it as the tell.
        if(e._bossBaseScale===undefined) e._bossBaseScale=e.model.scale.x;
        e.windupTimer-=delta;
        const t=Math.max(0,e.windupTimer/BOSS_SPECIAL.windup);
        const pulse=1+Math.sin((1-t)*Math.PI*6)*0.06;
        e.model.scale.setScalar(e._bossBaseScale*pulse);
        // Tell: red emissive flash for the whole windup window.
        e.model.traverse(c=>{if(c.isMesh&&c.material&&c.material.emissive&&!S.thermalActive){c.material.emissive.setHex(0xff0000);c.material.emissiveIntensity=0.6*(1-t);}});
        if(e.windupTimer<=0){ bossSlam(e); }
      } else {
        e.specialTimer-=delta;
        if(e.specialTimer<=0 && dist<26){
          e.specialTimer=BOSS_SPECIAL.cooldown;
          e.windupTimer=BOSS_SPECIAL.windup;
          if(audioCtx){ makeTone(140,BOSS_SPECIAL.windup,0.35,'sawtooth'); }
        }
      }
    }

    // Fast enemies zigzag more frequently (0.5-1.0s instead of 1-2.5s)
    e.dodgeTimer-=delta;
    if(e.dodgeTimer<=0){
      e.strafeDir*=-1;
      if(e.type==='fast') e.dodgeTimer=0.5+Math.random()*0.5;
      else e.dodgeTimer=1+Math.random()*2.5;
    }

    // Low-HP enemies strafe 2x faster
    const lowHpMult = (e.health / e.maxHealth) < 0.3 ? 2.0 : 1.0;
    // Heavy berserker mode: below 50% HP charge at player at 2x speed
    const heavyBerserker = (e.type==='heavy' && (e.health/e.maxHealth) < 0.5);
    // Enhanced strafe speed in 8-15 unit range
    const strafeSpeedMult = (dist>=8 && dist<=15) ? 0.7/0.5 : 1.0;
    const strafe=new THREE.Vector3(-dir.z,0,dir.x).multiplyScalar(e.strafeDir * lowHpMult * strafeSpeedMult);
    let moveDir, animSpeed, moveSpeedMult;

    if(e.type==='ranged' && dist<14){
      // Ranged kiter: keep its distance. Back away while strafing so it stays a
      // dodgeable shooter rather than dog-piling into melee range.
      moveDir=dir.clone().multiplyScalar(-0.7).add(strafe.clone().multiplyScalar(0.6)).normalize();
      moveSpeedMult = 0.8;
      animSpeed=10;
    } else if(heavyBerserker){
      // Berserker mode: charge straight at player at 2x speed
      moveDir=dir.clone().normalize();
      moveSpeedMult = 2.0;
      animSpeed=16;
    } else if(dist>25){
      // Sprint at 1.5x speed when far away to close distance fast
      moveDir=dir.clone().multiplyScalar(0.95).add(strafe.clone().multiplyScalar(0.05)).normalize();
      moveSpeedMult = 1.5;
      animSpeed=15;
    } else if(dist>20){
      moveDir=dir.clone().multiplyScalar(0.9).add(strafe.clone().multiplyScalar(0.1)).normalize();
      moveSpeedMult = 1.0;
      animSpeed=12;
    } else if(dist>8){
      moveDir=dir.clone().multiplyScalar(0.2).add(strafe.clone().multiplyScalar(0.8)).normalize();
      moveSpeedMult = 0.5;
      animSpeed=8;
    } else if(dist>3){
      moveDir=strafe.clone().add(dir.clone().multiplyScalar(0.1)).normalize();
      moveSpeedMult = 0.4;
      animSpeed=6;
    } else {
      moveDir = null;
      moveSpeedMult = 0;
      animSpeed=4;
    }

    // --- Corner peeking behavior ---
    if(e.isPeeking){
      e.cornerPeekTimer -= delta;
      if(e.cornerPeekTimer <= 0){
        e.isPeeking = false;
      } else {
        // During peek: rotate to face player but do not move
        moveDir = null;
        moveSpeedMult = 0;
        animSpeed = 2;
      }
    }

    // Only check buildings within 30 units for performance
    const nearbyBuildings = getNearbyBuildings(e.model.position.x, e.model.position.z, 30);

    // --- Obstacle avoidance (steering-based) ---
    if(moveDir && moveDir.length() > 0.001){
      const ex = e.model.position.x, ez = e.model.position.z;
      const mdx = moveDir.x, mdz = moveDir.z;
      const checkDist = 3.0;

      // Raycast forward to check for building collision
      const hitBuilding = rayHitsBuilding(ex, ez, mdx, mdz, checkDist, 1.0, nearbyBuildings);

      if(hitBuilding){
        // Calculate two perpendicular detour directions (left and right)
        const perpL = new THREE.Vector3(-mdz, 0, mdx).normalize();
        const perpR = new THREE.Vector3(mdz, 0, -mdx).normalize();

        // Pick the one more toward the player (dot product with player direction)
        const dotL = perpL.dot(dir);
        const dotR = perpR.dot(dir);
        const detour = dotL > dotR ? perpL : perpR;

        // Blend: 70% detour, 30% original for smooth turning
        const origDir = moveDir.clone();
        moveDir = detour.multiplyScalar(0.7).add(origDir.multiplyScalar(0.3)).normalize();

        // Check if at a building corner (detour path clear) - trigger peek
        const detourHit = rayHitsBuilding(ex, ez, moveDir.x, moveDir.z, checkDist, 1.0, nearbyBuildings);
        if(!detourHit && !e.isPeeking && e.cornerPeekTimer <= -0.5){
          e.isPeeking = true;
          e.cornerPeekTimer = 0.5;
          moveDir = null;
          moveSpeedMult = 0;
          animSpeed = 2;
        }
      }
    }

    // --- Apply movement with building collision (slide along walls) ---
    if(moveDir && moveSpeedMult > 0){
      const stepSize = e.speed * moveSpeedMult * delta * 60;
      let nx = e.model.position.x + moveDir.x * stepSize;
      let nz = e.model.position.z + moveDir.z * stepSize;

      // Test X and Z movement independently (slide-along-wall)
      const ePad = 0.8;
      let blockedX = false, blockedZ = false;
      for(const [bx,bz,bw,bh,bd] of nearbyBuildings){
        const minX = bx - bw/2 - ePad, maxX = bx + bw/2 + ePad;
        const minZ = bz - bd/2 - ePad, maxZ = bz + bd/2 + ePad;
        if(nx > minX && nx < maxX && e.model.position.z > minZ && e.model.position.z < maxZ) blockedX = true;
        if(e.model.position.x > minX && e.model.position.x < maxX && nz > minZ && nz < maxZ) blockedZ = true;
        if(nx > minX && nx < maxX && nz > minZ && nz < maxZ){ blockedX = true; blockedZ = true; }
      }
      if(!blockedX) e.model.position.x = nx;
      if(!blockedZ) e.model.position.z = nz;

      // Safety: push out if somehow inside a building
      const pushed = pushOutOfBuildings(e.model.position.x, e.model.position.z, ePad, nearbyBuildings);
      e.model.position.x = pushed.x;
      e.model.position.z = pushed.z;
    }

    // --- Stuck detection: if position unchanged for 2s, teleport to building edge ---
    e.stuckCheckTimer += delta;
    if(e.stuckCheckTimer >= 2.0){
      const movedDist = Math.sqrt(
        (e.model.position.x - e.lastPosX) * (e.model.position.x - e.lastPosX) +
        (e.model.position.z - e.lastPosZ) * (e.model.position.z - e.lastPosZ)
      );
      if(movedDist < 0.1 && dist > 5){
        if(nearbyBuildings.length > 0){
          const b = nearbyBuildings[0];
          const [bx,bz,bw,bh,bd] = b;
          // Find closest corner + offset toward player
          const corners = [
            { x: bx - bw/2 - 1.5, z: bz - bd/2 - 1.5 },
            { x: bx + bw/2 + 1.5, z: bz - bd/2 - 1.5 },
            { x: bx - bw/2 - 1.5, z: bz + bd/2 + 1.5 },
            { x: bx + bw/2 + 1.5, z: bz + bd/2 + 1.5 }
          ];
          let bestCorner = corners[0], bestDist = Infinity;
          for(const c of corners){
            const cdx = c.x - pp.x, cdz = c.z - pp.z;
            const cd = cdx*cdx + cdz*cdz;
            if(cd < bestDist){ bestDist = cd; bestCorner = c; }
          }
          e.model.position.x = bestCorner.x;
          e.model.position.z = bestCorner.z;
          e.isPeeking = false;
          e.cornerPeekTimer = 0;
        }
      }
      e.lastPosX = e.model.position.x;
      e.lastPosZ = e.model.position.z;
      e.stuckCheckTimer = 0;
    }

    // Update corner peek cooldown when not peeking
    if(!e.isPeeking && e.cornerPeekTimer > -1){
      e.cornerPeekTimer -= delta;
    }

    e.animPhase+=delta*animSpeed;

    // Face the player (always, including during peek)
    const ta=Math.atan2(toP.x,toP.z);
    let da=ta-e.model.rotation.y;
    while(da>Math.PI)da-=Math.PI*2;while(da<-Math.PI)da+=Math.PI*2;
    e.model.rotation.y+=da*Math.min(delta*10,1);

    // Frustum culling hint: skip animation for off-screen enemies
    const camFwd = new THREE.Vector3(); camera.getWorldDirection(camFwd); camFwd.y=0; camFwd.normalize();
    const toEnemyDir = dir.clone(); // already normalized toward player, flip for enemy dir
    const enemyDot = camFwd.dot(toEnemyDir.negate());
    const isOffScreen = (enemyDot < -0.2 && dist > 30);
    if(!isOffScreen) animEnemy(e,delta);
    e._isOffScreen = isOffScreen;

    // Separation: push enemies apart
    for(let ej=ei+1;ej<enemies.length;ej++){
      const other=enemies[ej];
      if(!other.alive)continue;
      const dx=e.model.position.x-other.model.position.x;
      const dz=e.model.position.z-other.model.position.z;
      const dd=Math.sqrt(dx*dx+dz*dz);
      if(dd<2 && dd>0.01){
        const push=((2-dd)/2)*0.02;
        const nx=dx/dd*push, nz=dz/dd*push;
        e.model.position.x+=nx; e.model.position.z+=nz;
        other.model.position.x-=nx; other.model.position.z-=nz;
      }
    }

    // Shooting AI with wave-scaling accuracy. Exploder and swarm never shoot —
    // they rush. Ranged fires slow, dodgeable projectiles; everyone else uses
    // the original hitscan tracer.
    const canShoot = e.type!=='exploder' && e.type!=='swarm';
    if(canShoot && dist<35){
      e.shootTimer-=delta;
      if(e.shootTimer<=0){
        // Ranged enemies fire a touch faster to justify keeping their distance.
        e.shootTimer=e.type==='heavy'||e.type==='boss'?0.8+Math.random()*0.6
          :e.type==='ranged'?1.0+Math.random()*0.7:1.2+Math.random()*1;
        e.shooting=true;
        e.model.traverse(c=>{if(c.name==='muzzle'){c.material.opacity=1;setTimeout(()=>{c.material.opacity=0;},80);}});
        const gunPos=new THREE.Vector3();
        e.model.traverse(c=>{if(c.name==='muzzle')c.getWorldPosition(gunPos);});
        const aim=pp.clone().add(new THREE.Vector3(0,1.4,0));
        if(e.type==='ranged'){
          // Lead-free, slow orb the player can sidestep. Spread widens with wave
          // accuracy only mildly so it stays fair.
          if(gunPos.length()>0){
            const sdir=aim.clone().sub(gunPos);
            const jitter=0.12/Math.min(2,waveAccuracyMult(S.wave));
            sdir.x+=(Math.random()-0.5)*jitter; sdir.z+=(Math.random()-0.5)*jitter;
            mkEnemyProjectile(gunPos, sdir, 0.28, 12, 0x33ccff);
            if(audioCtx) makeTone(420,0.08,0.18,'square');
          }
        } else {
          if(gunPos.length()>0){
            const shootDir=aim.clone().add(new THREE.Vector3(0,0.1,0)).sub(gunPos).normalize();
            shootDir.x+=(Math.random()-0.5)*0.08;
            shootDir.z+=(Math.random()-0.5)*0.08;
            mkTracer(gunPos,shootDir,0xff6622);
          }
          const baseHitChance=dist<6?0.45:dist<15?0.25:dist<25?0.12:0.06;
          const accuracyMult = waveAccuracyMult(S.wave);
          const hitChance = baseHitChance * accuracyMult;
          if(Math.random()<hitChance&&!S.shieldActive){
            // Iron Skin scales down everything that hits the player (mult < 1).
            const dmg=(e.type==='heavy'||e.type==='boss'?14:9)*(S.upgrades?.damageTakenMult||1);
            S.health-=dmg;
            S.damageTaken+=dmg;
            resetKillStreak();
            showDamage();playDamage();updateHUD();
            screenShake = 0.5;
            showHitDirection(e.model.position);
            if(S.health<=0){ lastKillerType=e.type; gameOver(); }
          }
        }
      }
    }
  }
}

/* ======= FLOATING HEALTH BARS ======= */
function updateEnemyHealthBars(){
  // Only update DOM every 2 frames for performance
  if(frameCount % 2 !== 0) return;
  const container = document.getElementById('enemy-healthbars');
  // Remove old
  while(container.firstChild) container.removeChild(container.firstChild);
  for(const e of enemies){
    if(!e.alive) continue;
    // Skip off-screen enemies
    if(e._isOffScreen) continue;
    const pos = e.model.position.clone();
    pos.y += (e.type==='boss'?3.8:e.type==='heavy'?2.5:1.9);
    const v = pos.clone().project(camera);
    if(v.z > 1) continue; // Behind camera
    const x = (v.x * 0.5 + 0.5) * innerWidth;
    const y = (-v.y * 0.5 + 0.5) * innerHeight;
    if(x < -50 || x > innerWidth+50 || y < -50 || y > innerHeight+50) continue;
    const div = document.createElement('div');
    div.className = 'enemy-hb';
    div.style.left = x + 'px';
    div.style.top = y + 'px';
    div.style.transform = 'translate(-50%,-100%)';
    const bg = document.createElement('div');
    bg.className = 'hb-bg';
    if(e.type==='boss') bg.style.width='60px';
    const fill = document.createElement('div');
    fill.className = 'hb-fill';
    const pct = Math.max(0, (e.health / e.maxHealth) * 100);
    fill.style.width = pct + '%';
    fill.style.background = pct > 50 ? '#44ff44' : pct > 25 ? '#ffaa00' : '#ff4444';
    bg.appendChild(fill);
    div.appendChild(bg);
    container.appendChild(div);
  }
}

/* ======= WAVES ======= */
let enemiesSpawned=0, spawnTimer=0;
function updateWaves(delta){
  if(S.waveTransition){
    S.waveCountdown -= delta;
    const cdEl = document.getElementById('wave-countdown');
    const sec = Math.ceil(S.waveCountdown);
    if(sec > 0){
      cdEl.textContent = 'Wave ' + S.wave + ' in ' + sec + 's';
      cdEl.style.opacity = '0.8';
    } else {
      cdEl.style.opacity = '0';
      S.waveTransition = false;
    }
    // Don't return - let player keep shooting/moving, only block spawning below
  }

  if(S.waveTransition) return; // Only block spawning during countdown
  const alive=enemies.filter(e=>e.alive).length;
  if(enemiesSpawned<S.enemiesPerWave){
    spawnTimer+=delta;
    if(spawnTimer>0.7){spawnTimer=0;spawnEnemy();enemiesSpawned++;}
  } else if(alive===0){
    S.wave++;
    S.enemiesPerWave=enemiesPerWave(S.wave);
    enemiesSpawned=0;
    S.waveTransition = true;
    S.waveCountdown = 5;
    // Replenish grenade on wave transition
    S.grenades = Math.min(S.maxGrenades, S.grenades + 1);
    // Boss every 5 waves: announce, then drop a single big boss after a beat so
    // the "BOSS INCOMING" tell lands before it appears.
    if(isBossWave(S.wave)){
      showBossAnnounce('BOSS INCOMING');
      if(audioCtx){ makeTone(70,0.8,0.5,'sawtooth'); makeTone(50,1.0,0.4,'sine',0.2); }
      flashScreen(0.4);
      setTimeout(()=>{ if(S.started&&!S.gameOver){ spawnEnemy('boss'); enemiesSpawned++; } }, 2000);
    }
    announceWave();updateHUD();
  }
}
function announceWave(){
  playWaveStart();
  const el=document.getElementById('wave-announce');
  el.textContent='WAVE '+S.wave;el.style.opacity='1';
  setTimeout(()=>{el.style.opacity='0';},2000);
}

function showBossAnnounce(text){
  const el = document.getElementById('boss-announce');
  el.textContent = text || 'BOSS INCOMING';
  el.style.opacity = '1';
  setTimeout(()=>{ el.style.opacity = '0'; }, 3000);
}

/* ======= BOSS HEALTH BAR ======= */
// A single prominent top-of-screen bar for the active boss. Driven each frame
// from the live boss entity; hidden when no boss is alive.
function updateBossBar(){
  const wrap=document.getElementById('boss-bar');
  if(!wrap) return;
  const boss=enemies.find(e=>e.alive && e.type==='boss');
  if(!boss){ if(wrap.style.opacity!=='0') wrap.style.opacity='0'; return; }
  wrap.style.opacity='1';
  const pct=Math.max(0,(boss.health/boss.maxHealth)*100);
  const fill=document.getElementById('boss-bar-fill');
  if(fill) fill.style.width=pct+'%';
}
function hideBossBar(){
  const wrap=document.getElementById('boss-bar');
  if(wrap) wrap.style.opacity='0';
}

/* ======= POWERUPS ======= */
function activatePU(key){
  if(S.gameOver||S.paused)return;
  if(key==='1'){
    if(S.score>=500||S.thermalUnlocked){
      if(!S.thermalUnlocked){S.score-=500;S.thermalUnlocked=true;}
      S.thermalActive=!S.thermalActive;
      document.getElementById('thermal-overlay').style.opacity=S.thermalActive?'1':'0';
      enemies.forEach(e=>{if(e.alive)e.model.traverse(c=>{if(c.isMesh&&c.material.emissive){c.material.emissive.setHex(S.thermalActive?0xff4400:0x000000);c.material.emissiveIntensity=S.thermalActive?0.8:0;}});});
      updateHUD();updatePowerups();
    }
  } else if(key==='2'){
    if(S.score>=1000||S.droneUnlocked){
      if(!S.droneUnlocked){S.score-=1000;S.droneUnlocked=true;}else if(S.score<500)return;else S.score-=500;
      mkExplosion(new THREE.Vector3(0,0,0));
      enemies.forEach(e=>{if(!e.alive)return;if(e.model.position.length()<25){e.health-=180;mkHitFX(e.model.position.clone().add(new THREE.Vector3(0,1,0)),e.health<=0);if(e.health<=0)killEnemy(e);}});
      updateHUD();updatePowerups();
    }
  } else if(key==='3'){
    if(S.score>=750||S.rapidUnlocked){
      if(!S.rapidUnlocked){S.score-=750;S.rapidUnlocked=true;}
      S.rapidFire=true;setTimeout(()=>{S.rapidFire=false;updatePowerups();},10000);
      updateHUD();updatePowerups();
    }
  } else if(key==='4'){
    if(S.score>=1500||S.shieldUnlocked){
      if(!S.shieldUnlocked){S.score-=1500;S.shieldUnlocked=true;}
      S.shieldActive=true;
      const sm=new THREE.Mesh(new THREE.SphereGeometry(1.5,16,16),new THREE.MeshBasicMaterial({color:0x4488ff,transparent:true,opacity:0.12,side:THREE.DoubleSide}));
      camera.add(sm);
      setTimeout(()=>{S.shieldActive=false;camera.remove(sm);sm.geometry.dispose();sm.material.dispose();updatePowerups();},8000);
      updateHUD();updatePowerups();
    }
  }
}
function updatePowerups(){
  [{id:'pu-thermal',cost:POWERUP_COSTS.thermal,u:S.thermalUnlocked,a:S.thermalActive},{id:'pu-drone',cost:POWERUP_COSTS.drone,u:S.droneUnlocked},{id:'pu-rapid',cost:POWERUP_COSTS.rapid,u:S.rapidUnlocked,a:S.rapidFire},{id:'pu-shield',cost:POWERUP_COSTS.shield,u:S.shieldUnlocked,a:S.shieldActive}].forEach(s=>{
    const el=document.getElementById(s.id);el.className='powerup-slot';
    if(s.a)el.classList.add('active');else if(s.u||S.score>=s.cost)el.classList.add('available');else el.classList.add('locked');
  });
}

/* ======= GRENADE SYSTEM ======= */
function playGrenadeThrow(){ if(!audioCtx)return; makeNoise(0.12,0.3,2000,'lowpass'); makeTone(300,0.1,0.2,'sine'); }
function playGrenadeExplosion(){ if(!audioCtx)return; makeNoise(0.5,0.9,800,'lowpass'); makeTone(50,0.6,0.6,'sine'); makeTone(30,0.8,0.4,'sine',0.1); makeNoise(0.3,0.5,3000,'highpass'); }

function throwGrenade(){
  if(S.gameOver||S.paused)return;
  const now=performance.now();
  if(S.grenades<=0 || now-S.grenadeTimer<2000) return;
  S.grenades--;
  S.grenadeTimer=now;
  playGrenadeThrow();
  grenadeThrowAnim = { active:true, startTime:now, duration:300 };

  const grenadeMat = new THREE.MeshStandardMaterial({color:0x556B2F,roughness:0.6,metalness:0.3});
  const grenadeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.08,8,8), grenadeMat);
  const pos = camera.position.clone();
  grenadeMesh.position.copy(pos);
  scene.add(grenadeMesh);

  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const vel = fwd.multiplyScalar(0.4).add(new THREE.Vector3(0,0.15,0));

  grenades.push({ mesh:grenadeMesh, vel:vel.clone(), spawnTime:now, bounces:0 });
  updateHUD();
}

function updateGrenades(delta){
  const now = performance.now();
  for(let i=grenadeTrails.length-1;i>=0;i--){
    const t=grenadeTrails[i];
    t.life-=delta;
    t.mesh.material.opacity = Math.max(0, t.life / t.maxLife) * 0.5;
    t.mesh.position.add(t.vel);
    if(t.life<=0){ scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); grenadeTrails.splice(i,1); }
  }
  for(let i=grenades.length-1;i>=0;i--){
    const g=grenades[i];
    g.vel.y -= 0.005;
    g.mesh.position.add(g.vel);
    g.mesh.rotation.x += delta*5;
    g.mesh.rotation.z += delta*3;
    if(g.mesh.position.y < 0.1){
      g.mesh.position.y = 0.1;
      g.vel.y *= -0.4;
      g.vel.x *= 0.8;
      g.vel.z *= 0.8;
    }
    if(Math.random()<0.4){
      const trailMat = new THREE.MeshBasicMaterial({color:0x888888,transparent:true,opacity:0.4});
      const trailMesh = new THREE.Mesh(new THREE.SphereGeometry(0.02+Math.random()*0.02,4,4), trailMat);
      trailMesh.position.copy(g.mesh.position);
      scene.add(trailMesh);
      grenadeTrails.push({ mesh:trailMesh, vel:new THREE.Vector3((Math.random()-0.5)*0.005, 0.003+Math.random()*0.003, (Math.random()-0.5)*0.005), life:0.6+Math.random()*0.3, maxLife:0.9 });
    }
    if(now - g.spawnTime > 2000){
      grenadeExplode(g.mesh.position.clone());
      scene.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.material.dispose();
      grenades.splice(i,1);
    }
  }
}

function grenadeExplode(pos){
  playGrenadeExplosion();
  screenShake = 1.5;
  mkExplosion(pos);
  for(const e of enemies){
    if(!e.alive) continue;
    const dx=e.model.position.x-pos.x, dy=e.model.position.y-pos.y, dz=e.model.position.z-pos.z;
    const dist=Math.sqrt(dx*dx+dy*dy+dz*dz);
    if(dist<8){
      const dmg = Math.max(0, 200 - 15*dist);
      e.health -= dmg;
      S.damageDealt += dmg;
      mkHitFX(e.model.position.clone().add(new THREE.Vector3(0,1,0)), e.health<=0);
      if(e.health<=0){ killEnemy(e); }
    }
  }
}

/* ======= HUD ======= */
function updateHUD(){
  document.getElementById('score').textContent=S.score;
  document.getElementById('kills').textContent=S.kills;
  document.getElementById('wave').textContent=S.wave;
  document.getElementById('ammo').textContent=S.reloading?'...':S.ammo;
  document.getElementById('weapon-name').textContent=weapon().name;
  document.getElementById('grenade-count').textContent='\u{1F9E8} '+S.grenades;
  const p=Math.max(0,S.health);
  const hf=document.getElementById('health-fill');
  hf.style.width=p+'%';
  hf.style.background=p>60?'linear-gradient(90deg,#44bb44,#44ff44)':p>30?'linear-gradient(90deg,#bbaa44,#ffaa00)':'linear-gradient(90deg,#bb4444,#ff4444)';
}
function showDamage(){document.getElementById('damage-overlay').style.opacity='0.6';setTimeout(()=>{document.getElementById('damage-overlay').style.opacity='0';},300);chromaticAmount=0.005;}
function showHeal(){document.getElementById('heal-overlay').style.opacity='0.5';setTimeout(()=>{document.getElementById('heal-overlay').style.opacity='0';},400);}

/* ======= JUICE++ (PHASE D) ======= */
// A quick red vignette pulse on the damage overlay, sharper than the base
// flash, for projectile / explosion hits so taking damage always reads.
function pulseDamageVignette(){
  const el=document.getElementById('damage-overlay');
  el.style.transition='none'; el.style.opacity='0.85';
  void el.offsetWidth;
  el.style.transition='opacity 0.35s'; el.style.opacity='0';
}
// A white screen-flash burst, scaled by intensity (0..1), reused for big hits,
// boss slams and exploder blasts. Builds on the existing #screen-flash element.
function flashScreen(intensity){
  const el=document.getElementById('screen-flash');
  el.style.transition='none'; el.style.opacity=String(Math.min(0.9,intensity));
  void el.offsetWidth;
  el.style.transition='opacity 0.18s'; el.style.opacity='0';
}
// Rising announcer tone for the streak ladder (frequency from streakTone).
function playStreakTone(freq){
  if(!audioCtx||!freq) return;
  makeTone(freq,0.18,0.4,'square');
  makeTone(freq*1.5,0.12,0.18,'sine',0.05);
}
function addKillFeed(name,pts,killNum){
  const f=document.getElementById('kill-feed');
  const m=document.createElement('div');m.className='kill-msg';m.textContent='\u2715 '+name+' +'+pts+' [Kill #'+(killNum||S.kills)+']';f.appendChild(m);
  const h=document.createElement('div');h.className='kill-msg heal-msg';h.textContent='\u2665 +25 HP';f.appendChild(h);
  setTimeout(()=>m.remove(),4500);setTimeout(()=>h.remove(),4500);
}

/* ======= WEAPON SWITCH ======= */
let switchTimeout=null;
function switchWeapon(dir){
  weaponModels[S.weaponIdx].visible=false;
  // Cycle only the two chosen loadout weapons, not the whole arsenal. Find
  // where the current weapon sits in the loadout (default to the primary) and
  // step to the other one.
  const lo=normalizeLoadout(S.loadout);
  let pos=lo.indexOf(S.weaponIdx); if(pos<0)pos=0;
  S.weaponIdx=lo[(pos+dir+lo.length)%lo.length];
  weaponModels[S.weaponIdx].visible=true;
  weaponModels[S.weaponIdx].position.set(S.zoomed?0.05:0.3, S.zoomed?-0.2:-0.3, S.zoomed?-0.35:-0.5);
  S.ammo=magSize();
  S.reloading=false;
  updateHUD();
  showWeaponSwitch();
  switchAnim.active=true; switchAnim.startTime=performance.now(); switchAnim.phase='down'; switchAnim.weaponIdx=S.weaponIdx;
}
function showWeaponSwitch(){
  const el=document.getElementById('weapon-switch');
  el.style.display='block';
  el.innerHTML='';
  // Only the two loadout weapons are switchable in-game, so the switch HUD
  // lists just those.
  normalizeLoadout(S.loadout).forEach((wi)=>{
    const d=document.createElement('div');
    d.className='ws-item'+(wi===S.weaponIdx?' active':'');
    d.textContent=WEAPONS[wi].name;
    el.appendChild(d);
  });
  clearTimeout(switchTimeout);
  switchTimeout=setTimeout(()=>{el.style.display='none';},800);
}

/* ======= ZOOM ======= */
function setZoom(z){
  S.zoomed=z;
  const tFov=z?baseFOV/weapon().zoom:baseFOV;
  camera.fov=tFov;camera.updateProjectionMatrix();
  document.getElementById('zoom-vignette').style.opacity=z?'1':'0';
  const isSniper = S.weaponIdx === 2;
  const scopeEl = document.getElementById('scope-overlay');
  const crosshairEl = document.getElementById('crosshair');
  if(z && isSniper){
    scopeEl.style.display='block';
    crosshairEl.style.display='none';
    weaponModels[S.weaponIdx].visible=false;
  } else {
    scopeEl.style.display='none';
    crosshairEl.style.display='';
    crosshairEl.className=z?'zoomed':'';
    weaponModels[S.weaponIdx].visible=true;
  }
  if(!isSniper) crosshairEl.className=z?'zoomed':'';
  weaponModels[S.weaponIdx].position.z=z?-0.35:-0.5;
  weaponModels[S.weaponIdx].position.x=z?0.05:0.3;
  weaponModels[S.weaponIdx].position.y=z?-0.2:-0.3;
}

/* ======= MINIMAP ======= */
const mmC=document.getElementById('minimap');const mmCtx=mmC.getContext('2d');
mmC.width=mmC.height=180;
Object.assign(mmC.style,{width:'180px',height:'180px',position:'fixed',top:'18px',right:'18px',borderRadius:'50%',border:'2px solid rgba(255,255,255,0.25)',zIndex:'20'});
function updateMinimap(){
  const c=mmCtx,w=180;c.clearRect(0,0,w,w);
  c.fillStyle='rgba(0,0,0,0.6)';c.beginPath();c.arc(w/2,w/2,w/2,0,Math.PI*2);c.fill();
  const sc=0.7;
  c.fillStyle='rgba(100,130,80,0.35)';
  buildingData.forEach(b=>{c.fillRect(w/2+(b[0]-camera.position.x)*sc-b[2]*sc/2,w/2+(b[1]-camera.position.z)*sc-b[4]*sc/2,b[2]*sc,b[4]*sc);});
  enemies.forEach(e=>{if(!e.alive)return;
    c.fillStyle=e.type==='boss'?'#ff0000':e.type==='heavy'?'#ff6644':e.type==='fast'?'#ffaa00':'#ff4444';
    c.beginPath();c.arc(w/2+(e.model.position.x-camera.position.x)*sc,w/2+(e.model.position.z-camera.position.z)*sc,e.type==='boss'?4.5:3,0,Math.PI*2);c.fill();
  });
  pickups.forEach(p=>{
    c.fillStyle = p.type === 'ammo' ? '#ddaa22' : '#44ff44';
    c.beginPath();
    c.arc(w/2 + (p.group.position.x-camera.position.x)*sc, w/2 + (p.group.position.z-camera.position.z)*sc, 2, 0, Math.PI*2);
    c.fill();
  });
  // Weapon optimal range circle
  const optRange = weapon().optimalRange || 25;
  const rangeRadius = optRange * sc;
  c.strokeStyle='rgba(255,170,0,0.15)';c.lineWidth=1;
  c.beginPath();c.arc(w/2,w/2,rangeRadius,0,Math.PI*2);c.stroke();
  c.fillStyle='#44ff44';c.beginPath();c.arc(w/2,w/2,3.5,0,Math.PI*2);c.fill();
  const dx=-Math.sin(yaw),dz=-Math.cos(yaw);
  c.strokeStyle='rgba(68,255,68,0.7)';c.lineWidth=1.5;c.beginPath();c.moveTo(w/2,w/2);c.lineTo(w/2+dx*18,w/2+dz*18);c.stroke();
  const fovAngle = (camera.fov * Math.PI / 180) / 2;
  const coneLen = 22;
  const baseAngle = Math.atan2(dx, dz);
  const lx = Math.sin(baseAngle - fovAngle) * coneLen;
  const lz = Math.cos(baseAngle - fovAngle) * coneLen;
  const rx = Math.sin(baseAngle + fovAngle) * coneLen;
  const rz = Math.cos(baseAngle + fovAngle) * coneLen;
  c.fillStyle = 'rgba(68,255,68,0.08)';
  c.beginPath();
  c.moveTo(w/2, w/2);
  c.lineTo(w/2 + lx, w/2 + lz);
  c.lineTo(w/2 + rx, w/2 + rz);
  c.closePath();
  c.fill();
}

/* ======= HIGH SCORES ======= */
function getHighScores(){
  try { const d = localStorage.getItem('warzone-highscores'); return d ? JSON.parse(d) : []; }
  catch(e){ return []; }
}
function saveHighScore(entry){
  const scores = getHighScores();
  scores.push(entry);
  scores.sort((a,b) => b.score - a.score);
  const top5 = scores.slice(0, 5);
  localStorage.setItem('warzone-highscores', JSON.stringify(top5));
  return top5;
}
function renderHighScoreTable(newEntry){
  const scores = getHighScores();
  if(scores.length === 0) return '';
  let html = '<table class="highscore-table"><tr><th>Rank</th><th>Score</th><th>Kills</th><th>Wave</th><th>Date</th></tr>';
  scores.forEach((s, i) => {
    const isNew = newEntry && s.score === newEntry.score && s.date === newEntry.date;
    html += '<tr class="' + (isNew ? 'new-entry' : '') + '">';
    html += '<td>#' + (i+1) + '</td><td>' + s.score + '</td><td>' + s.kills + '</td><td>' + s.wave + '</td><td>' + s.date + '</td></tr>';
  });
  html += '</table>';
  return html;
}

/* ======= GAME OVER ======= */
function playGameOver(){
  if(!audioCtx) return;
  const osc=audioCtx.createOscillator(); const g=audioCtx.createGain(); const t=audioCtx.currentTime;
  osc.type='sine'; osc.frequency.setValueAtTime(50,t); osc.frequency.exponentialRampToValueAtTime(30,t+2);
  g.gain.setValueAtTime(0.6,t); g.gain.exponentialRampToValueAtTime(0.001,t+2);
  osc.connect(g); g.connect(masterGain); osc.start(t); osc.stop(t+2);
  makeNoise(2,0.3,100,'lowpass');
}

function gameOver(){
  S.gameOver=true;document.exitPointerLock();setZoom(false);
  playGameOver();
  const timeSurvived = ((performance.now() - S.startTime)/1000).toFixed(1);
  const accuracy = S.shotsFired > 0 ? ((S.shotsHit / S.shotsFired) * 100).toFixed(1) : '0.0';

  const goEl=document.getElementById('game-over');
  goEl.style.display='flex'; goEl.style.opacity='0'; goEl.classList.remove('visible');
  void goEl.offsetWidth; goEl.classList.add('visible');
  const nameMap={boss:'BOSS',heavy:'HEAVY SOLDIER',fast:'SCOUT',normal:'SOLDIER'};
  document.getElementById('killed-by').textContent='KILLED BY: '+(nameMap[lastKillerType]||'SOLDIER');
  // Bank cash from this run into the persistent save. Scavenger (cashMult)
  // boosts the payout; the running total persists across runs and is what the
  // shop spends. We re-read storage first so a purchase made between runs (or
  // in another tab) is never clobbered.
  const earned=Math.floor(cashFromScore(S.score)*(S.upgrades?.cashMult||1));
  metaSave=loadSaveFromStorage();
  metaSave={cash:metaSave.cash+earned, owned:metaSave.owned};
  S.cash=metaSave.cash;
  persistSave(metaSave);
  const cashEl=document.getElementById('results-cash'); if(cashEl)cashEl.textContent=earned.toLocaleString();
  document.getElementById('final-score').textContent=S.score;
  document.getElementById('final-kills').textContent=S.kills;
  document.getElementById('final-wave').textContent=S.wave;

  document.getElementById('stats-detail').innerHTML =
    'Accuracy: <span>' + accuracy + '%</span> (' + S.shotsHit + '/' + S.shotsFired + ')' +
    ' | Time: <span>' + timeSurvived + 's</span>' +
    ' | Best Streak: <span>' + S.bestKillStreak + '</span><br>' +
    'Damage Dealt: <span>' + Math.round(S.damageDealt) + '</span>' +
    ' | Damage Taken: <span>' + Math.round(S.damageTaken) + '</span>' +
    ' | Headshots: <span>' + S.headshots + '</span>';

  const now = new Date();
  const dateStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
  const entry = { score: S.score, kills: S.kills, wave: S.wave, date: dateStr };
  const oldScores = getHighScores();
  const madeList = oldScores.length < 5 || S.score > (oldScores[oldScores.length-1]?.score || 0);
  if(madeList) saveHighScore(entry);
  document.getElementById('highscore-container').innerHTML = renderHighScoreTable(madeList ? entry : null);
}

/* ======= SHARE SCORE ======= */
function shareScore(){
  const timeSec = Math.floor((performance.now() - S.startTime)/1000);
  const mins = Math.floor(timeSec / 60);
  const secs = timeSec % 60;
  const timeStr = mins + 'm ' + String(secs).padStart(2,'0') + 's';
  const accuracy = S.shotsFired > 0 ? Math.round((S.shotsHit / S.shotsFired) * 100) : 0;
  const text = [
    '\ud83c\udfaf WARZONE: Last Stand',
    '\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501',
    '\ud83c\udfc6 Score: ' + S.score.toLocaleString(),
    '\ud83d\udc80 Kills: ' + S.kills.toLocaleString(),
    '\ud83c\udf0a Wave: ' + S.wave.toLocaleString(),
    '\ud83c\udfaf Accuracy: ' + accuracy + '%',
    '\ud83d\udd25 Best Streak: ' + S.bestKillStreak.toLocaleString(),
    '\u23f1 Survived: ' + timeStr,
    '\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501',
    'Can you beat my score?'
  ].join('\n');
  navigator.clipboard.writeText(text).then(()=>{
    const tooltip = document.getElementById('share-tooltip');
    tooltip.style.opacity='1';
    setTimeout(()=>{ tooltip.style.opacity='0'; }, 1500);
  }).catch(()=>{
    // Fallback: select text
    const ta = document.createElement('textarea');
    ta.value=text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
    const tooltip = document.getElementById('share-tooltip');
    tooltip.style.opacity='1';
    setTimeout(()=>{ tooltip.style.opacity='0'; }, 1500);
  });
}

function restart(){
  Object.assign(S,{score:0,kills:0,wave:1,health:100,ammo:30,weaponIdx:0,reloading:false,gameOver:false,
    thermalActive:false,rapidFire:false,shieldActive:false,thermalUnlocked:false,droneUnlocked:false,
    rapidUnlocked:false,shieldUnlocked:false,enemiesPerWave:5,zoomed:false,paused:false,
    shotsFired:0,shotsHit:0,damageDealt:0,damageTaken:0,killStreak:0,bestKillStreak:0,headshots:0,recoilIndex:0,recoilResetTimer:0,
    waveTransition:false,waveCountdown:0,
    grenades:3,maxGrenades:3,grenadeTimer:0,
    timeOfDay:10,flashlightOn:false,flashlightBattery:100,flashlightAutoEnabled:false,
    startTime:performance.now()});
  // Re-apply the chosen operative so its health/speed/damage/reload mults and
  // weapon tint survive a restart instead of snapping back to baseline.
  applyCharacterToState();
  reloadAnim.active=false; grenadeThrowAnim.active=false; switchAnim.active=false;
  grenades.forEach(g=>{scene.remove(g.mesh);g.mesh.geometry.dispose();g.mesh.material.dispose();}); grenades.length=0;
  grenadeTrails.forEach(t=>{scene.remove(t.mesh);t.mesh.geometry.dispose();t.mesh.material.dispose();}); grenadeTrails.length=0;
  camera.position.set(0,1.7,0); velocityY=0; grounded=true; bobPhase=0; currentFOV=baseFOV;
  keys.w=keys.a=keys.s=keys.d=keys.shift=keys.space=keys.c=false;
  screenShake=0; timeScale=1.0; timeScaleTarget=1.0; timeScaleLerpSpeed=0;
  crosshairSpread=0; crosshairFreezeTimer=0; crosshairTintTimer=0; crosshairKillScale=1.0; sustainedFireTimer=0; lastFireTime=0;
  enemiesSpawned=0;spawnTimer=0;
  enemies.forEach(e=>{e.model.visible=false;enemyPool.push(e.model);});enemies.length=0;
  clearEnemyProjectiles(); hideBossBar();
  pickups.forEach(p=>scene.remove(p.group));pickups.length=0;
  initPickups();
  bloodDecals.forEach(d=>{scene.remove(d.mesh);d.mesh.geometry.dispose();d.mesh.material.dispose();}); bloodDecals.length=0;
  debrisParticles.forEach(d=>{scene.remove(d.mesh);d.mesh.geometry.dispose();d.mesh.material.dispose();}); debrisParticles.length=0;
  weaponModels.forEach((m)=>{m.position.set(0.3,-0.3,-0.5);});
  // Start the fresh run on the chosen loadout primary, not a hardcoded slot 0.
  applyLoadoutToState();
  document.getElementById('thermal-overlay').style.opacity='0';
  document.getElementById('streak-display').textContent='0';
  document.getElementById('wave-countdown').style.opacity='0';
  document.getElementById('scope-overlay').style.display='none';
  document.getElementById('hit-direction').style.opacity='0';
  document.getElementById('screen-flash').style.opacity='0';
  flashlightSpot.visible=false;flashlightSpot.intensity=0;document.getElementById('flashlight-hud').style.display='none';
  setWeather('sunny');setZoom(false);updateHUD();updatePowerups();
  const goResetEl=document.getElementById('game-over');goResetEl.style.display='none';goResetEl.classList.remove('visible');
  document.getElementById('pause-menu').style.display='none';
  if(!isMobile) renderer.domElement.requestPointerLock();
  if(ambientNode){try{ambientNode.stop();}catch(e){}} ambientNode=null; playAmbient();
}

/* ======= PAUSE MENU ======= */
function togglePause(){
  if(S.gameOver || !S.started) return;
  S.paused = !S.paused;
  const pm = document.getElementById('pause-menu');
  if(S.paused){
    pm.style.display = 'flex';
    if(!isMobile) document.exitPointerLock();
  } else {
    pm.style.display = 'none';
    if(!isMobile) renderer.domElement.requestPointerLock();
  }
}

document.getElementById('resumeBtn').addEventListener('click', ()=>{
  if(S.paused) togglePause();
});
// Persist the in-game pause sliders to the same store the settings screen uses
// so the two never drift apart.
function persistMenuSettings(){
  try{
    const cur=JSON.parse(localStorage.getItem('warzone-settings')||'{}');
    localStorage.setItem('warzone-settings',JSON.stringify({sensitivity:S.sensitivity,volume:S.masterVolume,quality:S.quality||cur.quality||'medium'}));
  }catch(e){}
}
document.getElementById('sens-slider').addEventListener('input', e=>{
  S.sensitivity = parseFloat(e.target.value);
  document.getElementById('sens-val').textContent = S.sensitivity.toFixed(4);
  persistMenuSettings();
});
document.getElementById('vol-slider').addEventListener('input', e=>{
  S.masterVolume = parseFloat(e.target.value);
  document.getElementById('vol-val').textContent = Math.round(S.masterVolume * 100) + '%';
  if(masterGain) masterGain.gain.value = S.masterVolume;
  persistMenuSettings();
});

/* ======= INPUT ======= */
let mouseDown=false;
document.addEventListener('mousedown',e=>{if(!S.started||S.gameOver||S.paused)return;if(e.button===0){mouseDown=true;shoot();}if(e.button===2){e.preventDefault();setZoom(true);}});
document.addEventListener('mouseup',e=>{if(e.button===0)mouseDown=false;if(e.button===2)setZoom(false);});
document.addEventListener('contextmenu',e=>e.preventDefault());
document.addEventListener('wheel',e=>{if(!S.started||S.gameOver||S.paused)return;switchWeapon(e.deltaY>0?1:-1);});
document.addEventListener('keydown',e=>{
  const k=e.key.toLowerCase();
  if(k==='w')keys.w=true;
  if(k==='a')keys.a=true;
  if(k==='s')keys.s=true;
  if(k==='d')keys.d=true;
  if(k==='c')keys.c=true;
  if(e.code==='ShiftLeft'||e.code==='ShiftRight')keys.shift=true;
  if(e.code==='Space'){keys.space=true;e.preventDefault();}
  if(e.key==='Escape'){
    e.preventDefault();
    // In a live run ESC pauses; in the menus it walks back up the stack.
    if(S.started) togglePause();
    else if(window.WZ_ROUTER) window.WZ_ROUTER.back();
    return;
  }
  if(e.key==='`'||e.key==='Backquote'){fpsVisible=!fpsVisible;document.getElementById('fps-counter').style.display=fpsVisible?'block':'none';return;}
  if(!S.started||S.gameOver||S.paused)return;
  if(k==='r')reload();
  if(k==='f')toggleFlashlight();
  if(k==='g')throwGrenade();
  if(['1','2','3','4'].includes(e.key))activatePU(e.key);
});
document.addEventListener('keyup',e=>{
  const k=e.key.toLowerCase();
  if(k==='w')keys.w=false;
  if(k==='a')keys.a=false;
  if(k==='s')keys.s=false;
  if(k==='d')keys.d=false;
  if(k==='c')keys.c=false;
  if(e.code==='ShiftLeft'||e.code==='ShiftRight')keys.shift=false;
  if(e.code==='Space')keys.space=false;
});
setInterval(()=>{if(mouseDown&&S.started&&!S.gameOver&&!S.paused&&weapon().auto)shoot();},16);

/* ======= CHARACTER SELECT ======= */
// The chosen operative. Defaults to the first roster entry so nothing breaks
// if the player somehow deploys without clicking a card.
let selectedCharacter = CHARACTERS[0];

// Paint the first-person weapon meshes with the character tint. White leaves
// the guns at their original gunmetal look; any other tint multiplies in.
function tintWeapons(tint){
  const col = new THREE.Color(tint);
  weaponModels.forEach(m=>{
    m.traverse(c=>{
      // Only recolour the metal body parts, leave glowing/basic accents alone.
      if(c.isMesh && c.material && c.material.isMeshStandardMaterial){
        if(!c.userData._baseColor) c.userData._baseColor = c.material.color.clone();
        c.material.color.copy(c.userData._baseColor).multiply(col);
      }
    });
  });
}

// Fold the selected character's multipliers into the live game state and tint
// the weapon. Called on DEPLOY and again on restart so the pick persists.
function applyCharacterToState(){
  const next = applyCharacter(
    { ...S, maxHealth: 100, health: 100 },
    selectedCharacter,
  );
  S.maxHealth = next.maxHealth;
  S.health = next.health;
  S.speedMult = next.speedMult;
  S.damageMult = next.damageMult;
  S.reloadMult = next.reloadMult;
  S.characterId = next.characterId;
  tintWeapons(selectedCharacter.tint);
}

const charSelectEl = document.getElementById('character-select');
const charCards = Array.from(document.querySelectorAll('.char-card'));

function selectCard(card){
  selectedCharacter =
    CHARACTERS.find(c=>c.id===card.dataset.char) || CHARACTERS[0];
  charCards.forEach(c=>{
    const on = c===card;
    c.classList.toggle('selected', on);
    c.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

charCards.forEach((card,i)=>{
  card.addEventListener('click',()=>{ selectCard(card); card.focus(); });
  card.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowDown'){
      e.preventDefault();
      const n=charCards[(i+1)%charCards.length]; selectCard(n); n.focus();
    } else if(e.key==='ArrowLeft'||e.key==='ArrowUp'){
      e.preventDefault();
      const p=charCards[(i-1+charCards.length)%charCards.length]; selectCard(p); p.focus();
    } else if(e.key==='Enter'){
      e.preventDefault(); selectCard(card); deploy();
    }
  });
});

// DEPLOY on character select no longer starts the game directly — it applies
// the chosen operative and advances to the loadout/garage screen, which is the
// final step before a run begins.
function deploy(){
  applyCharacterToState();
  router.goLoadout();
}

// Actually start a run. Called by the router once mode, difficulty, character
// and loadout are all chosen. This is the old deploy() body plus the run config.
function startRun(config){
  if(config){
    S.mode=config.mode||'survival';
    S.difficulty=config.difficulty||'vice';
    S.loadout=normalizeLoadout(config.loadout);
  }
  // Pull the latest persistent save (it may have changed in the shop since the
  // last run) and fold the owned upgrades into one effects object the run reads
  // at each application point. Identity values when nothing is owned.
  metaSave = loadSaveFromStorage();
  S.cash = metaSave.cash;
  S.upgrades = Economy.ownedEffects(metaSave);
  applyLoadoutToState();
  document.getElementById('blocker').style.display='none';
  charSelectEl.classList.remove('visible');
  charSelectEl.setAttribute('aria-hidden','true');
  S.started=true;S.gameOver=false;S.startTime=performance.now();
  if(!isMobile) renderer.domElement.requestPointerLock();
  if(isMobile) document.getElementById('mobile-controls').style.display='block';
  initAudio(); playAmbient();
  initPickups();
  announceWave();updateHUD();updatePowerups();
}

// Make the loadout's primary the starting weapon and show its model.
function applyLoadoutToState(){
  const lo=normalizeLoadout(S.loadout);
  S.loadout=lo;
  weaponModels.forEach((m,i)=>{m.visible=i===lo[0];m.position.set(0.3,-0.3,-0.5);});
  S.weaponIdx=lo[0];
  S.ammo=magSize();
  S.reloading=false;
}

// Stop a live or finished run cleanly so the menu can take over. Mirrors the
// pieces of restart() that tear the run down, without spinning a new one up.
function stopRun(){
  S.started=false;S.paused=false;S.gameOver=false;
  if(!isMobile) document.exitPointerLock();
  setZoom(false);
  document.getElementById('pause-menu').style.display='none';
  const goEl=document.getElementById('game-over');goEl.style.display='none';goEl.classList.remove('visible');
  if(isMobile) document.getElementById('mobile-controls').style.display='none';
  enemies.forEach(e=>{e.model.visible=false;enemyPool.push(e.model);});enemies.length=0;
  clearEnemyProjectiles(); hideBossBar();
  if(ambientNode){try{ambientNode.stop();}catch(e){}} ambientNode=null;
}

document.getElementById('deployBtn').addEventListener('click',deploy);
document.getElementById('csBackBtn').addEventListener('click',()=>router.back());
document.getElementById('restartBtn').addEventListener('click',restart);
document.getElementById('resultsMenuBtn').addEventListener('click',()=>router.quitToMenu());
document.getElementById('pauseQuitBtn').addEventListener('click',()=>{if(S.paused)togglePause();router.quitToMenu();});
document.getElementById('shareBtn').addEventListener('click',shareScore);

/* ======= SCREEN ROUTER ======= */
// The router (src/screens.js) owns the boot -> main menu -> submenu flow and
// hands these hooks back to the game. Graphics quality maps to renderer pixel
// ratio + bloom strength; volume drives masterGain; sensitivity is read live
// in the look handler from S.sensitivity.
function applySettings(s){
  S.sensitivity=s.sensitivity;
  S.masterVolume=s.volume;
  if(masterGain) masterGain.gain.value=s.volume;
  // graphicsPreset (game-logic) maps low/med/high to the real render knobs:
  // pixel-ratio cap, shadow-map size, shadows on/off and bloom strength. Changing
  // the Settings dropdown calls this live, so quality takes effect immediately.
  const g=graphicsPreset(s.quality, devicePixelRatio);
  renderer.setPixelRatio(g.pixelRatio);
  composer.setPixelRatio(g.pixelRatio);
  // Toggling shadowMap.enabled at runtime changes the shaders every lit
  // material needs, so the materials compiled before the switch must be flagged
  // for a rebuild — otherwise three reads a now-missing shadow uniform and
  // throws inside refreshMaterialUniforms. Only do the (cheap one-off) traversal
  // when the on/off state actually changes.
  if(renderer.shadowMap.enabled!==g.shadows){
    renderer.shadowMap.enabled=g.shadows;
    scene.traverse(o=>{ if(o.material){ const m=o.material;
      (Array.isArray(m)?m:[m]).forEach(mm=>{mm.needsUpdate=true;}); } });
  }
  sunLight.castShadow=g.shadows;
  // Resolution change is queued for the next shadow pass; three reallocates the
  // depth target itself when mapSize differs.
  if(sunLight.shadow.mapSize.x!==g.shadowMapSize){
    sunLight.shadow.mapSize.set(g.shadowMapSize,g.shadowMapSize);
    sunLight.shadow.needsUpdate=true;
  }
  qualityBloom=g.bloom;
  bloomPass.strength=qualityBloom;
  S.quality=s.quality;
  // Keep the in-game pause sliders in sync with the persisted settings.
  const ss=document.getElementById('sens-slider'); if(ss){ss.value=s.sensitivity;document.getElementById('sens-val').textContent=s.sensitivity.toFixed(4);}
  const vs=document.getElementById('vol-slider'); if(vs){vs.value=s.volume;document.getElementById('vol-val').textContent=Math.round(s.volume*100)+'%';}
}
// Keep the in-memory save mirror current when the shop spends/grants cash, so a
// run started right after shopping sees the new balance and owned upgrades.
function onSaveChanged(save){ metaSave=save; S.cash=save.cash; }
const router=createRouter({startRun,stopRun,applySettings,onSaveChanged});
window.WZ_ROUTER=router;
router.init();
// Register the service worker only in a real build. In dev the SW would cache
// hot-reloaded modules and fight Vite, so guard on the production flag.
if(import.meta.env.PROD&&'serviceWorker'in navigator){
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js').catch(()=>{});
  });
}
renderer.domElement.addEventListener('click',()=>{if(!isMobile&&S.started&&!S.gameOver&&!S.paused&&!document.pointerLockElement)renderer.domElement.requestPointerLock();});

/* ======= MOBILE CONTROLS ======= */
if(isMobile){
  let joystickActive = false, joystickId = null;
  const joystick = document.getElementById('mobile-joystick');
  const thumb = document.getElementById('mobile-joystick-thumb');
  const jRect = ()=> joystick.getBoundingClientRect();

  joystick.addEventListener('touchstart', e=>{
    e.preventDefault();
    joystickActive = true;
    joystickId = e.changedTouches[0].identifier;
  }, {passive:false});

  joystick.addEventListener('touchmove', e=>{
    e.preventDefault();
    for(const t of e.changedTouches){
      if(t.identifier === joystickId){
        const r = jRect();
        const cx = r.left + r.width/2;
        const cy = r.top + r.height/2;
        let dx = t.clientX - cx;
        let dy = t.clientY - cy;
        const dist = Math.sqrt(dx*dx + dy*dy);
        const maxR = r.width/2;
        if(dist > maxR){ dx *= maxR/dist; dy *= maxR/dist; }
        thumb.style.marginLeft = (-20 + dx) + 'px';
        thumb.style.marginTop = (-20 + dy) + 'px';
        // Map to keys
        const nx = dx / maxR;
        const ny = dy / maxR;
        keys.w = ny < -0.3;
        keys.s = ny > 0.3;
        keys.a = nx < -0.3;
        keys.d = nx > 0.3;
        keys.shift = (Math.abs(nx) > 0.8 || Math.abs(ny) > 0.8);
      }
    }
  }, {passive:false});

  const endJoystick = e=>{
    for(const t of e.changedTouches){
      if(t.identifier === joystickId){
        joystickActive = false; joystickId = null;
        thumb.style.marginLeft = '-20px';
        thumb.style.marginTop = '-20px';
        keys.w=keys.a=keys.s=keys.d=keys.shift=false;
      }
    }
  };
  joystick.addEventListener('touchend', endJoystick);
  joystick.addEventListener('touchcancel', endJoystick);

  // Right-side look
  let lookId = null, lookLastX = 0, lookLastY = 0;
  const lookArea = document.getElementById('mobile-look');
  lookArea.addEventListener('touchstart', e=>{
    e.preventDefault();
    const t = e.changedTouches[0];
    lookId = t.identifier;
    lookLastX = t.clientX;
    lookLastY = t.clientY;
  }, {passive:false});
  lookArea.addEventListener('touchmove', e=>{
    e.preventDefault();
    for(const t of e.changedTouches){
      if(t.identifier === lookId){
        const dx = t.clientX - lookLastX;
        const dy = t.clientY - lookLastY;
        lookLastX = t.clientX;
        lookLastY = t.clientY;
        if(!S.started||S.gameOver||S.paused) return;
        const sens = S.zoomed ? S.sensitivity*2 : S.sensitivity*4;
        yaw -= dx * sens;
        pitch -= dy * sens;
        pitch = Math.max(-Math.PI/2.2, Math.min(Math.PI/2.2, pitch));
        euler.set(pitch, yaw, 0);
        camera.quaternion.setFromEuler(euler);
      }
    }
  }, {passive:false});
  lookArea.addEventListener('touchend', e=>{
    for(const t of e.changedTouches){ if(t.identifier===lookId) lookId=null; }
  });

  // Fire button
  let mobileFireInterval = null;
  document.getElementById('mobile-fire').addEventListener('touchstart', e=>{
    e.preventDefault();
    shoot();
    mobileFireInterval = setInterval(()=>{if(weapon().auto)shoot();},16);
  }, {passive:false});
  document.getElementById('mobile-fire').addEventListener('touchend', e=>{
    clearInterval(mobileFireInterval); mobileFireInterval=null;
  });

  document.getElementById('mobile-aim').addEventListener('touchstart', e=>{ e.preventDefault(); setZoom(true); }, {passive:false});
  document.getElementById('mobile-aim').addEventListener('touchend', e=>{ setZoom(false); });

  document.getElementById('mobile-reload').addEventListener('touchstart', e=>{ e.preventDefault(); reload(); }, {passive:false});

  document.getElementById('mobile-wep-prev').addEventListener('touchstart', e=>{ e.preventDefault(); switchWeapon(-1); }, {passive:false});
  document.getElementById('mobile-wep-next').addEventListener('touchstart', e=>{ e.preventDefault(); switchWeapon(1); }, {passive:false});
}

/* ======= GPU DUST/ATMOSPHERE PARTICLES ======= */
const dustN=600;const dustGeo=new THREE.BufferGeometry();
const dustPos=new Float32Array(dustN*3);const dustAlpha=new Float32Array(dustN);const dustSize=new Float32Array(dustN);
for(let i=0;i<dustN;i++){
  dustPos[i*3]=(Math.random()-0.5)*120;dustPos[i*3+1]=Math.random()*15;dustPos[i*3+2]=(Math.random()-0.5)*120;
  dustAlpha[i]=0.1+Math.random()*0.25;dustSize[i]=0.04+Math.random()*0.12;
}
dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
dustGeo.setAttribute('alpha',new THREE.BufferAttribute(dustAlpha,1));
dustGeo.setAttribute('size',new THREE.BufferAttribute(dustSize,1));
const dustMat=new THREE.ShaderMaterial({
  transparent:true, depthWrite:false,
  uniforms:{uColor:{value:new THREE.Color(0xddcc99)}},
  vertexShader:`
    attribute float alpha; attribute float size;
    varying float vAlpha;
    void main(){vAlpha=alpha;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_PointSize=size*300.0/(-mv.z);gl_Position=projectionMatrix*mv;}
  `,
  fragmentShader:`
    uniform vec3 uColor; varying float vAlpha;
    void main(){float d=length(gl_PointCoord-0.5)*2.0;if(d>1.0)discard;float a=vAlpha*(1.0-d*d);gl_FragColor=vec4(uColor,a);}
  `
});
const dust=new THREE.Points(dustGeo,dustMat);
scene.add(dust);

/* ======= SMOKE PUFF SYSTEM ======= */
const smokeParticles=[];const smokeGeo=new THREE.PlaneGeometry(1,1);
const smokeMat=new THREE.MeshBasicMaterial({color:0x888888,transparent:true,opacity:0.3,depthWrite:false,side:THREE.DoubleSide});
function spawnSmoke(pos,count){
  for(let i=0;i<(count||3);i++){
    const s=new THREE.Mesh(smokeGeo,smokeMat.clone());
    s.position.copy(pos).add(new THREE.Vector3((Math.random()-0.5)*0.5,Math.random()*0.3,(Math.random()-0.5)*0.5));
    s.scale.setScalar(0.2+Math.random()*0.3);s.rotation.z=Math.random()*Math.PI;
    scene.add(s);
    smokeParticles.push({mesh:s,vel:new THREE.Vector3((Math.random()-0.5)*0.02,0.02+Math.random()*0.03,(Math.random()-0.5)*0.02),life:1.5+Math.random(),maxLife:2});
  }
}

/* ======= SPARK SYSTEM for bullet impacts ======= */
const sparkParticles=[];
function spawnSparks(pos,count){
  for(let i=0;i<(count||5);i++){
    const geo=new THREE.SphereGeometry(0.015,3,3);
    const mat=new THREE.MeshBasicMaterial({color:new THREE.Color().setHSL(0.08+Math.random()*0.05,1,0.6+Math.random()*0.3),transparent:true,toneMapped:false});
    const m=new THREE.Mesh(geo,mat);m.position.copy(pos);scene.add(m);
    sparkParticles.push({mesh:m,vel:new THREE.Vector3((Math.random()-0.5)*0.15,Math.random()*0.1+0.05,(Math.random()-0.5)*0.15),life:0.5+Math.random()*0.5});
  }
}

/* ======= MAIN LOOP ======= */
let lastTime=performance.now();
function animate(){
  requestAnimationFrame(animate);
  renderer.info.reset();
  frameCount++;
  const now=performance.now();
  let rawDelta=Math.min((now-lastTime)/1000,0.1);
  lastTime=now;

  // FPS counter
  fpsFrames++;
  if(now - fpsLastTime >= 500){
    fpsValue = Math.round(fpsFrames / ((now - fpsLastTime)/1000));
    fpsFrames = 0; fpsLastTime = now;
    if(fpsVisible){
      const fpsEl = document.getElementById('fps-counter');
      fpsEl.textContent = fpsValue + ' FPS';
      fpsEl.style.color = fpsValue > 50 ? '#44ff44' : fpsValue > 30 ? '#ffaa00' : '#ff4444';
    }
  }

  // Kill slow-mo
  if(timeScaleLerpSpeed > 0){
    timeScale += (timeScaleTarget - timeScale) * Math.min(rawDelta * timeScaleLerpSpeed, 1);
    if(Math.abs(timeScale - timeScaleTarget) < 0.01){ timeScale = timeScaleTarget; timeScaleLerpSpeed = 0; }
  }
  const delta = rawDelta * timeScale;

  if(chromaticAmount>0){chromaticAmount*=0.92;aberrationPass.uniforms.amount.value=chromaticAmount;}
  filmPass.uniforms.uTime.value=now*0.01+Math.random()*100;
  // Increase grain + vignette during night/rain
  const nightMult=(typeof isNight==='function'&&isNight(S.timeOfDay))?1.5:1.0;
  filmPass.uniforms.uGrainStrength.value=0.04*nightMult+(S.weather==='rain'?0.03:0);
  filmPass.uniforms.uVignette.value=S.zoomed?0.7:0.4*nightMult;
  if(!S.started||S.gameOver){composer.render();return;}
  if(S.paused){composer.render();return;}

  // Day/Night Cycle
  updateDayNightCycle(delta);
  updateFlashlight(delta);

  // God rays — project sun to screen space
  const sunScreen = sunMesh.position.clone().project(camera);
  if(sunScreen.z<1){
    godRayMat.uniforms.sunScreenPos.value.set(sunScreen.x*0.5+0.5, sunScreen.y*0.5+0.5);
    const camToSun=sunMesh.position.clone().sub(camera.position).normalize();
    const camFwd=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);
    const sunDot=Math.max(0,camToSun.dot(camFwd));
    godRayMat.uniforms.intensity.value=sunDot*sunDot*1.2*(isNight&&isNight(S.timeOfDay)?0.1:1.0);
  } else { godRayMat.uniforms.intensity.value=0; }

  // Weather rotation (separate overlay)
  S.weatherTimer+=delta;
  if(S.weatherTimer>S.weatherDuration){S.weatherTimer=0;const ci=weatherTypes.indexOf(S.weather);const nw=weatherTypes[(ci+1)%weatherTypes.length];S.weather=nw;
    if(nw==='rain')mkRain();else rmRain();clouds.forEach(c=>c.children.forEach(p=>{p.material.color.setHex(nw==='rain'?0x889999:nw==='golden'?0xffddaa:nw==='cloudy'?0xcccccc:0xffffff);p.material.opacity=nw==='sunny'?0.85:0.95;}));updateAmbientFilter();}

  // Player movement
  {
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const rgt = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const moveDir = new THREE.Vector3(0,0,0);
    if(keys.w) moveDir.add(fwd);
    if(keys.s) moveDir.sub(fwd);
    if(keys.a) moveDir.sub(rgt);
    if(keys.d) moveDir.add(rgt);

    const isMoving = moveDir.length() > 0.001;
    if(isMoving) moveDir.normalize();

    // Player movement: base * character speed * Fast Boots perk. All multiply.
    let moveSpeed = 0.1 * delta * 60 * S.speedMult * (S.upgrades?.moveSpeedMult || 1);
    const isCrouching = keys.c;
    const isSprinting = keys.shift && !isCrouching && isMoving;
    if(isSprinting) moveSpeed *= 1.6;
    if(isCrouching) moveSpeed *= 0.5;

    const targetFOV = S.zoomed ? baseFOV / weapon().zoom : (isSprinting ? 80 : baseFOV);
    currentFOV += (targetFOV - currentFOV) * Math.min(delta * 8, 1);
    camera.fov = currentFOV;
    camera.updateProjectionMatrix();

    const standY = isCrouching ? 1.0 : 1.7;

    if(keys.space && grounded) { velocityY = 0.15; grounded = false; }
    camera.position.y += velocityY;
    velocityY -= 0.006;
    if(camera.position.y <= standY) { camera.position.y = standY; velocityY = 0; grounded = true; }

    if(isMoving) {
      const move = moveDir.multiplyScalar(moveSpeed);
      const pad = 0.5;
      let nx = camera.position.x + move.x;
      let nz = camera.position.z + move.z;

      // Use isInsideBuilding for player collision (slide-along-wall)
      const blockedX = isInsideBuilding(nx, camera.position.z, pad);
      const blockedZ = isInsideBuilding(camera.position.x, nz, pad);
      const blockedBoth = isInsideBuilding(nx, nz, pad);
      if(!blockedX && !blockedBoth) camera.position.x = nx;
      if(!blockedZ && !blockedBoth) camera.position.z = nz;

      camera.position.x = Math.max(-120, Math.min(120, camera.position.x));
      camera.position.z = Math.max(-120, Math.min(120, camera.position.z));

      if(grounded) {
        bobPhase += moveSpeed * 0.15;
        camera.position.y += Math.sin(bobPhase) * 0.04;
      }
      playFootstep();
    }
  }

  updateEnemies(delta);
  updateEnemyProjectiles(delta);
  updateWaves(delta);
  updatePickups(delta);
  updateEnemyHealthBars();
  updateBossBar();

  // Screen shake (VFX)
  if(screenShake > 0.001){
    euler.set(
      pitch + (Math.random()-0.5) * screenShake * 0.02,
      yaw,
      (Math.random()-0.5) * screenShake * 0.02
    );
    camera.quaternion.setFromEuler(euler);
    screenShake *= 0.9;
  }

  // Sustained fire micro-shake (builds while holding fire, resets when stopped)
  if(performance.now() - lastFireTime > 200) {
    sustainedFireTimer *= 0.9;
    if(sustainedFireTimer < 0.0005) sustainedFireTimer = 0;
  }
  if(sustainedFireTimer > 0.0005) {
    euler.set(
      pitch + (Math.random()-0.5) * sustainedFireTimer,
      yaw + (Math.random()-0.5) * sustainedFireTimer,
      0
    );
    camera.quaternion.setFromEuler(euler);
  }

  // Dynamic crosshair spread decay and tint
  {
    const chEl = document.getElementById('crosshair');
    const chTop = chEl.querySelector('.ch.top');
    const chBot = chEl.querySelector('.ch.bottom');
    const chLeft = chEl.querySelector('.ch.left');
    const chRight = chEl.querySelector('.ch.right');

    // Decay crosshair freeze timer
    if(crosshairFreezeTimer > 0) {
      crosshairFreezeTimer -= rawDelta * 1000;
    } else {
      // Smoothly decay spread over ~150ms
      crosshairSpread *= 0.85;
      if(crosshairSpread < 0.3) crosshairSpread = 0;
    }

    // Apply spread offsets
    if(chTop) chTop.style.top = (-20 - crosshairSpread) + 'px';
    if(chBot) chBot.style.top = (8 + crosshairSpread) + 'px';
    if(chLeft) chLeft.style.left = (-20 - crosshairSpread) + 'px';
    if(chRight) chRight.style.left = (8 + crosshairSpread) + 'px';

    // Crosshair tint
    if(crosshairTintTimer > 0) {
      crosshairTintTimer -= rawDelta * 1000;
      const tintCol = crosshairTintColor || '#ffffff';
      [chTop,chBot,chLeft,chRight].forEach(el=>{ if(el) el.style.background = tintCol; });
    } else {
      [chTop,chBot,chLeft,chRight].forEach(el=>{ if(el) el.style.background = 'rgba(255,255,255,0.85)'; });
    }

    // Kill scale pulse
    if(crosshairKillScale > 1.01) {
      crosshairKillScale *= 0.92;
      if(crosshairKillScale < 1.01) crosshairKillScale = 1.0;
    }
    chEl.style.transform = 'translate(-50%,-50%) scale(' + crosshairKillScale + ')';
  }

  // Weapon sway (VFX)
  smoothMouseDX += (mouseDeltaX - smoothMouseDX) * Math.min(delta * 10, 1);
  smoothMouseDY += (mouseDeltaY - smoothMouseDY) * Math.min(delta * 10, 1);
  mouseDeltaX *= 0.85; mouseDeltaY *= 0.85;

  // Weapon animation
  weaponBob+=delta*(S.zoomed?1:2);
  weaponRecoil*=0.75;
  const wm=weaponModels[S.weaponIdx];
  const baseY=S.zoomed?-0.2:-0.3;
  let switchYOffset=0;
  if(switchAnim.active){
    const elapsed=now-switchAnim.startTime;
    if(switchAnim.phase==='down'){
      const t=Math.min(elapsed/80,1);
      switchYOffset=-0.5*t;
      if(t>=1){switchAnim.phase='up';switchAnim.startTime=now;}
    } else {
      const t=Math.min(elapsed/120,1);
      switchYOffset=-0.5*(1-t);
      if(t>=1) switchAnim.active=false;
    }
  }
  wm.position.y=baseY+Math.sin(weaponBob)*0.004+switchYOffset;
  wm.rotation.x=-weaponRecoil + smoothMouseDY * -0.0008;
  wm.rotation.z=Math.sin(weaponBob*0.5)*0.003 + smoothMouseDX * -0.001;
  wm.rotation.y = smoothMouseDX * -0.0006;

  // Tracers (pool-aware)
  for(let i=tracers.length-1;i>=0;i--){const t=tracers[i];t.mesh.position.add(t.dir.clone().multiplyScalar(delta*250));t.life-=delta;t.mesh.material.opacity=t.life/0.25;if(t.life<=0){if(t.pooled){poolRelease(t);} else {scene.remove(t.mesh);t.mesh.geometry.dispose();t.mesh.material.dispose();}tracers.splice(i,1);}}

  // Hit particles (pool-aware)
  for(let i=hitParticles.length-1;i>=0;i--){const p=hitParticles[i];p.mesh.position.add(p.vel);p.vel.y-=0.006;p.life-=delta;p.mesh.material.opacity=Math.max(0,p.life);if(p.life<=0){if(p.pooled){poolRelease(p);} else {scene.remove(p.mesh);p.mesh.geometry.dispose();p.mesh.material.dispose();}hitParticles.splice(i,1);}}

  // Shell casings (pool-aware)
  for(let i=shells.length-1;i>=0;i--){const s=shells[i];s.mesh.position.add(s.vel);s.vel.y-=0.003;s.mesh.rotation.x+=s.spin;s.life-=delta;if(s.mesh.position.y<0){s.vel.y*=-0.3;s.vel.x*=0.7;s.vel.z*=0.7;s.mesh.position.y=0;}if(s.life<=0){if(s.active!==undefined){poolRelease(s);} else {scene.remove(s.mesh);s.mesh.geometry.dispose();s.mesh.material.dispose();}shells.splice(i,1);}}

  // Blood decals (pool-aware)
  for(let i=bloodDecals.length-1;i>=0;i--){
    const d=bloodDecals[i]; d.life-=delta;
    d.mesh.material.opacity = Math.max(0, 0.85 * (d.life / d.maxLife));
    if(d.life<=0){ if(d.active!==undefined){poolRelease(d);} else {scene.remove(d.mesh);d.mesh.geometry.dispose();d.mesh.material.dispose();} bloodDecals.splice(i,1); }
  }

  // Debris particles (VFX)
  for(let i=debrisParticles.length-1;i>=0;i--){
    const d=debrisParticles[i];
    d.mesh.position.add(d.vel); d.vel.y -= 0.008;
    d.mesh.rotation.x += d.spin; d.mesh.rotation.z += d.spin*0.7;
    d.life -= delta;
    if(d.mesh.position.y < 0){ d.vel.y *= -0.3; d.vel.x *= 0.6; d.vel.z *= 0.6; d.mesh.position.y = 0; }
    d.mesh.material.opacity = Math.max(0, d.life / 3);
    if(d.life<=0){ scene.remove(d.mesh); d.mesh.geometry.dispose(); d.mesh.material.dispose(); debrisParticles.splice(i,1); }
  }

  // Dust (GPU particles)
  const dp=dust.geometry.attributes.position;
  for(let i=0;i<dustN;i++){let y=dp.getY(i);y-=delta*0.2;if(y<0)y=15;dp.setY(i,y);dp.setX(i,dp.getX(i)+Math.sin(now*0.0004+i)*0.002);}
  dp.needsUpdate=true;

  // Smoke particles
  for(let i=smokeParticles.length-1;i>=0;i--){
    const s=smokeParticles[i];s.mesh.position.add(s.vel);s.life-=delta;
    const t=1-s.life/s.maxLife;
    s.mesh.scale.setScalar((0.2+t*0.8));s.mesh.material.opacity=0.3*(1-t*t);
    s.mesh.lookAt(camera.position); // billboard
    if(s.life<=0){scene.remove(s.mesh);s.mesh.geometry.dispose();s.mesh.material.dispose();smokeParticles.splice(i,1);}
  }

  // Sparks
  for(let i=sparkParticles.length-1;i>=0;i--){
    const s=sparkParticles[i];s.mesh.position.add(s.vel);s.vel.y-=0.008;s.life-=delta;
    s.mesh.material.opacity=Math.max(0,s.life*2);
    if(s.life<=0){scene.remove(s.mesh);s.mesh.geometry.dispose();s.mesh.material.dispose();sparkParticles.splice(i,1);}
  }

  // Clouds
  clouds.forEach((c,i)=>{c.position.x+=delta*(0.4+i*0.03);if(c.position.x>160)c.position.x=-160;});

  // Butterflies
  butterflies.forEach(b=>{
    b.phase+=delta*3;
    b.group.position.x=b.cx+Math.sin(b.phase*0.7)*5;
    b.group.position.z=b.cz+Math.cos(b.phase*0.5)*5;
    b.group.position.y=1.5+Math.sin(b.phase)*0.8;
    b.wing1.rotation.y=Math.sin(b.phase*8)*0.5;
    b.wing2.rotation.y=-Math.sin(b.phase*8)*0.5;
  });

  // Fireflies (VFX)
  const fireflyActive = (S.weather === 'golden' || S.weather === 'rain' || currentDarkness > 0.3);
  fireflies.forEach(f=>{
    f.phase += delta * f.speed;
    f.mesh.position.x = f.baseX + Math.sin(f.phase*0.8)*2;
    f.mesh.position.z = f.baseZ + Math.cos(f.phase*0.6)*2;
    f.mesh.position.y = f.baseY + Math.sin(f.phase*1.5)*0.4;
    const glow = fireflyActive ? (0.4 + Math.sin(f.phase*4)*0.4) : 0;
    f.mesh.material.opacity = Math.max(0, glow);
  });

  // Sun lens flare (VFX)
  if(lensFlareGroup){
    const sunDir = sunMesh.position.clone().sub(camera.position).normalize();
    const camDir = new THREE.Vector3(); camera.getWorldDirection(camDir);
    const dot = sunDir.dot(camDir);
    const flareOpacity = dot > 0.7 ? (dot - 0.7) * 3.3 : 0;
    lensFlareGroup.children.forEach((c, i)=>{
      c.material.opacity = Math.min(flareOpacity * (0.06 + Math.sin(now*0.003+i)*0.03), 0.15);
    });
  }

  // Animated water
  if(waterUniforms) waterUniforms.uTime.value=now*0.001;

  // Rain
  if(rainDrops&&rainGeo2){
    const rp=rainGeo2.attributes.position;
    for(let i=0;i<rp.count;i++){let ry=rp.getY(i);ry-=delta*35;if(ry<0)ry=50;rp.setY(i,ry);rp.setX(i,rp.getX(i)-delta*3);}
    rp.needsUpdate=true;
  }

  // Thermal pulse
  if(S.thermalActive){enemies.forEach(e=>{if(e.alive)e.model.traverse(c=>{if(c.isMesh&&c.material.emissive)c.material.emissiveIntensity=0.5+Math.sin(now*0.003)*0.3;});});}

  // LOD: batch distance checks spread over 4 frames
  {
    const px = camera.position.x, pz = camera.position.z;
    const batch = frameCount % 4;

    // Trees LOD: check 25% per frame
    const tLen = treeRefs.length;
    const tStart = Math.floor(batch * tLen / 4);
    const tEnd = Math.floor((batch + 1) * tLen / 4);
    for(let i = tStart; i < tEnd; i++){
      const t = treeRefs[i];
      const dx = t.group.position.x - px, dz = t.group.position.z - pz;
      const d = dx*dx + dz*dz;
      const far = d > 2500; // 50^2
      t.foliage.forEach(f=>{ f.visible = !far; });
      if(t.lodSimple) t.lodSimple.visible = far;
    }

    // Flowers LOD: check 25% per frame
    const fLen = flowerGroups.length;
    const fStart = Math.floor(batch * fLen / 4);
    const fEnd = Math.floor((batch + 1) * fLen / 4);
    for(let i = fStart; i < fEnd; i++){
      const dx = flowerGroups[i].position.x - px, dz = flowerGroups[i].position.z - pz;
      flowerGroups[i].visible = (dx*dx + dz*dz) < 1600; // 40^2
    }

    // Grass LOD: check 25% per frame
    const gLen = grassGroups.length;
    const gStart = Math.floor(batch * gLen / 4);
    const gEnd = Math.floor((batch + 1) * gLen / 4);
    for(let i = gStart; i < gEnd; i++){
      const dx = grassGroups[i].position.x - px, dz = grassGroups[i].position.z - pz;
      grassGroups[i].visible = (dx*dx + dz*dz) < 1600; // 40^2
    }
  }

  updateMinimap();
  composer.render();
}
animate();

window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight);});
