// ============================================================
// 《守護女神》網頁原型 v1 — 主程式
// 核心循環：單指/滑鼠移動走位、停下自動射擊、波次怪潮圍攻中央女神聖壇
// 雙血條（守護者＋女神）、房間制推進（第 1 章 10 房＋Boss）
// ============================================================
import * as THREE from '../lib/three.module.js';
import {
  SCHOOLS, RESONANCE, BLESSINGS, ABILITIES, RELICS, WEAPON_LINE, ENEMIES,
  waveComp, ROOM_COUNT, WAVES_PER_ROOM, BOSS_ROOM, MINIBOSS_ROOM, ECON,
  RARITY_NAME, RARITY_COLOR, rollRarity,
} from './data.js';
import { initTelemetry, logEvent } from './telemetry.js';
import { Feedback } from './feedback.js';

// 遊戲手感系統（trauma 震動＋hit-stop，見 src/feedback.js）
const FB = new Feedback();

const $ = id => document.getElementById(id);
const ARENA_R = 15;              // 場地半徑
const PLAYER_RANGE = 17;         // 索敵範圍
const GODDESS_BASE_HP = 300;
const PLAYER_BASE_HP = 100;
const PLAYER_BASE_DMG = 11;
const PLAYER_BASE_RATE = 2.2;    // 每秒射擊次數
const PLAYER_BASE_SPEED = 6.2;

// ---------------- 存檔（永久層 + 本章層） ----------------
const SAVE_KEY = 'gd_save_v1';
function defaultSave() {
  return {
    gold: 0, stardust: 0, goddessShards: 0,
    energy: ECON.energyMax, energyTs: Date.now(),
    weapons: { 1: 1 },                    // tier -> 數量（開局給一把普通長弓）
    mergePity: 0,
    relicDex: {},                          // 圖鑑：relicId -> 曾取得次數
    highestRoomCleared: 0,                 // 永久進度（推進返還計算用）
    // 本章層
    chapter: { room: 1, blessings: {}, relicsOwned: [], relicsEquipped: [],
               rerollGoldSpent: 0, freeRerolls: ECON.blessingFreeRerollsPerChapter,
               rerollTickets: 0, done: false },
    pity: { sinceRare: 0, sinceEpic: 0 },  // 祝福保底計數（UI 可見）
  };
}
let save = (() => {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.chapter) return Object.assign(defaultSave(), s); } catch (e) {}
  return defaultSave();
})();
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }

// 體力回復（原型加速 30 秒/點）
function refreshEnergy() {
  const now = Date.now();
  const gain = Math.floor((now - save.energyTs) / (ECON.energyRegenSec * 1000));
  if (gain > 0 && save.energy < ECON.energyMax) {
    save.energy = Math.min(ECON.energyMax, save.energy + gain);
    save.energyTs = save.energy >= ECON.energyMax ? now : save.energyTs + gain * ECON.energyRegenSec * 1000;
    persist();
  } else if (save.energy >= ECON.energyMax) save.energyTs = now;
}

// ---------------- 數值計算 ----------------
function baseStats() {
  return {
    dmgMul: 1, rateMul: 1, critC: 0.05, critDmg: 1.6, arrows: 1, sideArrows: 0,
    pierce: 0, bounce: 0, splash: 0, burnDps: 0, slowPct: 0, chainChance: 0,
    moveMul: 1, xpMul: 1, goldMul: 1, knockback: 0, killHeal: 0, bossDmgMul: 1,
    goddessMaxHpMul: 1, shieldPerWave: 0, healPerWave: 0, goddessRegenPct: 0,
    goddessDmgTakenMul: 1, shieldGainMul: 1, playerMaxHpMul: 1, playerMaxHpBonus: 0,
    reviveMul: 1, undying: 0, reflectPct: 0,
    spiritCount: 0, spiritDmgMul: 1, spiritRateMul: 1, novaEvery: 0,
    pickCount: 3,
  };
}
function bestWeaponTier() {
  let best = 1;
  for (const t of Object.keys(save.weapons)) if (save.weapons[t] > 0) best = Math.max(best, +t);
  return best;
}
function resonanceTier(school) {
  const owned = BLESSINGS.filter(b => b.school === school && (save.chapter.blessings[b.id] || 0) > 0).length;
  return owned >= 5 ? 2 : owned >= 3 ? 1 : 0;
}
// 章層 stats（祝福＋遺物＋武器）— 每局在此之上疊局內能力
function chapterStats() {
  const s = baseStats();
  for (const b of BLESSINGS) {
    const lv = save.chapter.blessings[b.id] || 0;
    if (lv > 0) b.apply(s, lv);
  }
  for (const rid of save.chapter.relicsEquipped) {
    const r = RELICS.find(x => x.id === rid);
    if (r) r.apply(s);
  }
  const wt = WEAPON_LINE.tiers[bestWeaponTier() - 1];
  s.dmgMul *= 1 + wt.dmgBonus;
  // 流派共鳴（二階 rhythm 在此加成；其餘共鳴在戰鬥邏輯中判定）
  if (resonanceTier('rhythm') >= 2) { s.moveMul += 0.10; s.rateMul += 0.10; }
  if (resonanceTier('rhythm') >= 1) { s.xpMul += 0.25; s.goldMul += 0.25; }
  if (resonanceTier('summon') >= 1) s.spiritCount += 1;
  if (resonanceTier('summon') >= 2) { s.spiritCount += 1; s.spiritDmgMul += 0.5; }
  if (resonanceTier('fire') >= 1) s.resFire = 1;
  if (resonanceTier('fire') >= 2) s.resFire = 2;
  return s;
}

// ---------------- Telemetry ----------------
const tele = initTelemetry();
const SID = tele.sessionId;

// ---------------- Three.js 場景 ----------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x79c7ee);
scene.fog = new THREE.Fog(0x79c7ee, 55, 95);
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 27, 17.5);
camera.lookAt(0, 0, 1.2);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$('scene').appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x58cc4a, 0.95));
const sun = new THREE.DirectionalLight(0xfff2cc, 1.1);
sun.position.set(12, 24, 8);
scene.add(sun);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const MAT = (c, extra) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.9, metalness: 0.02 }, extra || {}));
function ball(r, c, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), MAT(c));
  m.position.set(x || 0, y || 0, z || 0); (parent || scene).add(m); return m;
}
function cyl(rt, rb, h, c, x, y, z, parent, seg) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 24), MAT(c));
  m.position.set(x || 0, y || 0, z || 0); (parent || scene).add(m); return m;
}

// 地面與聖壇（聖經第 4 節：圓形白大理石聖壇＋金飾、圓樹冠、草綠高飽和）
(function buildArena() {
  const ground = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R + 9, 48), MAT(0x58cc4a));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R, 48), MAT(0x9be15d));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.0; scene.add(plaza);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ARENA_R, 0.16, 10, 64), MAT(0xffc93c, { metalness: 0.4, roughness: 0.4 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.06; scene.add(ring);
  cyl(3.4, 3.9, 0.5, 0xedeff2, 0, 0.25, 0, scene, 32);
  cyl(2.6, 3.1, 0.5, 0xffffff, 0, 0.75, 0, scene, 32);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 10, 40), MAT(0xffc93c, { metalness: 0.4, roughness: 0.4 }));
  trim.rotation.x = Math.PI / 2; trim.position.y = 1.0; scene.add(trim);
  // 圓樹冠與圓石（全圓潤化）
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.35, r = ARENA_R + 4.5 + (i % 3);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    cyl(0.28, 0.36, 1.4, 0x9a6a44, x, 0.7, z);
    ball(1.5 + (i % 3) * 0.35, 0x3fae3a, x, 2.1 + (i % 3) * 0.3, z);
    ball(1.0, 0x4cc24a, x + 0.9, 1.6, z + 0.4);
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 1.13 + 0.8, r = ARENA_R + 2.4;
    ball(0.55 + (i % 2) * 0.3, 0xedeff2, Math.cos(a) * r, 0.35, Math.sin(a) * r);
  }
  // 四根神殿柱
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, r = 6.4;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    cyl(0.34, 0.4, 3.4, 0xffffff, x, 1.7, z);
    ball(0.5, 0xffc93c, x, 3.6, z);
  }
})();

// 女神（遊戲臉錨點：銀白長髮／月桂冠＋藍寶石／白金裙／金弓 — 聖經第 2 節）
function buildGoddess() {
  const g = new THREE.Group();
  const dress = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.0, 20), MAT(0xfff8ec));
  dress.position.y = 1.0; g.add(dress);
  ball(0.52, 0xffe3c2, 0, 2.35, 0, g);                        // 頭
  const hair = ball(0.58, 0xdce6f5, 0, 2.42, -0.10, g); hair.scale.set(1, 1.05, 1);
  const hairBack = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 1.7, 12), MAT(0xdce6f5));
  hairBack.position.set(0, 1.6, -0.34); g.add(hairBack);
  ball(0.46, 0xffe3c2, 0, 2.30, 0.14, g);                    // 臉（蓋住頭髮前緣）
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 8, 20), MAT(0xffc93c, { metalness: 0.5, roughness: 0.35 }));
  crown.position.set(0, 2.78, 0); crown.rotation.x = Math.PI / 2.4; g.add(crown);
  ball(0.11, 0x38b6ff, 0, 2.82, 0.38, g);                    // 冠心藍寶石
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.055, 8, 24, Math.PI * 1.25), MAT(0xe8a020, { metalness: 0.4, roughness: 0.4 }));
  bow.position.set(0.85, 1.9, 0.15); bow.rotation.z = -0.6; g.add(bow);
  ball(0.30, 0xfff8ec, -0.55, 1.95, 0, g);                   // 袖
  ball(0.30, 0xfff8ec, 0.55, 1.95, 0, g);
  g.position.set(0, 1.0, 0);
  scene.add(g);
  // 光罩
  const shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(2.1, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.16, depthWrite: false }));
  shieldMesh.position.set(0, 2.2, 0); scene.add(shieldMesh);
  return { group: g, shieldMesh };
}
const goddessVis = buildGoddess();

