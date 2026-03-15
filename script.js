/* =============================================
   TEMPLE DASH — script.js
   Three.js 3D Endless Runner
   ============================================= */

'use strict';

/* ──── CONSTANTS ──────────────────────────────── */
const LANE_WIDTH  = 2.2;
const LANES       = [-LANE_WIDTH, 0, LANE_WIDTH];   // left=0, center=1, right=2
const TILE_DEPTH  = 30;
const TILE_COUNT  = 8;
const OBSTACLE_TYPES = ['fire','rock','spike','bridge'];
const POWERUP_TYPES  = ['speed','magnet','shield'];
const BASE_SPEED  = 0.22;
const MAX_SPEED   = 0.6;
const GRAVITY     = -0.035;
const JUMP_FORCE  = 0.45;
const SLIDE_DURATION = 600; // ms

/* ──── STATE ──────────────────────────────────── */
let scene, camera, renderer, clock;
let gameState = 'idle'; // idle|running|paused|gameover
let player = {
  lane: 1, targetLane: 1,
  y: 0, vy: 0,
  isJumping: false,
  isSliding: false,
  slideTimer: 0,
  x: 0,
  shieldActive: false, magnetActive: false, speedActive: false,
  speedTimer: 0, magnetTimer: 0, shieldTimer: 0,
  PU_DURATION: 6000,
};
let score = 0, coins = 0, distance = 0, highScore = 0;
let speed = BASE_SPEED;
let tiles = [], obstacles = [], coinMeshes = [], powerupMeshes = [];
let particles = [];
let frameCount = 0;
let lastTime = 0;
let animId = null;
let fogTime = 0;

/* ──── THREE.JS OBJECTS ───────────────────────── */
let playerMesh, playerGroup, runnerBob = 0;
let dirLight, ambLight, fireLight;
let sky, skyMaterial;

/* ──── DOM REFS ───────────────────────────────── */
const dom = {
  startScreen:       document.getElementById('startScreen'),
  instructionsScreen:document.getElementById('instructionsScreen'),
  leaderboardScreen: document.getElementById('leaderboardScreen'),
  gameContainer:     document.getElementById('gameContainer'),
  pauseScreen:       document.getElementById('pauseScreen'),
  gameOverScreen:    document.getElementById('gameOverScreen'),
  canvas:            document.getElementById('gameCanvas'),
  hudScore:          document.getElementById('hudScore'),
  hudCoins:          document.getElementById('hudCoins'),
  hudDistance:       document.getElementById('hudDistance'),
  hudBest:           document.getElementById('hudBest'),
  menuHighScore:     document.getElementById('menuHighScore'),
  puLabel:           document.getElementById('puLabel'),
  puProgress:        document.getElementById('puProgress'),
  powerupBar:        document.getElementById('powerupBar'),
  goDistance:        document.getElementById('goDistance'),
  goScore:           document.getElementById('goScore'),
  goCoins:           document.getElementById('goCoins'),
  goBest:            document.getElementById('goBest'),
  newRecordBadge:    document.getElementById('newRecordBadge'),
  leaderboardList:   document.getElementById('leaderboardList'),
};

/* ──── AUDIO ──────────────────────────────────── */
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function getAudio() {
  if (!audioCtx) audioCtx = new AudioCtx();
  return audioCtx;
}

function playTone(type) {
  try {
    const ctx = getAudio();
    const g = ctx.createGain();
    g.connect(ctx.destination);

    if (type === 'coin') {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(880, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.12);
      g.gain.setValueAtTime(0.18, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      o.connect(g); o.start(); o.stop(ctx.currentTime + 0.15);

    } else if (type === 'jump') {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(280, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(560, ctx.currentTime + 0.15);
      g.gain.setValueAtTime(0.1, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      o.connect(g); o.start(); o.stop(ctx.currentTime + 0.2);

    } else if (type === 'gameover') {
      [260, 200, 150, 100].forEach((freq, i) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.15);
        g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.15);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.15 + 0.14);
        o.connect(g); o.start(ctx.currentTime + i * 0.15); o.stop(ctx.currentTime + i * 0.15 + 0.14);
      });

    } else if (type === 'powerup') {
      const o = ctx.createOscillator();
      o.type = 'sine';
      [400, 600, 800, 1000].forEach((f, i) => {
        o.frequency.setValueAtTime(f, ctx.currentTime + i * 0.05);
      });
      g.gain.setValueAtTime(0.15, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      o.connect(g); o.start(); o.stop(ctx.currentTime + 0.3);

    } else if (type === 'hit') {
      const bufferSize = ctx.sampleRate * 0.25;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i/bufferSize);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 150;
      source.connect(filter); filter.connect(g);
      g.gain.setValueAtTime(0.3, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      source.start(); source.stop(ctx.currentTime + 0.25);
    }
  } catch(e) {}
}