// 守護者（弓箭手：翡翠綠職業色 — 聖經第 1 節）
function buildArcher() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.5, 6, 14), MAT(0x17b978));
  body.position.y = 0.75; g.add(body);
  ball(0.40, 0xffe3c2, 0, 1.62, 0, g);                       // 頭
  const hood = ball(0.46, 0x17b978, 0, 1.70, -0.06, g); hood.scale.set(1, 0.92, 1);
  ball(0.36, 0xffe3c2, 0, 1.60, 0.12, g);                    // 臉
  ball(0.20, 0x7a4a21, 0, 1.86, 0, g);                       // 髮頂
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 8, 22, Math.PI * 1.3), MAT(0x9a6a44));
  bow.position.set(0.52, 1.15, 0.22); bow.rotation.set(0, 0.5, -0.7); g.add(bow);
  const quiver = cyl(0.13, 0.13, 0.62, 0xfff8ec, -0.30, 1.25, -0.30, g, 10);
  quiver.rotation.x = 0.4;
  scene.add(g);
  return g;
}
const playerVis = buildArcher();
playerVis.position.set(4.5, 0, 4.5);

// 敵人外觀（敵方＝稜角尖刺、深紫＋墨黑＋毒綠＋紅眼 — 聖經第 3 節）
function buildEnemyMesh(type) {
  const def = ENEMIES[type];
  const g = new THREE.Group();
  const s = def.scale;
  const body = ball(0.55 * s, 0x3b1d5e, 0, 0.62 * s, 0, g);
  body.scale.y = 0.92;
  const belly = ball(0.40 * s, 0x1e1b26, 0, 0.5 * s, 0.22 * s, g);
  // 尖角
  for (const dx of [-0.3, 0.3]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.55 * s, 6), MAT(0x1e1b26));
    horn.position.set(dx * s, 1.15 * s, 0); horn.rotation.z = -dx * 1.2; g.add(horn);
  }
  if (type === 'boss' || type === 'miniboss') {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.9 * s, 6), MAT(0x1e1b26));
    horn.position.set(0, 1.3 * s, 0); g.add(horn);
  }
  // 紅眼
  ball(0.085 * s, 0xff2e4d, -0.18 * s, 0.78 * s, 0.46 * s, g).material = new THREE.MeshBasicMaterial({ color: 0xff2e4d });
  ball(0.085 * s, 0xff2e4d, 0.18 * s, 0.78 * s, 0.46 * s, g).material = new THREE.MeshBasicMaterial({ color: 0xff2e4d });
  // 毒綠裂紋光（小發光球）
  const crack = ball(0.13 * s, 0x19e3b1, 0, 0.42 * s, 0.48 * s, g);
  crack.material = new THREE.MeshBasicMaterial({ color: 0x19e3b1 });
  if (type === 'spitter') { const snout = cyl(0.12 * s, 0.2 * s, 0.5 * s, 0x3b1d5e, 0, 0.62 * s, 0.55 * s, g, 8); snout.rotation.x = Math.PI / 2; }
  if (type === 'brute' || type === 'miniboss' || type === 'boss') {
    for (const dx of [-0.62, 0.62]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.16 * s, 0.6 * s, 6), MAT(0x1e1b26));
      spike.position.set(dx * s, 0.95 * s, -0.1); spike.rotation.z = -dx * 0.9; g.add(spike);
    }
  }
  scene.add(g);
  return g;
}

// 聖靈（召喚流／聖靈契約：金色光球＋小冠）
function buildSpiritMesh() {
  const g = new THREE.Group();
  const core = ball(0.30, 0xffc93c, 0, 0, 0, g);
  core.material = new THREE.MeshBasicMaterial({ color: 0xffd968 });
  ball(0.20, 0xfff3c4, 0, 0.06, 0.1, g).material = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 20), new THREE.MeshBasicMaterial({ color: 0xffc93c }));
  halo.rotation.x = Math.PI / 2; halo.position.y = 0.42; g.add(halo);
  scene.add(g);
  return g;
}

// ---------------- 遊戲狀態 ----------------
const G = {
  mode: 'hub',            // hub | battle | pick | event | shop | result | paused
  room: 1, wave: 0, waveState: 'idle', spawnQueue: [], spawnTimer: 0,
  stats: null,            // 本局 stats（章層＋局內能力）
  goddessHp: GODDESS_BASE_HP, goddessShield: 0, undyingLeft: 0,
  playerHp: PLAYER_BASE_HP, playerDown: 0, playerPos: new THREE.Vector3(4.5, 0, 4.5),
  playerFacing: 0, shootCd: 0, level: 1, xp: 0, xpNext: 8,
  runGold: 0, runKills: 0,
  enemies: [], arrows: [], eProjectiles: [], gems: [], spirits: [],
  abilityStacks: {}, abilityRerolls: ECON.abilityFreeRerollsPerRoom,
  trialNext: false, trialActive: false, restNext: false, restActive: false,
  novaTimer: 0, goddessSkillTimer: 40, time: 0, shake: 0,
  pendingEventAfterBlessing: false, dropLog: [],
};
function xpForLevel(lv) { return 6 + lv * 4; }
G.xpNext = xpForLevel(1);

function goddessMaxHp() { return Math.round(GODDESS_BASE_HP * (G.stats ? G.stats.goddessMaxHpMul : 1)); }
function playerMaxHp() { return Math.round((PLAYER_BASE_HP * (G.stats ? G.stats.playerMaxHpMul : 1)) + (G.stats ? G.stats.playerMaxHpBonus : 0)); }

// ---------------- 輸入：虛擬搖桿（按住拖曳移動、放開停下射擊）＋鍵盤 ----------------
const input = { active: false, dx: 0, dz: 0, keys: {} };
let joyStart = null;
const dom = renderer.domElement;
dom.addEventListener('pointerdown', e => {
  if (G.mode !== 'battle') return;
  joyStart = { x: e.clientX, y: e.clientY }; input.active = true; input.dx = 0; input.dz = 0;
  dom.setPointerCapture(e.pointerId);
});
dom.addEventListener('pointermove', e => {
  if (!joyStart) return;
  const dx = e.clientX - joyStart.x, dy = e.clientY - joyStart.y;
  const len = Math.hypot(dx, dy), max = 60;
  if (len > 4) { const c = Math.min(len, max) / max; input.dx = (dx / len) * c; input.dz = (dy / len) * c; }
  else { input.dx = 0; input.dz = 0; }
});
const endPointer = () => { joyStart = null; input.active = false; input.dx = 0; input.dz = 0; };
dom.addEventListener('pointerup', endPointer);
dom.addEventListener('pointercancel', endPointer);
addEventListener('keydown', e => { input.keys[e.key.toLowerCase()] = true; });
addEventListener('keyup', e => { input.keys[e.key.toLowerCase()] = false; });
function moveVector() {
  let x = input.dx, z = input.dz;
  if (input.keys['w'] || input.keys['arrowup']) z -= 1;
  if (input.keys['s'] || input.keys['arrowdown']) z += 1;
  if (input.keys['a'] || input.keys['arrowleft']) x -= 1;
  if (input.keys['d'] || input.keys['arrowright']) x += 1;
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  return { x, z, mag: Math.min(1, len) };
}

// ---------------- 粒子（簡易粒子池：命中火花／擊殺爆散／聖光新星） ----------------
const P_MAX = 900;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_MAX * 3), pCol = new Float32Array(P_MAX * 3);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.30, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
points.frustumCulled = false; scene.add(points);
const particles = [];
function burst(pos, color, n, speed, life, up) {
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    if (particles.length >= P_MAX) particles.shift();
    const a = Math.random() * Math.PI * 2, r = (0.3 + Math.random() * 0.7) * (speed || 3);
    particles.push({
      x: pos.x, y: (pos.y || 1) + Math.random() * 0.4, z: pos.z,
      vx: Math.cos(a) * r, vy: (up !== undefined ? up : 1.5) + Math.random() * 2, vz: Math.sin(a) * r,
      life: 0, ttl: (life || 0.5) * (0.6 + Math.random() * 0.7),
      r: c.r, g: c.g, b: c.b,
    });
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life += dt;
    if (p.life >= p.ttl) { particles.splice(i, 1); continue; }
    p.vy -= 5.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.08) { p.y = 0.08; p.vy = 0; }
  }
  for (let i = 0; i < P_MAX; i++) {
    const p = particles[i];
    if (p) { pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z; pCol[i * 3] = p.r; pCol[i * 3 + 1] = p.g; pCol[i * 3 + 2] = p.b; }
    else { pPos[i * 3 + 1] = -50; }
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
// 聖光新星（法術特效驗收項）：擴散光環＋金色粒子
const novaMesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 48),
  new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
novaMesh.rotation.x = -Math.PI / 2; novaMesh.position.y = 0.15; scene.add(novaMesh);
let novaFx = 0;
function castNova(dmg, radius) {
  novaFx = 1;
  FB.feedback('large');
  burst(new THREE.Vector3(0, 1.6, 0), 0xffc93c, 46, 5, 0.8, 3);
  for (const e of [...G.enemies]) {
    if (e.pos.length() <= radius) damageEnemy(e, dmg, { nova: true });
  }
  G.shake = Math.max(G.shake, 0.25);
}

// ---------------- 敵人 ----------------
function spawnEnemy(type, elite) {
  const def = ENEMIES[type];
  const a = Math.random() * Math.PI * 2, r = ARENA_R - 0.5;
  const pos = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
  const roomMul = 1 + (G.room - 1) * 0.16 + (G.wave - 1) * 0.03;
  const hpMul = roomMul * (G.trialActive ? 1.25 : 1) * (elite ? 3.2 : 1);
  const mesh = buildEnemyMesh(type);
  mesh.position.copy(pos);
  const e = {
    type, def, mesh, pos, hp: def.hp * hpMul, maxHp: def.hp * hpMul,
    dmg: def.dmg * (1 + (G.room - 1) * 0.08) * (elite ? 1.4 : 1),
    speed: def.speed * (elite && Math.random() < 0.4 ? 1.3 : 1) * (0.9 + Math.random() * 0.2),
    atkCd: 0, shootCd: 1 + Math.random(), slowUntil: 0, slowPct: 0,
    burnUntil: 0, burnDps: 0, elite: !!elite, flash: 0, wob: Math.random() * 6,
  };
  if (elite) { mesh.scale.setScalar(1.35); burst(pos, 0xb45cff, 10, 2, 0.5); }
  G.enemies.push(e);
  return e;
}
function damageEnemy(e, dmg, opts) {
  opts = opts || {};
  let d = dmg;
  if ((e.def.boss) && G.stats) d *= G.stats.bossDmgMul;
  e.hp -= d; e.flash = 0.09;
  burst(e.pos, opts.nova ? 0xffe9a8 : 0xffffff, opts.nova ? 5 : 3, 2.2, 0.32);
  if (G.stats && G.stats.knockback > 0 && !e.def.boss) {
    const dir = e.pos.clone().setY(0).normalize();
    e.pos.addScaledVector(dir, G.stats.knockback * 0.22);
    clampArena(e.pos, 0.6);
  }
  if (G.stats && G.stats.burnDps > 0) { e.burnUntil = G.time + 3; e.burnDps = Math.max(e.burnDps, PLAYER_BASE_DMG * G.stats.dmgMul * G.stats.burnDps); }
  if (G.stats && G.stats.slowPct > 0) { e.slowUntil = G.time + 2; e.slowPct = Math.max(e.slowPct, Math.min(0.6, G.stats.slowPct)); }
  if (G.stats && G.stats.chainChance > 0 && Math.random() < G.stats.chainChance) {
    const near = G.enemies.filter(x => x !== e && x.hp > 0 && x.pos.distanceTo(e.pos) < 4)
      .sort((a, b) => a.pos.distanceTo(e.pos) - b.pos.distanceTo(e.pos))[0];
    if (near) { burst(near.pos, 0x9fd8ff, 8, 2.5, 0.35); if (near.hp > 0) { near.hp -= d * 0.6; near.flash = 0.09; checkKill(near); } }
  }
  checkKill(e);
}
function checkKill(e) {
  if (e.hp > 0 || e.dead) return;
  e.dead = true;
  G.runKills++;
  FB.feedback(e.def.boss ? 'large' : e.elite ? 'medium' : 'small');
  burst(e.pos, 0x19e3b1, 14, 3.5, 0.55);
  burst(e.pos, 0x3b1d5e, 8, 2.5, 0.5);
  scene.remove(e.mesh);
  // 經驗晶體
  const gem = ball(0.16, 0xb45cff, e.pos.x, 0.5, e.pos.z);
  gem.material = new THREE.MeshBasicMaterial({ color: 0xc99aff });
  G.gems.push({ mesh: gem, pos: gem.position, val: e.def.xp, t: Math.random() * 6 });
  const gold = Math.round(e.def.gold * (G.stats ? G.stats.goldMul : 1) * (G.trialActive ? 2 : 1) * (G.restActive ? 0.8 : 1));
  G.runGold += gold;
  if (G.stats && G.stats.killHeal > 0) healPlayer(G.stats.killHeal);
  if (e.type === 'miniboss' || e.type === 'boss') onBossDown(e);
}
function clampArena(v, pad) {
  const l = Math.hypot(v.x, v.z), max = ARENA_R - (pad || 0.5);
  if (l > max) { v.x *= max / l; v.z *= max / l; }
}