/* ambient jungle loop */
let bgNode = null;
function startBgMusic() {
  try {
    const ctx = getAudio();
    if (bgNode) { bgNode.stop(); bgNode = null; }
    const bufLen = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      d[i] = Math.sin(i * 0.003) * 0.04 + (Math.random() - 0.5) * 0.015;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = ctx.createGain(); g.gain.value = 0.08;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 400;
    src.connect(filter); filter.connect(g); g.connect(ctx.destination);
    src.start();
    bgNode = src;
  } catch(e) {}
}

/* ──── SCREEN MANAGEMENT ──────────────────────── */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  if (id) document.getElementById(id)?.classList.add('active');
}
function showOverlay(id) {
  document.querySelectorAll('.overlay-screen').forEach(s => s.classList.add('hidden'));
  if (id) document.getElementById(id)?.classList.remove('hidden');
}
function hideOverlay() {
  document.querySelectorAll('.overlay-screen').forEach(s => s.classList.add('hidden'));
}

/* ──── LOCAL STORAGE ──────────────────────────── */
const LS_KEY = 'templeDash_scores_v2';

function getScores() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; }
}
function saveScore(dist) {
  const scores = getScores();
  scores.push({ dist: Math.floor(dist), date: new Date().toLocaleDateString() });
  scores.sort((a,b) => b.dist - a.dist);
  const top = scores.slice(0, 10);
  localStorage.setItem(LS_KEY, JSON.stringify(top));
  return top;
}
function getBest() {
  const s = getScores();
  return s.length ? s[0].dist : 0;
}
function renderLeaderboard() {
  const scores = getScores();
  if (!scores.length) {
    dom.leaderboardList.innerHTML = '<p class="no-scores">No scores yet. Be the first!</p>';
    return;
  }
  const rankClass = ['gold','silver','bronze'];
  dom.leaderboardList.innerHTML = scores.map((s,i) => `
    <div class="lb-entry">
      <span class="lb-rank ${rankClass[i]||''}">#${i+1}</span>
      <span class="lb-score">${s.dist}m</span>
      <span class="lb-date">${s.date}</span>
    </div>
  `).join('');
}

/* ──── THREE.JS INIT ──────────────────────────── */
function initThree() {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1a1005, 0.025);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 4.5, 8);
  camera.lookAt(0, 1, 0);

  renderer = new THREE.WebGLRenderer({ canvas: dom.canvas, antialias: true, alpha: false });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.setClearColor(0x080604);

  clock = new THREE.Clock();

  // Lights
  ambLight = new THREE.AmbientLight(0x402808, 1.5);
  scene.add(ambLight);

  dirLight = new THREE.DirectionalLight(0xffd080, 3);
  dirLight.position.set(5, 12, -10);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 0.5;
  dirLight.shadow.camera.far = 80;
  dirLight.shadow.camera.left = -20;
  dirLight.shadow.camera.right = 20;
  dirLight.shadow.camera.top = 20;
  dirLight.shadow.camera.bottom = -20;
  scene.add(dirLight);

  fireLight = new THREE.PointLight(0xff4400, 2, 12);
  fireLight.position.set(0, 2, 0);
  scene.add(fireLight);

  // Sky
  createSky();

  // Resize
  window.addEventListener('resize', onResize);
}

function createSky() {
  const skyGeo = new THREE.SphereGeometry(120, 16, 8);
  skyMaterial = new THREE.MeshBasicMaterial({
    color: 0x0a0612,
    side: THREE.BackSide,
  });
  sky = new THREE.Mesh(skyGeo, skyMaterial);
  scene.add(sky);

  // Stars
  const starGeo = new THREE.BufferGeometry();
  const starCount = 600;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 100 + Math.random() * 10;
    positions[i*3]   = r * Math.sin(phi) * Math.cos(theta);
    positions[i*3+1] = Math.abs(r * Math.cos(phi)) + 10;
    positions[i*3+2] = r * Math.sin(phi) * Math.sin(theta);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.4, transparent: true, opacity: 0.7 });
  scene.add(new THREE.Points(starGeo, starMat));
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