// ---------------- 箭矢 ----------------
const arrowGeo = new THREE.CapsuleGeometry(0.055, 0.5, 3, 8);
function shootArrow(from, targetPos, dmgMul, angleOff) {
  const dir = targetPos.clone().sub(from); dir.y = 0;
  if (dir.lengthSq() < 0.001) dir.set(1, 0, 0);
  dir.normalize();
  if (angleOff) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), angleOff);
  const mesh = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
  mesh.position.copy(from).setY(1.25);
  mesh.rotation.z = Math.PI / 2; mesh.rotation.y = -Math.atan2(dir.z, dir.x);
  scene.add(mesh);
  const crit = Math.random() < G.stats.critC;
  G.arrows.push({
    mesh, pos: mesh.position, dir, speed: 26,
    dmg: PLAYER_BASE_DMG * G.stats.dmgMul * (dmgMul || 1) * (crit ? G.stats.critDmg : 1),
    crit, pierce: G.stats.pierce, bounce: G.stats.bounce, hitSet: new Set(), ttl: 1.6,
  });
}
function nearestEnemy(pos, exclude) {
  let best = null, bd = 1e9;
  for (const e of G.enemies) {
    if (e.dead || (exclude && exclude.has(e))) continue;
    const d = e.pos.distanceTo(pos);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function updateArrows(dt) {
  for (let i = G.arrows.length - 1; i >= 0; i--) {
    const a = G.arrows[i];
    a.ttl -= dt;
    a.pos.addScaledVector(a.dir, a.speed * dt);
    let consumed = a.ttl <= 0;
    if (!consumed) {
      for (const e of G.enemies) {
        if (e.dead || a.hitSet.has(e)) continue;
        const rr = 0.62 * e.def.scale + 0.25;
        if (Math.hypot(e.pos.x - a.pos.x, e.pos.z - a.pos.z) < rr) {
          a.hitSet.add(e);
          let dmg = a.dmg;
          if (G.stats.splash > 0) {
            for (const o of G.enemies) if (o !== e && !o.dead && o.pos.distanceTo(e.pos) < 1.9) { o.hp -= dmg * G.stats.splash; o.flash = 0.08; checkKill(o); }
          }
          if (G.stats.resFire) { // 火力共鳴：機率爆炸
            const chance = G.stats.resFire >= 2 ? 0.4 : 0.25;
            if (Math.random() < chance) {
              burst(e.pos, 0xff6b35, 10, 3, 0.4);
              for (const o of G.enemies) if (o !== e && !o.dead && o.pos.distanceTo(e.pos) < (G.stats.resFire >= 2 ? 2.6 : 1.8)) {
                o.hp -= dmg * 0.4; o.flash = 0.08; if (G.stats.resFire >= 2) { o.burnUntil = G.time + 2; o.burnDps = Math.max(o.burnDps, dmg * 0.3); } checkKill(o);
              }
            }
          }
          damageEnemy(e, dmg);
          if (a.bounce > 0) {
            const nxt = nearestEnemy(e.pos, a.hitSet);
            if (nxt) { a.dir.copy(nxt.pos).sub(a.pos).setY(0).normalize(); a.mesh.rotation.y = -Math.atan2(a.dir.z, a.dir.x); a.bounce--; a.dmg *= 0.75; }
            else consumed = true;
          } else if (a.pierce > 0) { a.pierce--; }
          else consumed = true;
          break;
        }
      }
    }
    if (consumed || Math.hypot(a.pos.x, a.pos.z) > ARENA_R + 6) { scene.remove(a.mesh); G.arrows.splice(i, 1); }
  }
}

// ---------------- 女神受擊 ----------------
function hurtGoddess(rawDmg, attacker) {
  if (G.mode !== 'battle') return;
  let dmg = rawDmg * (G.stats ? G.stats.goddessDmgTakenMul : 1);
  if (G.goddessShield > 0) {
    const absorbed = Math.min(G.goddessShield, dmg);
    G.goddessShield -= absorbed; dmg -= absorbed;
  }
  if (dmg > 0) {
    G.goddessHp -= dmg;
    FB.feedback('medium');
    burst(new THREE.Vector3(0, 2.2, 0), 0xff2e4d, 6, 2.5, 0.4);
    if (G.stats && G.stats.reflectPct > 0 && attacker && !attacker.dead) {
      attacker.hp -= dmg * G.stats.reflectPct; attacker.flash = 0.08; checkKill(attacker);
    }
  }
  if (G.goddessHp <= 0) {
    if (G.undyingLeft > 0) {
      G.undyingLeft--; G.goddessHp = goddessMaxHp() * 0.25;
      castNova(PLAYER_BASE_DMG * 6, 7);
      showWaveBanner('✦ 不朽聖域 ✦');
    } else {
      G.goddessHp = 0; roomFail();
    }
  }
}
function addShield(amt) { G.goddessShield = Math.min(goddessMaxHp() * 0.6, G.goddessShield + amt * (G.stats ? G.stats.shieldGainMul : 1)); }
function healGoddess(amt) { G.goddessHp = Math.min(goddessMaxHp(), G.goddessHp + amt); }
function healPlayer(amt) { G.playerHp = Math.min(playerMaxHp(), G.playerHp + amt); }

// ---------------- 戰鬥流程 ----------------
function startRoom(room) {
  refreshEnergy();
  if (save.energy < ECON.energyFailCost) { alert('體力不足（至少需要 2 點），等體力回復後再來。'); return; }
  G.room = room;
  G.stats = chapterStats();
  // 局內重置
  for (const arr of [G.enemies, G.arrows, G.eProjectiles]) for (const o of arr) scene.remove(o.mesh || o);
  for (const g of G.gems) scene.remove(g.mesh);
  for (const s of G.spirits) scene.remove(s.mesh);
  G.enemies = []; G.arrows = []; G.eProjectiles = []; G.gems = []; G.spirits = [];
  G.level = 1; G.xp = 0; G.xpNext = xpForLevel(1);
  G.runGold = 0; G.runKills = 0; G.dropLog = [];
  G.abilityStacks = {}; G.abilityRerolls = ECON.abilityFreeRerollsPerRoom;
  G.goddessHp = goddessMaxHp();
  G.goddessShield = G.restActive ? goddessMaxHp() * 0.4 : 0;
  G.undyingLeft = G.stats.undying;
  G.playerHp = playerMaxHp();
  G.playerDown = 0; G.playerPos.set(4.5, 0, 4.5);
  G.shootCd = 0; G.novaTimer = G.stats.novaEvery || 0;
  G.goddessSkillTimer = 40;
  G.trialActive = G.trialNext; G.trialNext = false;
  G.restActive = G.restNext; G.restNext = false;
  // 聖靈
  for (let i = 0; i < G.stats.spiritCount; i++) {
    const mesh = buildSpiritMesh();
    G.spirits.push({ mesh, angle: (i / Math.max(1, G.stats.spiritCount)) * Math.PI * 2, cd: Math.random() * 0.5 });
  }
  G.wave = 0; G.waveState = 'intro'; G.spawnTimer = 1.2;
  G.mode = 'battle';
  $('hub').classList.remove('show');
  $('hud').style.display = 'block'; $('hint').style.display = 'block';
  logEvent(SID, 'room_start', { room });
  showWaveBanner(room === BOSS_ROOM ? '👑 最終房 — Boss 戰' : '第 ' + room + ' 房');
  updateHUD();
}

function totalWaves() { return WAVES_PER_ROOM + (G.trialActive ? 1 : 0); }
function nextWave() {
  G.wave++;
  if (G.wave > totalWaves()) { roomClear(); return; }
  // 守護共鳴／祝福：每波開始護盾與回復
  if (resonanceTier('guard') >= 1) addShield(goddessMaxHp() * 0.08);
  if (resonanceTier('guard') >= 2) healGoddess(goddessMaxHp() * 0.05);
  if (G.stats.shieldPerWave > 0) addShield(goddessMaxHp() * G.stats.shieldPerWave);
  if (G.stats.healPerWave > 0 && G.wave > 1) healGoddess(goddessMaxHp() * G.stats.healPerWave);
  let comp;
  if (G.room === BOSS_ROOM && G.wave === totalWaves()) comp = ['boss', 'imp', 'imp', 'runner', 'runner'];
  else if (G.room === MINIBOSS_ROOM && G.wave === totalWaves()) { comp = waveComp(G.room, G.wave, G.trialActive); comp.push('miniboss'); }
  else comp = waveComp(G.room, G.wave, G.trialActive);
  // 菁英：第 3 波起隨機 1 隻菁英
  G.spawnQueue = comp.map((t, i) => ({ type: t, elite: G.wave >= 3 && i === 0 && Math.random() < 0.55 && t !== 'boss' && t !== 'miniboss' }));
  G.waveState = 'spawning'; G.spawnTimer = 0.3;
  showWaveBanner(G.room === BOSS_ROOM && G.wave === totalWaves() ? '👑 尖角君主 現身！' : '第 ' + G.wave + ' 波');
  updateHUD();
}

function roomClear() {
  G.mode = 'result';
  const goldGain = G.runGold;
  save.gold += goldGain; G.runGold = 0;
  save.energy = Math.max(0, save.energy - ECON.energyWinCost);
  const firstClear = G.room > save.highestRoomCleared;
  if (firstClear) {
    save.highestRoomCleared = G.room;
    if (save.highestRoomCleared % ECON.progressRefundEvery === 0) save.energy = Math.min(ECON.energyMax, save.energy + ECON.progressRefundAmt);
  }
  // 武器掉落：一般房 45%、Boss/小 Boss 必掉（階級隨房間）
  const drops = [];
  const dropChance = (G.room === BOSS_ROOM || G.room === MINIBOSS_ROOM) ? 1 : 0.45;
  if (Math.random() < dropChance) {
    const maxTier = G.room >= 8 ? 3 : G.room >= 4 ? 2 : 1;
    const tier = 1 + Math.floor(Math.random() * maxTier);
    save.weapons[tier] = (save.weapons[tier] || 0) + 1;
    drops.push(WEAPON_LINE.name + '（' + WEAPON_LINE.tiers[tier - 1].rarity + '）');
  }
  if (G.room === BOSS_ROOM) save.chapter.done = true;
  persist();
  logEvent(SID, 'room_clear', { room: G.room, kills: G.runKills, gold: goldGain });
  $('resultTitle').textContent = G.room === BOSS_ROOM ? '🎉 第一章通關！' : '✦ 第 ' + G.room + ' 房 過關！';
  $('resultSub').textContent = '女神安然無恙';
  $('resultBody').innerHTML =
    '擊殺敵人：' + G.runKills + ' 隻<br>獲得金幣：🪙 +' + goldGain +
    (drops.length ? '<br>裝備掉落：🏹 ' + drops.join('、') : '<br>裝備掉落：本房無') +
    G.dropLog.map(x => '<br>' + x).join('') +
    '<br>體力 -' + ECON.energyWinCost + '（目前 ⚡ ' + save.energy + '）';
  $('resultBtn').textContent = G.room === BOSS_ROOM ? '回主畫面' : '領受女神祝福 ▶';
  $('resultOverlay').classList.add('show');
  updateHUD();
}

function roomFail() {
  if (G.mode === 'result') return;
  G.mode = 'result';
  const goldGain = G.runGold;
  save.gold += goldGain; G.runGold = 0;
  save.energy = Math.max(0, save.energy - ECON.energyFailCost);
  persist();
  logEvent(SID, 'room_fail', { room: G.room, wave: G.wave, kills: G.runKills });
  $('resultTitle').textContent = '💔 女神倒下了…';
  $('resultSub').textContent = '失敗不剝奪構築：本章祝福與遺物都還在，調整後再來';
  $('resultBody').innerHTML =
    '倒在第 ' + G.wave + ' 波，擊殺 ' + G.runKills + ' 隻<br>獲得金幣：🪙 +' + goldGain +
    '<br>體力只扣 -' + ECON.energyFailCost + '（失敗半額，公平版）' +
    '<br>提示：回主畫面把長弓 2 合 1 升階、或換遺物搭配再挑戰。';
  $('resultBtn').textContent = '回主畫面';
  $('resultOverlay').classList.add('show');
  updateHUD();
}

function onBossDown(e) {
  // 遺物掉落（小 Boss：普通/稀有池；大 Boss：稀有池）— 未擁有優先
  const pool = RELICS.filter(r => e.type === 'boss' ? r.rarity === 'rare' : true);
  const unowned = pool.filter(r => !save.chapter.relicsOwned.includes(r.id));
  const pickFrom = unowned.length ? unowned : pool;
  const relic = pickFrom[Math.floor(Math.random() * pickFrom.length)];
  if (!save.chapter.relicsOwned.includes(relic.id)) save.chapter.relicsOwned.push(relic.id);
  save.relicDex[relic.id] = (save.relicDex[relic.id] || 0) + 1;
  autoEquipRelic(relic.id);
  G.dropLog.push('🔮 遺物掉落：<b>' + relic.name + '</b> — ' + relic.desc);
  persist();
}
function autoEquipRelic(id) {
  if (save.chapter.relicsEquipped.includes(id)) return;
  const relic = RELICS.find(r => r.id === id);
  save.chapter.relicsEquipped = save.chapter.relicsEquipped.filter(x => {
    const o = RELICS.find(r => r.id === x);
    return !(relic.conflicts === x || (o && o.conflicts === id));
  });
  if (save.chapter.relicsEquipped.length < 2) save.chapter.relicsEquipped.push(id);
}

// ---------------- 升級 → 能力三選一 ----------------
function gainXp(v) {
  G.xp += v * (G.stats ? G.stats.xpMul : 1);
  while (G.xp >= G.xpNext) {
    G.xp -= G.xpNext; G.level++; G.xpNext = xpForLevel(G.level);
    openAbilityPick();
  }
  updateHUD();
}

// ---------------- 主迴圈更新 ----------------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const dt = FB.update(rawDt); // hit-stop 會把模擬 dt 壓慢（手感系統，計時走真實時間）
  const t = clock.elapsedTime; G.time = t;
  // 女神待機律動
  goddessVis.group.position.y = 1.0 + Math.sin(t * 1.6) * 0.06;
  goddessVis.group.rotation.y = Math.sin(t * 0.5) * 0.15;
  goddessVis.shieldMesh.material.opacity = G.goddessShield > 1 ? 0.30 : 0.13;
  goddessVis.shieldMesh.scale.setScalar(1 + Math.sin(t * 2.2) * 0.02);
  if (novaFx > 0) {
    novaFx = Math.max(0, novaFx - dt * 1.6);
    const r = 1 + (1 - novaFx) * 8;
    novaMesh.scale.setScalar(r);
    novaMesh.material.opacity = novaFx * 0.55;
  }
  if (G.mode === 'battle') updateBattle(dt);
  updateParticles(dt);
  // 相機震動（trauma 制：正弦疊加＋平方衰減，不用隨機抖動 — src/feedback.js）
  const off = FB.shakeOffset();
  camera.position.set(off.x, 27 + off.y, 17.5);
  camera.lookAt(0, 0, 1.2);
  renderer.render(scene, camera);
}

function updateBattle(dt) {
  // --- 波次管理 ---
  if (G.waveState === 'intro') {
    G.spawnTimer -= dt;
    if (G.spawnTimer <= 0) nextWave();
  } else if (G.waveState === 'spawning') {
    G.spawnTimer -= dt;
    if (G.spawnTimer <= 0 && G.spawnQueue.length) {
      const s = G.spawnQueue.shift();
      spawnEnemy(s.type, s.elite);
      G.spawnTimer = 0.45;
    }
    if (!G.spawnQueue.length) G.waveState = 'fighting';
  } else if (G.waveState === 'fighting') {
    if (G.enemies.every(e => e.dead)) {
      G.enemies = G.enemies.filter(e => !e.dead);
      if (G.wave >= totalWaves()) { roomClear(); return; }
      G.waveState = 'intro'; G.spawnTimer = 1.6;
      showWaveBanner('✦ 第 ' + G.wave + ' 波 擊破 ✦');
    }
  }
  G.enemies = G.enemies.filter(e => !e.dead);

  // --- 玩家 ---
  const mv = moveVector();
  const moving = mv.mag > 0.08 && G.playerDown <= 0;
  if (G.playerDown > 0) {
    G.playerDown -= dt;
    $('downBanner').style.display = 'block';
    $('downCount').textContent = '女神正在獨自承壓… ' + Math.ceil(G.playerDown) + ' 秒後復活';
    if (G.playerDown <= 0) {
      G.playerHp = playerMaxHp(); G.playerPos.set(3.4, 0, 3.4);
      burst(G.playerPos, 0xffe9a8, 20, 3, 0.6);
      $('downBanner').style.display = 'none';
    }
  } else if (moving) {
    const sp = PLAYER_BASE_SPEED * G.stats.moveMul * mv.mag;
    G.playerPos.x += mv.x * sp * dt; G.playerPos.z += mv.z * sp * dt;
    clampArena(G.playerPos, 0.8);
    // 不撞進聖壇
    const d0 = Math.hypot(G.playerPos.x, G.playerPos.z);
    if (d0 < 3.6) { G.playerPos.x *= 3.6 / d0; G.playerPos.z *= 3.6 / d0; }
    G.playerFacing = Math.atan2(mv.x, mv.z);
  }
  playerVis.position.copy(G.playerPos);
  playerVis.position.y = moving ? Math.abs(Math.sin(G.time * 11)) * 0.10 : Math.sin(G.time * 2.4) * 0.04;
  playerVis.rotation.y = G.playerFacing;
  playerVis.visible = G.playerDown <= 0;

  // --- 射擊（停下才射；動畫手感：射擊後座小跳） ---
  G.shootCd -= dt;
  if (!moving && G.playerDown <= 0) {
    const target = nearestEnemy(G.playerPos);
    if (target && target.pos.distanceTo(G.playerPos) < PLAYER_RANGE && G.shootCd <= 0) {
      G.shootCd = 1 / (PLAYER_BASE_RATE * G.stats.rateMul);
      G.playerFacing = Math.atan2(target.pos.x - G.playerPos.x, target.pos.z - G.playerPos.z);
      playerVis.rotation.y = G.playerFacing;
      const from = G.playerPos.clone(); from.y = 1.25;
      shootArrow(from, target.pos, 1, 0);
      const n = G.stats.arrows;
      for (let i = 1; i < n; i++) shootArrow(from, target.pos, 0.85, (i % 2 ? 1 : -1) * 0.10 * Math.ceil(i / 2));
      if (G.stats.sideArrows) { shootArrow(from, target.pos, 0.6, 0.38); shootArrow(from, target.pos, 0.6, -0.38); }
      playerVis.position.y += 0.07; // 後座回饋
      burst(from, 0xffe9a8, 2, 1.2, 0.2);
    }
  }
  updateArrows(dt);

  // --- 敵人 ---
  for (const e of G.enemies) {
    const slowed = G.time < e.slowUntil ? (1 - e.slowPct) : 1;
    if (G.time < e.burnUntil) { e.hp -= e.burnDps * dt; if (e.hp <= 0) { checkKill(e); continue; } }
    const targetPos = e.def.target === 'player' && G.playerDown <= 0 ? G.playerPos : new THREE.Vector3(0, 0, 0);
    const stopR = e.def.target === 'player' ? 1.5 : 2.6 + e.def.scale * 0.4;
    const toT = targetPos.clone().sub(e.pos); toT.y = 0;
    const dist = toT.length();
    e.mesh.position.copy(e.pos);
    e.mesh.position.y = Math.abs(Math.sin(G.time * 6 + e.wob)) * 0.07;
    e.mesh.rotation.y = Math.atan2(toT.x, toT.z);
    if (e.flash > 0) { e.flash -= dt; e.mesh.scale.setScalar((e.elite ? 1.35 : 1) * 1.06); }
    else e.mesh.scale.setScalar(e.elite ? 1.35 : 1);
    e.atkCd -= dt;
    if (e.def.ranged) {
      if (dist > e.def.range) { e.pos.addScaledVector(toT.normalize(), e.speed * slowed * dt); clampArena(e.pos, 0.6); }
      else if (e.atkCd <= 0) {
        e.atkCd = e.def.atkCd;
        const mesh = ball(0.14, 0x19e3b1, e.pos.x, 1.0, e.pos.z);
        mesh.material = new THREE.MeshBasicMaterial({ color: 0x19e3b1 });
        G.eProjectiles.push({ mesh, pos: mesh.position, target: targetPos.clone(), speed: e.def.projSpeed, dmg: e.dmg, from: e, ttl: 4 });
      }
    } else if (dist > (e.def.target === 'player' ? stopR : stopR)) {
      e.pos.addScaledVector(toT.normalize(), e.speed * slowed * dt);
      clampArena(e.pos, 0.6);
    } else if (e.atkCd <= 0) {
      e.atkCd = e.def.atkCd;
      burst(e.pos, 0xff2e4d, 4, 2, 0.3);
      if (e.def.target === 'player' && G.playerDown <= 0) hurtPlayer(e.dmg);
      else hurtGoddess(e.dmg, e);
      if (e.def.boss && Math.random() < 0.3) { // Boss 偶爾召喚小怪
        spawnEnemy('imp', false); spawnEnemy('runner', false);
      }
    }
  }
  // --- 敵方投射物 ---
  for (let i = G.eProjectiles.length - 1; i >= 0; i--) {
    const p = G.eProjectiles[i];
    p.ttl -= dt;
    const dest = p.target.y !== undefined ? p.target.clone().setY(1) : p.target;
    const dir = dest.sub(p.pos);
    const d = dir.length();
    if (d < 0.5 || p.ttl <= 0) {
      if (d < 1.4) {
        if (Math.hypot(p.pos.x, p.pos.z) < 3.4) hurtGoddess(p.dmg, p.from);
        else if (p.pos.distanceTo(G.playerPos.clone().setY(1)) < 1.6 && G.playerDown <= 0) hurtPlayer(p.dmg);
      }
      burst(p.pos, 0x19e3b1, 5, 2, 0.3);
      scene.remove(p.mesh); G.eProjectiles.splice(i, 1); continue;
    }
    p.pos.addScaledVector(dir.normalize(), p.speed * dt);
  }
  // --- 聖靈 ---
  for (const sp of G.spirits) {
    sp.angle += dt * 0.9;
    const sx = Math.cos(sp.angle) * 3.1, sz = Math.sin(sp.angle) * 3.1;
    sp.mesh.position.set(sx, 2.6 + Math.sin(G.time * 3 + sp.angle * 2) * 0.25, sz);
    sp.cd -= dt;
    if (sp.cd <= 0) {
      const t = nearestEnemy(sp.mesh.position);
      if (t && t.pos.distanceTo(sp.mesh.position) < 13) {
        sp.cd = 1 / (1.6 * G.stats.spiritRateMul);
        const mesh = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xffc93c }));
        mesh.position.copy(sp.mesh.position);
        const dir = t.pos.clone().sub(sp.mesh.position).setY(0).normalize();
        mesh.rotation.z = Math.PI / 2; mesh.rotation.y = -Math.atan2(dir.z, dir.x);
        scene.add(mesh);
        G.arrows.push({ mesh, pos: mesh.position, dir, speed: 24, dmg: PLAYER_BASE_DMG * 0.55 * G.stats.spiritDmgMul, crit: false, pierce: 0, bounce: 0, hitSet: new Set(), ttl: 1.6 });
      } else sp.cd = 0.25;
    }
  }
  // --- 經驗晶體（磁吸拾取） ---
  for (let i = G.gems.length - 1; i >= 0; i--) {
    const g = G.gems[i];
    g.t += dt * 4;
    g.mesh.position.y = 0.45 + Math.sin(g.t) * 0.12;
    const d = g.pos.distanceTo(G.playerPos);
    if (d < 3.2 && G.playerDown <= 0) {
      g.pos.lerp(G.playerPos.clone().setY(0.6), dt * 9);
      if (d < 0.7) { scene.remove(g.mesh); G.gems.splice(i, 1); gainXp(g.val); continue; }
    }
  }
  // --- 女神被動：聖光護盾（每 40 秒）／女神回復／聖光新星 ---
  G.goddessSkillTimer -= dt;
  if (G.goddessSkillTimer <= 0) { G.goddessSkillTimer = 40; addShield(goddessMaxHp() * 0.06); burst(new THREE.Vector3(0, 2.4, 0), 0x9fd8ff, 16, 2.5, 0.6); }
  if (G.stats.goddessRegenPct > 0) healGoddess(goddessMaxHp() * G.stats.goddessRegenPct * dt);
  if (G.stats.novaEvery > 0) {
    G.novaTimer -= dt;
    if (G.novaTimer <= 0) { G.novaTimer = G.stats.novaEvery; castNova(PLAYER_BASE_DMG * G.stats.dmgMul * 2.2, 6.5); }
  }
  refreshEnergy();
  updateHUD();
}