/* ──── MATERIALS ──────────────────────────────── */
const mats = {
  ground: null, stone: null, coin: null,
  fire: null, spike: null, rock: null, bridge: null,
  tree: null, bark: null, player: null, speed: null, magnet: null, shield: null,
};
function buildMats() {
  mats.ground = new THREE.MeshLambertMaterial({ color: 0x3d2510 });
  mats.path   = new THREE.MeshLambertMaterial({ color: 0x5a3a1a });
  mats.edge   = new THREE.MeshLambertMaterial({ color: 0x8a6030 });
  mats.stone  = new THREE.MeshLambertMaterial({ color: 0x5a4025 });
  mats.coin   = new THREE.MeshLambertMaterial({ color: 0xf0c040, emissive: 0x604000, emissiveIntensity: 0.5 });
  mats.fire   = new THREE.MeshLambertMaterial({ color: 0xff4400, emissive: 0xff2200, emissiveIntensity: 1, transparent: true, opacity: 0.85 });
  mats.spike  = new THREE.MeshLambertMaterial({ color: 0x808080 });
  mats.rock   = new THREE.MeshLambertMaterial({ color: 0x706050 });
  mats.bridge = new THREE.MeshLambertMaterial({ color: 0x8b6914, transparent: true, opacity: 0.7 });
  mats.tree   = new THREE.MeshLambertMaterial({ color: 0x2d5a1b });
  mats.bark   = new THREE.MeshLambertMaterial({ color: 0x4a3010 });
  mats.player = new THREE.MeshLambertMaterial({ color: 0xd05030 });
  mats.playerAcc = new THREE.MeshLambertMaterial({ color: 0xf0c040 });
  mats.speed  = new THREE.MeshLambertMaterial({ color: 0xffdd00, emissive: 0x886600, emissiveIntensity: 0.6 });
  mats.magnet = new THREE.MeshLambertMaterial({ color: 0x00ccff, emissive: 0x006688, emissiveIntensity: 0.6 });
  mats.shield = new THREE.MeshLambertMaterial({ color: 0x44ff88, emissive: 0x006633, emissiveIntensity: 0.6 });
}

/* ──── PLAYER ─────────────────────────────────── */
function createPlayer() {
  playerGroup = new THREE.Group();

  // Body
  const bodyGeo = new THREE.BoxGeometry(0.6, 0.9, 0.4);
  const body = new THREE.Mesh(bodyGeo, mats.player);
  body.position.y = 0.45;
  body.castShadow = true;
  playerGroup.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
  const head = new THREE.Mesh(headGeo, mats.player);
  head.position.y = 1.125;
  head.castShadow = true;
  playerGroup.add(head);

  // Accent band (hat/scarf)
  const bandGeo = new THREE.BoxGeometry(0.46, 0.1, 0.46);
  const band = new THREE.Mesh(bandGeo, mats.playerAcc);
  band.position.y = 1.25;
  playerGroup.add(band);

  // Arms
  for (let side of [-1, 1]) {
    const armGeo = new THREE.BoxGeometry(0.15, 0.55, 0.15);
    const arm = new THREE.Mesh(armGeo, mats.player);
    arm.position.set(side * 0.43, 0.5, 0);
    arm.castShadow = true;
    playerGroup.add(arm);
  }

  // Legs
  for (let side of [-1, 1]) {
    const legGeo = new THREE.BoxGeometry(0.22, 0.5, 0.22);
    const leg = new THREE.Mesh(legGeo, mats.playerAcc);
    leg.position.set(side * 0.17, 0.02, 0);
    leg.castShadow = true;
    playerGroup.add(leg);
  }

  playerGroup.position.set(LANES[1], 0, 0);
  playerGroup.castShadow = true;
  scene.add(playerGroup);

  playerMesh = playerGroup;
}

/* ──── TILES ──────────────────────────────────── */
function createTile(zOffset) {
  const group = new THREE.Group();

  // Main path
  const pathGeo = new THREE.BoxGeometry(LANE_WIDTH * 3 + 0.4, 0.3, TILE_DEPTH);
  const path = new THREE.Mesh(pathGeo, mats.path);
  path.position.y = -0.15;
  path.receiveShadow = true;
  group.add(path);

  // Edge stones
  for (let side of [-1, 1]) {
    const edgeGeo = new THREE.BoxGeometry(0.35, 0.5, TILE_DEPTH);
    const edge = new THREE.Mesh(edgeGeo, mats.edge);
    edge.position.set(side * (LANE_WIDTH * 1.5 + 0.35), 0.1, 0);
    group.add(edge);

    // Decorative pillars
    for (let dz = -12; dz <= 12; dz += 6) {
      const pillarGeo = new THREE.BoxGeometry(0.3, 1.2, 0.3);
      const pillar = new THREE.Mesh(pillarGeo, mats.stone);
      pillar.position.set(side * (LANE_WIDTH * 1.5 + 0.35), 0.6, dz);
      pillar.castShadow = true;
      group.add(pillar);
    }
  }

  // Lane markers
  for (let lane of LANES) {
    const markGeo = new THREE.BoxGeometry(0.05, 0.01, TILE_DEPTH * 0.9);
    const mark = new THREE.Mesh(markGeo, new THREE.MeshLambertMaterial({ color: 0x8a6030, opacity: 0.4, transparent: true }));
    mark.position.set(lane + LANE_WIDTH / 2, -0.29, 0);
    group.add(mark);
  }

  // Jungle sides
  addJungleSide(group, -1);
  addJungleSide(group, 1);

  group.position.z = zOffset;
  scene.add(group);
  return group;
}