function hurtPlayer(dmg) {
  if (G.playerDown > 0 || G.mode !== 'battle') return;
  G.playerHp -= dmg;
  burst(G.playerPos, 0xff2e4d, 7, 2.5, 0.35);
  G.shake = Math.max(G.shake, 0.18);
  if (G.playerHp <= 0) {
    G.playerHp = 0;
    FB.feedback('large');
    G.playerDown = 5 * (G.stats ? G.stats.reviveMul : 1);
    burst(G.playerPos, 0xffffff, 22, 4, 0.7);
  }
  updateHUD();
}

// ---------------- 三選一（能力／祝福共用抽選邏輯） ----------------
let pickCtx = null;
function drawFromPool(pool, count, opts) {
  // pool: [{..., rarity}]；依稀有度權重抽 count 個不重複；支援保底強制
  opts = opts || {};
  const out = [];
  const avail = [...pool];
  const forceRarePlus = opts.forceRarePlus, forceEpic = opts.forceEpic, guaranteeRarePlus = opts.guaranteeRarePlus;
  for (let slot = 0; slot < count; slot++) {
    if (!avail.length) break;
    let want = null;
    if (slot === 0 && forceEpic) want = 'epic';
    if (slot === 0 && !want && (forceRarePlus || guaranteeRarePlus)) want = 'rare+';
    let candidates = avail;
    if (want === 'epic') candidates = avail.filter(x => x.rarity === 'epic');
    else if (want === 'rare+') candidates = avail.filter(x => x.rarity !== 'common');
    if (!candidates.length) candidates = avail;
    // 權重抽選
    let total = 0; const weights = candidates.map(x => { const w = { common: 60, rare: 30, epic: 10 }[x.rarity]; total += w; return w; });
    let r = Math.random() * total, pick = candidates[0];
    for (let i = 0; i < candidates.length; i++) { r -= weights[i]; if (r <= 0) { pick = candidates[i]; break; } }
    out.push(pick);
    avail.splice(avail.indexOf(pick), 1);
  }
  return out;
}