function addJungleSide(group, side) {
  const count = 6;
  for (let i = 0; i < count; i++) {
    const xBase = side * (LANE_WIDTH * 1.5 + 2 + Math.random() * 6);
    const zPos = (Math.random() - 0.5) * TILE_DEPTH * 0.9;

    // Tree trunk
    const h = 3 + Math.random() * 4;
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.25, h, 5);
    const trunk = new THREE.Mesh(trunkGeo, mats.bark);
    trunk.position.set(xBase, h/2, zPos);
    trunk.rotation.z = (Math.random() - 0.5) * 0.2;
    trunk.castShadow = true;
    group.add(trunk);

    // Tree crown
    const crownGeo = new THREE.SphereGeometry(1.2 + Math.random() * 0.8, 6, 4);
    const crown = new THREE.Mesh(crownGeo, mats.tree);
    crown.position.set(xBase, h + 0.8, zPos);
    crown.scale.y = 1.3;
    crown.castShadow = true;
    group.add(crown);

    // Rock
    if (Math.random() > 0.6) {
      const rockGeo = new THREE.DodecahedronGeometry(0.3 + Math.random() * 0.4, 0);
      const rock = new THREE.Mesh(rockGeo, mats.rock);
      rock.position.set(xBase + (Math.random()-0.5)*2, 0.2, zPos + (Math.random()-0.5)*3);
      rock.rotation.set(Math.random(), Math.random(), Math.random());
      group.add(rock);
    }
  }
}

/* ──── OBSTACLES ──────────────────────────────── */
function spawnObstacle(zPos) {
  const lane = Math.floor(Math.random() * 3);
  const type = OBSTACLE_TYPES[Math.floor(Math.random() * OBSTACLE_TYPES.length)];
  const group = new THREE.Group();
  let data = { type, lane, z: zPos, mesh: group, hit: false };

  if (type === 'fire') {
    // Base
    const baseGeo = new THREE.BoxGeometry(0.8, 0.15, 0.8);
    group.add(new THREE.Mesh(baseGeo, mats.stone));
    // Flame
    const flameGeo = new THREE.ConeGeometry(0.35, 1.4, 6);
    const flame = new THREE.Mesh(flameGeo, mats.fire);
    flame.position.y = 0.85;
    group.add(flame);
    const flame2 = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.9, 5),
      new THREE.MeshLambertMaterial({ color: 0xffdd00, emissive: 0xffaa00, emissiveIntensity: 1, transparent: true, opacity: 0.8 })
    );
    flame2.position.y = 0.95;
    group.add(flame2);
    data.boundsH = 1.4;

  } else if (type === 'rock') {
    const geo = new THREE.DodecahedronGeometry(0.65, 1);
    const m = new THREE.Mesh(geo, mats.rock);
    m.castShadow = true;
    m.position.y = 0.65;
    group.add(m);
    data.boundsH = 1.3;

  } else if (type === 'spike') {
    for (let i = -1; i <= 1; i++) {
      const geo = new THREE.ConeGeometry(0.18, 1.0, 5);
      const m = new THREE.Mesh(geo, mats.spike);
      m.position.set(i * 0.35, 0.5, 0);
      m.castShadow = true;
      group.add(m);
    }
    data.boundsH = 1.0;

  } else if (type === 'bridge') {
    // Broken bridge — gap obstacle, must jump
    const leftGeo = new THREE.BoxGeometry(LANE_WIDTH * 3 + 0.4, 0.25, 1.5);
    const left = new THREE.Mesh(leftGeo, mats.bridge);
    left.position.set(0, -0.05, -1.5);
    group.add(left);
    const rightGeo = leftGeo.clone();
    const right = new THREE.Mesh(rightGeo, mats.bridge);
    right.position.set(0, -0.05, 1.5);
    group.add(right);
    // Gap marker
    const gapGeo = new THREE.BoxGeometry(LANE_WIDTH * 3 + 0.4, 0.05, 2);
    const gap = new THREE.Mesh(gapGeo, new THREE.MeshLambertMaterial({ color: 0x000000, opacity: 0.6, transparent: true }));
    gap.position.y = -0.15;
    group.add(gap);
    data.isBridge = true;
    data.boundsH = 0.0; // must jump
    data.allLanes = true;
  }

  group.position.set(data.allLanes ? 0 : LANES[lane], 0, zPos);
  group.castShadow = true;
  scene.add(group);
  obstacles.push(data);
}