function openAbilityPick() {
  if (G.mode !== 'battle') return;
  G.mode = 'pick';
  const pool = ABILITIES.filter(a => (G.abilityStacks[a.id] || 0) < a.max);
  const count = Math.min(G.stats.pickCount, pool.length);
  const cards = drawFromPool(pool, count);
  pickCtx = { kind: 'ability', cards };
  renderPick('✦ 升級！能力三選一', '這一關的構築（關卡結束清空）', cards, a => ({
    tag: RARITY_NAME[a.rarity], tagColor: RARITY_COLOR[a.rarity], name: a.name, desc: a.desc,
    lv: '已持有 ' + (G.abilityStacks[a.id] || 0) + ' / ' + a.max,
  }));
  $('rerollBtn').textContent = '🔀 重抽（本房免費 ' + G.abilityRerolls + ' 次）';
  $('rerollBtn').disabled = G.abilityRerolls <= 0;
  $('rerollInfo').textContent = '每房 2 次免費重抽，用完為止（GDD 公平條款）';
  $('pityInfo').textContent = '';
  $('pickOverlay').classList.add('show');
}

function openBlessingPick() {
  G.mode = 'pick';
  const pool = BLESSINGS.filter(b => (save.chapter.blessings[b.id] || 0) < 3);
  const count = Math.min(chapterStats().pickCount, pool.length);
  // 保底判定（GDD 2.1）：連續 3 次全普通 → 保證稀有+；每 10 次保證史詩
  const forceEpic = save.pity.sinceEpic >= ECON.epicPityDraws - 1;
  const forceRarePlus = save.pity.sinceRare >= ECON.rarePityDraws;
  const cards = drawFromPool(pool, count, { forceEpic, forceRarePlus, guaranteeRarePlus: G.pendingGuaranteeRare });
  G.pendingGuaranteeRare = false;
  pickCtx = { kind: 'blessing', cards };
  renderPick('🌸 女神祝福三選一', '本章跨關保留 — 集同流派 3 個觸發共鳴', cards, b => ({
    tag: SCHOOLS[b.school].icon + ' ' + SCHOOLS[b.school].name + '・' + RARITY_NAME[b.rarity],
    tagColor: RARITY_COLOR[b.rarity], name: b.name, desc: b.desc,
    lv: '目前 Lv.' + (save.chapter.blessings[b.id] || 0) + ' / 3',
  }));
  updateBlessingRerollBtn();
  $('pityInfo').textContent = pityText();
  $('pickOverlay').classList.add('show');
}
function pityText() {
  return '保底進度（全可視化）：距稀有保底 ' + Math.max(0, ECON.rarePityDraws - save.pity.sinceRare) + ' 抽内' +
    '｜距史詩保底 ' + Math.max(0, ECON.epicPityDraws - save.pity.sinceEpic) + ' 抽內' +
    '｜本章免費重抽 ' + save.chapter.freeRerolls + ' 次＋重抽券 ' + save.chapter.rerollTickets + ' 張';
}
function updateBlessingRerollBtn() {
  const ch = save.chapter;
  const goldCost = ECON.blessingRerollGold[Math.min(ch.rerollPaidCount || 0, ECON.blessingRerollGold.length - 1)];
  if (ch.freeRerolls > 0) { $('rerollBtn').textContent = '🔀 重抽（免費，剩 ' + ch.freeRerolls + ' 次）'; $('rerollBtn').disabled = false; $('rerollInfo').textContent = ''; }
  else if (ch.rerollTickets > 0) { $('rerollBtn').textContent = '🔀 重抽（用重抽券，剩 ' + ch.rerollTickets + ' 張）'; $('rerollBtn').disabled = false; $('rerollInfo').textContent = ''; }
  else { $('rerollBtn').textContent = '🔀 重抽（🪙 ' + goldCost + ' 金幣）'; $('rerollBtn').disabled = save.gold < goldCost; $('rerollInfo').textContent = '只收金幣、永遠不收寶石（GDD 2.5）'; }
}