/* ──── COINS ──────────────────────────────────── */
function spawnCoins(zPos) {
  const lane = Math.floor(Math.random() * 3);
  const count = 3 + Math.floor(Math.random() * 4);
  for (let i = 0; i < count; i++) {
    const geo = new THREE.TorusGeometry(0.25, 0.07, 6, 12);
    const mesh = new THREE.Mesh(geo, mats.coin);
    mesh.castShadow = false;
    mesh.position.set(LANES[lane], 0.7 + (i * 0.6) * 0.3, zPos - i * 0.8);
    mesh.rotation.x = Math.PI / 2;
    scene.add(mesh);
    coinMeshes.push({ mesh, lane, z: mesh.position.z, collected: false });
  }
}

/* ──── POWER-UPS ──────────────────────────────── */
function spawnPowerup(zPos) {
  const type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
  const lane = Math.floor(Math.random() * 3);
  const geo = new THREE.OctahedronGeometry(0.35, 0);
  const mat = type === 'speed' ? mats.speed : type === 'magnet' ? mats.magnet : mats.shield;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(LANES[lane], 1.0, zPos);
  mesh.castShadow = true;
  scene.add(mesh);
  powerupMeshes.push({ mesh, type, lane, z: zPos, collected: false });
}

/* ──── PARTICLES ──────────────────────────────── */
function emitParticle(x, y, z, color = 0xf0c040, count = 8) {
  for (let i = 0; i < count; i++) {
    const geo = new THREE.SphereGeometry(0.06, 4, 4);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    const vx = (Math.random()-0.5) * 0.12;
    const vy = Math.random() * 0.12 + 0.04;
    const vz = (Math.random()-0.5) * 0.12;
    scene.add(mesh);
    particles.push({ mesh, vx, vy, vz, life: 1 });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.mesh.position.x += p.vx;
    p.mesh.position.y += p.vy;
    p.mesh.position.z += p.vz;
    p.vy -= 0.005;
    p.life -= dt * 2.5;
    p.mesh.material.opacity = Math.max(0, p.life);
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }
}

/* ──── TILE MANAGEMENT ────────────────────────── */
function initTiles() {
  for (let i = 0; i < TILE_COUNT; i++) {
    tiles.push(createTile(-i * TILE_DEPTH + TILE_DEPTH));
  }
}

function recycleTiles() {
  const leadZ = playerGroup.position.z - 5;
  for (const tile of tiles) {
    if (tile.position.z > leadZ + TILE_DEPTH) {
      tile.position.z -= TILE_COUNT * TILE_DEPTH;
      // Possibly spawn obstacle / coins on recycled tile
      const newZ = tile.position.z - TILE_DEPTH / 2;
      if (Math.random() < 0.65) spawnObstacle(newZ);
      if (Math.random() < 0.7)  spawnCoins(newZ - 3);
      if (Math.random() < 0.12) spawnPowerup(newZ - 6);
    }
  }
  // Cleanup distant objects
  cleanupObjects(obstacles, 50);
  cleanupObjects(coinMeshes, 50);
  cleanupObjects(powerupMeshes, 50);
}

function cleanupObjects(arr, behindDist) {
  const cutoff = playerGroup.position.z + behindDist;
  for (let i = arr.length - 1; i >= 0; i--) {
    const obj = arr[i];
    if (obj.z > cutoff) {
      scene.remove(obj.mesh);
      arr.splice(i, 1);
    }
  }
}

/* ──── COLLISION DETECTION ────────────────────── */
function checkCollisions() {
  const px = playerGroup.position.x;
  const pz = playerGroup.position.z;
  const py = playerGroup.position.y;
  const pHeight = player.isSliding ? 0.5 : 1.5;

  // Obstacles
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obs = obstacles[i];
    if (obs.hit) continue;
    const dz = Math.abs(obs.z - pz);
    if (dz > 2.5) continue;

    let hit = false;
    if (obs.allLanes) {
      // Bridge gap — must be airborne
      if (py < 0.3 && dz < 1.5) hit = true;
    } else {
      const dx = Math.abs(LANES[obs.lane] - px);
      if (dx < 0.7 && dz < 1.1 && py < obs.boundsH) hit = true;
    }

    if (hit) {
      obs.hit = true;
      if (player.shieldActive) {
        player.shieldActive = false;
        player.shieldTimer = 0;
        emitParticle(px, 1, pz, 0x44ff88, 15);
        playTone('hit');
      } else {
        triggerGameOver();
      }
    }
  }

  // Coins
  for (const c of coinMeshes) {
    if (c.collected) continue;
    const inMagnet = player.magnetActive;
    const dz = Math.abs(c.z - pz);
    const dx = Math.abs(LANES[c.lane] - px);
    const collect = inMagnet
      ? (dz < 6 && dx < LANE_WIDTH * 2)
      : (dx < 0.7 && dz < 0.8);
    if (collect) {
      c.collected = true;
      scene.remove(c.mesh);
      coins++;
      score += 10;
      emitParticle(c.mesh.position.x, c.mesh.position.y, c.mesh.position.z, 0xf0c040, 5);
      playTone('coin');
      updateHUD();
      flashCoinHUD();
      // Magnet pull
      if (inMagnet) {
        const diff = LANES[c.lane] - px;
        c.z = pz; c.mesh.position.x = px + diff * 0.5;
      }
    }
  }

  // Power-ups
  for (const pu of powerupMeshes) {
    if (pu.collected) continue;
    const dz = Math.abs(pu.z - pz);
    const dx = Math.abs(LANES[pu.lane] - px);
    if (dx < 0.7 && dz < 0.8) {
      pu.collected = true;
      scene.remove(pu.mesh);
      activatePowerup(pu.type);
      playTone('powerup');
    }
  }
}