function renderPick(title, sub, cards, fmt) {
  $('pickTitle').textContent = title;
  $('pickSub').textContent = sub;
  const wrap = $('pickCards'); wrap.innerHTML = '';
  cards.forEach((c, i) => {
    const f = fmt(c);
    const el = document.createElement('div');
    el.className = 'card';
    el.style.borderColor = f.tagColor;
    el.innerHTML = '<span class="rtag" style="background:' + f.tagColor + '">' + f.tag + '</span>' +
      '<span class="lvtag">' + f.lv + '</span><div class="rname">' + f.name + '</div><div class="rdesc">' + f.desc + '</div>';
    el.onclick = () => choosePick(i);
    wrap.appendChild(el);
  });
}

function choosePick(i) {
  const c = pickCtx.cards[i];
  $('pickOverlay').classList.remove('show');
  if (pickCtx.kind === 'ability') {
    G.abilityStacks[c.id] = (G.abilityStacks[c.id] || 0) + 1;
    c.apply(G.stats, api);
    burst(G.playerPos, 0xb45cff, 18, 3, 0.6);
    G.mode = 'battle';
    updateHUD();
  } else {
    // 祝福：保底計數更新
    const hasRarePlus = pickCtx.cards.some(x => x.rarity !== 'common');
    const hasEpic = pickCtx.cards.some(x => x.rarity === 'epic');
    save.pity.sinceRare = hasRarePlus ? 0 : save.pity.sinceRare + 1;
    save.pity.sinceEpic = hasEpic ? 0 : save.pity.sinceEpic + 1;
    const cur = save.chapter.blessings[c.id] || 0;
    if (cur >= 3) { save.stardust += ECON.stardustPerMaxedBlessing; }
    else save.chapter.blessings[c.id] = cur + 1;
    persist();
    G.mode = 'event';
    openEventPick();
  }
  pickCtx = null;
}

// 供能力 apply 使用的遊戲 API
const api = { addShield, healGoddess, healPlayer, goddessMaxHp, playerMaxHp };

$('rerollBtn').onclick = () => {
  if (!pickCtx) return;
  if (pickCtx.kind === 'ability') {
    if (G.abilityRerolls <= 0) return;
    G.abilityRerolls--;
    const pool = ABILITIES.filter(a => (G.abilityStacks[a.id] || 0) < a.max);
    const cards = drawFromPool(pool, Math.min(G.stats.pickCount, pool.length));
    pickCtx.cards = cards;
    renderPick('✦ 升級！能力三選一', '這一關的構築（關卡結束清空）', cards, a => ({
      tag: RARITY_NAME[a.rarity], tagColor: RARITY_COLOR[a.rarity], name: a.name, desc: a.desc,
      lv: '已持有 ' + (G.abilityStacks[a.id] || 0) + ' / ' + a.max,
    }));
    $('rerollBtn').textContent = '🔀 重抽（本房免費 ' + G.abilityRerolls + ' 次）';
    $('rerollBtn').disabled = G.abilityRerolls <= 0;
  } else {
    const ch = save.chapter;
    if (ch.freeRerolls > 0) ch.freeRerolls--;
    else if (ch.rerollTickets > 0) ch.rerollTickets--;
    else {
      const cost = ECON.blessingRerollGold[Math.min(ch.rerollPaidCount || 0, 2)];
      if (save.gold < cost) return;
      save.gold -= cost; ch.rerollGoldSpent += cost; ch.rerollPaidCount = (ch.rerollPaidCount || 0) + 1;
    }
    persist();
    $('pickOverlay').classList.remove('show');
    openBlessingPick();
  }
};

// ---------------- 隨機事件（二選一；GDD 2.3 的休整／商人／試煉） ----------------
const EVENTS = [
  { id: 'rest', icon: '⛪', name: '神殿休整', desc: '安全選項：下一房女神開場護盾 +40% 最大 HP；代價：下一房金幣掉落 -20%', color: '#38B6FF' },
  { id: 'merchant', icon: '🧳', name: '神秘商人', desc: '以金幣買補強（遺物／重抽券／治癒），價格明示、可不買離開', color: '#FF9F1C' },
  { id: 'trial', icon: '⚔️', name: '試煉房', desc: '高風險：下一房敵人 +25%、波次 +1；報酬：掉落 ×2，且下次祝福保證至少 1 張稀有以上', color: '#FF2E4D' },
];
function openEventPick() {
  const shuffled = [...EVENTS].sort(() => Math.random() - 0.5).slice(0, 2);
  const wrap = $('eventCards'); wrap.innerHTML = '';
  shuffled.forEach(ev => {
    const el = document.createElement('div');
    el.className = 'card'; el.style.borderColor = ev.color;
    el.innerHTML = '<div style="font-size:30px;text-align:center">' + ev.icon + '</div><div class="rname" style="text-align:center">' + ev.name + '</div><div class="rdesc">' + ev.desc + '</div>';
    el.onclick = () => chooseEvent(ev.id);
    wrap.appendChild(el);
  });
  const skip = document.createElement('div');
  skip.className = 'card'; skip.style.borderColor = '#8892B8';
  skip.innerHTML = '<div style="font-size:30px;text-align:center">🚪</div><div class="rname" style="text-align:center">直接前進</div><div class="rdesc">不參加事件，直接前往下一房（或回主畫面）</div>';
  skip.onclick = () => chooseEvent('skip');
  wrap.appendChild(skip);
  $('eventOverlay').classList.add('show');
}
function chooseEvent(id) {
  $('eventOverlay').classList.remove('show');
  if (id === 'rest') { G.restNext = true; afterEvent(); }
  else if (id === 'trial') { G.trialNext = true; G.pendingGuaranteeRare = true; afterEvent(); }
  else if (id === 'merchant') { openShop(); }
  else afterEvent();
}
function afterEvent() {
  if (save.chapter.done) { goHub(); return; }
  startRoom(save.chapter.room = Math.min(ROOM_COUNT, G.room + 1));
  persist();
}
// 商人
function openShop() {
  G.mode = 'shop';
  const relicPool = RELICS.filter(r => !save.chapter.relicsOwned.includes(r.id));
  const relic = relicPool.length ? relicPool[Math.floor(Math.random() * relicPool.length)] : null;
  const items = [
    relic ? { icon: '🔮', name: relic.name, desc: relic.desc, price: 300, act: () => { save.chapter.relicsOwned.push(relic.id); save.relicDex[relic.id] = (save.relicDex[relic.id] || 0) + 1; autoEquipRelic(relic.id); } } : null,
    { icon: '🎟️', name: '祝福重抽券', desc: '本章祝福重抽 +1 次（免費額度外）', price: 100, act: () => { save.chapter.rerollTickets++; } },
    { icon: '🌸', name: '女神碎片 ×5', desc: '升星材料（原型先行收集，升星系統於正式版開放；來源全確定性、不抽卡）', price: 80, act: () => { save.goddessShards = (save.goddessShards || 0) + 5; } },
  ].filter(Boolean);
  const wrap = $('shopCards'); wrap.innerHTML = '';
  items.forEach(it => {
    const el = document.createElement('div');
    el.className = 'card';
    el.innerHTML = '<div style="font-size:28px;text-align:center">' + it.icon + '</div><div class="rname" style="text-align:center">' + it.name + '</div><div class="rdesc">' + it.desc + '</div><div style="text-align:center;font-weight:800;color:#FFC93C">🪙 ' + it.price + '</div>';
    if (save.gold < it.price) { el.style.opacity = 0.45; }
    else el.onclick = () => { save.gold -= it.price; it.act(); persist(); $('shopOverlay').classList.remove('show'); afterEvent(); };
    wrap.appendChild(el);
  });
  $('shopOverlay').classList.add('show');
}
$('shopLeave').onclick = () => { $('shopOverlay').classList.remove('show'); afterEvent(); };

// ---------------- HUD ----------------
function showWaveBanner(txt) {
  const b = $('waveBanner');
  b.textContent = txt; b.style.display = 'block';
  clearTimeout(showWaveBanner._t);
  showWaveBanner._t = setTimeout(() => { b.style.display = 'none'; }, 1500);
}
function updateHUD() {
  const gMax = goddessMaxHp(), pMax = playerMaxHp();
  $('goddessFill').style.width = Math.max(0, G.goddessHp / gMax * 100) + '%';
  $('goddessShieldFill').style.width = Math.max(0, G.goddessShield / gMax * 100) + '%';
  $('goddessTxt').textContent = '女神 ' + Math.ceil(Math.max(0, G.goddessHp)) + ' / ' + gMax + (G.goddessShield > 1 ? '（盾 ' + Math.ceil(G.goddessShield) + '）' : '');
  $('playerFill').style.width = Math.max(0, G.playerHp / pMax * 100) + '%';
  $('playerTxt').textContent = '守護者 ' + Math.ceil(Math.max(0, G.playerHp)) + ' / ' + pMax;
  $('xpFill').style.width = Math.min(100, G.xp / G.xpNext * 100) + '%';
  $('lvChip').textContent = 'Lv.' + G.level;
  $('roomChip').textContent = '第 ' + G.room + ' 房' + (G.trialActive ? '（試煉）' : '');
  $('waveChip').textContent = '第 ' + Math.max(1, G.wave) + ' / ' + totalWaves() + ' 波';
  $('goldChip').textContent = '🪙 ' + (save.gold + G.runGold);
  $('energyChip').textContent = '⚡ ' + save.energy;
  const sb = $('schoolBar'); sb.innerHTML = '';
  for (const key of Object.keys(SCHOOLS)) {
    const cnt = BLESSINGS.filter(b => b.school === key && (save.chapter.blessings[b.id] || 0) > 0).length;
    if (!cnt) continue;
    const res = resonanceTier(key);
    const el = document.createElement('span');
    el.className = 'school-chip' + (res === 1 ? ' res1' : res === 2 ? ' res2' : '');
    el.style.borderColor = SCHOOLS[key].color;
    el.textContent = SCHOOLS[key].icon + ' ' + SCHOOLS[key].name + ' ' + cnt + (res ? ' ✦共鳴' + res : '');
    sb.appendChild(el);
  }
}