function activatePowerup(type) {
  player[type + 'Active'] = true;
  player[type + 'Timer'] = player.PU_DURATION;
  dom.puLabel.textContent = type.toUpperCase();
  dom.powerupBar.classList.remove('hidden');
  emitParticle(playerGroup.position.x, 1.5, playerGroup.position.z,
    type === 'speed' ? 0xffdd00 : type === 'magnet' ? 0x00ccff : 0x44ff88, 12);
}

/* ──── GAME LOGIC ─────────────────────────────── */
function startGame() {
  // Reset state
  score = 0; coins = 0; distance = 0;
  speed = BASE_SPEED;
  player.lane = 1; player.targetLane = 1;
  player.y = 0; player.vy = 0;
  player.isJumping = false; player.isSliding = false;
  player.slideTimer = 0;
  player.shieldActive = false; player.magnetActive = false; player.speedActive = false;
  player.speedTimer = 0; player.magnetTimer = 0; player.shieldTimer = 0;
  frameCount = 0;
  highScore = getBest();

  // Clear scene objects
  [...obstacles, ...coinMeshes, ...powerupMeshes, ...particles].forEach(o => scene.remove(o.mesh));
  obstacles.length = 0; coinMeshes.length = 0; powerupMeshes.length = 0; particles.length = 0;

  // Reset player position
  playerGroup.position.set(LANES[1], 0, 0);
  playerGroup.rotation.set(0, 0, 0);
  playerGroup.scale.set(1, 1, 1);

  // Reset tiles
  tiles.forEach(t => scene.remove(t));
  tiles.length = 0;
  initTiles();

  // Init initial coins/obstacles
  for (let i = 2; i < 6; i++) {
    const z = -i * 15;
    if (Math.random() < 0.6) spawnObstacle(z);
    spawnCoins(z - 3);
  }

  updateHUD();
  dom.powerupBar.classList.add('hidden');
  hideOverlay();
  gameState = 'running';
  startBgMusic();

  if (!animId) gameLoop(0);
}

function triggerGameOver() {
  gameState = 'gameover';
  playTone('gameover');
  shakeScreen();

  const scores = saveScore(distance);
  const newBest = scores[0].dist;
  const isNew = Math.floor(distance) >= newBest && scores.length > 1 || scores.length === 1;

  dom.goDistance.textContent = Math.floor(distance) + 'm';
  dom.goScore.textContent    = score;
  dom.goCoins.textContent    = coins;
  dom.goBest.textContent     = newBest + 'm';
  dom.newRecordBadge.classList.toggle('hidden', !isNew);

  showOverlay('gameOverScreen');
  renderLeaderboard();
}

function shakeScreen() {
  dom.gameContainer.classList.remove('shake');
  void dom.gameContainer.offsetWidth;
  dom.gameContainer.classList.add('shake');
  setTimeout(() => dom.gameContainer.classList.remove('shake'), 350);
}

function flashCoinHUD() {
  dom.hudCoins.classList.remove('coin-collect-anim');
  void dom.hudCoins.offsetWidth;
  dom.hudCoins.classList.add('coin-collect-anim');
}

/* ──── UPDATE LOOP ────────────────────────────── */
function updateGame(dt, elapsed) {
  if (gameState !== 'running') return;

  frameCount++;

  // Speed increase
  speed = Math.min(MAX_SPEED, BASE_SPEED + (elapsed / 1000) * 0.00006);

  // Distance
  distance += speed * 60 * dt;

  // Move world forward (player stays at z=0 conceptually, tiles move)
  const dz = speed;
  tiles.forEach(t => { t.position.z += dz; });
  obstacles.forEach(o => { o.mesh.position.z += dz; o.z += dz; });
  coinMeshes.forEach(c => { c.mesh.position.z += dz; c.z += dz; });
  powerupMeshes.forEach(p => { p.mesh.position.z += dz; p.z += dz; });

  recycleTiles();

  // Lane transition
  const targetX = LANES[player.targetLane];
  playerGroup.position.x += (targetX - playerGroup.position.x) * 0.2;

  // Jump / gravity
  if (player.isJumping || player.y > 0) {
    player.vy += GRAVITY;
    player.y += player.vy;
    if (player.y <= 0) {
      player.y = 0;
      player.vy = 0;
      player.isJumping = false;
    }
  }
  playerGroup.position.y = player.y;

  // Slide duration
  if (player.isSliding) {
    player.slideTimer -= dt * 1000;
    if (player.slideTimer <= 0) {
      player.isSliding = false;
      playerGroup.scale.y = 1;
      playerGroup.position.y = player.y;
    }
  }

  // Running bob
  runnerBob += dt * (player.speedActive ? 18 : 12);
  if (!player.isJumping && !player.isSliding) {
    playerGroup.position.y = player.y + Math.abs(Math.sin(runnerBob)) * 0.08;
  }

  // Arm/leg swing
  const children = playerGroup.children;
  const swing = Math.sin(runnerBob) * 0.4;
  if (children[3]) children[3].rotation.x = swing;   // arm L
  if (children[4]) children[4].rotation.x = -swing;  // arm R
  if (children[5]) children[5].rotation.x = -swing;  // leg L
  if (children[6]) children[6].rotation.x = swing;   // leg R

  // Rotate coins & powerups
  const t = elapsed * 0.001;
  coinMeshes.forEach(c => {
    if (!c.collected) { c.mesh.rotation.z += dt * 3; }
  });
  powerupMeshes.forEach(p => {
    if (!p.collected) {
      p.mesh.rotation.x += dt * 2;
      p.mesh.rotation.y += dt * 1.5;
      p.mesh.position.y = 1.0 + Math.sin(t * 2 + p.z) * 0.15;
    }
  });

  // Fire light flicker
  fireLight.intensity = 1.5 + Math.sin(t * 8) * 0.5 + Math.random() * 0.3;
  fireLight.position.x = Math.sin(t * 3) * 2;

  // Power-up timers
  const puTypes = ['speed', 'magnet', 'shield'];
  let anyActive = false;
  for (const type of puTypes) {
    if (player[type + 'Active']) {
      player[type + 'Timer'] -= dt * 1000;
      if (player[type + 'Timer'] <= 0) {
        player[type + 'Active'] = false;
        player[type + 'Timer'] = 0;
      } else {
        anyActive = true;
        dom.puLabel.textContent = type.toUpperCase();
        const ratio = player[type + 'Timer'] / player.PU_DURATION;
        dom.puProgress.style.width = (ratio * 100) + '%';
      }
    }
  }
  if (!anyActive) dom.powerupBar.classList.add('hidden');
  else dom.powerupBar.classList.remove('hidden');

  // Speed boost effect
  const actualSpeed = player.speedActive ? speed * 1.7 : speed;
  tiles.forEach(t => { t.position.z += (actualSpeed - speed) * 0.5; });

  // Camera follow
  camera.position.x += (playerGroup.position.x * 0.3 - camera.position.x) * 0.08;
  camera.position.y = 4.5 + (player.isSliding ? -0.5 : 0);

  // Fog color cycle
  fogTime += dt * 0.15;
  const fogR = 0.1 + Math.sin(fogTime) * 0.02;
  scene.fog.color.setRGB(fogR, fogR * 0.6, 0.03);

  // Particles
  updateParticles(dt);

  // Collisions
  checkCollisions();

  // HUD
  updateHUD();
}

function updateHUD() {
  dom.hudScore.textContent    = score;
  dom.hudCoins.textContent    = coins;
  dom.hudDistance.textContent = Math.floor(distance);
  dom.hudBest.textContent     = Math.max(highScore, Math.floor(distance));
}

/* ──── GAME LOOP ──────────────────────────────── */
function gameLoop(timestamp) {
  animId = requestAnimationFrame(gameLoop);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = timestamp;

  if (gameState === 'running') {
    updateGame(dt, elapsed);
  }

  renderer.render(scene, camera);
}

/* ──── INPUT ──────────────────────────────────── */
function moveLeft() {
  if (gameState !== 'running') return;
  player.targetLane = Math.max(0, player.targetLane - 1);
}
function moveRight() {
  if (gameState !== 'running') return;
  player.targetLane = Math.min(2, player.targetLane + 1);
}
function doJump() {
  if (gameState !== 'running') return;
  if (!player.isJumping && !player.isSliding) {
    player.isJumping = true;
    player.vy = JUMP_FORCE;
    playTone('jump');
  }
}
function doSlide() {
  if (gameState !== 'running') return;
  if (!player.isJumping) {
    player.isSliding = true;
    player.slideTimer = SLIDE_DURATION;
    playerGroup.scale.y = 0.5;
    playerGroup.position.y = 0;
  } else {
    // Fast fall
    player.vy = -0.3;
  }
}