// ---------------- 主畫面 ----------------
function goHub() {
  G.mode = 'hub';
  $('hud').style.display = 'none'; $('hint').style.display = 'none';
  $('downBanner').style.display = 'none';
  for (const id of ['pickOverlay', 'eventOverlay', 'shopOverlay', 'resultOverlay']) $(id).classList.remove('show');
  renderHub();
  $('hub').classList.add('show');
}
function renderHub() {
  refreshEnergy();
  $('hubEnergy').textContent = save.energy + ' / ' + ECON.energyMax;
  $('hubGold').textContent = save.gold;
  $('hubStardust').textContent = save.stardust;
  $('hubRelicDex').textContent = Object.keys(save.relicDex).length + ' / ' + RELICS.length;
  const nextRoom = save.chapter.done ? ROOM_COUNT : Math.min(ROOM_COUNT, save.highestRoomCleared + 1);
  $('startBtn').textContent = save.chapter.done ? '▶ 再次挑戰第一章（第 1 房）' : '▶ 開始守護（第 ' + nextRoom + ' 房）';
  // 章節進度點
  const grid = $('roomGrid'); grid.innerHTML = '';
  for (let r = 1; r <= ROOM_COUNT; r++) {
    const d = document.createElement('div');
    d.className = 'room-dot' + (r <= save.highestRoomCleared ? ' done' : r === nextRoom && !save.chapter.done ? ' next' : '');
    d.textContent = r === BOSS_ROOM ? '👑' : r;
    grid.appendChild(d);
  }
  $('chapterNote').textContent = save.chapter.done
    ? '第一章已通關！祝福與遺物已收束進圖鑑；再挑戰會以全新的一章開始（祝福重置）。'
    : '第 5 房有小 Boss、第 10 房是大 Boss，擊破後掉遺物。滅關不清祝福，放心重打。';
  // 武器庫存
  const inv = $('weaponInv'); inv.innerHTML = '';
  WEAPON_LINE.tiers.forEach(t => {
    const n = save.weapons[t.tier] || 0;
    const row = document.createElement('div');
    row.className = 'inv-item';
    const canMerge = n >= 2 && t.tier < 5;
    row.innerHTML = '<span class="tier-badge" style="background:' + t.color + '">' + t.rarity + '</span>' +
      '<span>' + WEAPON_LINE.name + ' ×' + n + '（傷害 +' + Math.round(t.dmgBonus * 100) + '%）' + (t.tier === bestWeaponTier() && n > 0 ? ' 👈 出戰中' : '') + '</span>';
    const btn = document.createElement('button');
    btn.className = 'mini-btn'; btn.textContent = '2 合 1 升階'; btn.disabled = !canMerge;
    btn.onclick = () => mergeWeapon(t.tier);
    row.appendChild(btn);
    inv.appendChild(row);
  });
  $('mergePityFill').style.width = (save.mergePity / WEAPON_LINE.mergePityMax * 100) + '%';
  $('mergePityTxt').textContent = save.mergePity + ' / ' + WEAPON_LINE.mergePityMax;
  // 遺物槽
  const rs = $('relicSlots'); rs.innerHTML = '';
  if (!save.chapter.relicsOwned.length) rs.innerHTML = '<div style="font-size:13px;color:#C9D2F0">尚無遺物 — 擊破第 5 房小 Boss 或第 10 房 Boss 取得，或向神秘商人購買。</div>';
  save.chapter.relicsOwned.forEach(rid => {
    const r = RELICS.find(x => x.id === rid);
    const equipped = save.chapter.relicsEquipped.includes(rid);
    const row = document.createElement('div');
    row.className = 'inv-item';
    row.innerHTML = '<span>' + (equipped ? '✅' : '▫️') + ' <b>' + r.name + '</b>（' + RARITY_NAME[r.rarity] + '）— ' + r.desc + '</span>';
    const btn = document.createElement('button');
    btn.className = 'mini-btn'; btn.textContent = equipped ? '卸下' : '裝備';
    btn.onclick = () => toggleRelic(rid);
    row.appendChild(btn);
    rs.appendChild(row);
  });
  // 祝福清單
  const owned = BLESSINGS.filter(b => (save.chapter.blessings[b.id] || 0) > 0);
  $('hubBlessings').innerHTML = owned.length
    ? owned.map(b => SCHOOLS[b.school].icon + ' <b>' + b.name + '</b> Lv.' + save.chapter.blessings[b.id] + '（' + SCHOOLS[b.school].name + '）').join('<br>')
    : '尚未獲得祝福 — 打完第一房後，女神會賜予三選一祝福，跨關保留。';
  $('hubPity').textContent = pityText();
}
function mergeWeapon(tier) {
  if ((save.weapons[tier] || 0) < 2 || tier >= 5) return;
  save.weapons[tier] -= 2;
  save.weapons[tier + 1] = (save.weapons[tier + 1] || 0) + 1;
  save.mergePity++;
  if (save.mergePity >= WEAPON_LINE.mergePityMax) { // 保底：必出高一級
    save.mergePity = 0;
    const grantTier = Math.min(5, tier + 2);
    save.weapons[grantTier] = (save.weapons[grantTier] || 0) + 1;
    alert('✦ 升階進度條保底觸發！額外獲得 ' + WEAPON_LINE.tiers[grantTier - 1].rarity + ' ' + WEAPON_LINE.name + ' 一把（保底全可視化，不玩黑箱機率）');
  }
  persist(); renderHub();
}
function toggleRelic(rid) {
  const eq = save.chapter.relicsEquipped;
  const idx = eq.indexOf(rid);
  if (idx >= 0) eq.splice(idx, 1);
  else {
    const relic = RELICS.find(r => r.id === rid);
    for (let i = eq.length - 1; i >= 0; i--) {
      const o = RELICS.find(r => r.id === eq[i]);
      if (relic.conflicts === eq[i] || (o && o.conflicts === rid)) { alert('⚠️ 衝突：' + relic.name + ' 與 ' + o.name + ' 互斥，已先卸下 ' + o.name); eq.splice(i, 1); }
    }
    if (eq.length >= 2) { alert('遺物槽已滿（2 槽），先卸下一件'); return; }
    eq.push(rid);
  }
  persist(); renderHub();
}

// ---------------- 按鈕接線 ----------------
$('startBtn').onclick = () => {
  if (save.chapter.done) { // 通章後重開一章：祝福與遺物收束
    save.chapter = defaultSave().chapter; persist();
  }
  startRoom(Math.min(ROOM_COUNT, save.highestRoomCleared + 1));
};
$('resetChapterBtn').onclick = () => {
  if (!confirm('重置本章？祝福與遺物將清空，退還一半已花的重抽金幣（🪙 ' + Math.floor(save.chapter.rerollGoldSpent / 2) + '）')) return;
  save.gold += Math.floor(save.chapter.rerollGoldSpent / 2);
  const keepRoom = save.chapter.room;
  save.chapter = defaultSave().chapter; save.chapter.room = keepRoom;
  save.pity = { sinceRare: 0, sinceEpic: 0 };
  persist(); renderHub();
};
$('resultBtn').onclick = () => {
  $('resultOverlay').classList.remove('show');
  const cleared = $('resultTitle').textContent.includes('過關') || $('resultTitle').textContent.includes('通關');
  if (!cleared) { goHub(); return; }
  if (G.room === BOSS_ROOM) { goHub(); return; }
  openBlessingPick();
};
$('pauseBtn').onclick = () => { if (G.mode === 'battle') { G.mode = 'paused'; $('pauseBtn').textContent = '▶ 繼續'; } else if (G.mode === 'paused') { G.mode = 'battle'; $('pauseBtn').textContent = '⏸ 暫停'; } };
$('quitBtn').onclick = () => { if (confirm('回主畫面？本房進度不保留（體力將照失敗扣 2 點）')) { save.energy = Math.max(0, save.energy - ECON.energyFailCost); persist(); logEvent(SID, 'room_fail', { room: G.room, wave: G.wave, quit: true }); goHub(); } };
$('wipeBtn').onclick = () => { if (confirm('清除全部本機存檔（存檔＋量測數據）？')) { localStorage.removeItem(SAVE_KEY); localStorage.removeItem('gd_telemetry_v1'); location.reload(); } };

// 防止觸控捲動
document.addEventListener('touchmove', e => { if (G.mode === 'battle') e.preventDefault(); }, { passive: false });

// ---------------- 初始化 ----------------
refreshEnergy();
goHub();
animate();
setInterval(() => { if (G.mode === 'hub') renderHub(); }, 5000);