document.addEventListener('keydown', e => {
  switch(e.key) {
    case 'ArrowLeft':  e.preventDefault(); moveLeft();  break;
    case 'ArrowRight': e.preventDefault(); moveRight(); break;
    case 'ArrowUp':    e.preventDefault(); doJump();   break;
    case 'ArrowDown':  e.preventDefault(); doSlide();  break;
    case 'p': case 'P': togglePause(); break;
  }
});

// Mobile controls
document.getElementById('mcLeft')?.addEventListener('touchstart', e => { e.preventDefault(); moveLeft(); });
document.getElementById('mcRight')?.addEventListener('touchstart', e => { e.preventDefault(); moveRight(); });
document.getElementById('mcUp')?.addEventListener('touchstart', e => { e.preventDefault(); doJump(); });
document.getElementById('mcDown')?.addEventListener('touchstart', e => { e.preventDefault(); doSlide(); });

// Touch swipes
let touchStartX = 0, touchStartY = 0;
dom.canvas.addEventListener('touchstart', e => {
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
}, { passive: true });
dom.canvas.addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  const adx = Math.abs(dx), ady = Math.abs(dy);
  if (adx < 15 && ady < 15) return;
  if (adx > ady) { dx > 0 ? moveRight() : moveLeft(); }
  else { dy < 0 ? doJump() : doSlide(); }
}, { passive: true });

/* ──── PAUSE ──────────────────────────────────── */
function togglePause() {
  if (gameState === 'running') {
    gameState = 'paused';
    showOverlay('pauseScreen');
    clock.stop();
  } else if (gameState === 'paused') {
    gameState = 'running';
    hideOverlay();
    clock.start();
  }
}

/* ──── BUTTON EVENTS ──────────────────────────── */
document.getElementById('btnPlay').addEventListener('click', () => {
  showScreen(null);
  dom.gameContainer.classList.remove('hidden');
  if (!scene) {
    buildMats();
    initThree();
    createPlayer();
  }
  startGame();
});

document.getElementById('btnInstructions').addEventListener('click', () => {
  showScreen('instructionsScreen');
});
document.getElementById('btnLeaderboard').addEventListener('click', () => {
  renderLeaderboard();
  showScreen('leaderboardScreen');
});
document.getElementById('btnBackFromInst').addEventListener('click', () => {
  showScreen('startScreen');
});
document.getElementById('btnBackFromLb').addEventListener('click', () => {
  showScreen('startScreen');
});

document.getElementById('pauseBtn').addEventListener('click', togglePause);
document.getElementById('btnResume').addEventListener('click', togglePause);
document.getElementById('btnRestartFromPause').addEventListener('click', () => {
  gameState = 'idle';
  clock.start();
  startGame();
});
document.getElementById('btnMenuFromPause').addEventListener('click', () => {
  gameState = 'idle';
  hideOverlay();
  dom.gameContainer.classList.add('hidden');
  showScreen('startScreen');
  if (bgNode) { try { bgNode.stop(); } catch(e) {} bgNode = null; }
});

document.getElementById('btnRestart').addEventListener('click', startGame);
document.getElementById('btnMenuFromGO').addEventListener('click', () => {
  hideOverlay();
  dom.gameContainer.classList.add('hidden');
  showScreen('startScreen');
  if (bgNode) { try { bgNode.stop(); } catch(e) {} bgNode = null; }
});

/* ──── INIT ───────────────────────────────────── */
(function init() {
  highScore = getBest();
  dom.menuHighScore.textContent = highScore;
  dom.hudBest.textContent = highScore;
  showScreen('startScreen');

  // Animated fire particles on start screen
  const fireContainer = document.getElementById('startFire');
  for (let i = 0; i < 18; i++) {
    const el = document.createElement('div');
    el.style.cssText = `
      position:absolute;
      bottom:${Math.random()*60}px;
      left:${Math.random()*100}%;
      width:${4+Math.random()*8}px;
      height:${8+Math.random()*20}px;
      background:radial-gradient(ellipse, rgba(255,200,0,0.9) 0%, rgba(255,80,0,0.6) 40%, transparent 100%);
      border-radius:50% 50% 20% 20%;
      animation:fireRise ${1+Math.random()*2}s ${Math.random()*2}s ease-out infinite;
      opacity:0;
    `;
    fireContainer.appendChild(el);
  }

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    @keyframes fireRise {
      0%   { opacity:0; transform:scaleX(1) translateY(0); }
      20%  { opacity:0.8; }
      80%  { opacity:0.4; transform:scaleX(0.5) translateY(-60px); }
      100% { opacity:0; transform:scaleX(0.2) translateY(-100px); }
    }
  `;
  document.head.appendChild(styleEl);
})();
