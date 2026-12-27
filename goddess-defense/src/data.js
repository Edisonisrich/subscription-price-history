// ============================================================
// 《守護女神》網頁原型 v1 — 資料層
// 依 GDD（goddess-defense-gdd-2026-12-27.md）第九節原型規格
// 所有數字為原型期起始值（待調校）
// ============================================================

// ---------- 流派 ----------
export const SCHOOLS = {
  fire:   { name: '火力', color: '#FF6B35', icon: '🔥' },
  guard:  { name: '守護', color: '#38B6FF', icon: '🛡️' },
  summon: { name: '召喚', color: '#FF9F1C', icon: '🔔' },
  rhythm: { name: '節奏', color: '#17B978', icon: '🎵' },
};

// 流派共鳴（集滿同流派相異祝福 3 個 → 一階；5 個 → 二階）
export const RESONANCE = {
  fire:   { r1: '攻擊 25% 機率引發小爆炸',        r2: '爆炸範圍與傷害提升，並附帶燃燒' },
  guard:  { r1: '每波開始女神獲得 8% 最大 HP 護盾', r2: '每波開始額外回復女神 5% HP' },
  summon: { r1: '女神召喚 1 隻聖靈協戰',          r2: '聖靈 +1 隻且傷害提升' },
  rhythm: { r1: '經驗 +25%、金幣 +25%',           r2: '額外移速 +10%、射速 +10%' },
};

// ---------- 女神祝福池（24 個 = 4 流派 × 6；原型下限 ≥24，GDD 2.1） ----------
// rarity: common 60 / rare 30 / epic 10（抽選權重）
// apply(s, lv)：把該祝福 lv 級的效果加進 stats 物件（效果遞減在各 apply 內以 lv 參數處理）
function stack(lv, a, b, c) { // 疊加遞減 100% / 60% / 35%（GDD 2.1）
  return a * (lv >= 1 ? 1 : 0) + (b !== undefined && lv >= 2 ? b : 0) + (c !== undefined && lv >= 3 ? c : 0);
}
export const BLESSINGS = [
  // ---- 火力 ----
  { id:'f1', school:'fire', rarity:'rare',   name:'烈焰之心', desc:'守護者傷害 +12%/級',
    apply:(s,lv)=>{ s.dmgMul += stack(lv, .12, .07, .04); } },
  { id:'f2', school:'fire', rarity:'common', name:'連珠快射', desc:'射速 +10%/級',
    apply:(s,lv)=>{ s.rateMul += stack(lv, .10, .06, .035); } },
  { id:'f3', school:'fire', rarity:'common', name:'鷹眼瞄準', desc:'暴擊率 +6%/級',
    apply:(s,lv)=>{ s.critC += stack(lv, .06, .036, .021); } },
  { id:'f4', school:'fire', rarity:'rare',   name:'爆裂箭頭', desc:'命中時對周圍敵人濺射 15%/級 的傷害',
    apply:(s,lv)=>{ s.splash += stack(lv, .15, .09, .05); } },
  { id:'f5', school:'fire', rarity:'epic',   name:'分裂箭矢', desc:'1 級 +1 箭、3 級再 +1 箭，射速 +5%/級',
    apply:(s,lv)=>{ s.arrows += (lv>=1?1:0)+(lv>=3?1:0); s.rateMul += .05*lv; } },
  { id:'f6', school:'fire', rarity:'common', name:'怒火攻心', desc:'傷害 +5%/級、射速 +4%/級',
    apply:(s,lv)=>{ s.dmgMul += stack(lv, .05, .03, .018); s.rateMul += stack(lv, .04, .024, .014); } },
  // ---- 守護 ----
  { id:'g1', school:'guard', rarity:'common', name:'聖光壁壘', desc:'女神最大 HP +10%/級',
    apply:(s,lv)=>{ s.goddessMaxHpMul += stack(lv, .10, .06, .035); } },
  { id:'g2', school:'guard', rarity:'rare',   name:'女神的加護', desc:'每波開始女神獲得 6%/級 最大 HP 護盾',
    apply:(s,lv)=>{ s.shieldPerWave += stack(lv, .06, .036, .021); } },
  { id:'g3', school:'guard', rarity:'rare',   name:'治癒禱言', desc:'每清完一波回復女神 4%/級 最大 HP',
    apply:(s,lv)=>{ s.healPerWave += stack(lv, .04, .024, .014); } },
  { id:'g4', school:'guard', rarity:'common', name:'鋼鐵意志', desc:'守護者最大 HP +15%/級',
    apply:(s,lv)=>{ s.playerMaxHpMul += stack(lv, .15, .09, .05); } },
  { id:'g5', school:'guard', rarity:'common', name:'快速復甦', desc:'守護者倒地復活時間 -15%/級',
    apply:(s,lv)=>{ s.reviveMul *= Math.pow(0.85, lv); } },
  { id:'g6', school:'guard', rarity:'epic',   name:'不朽聖域', desc:'女神每級獲得 1 次免死：致命傷害改為回復至 25% HP',
    apply:(s,lv)=>{ s.undying += lv; } },
  // ---- 召喚 ----
  { id:'s1', school:'summon', rarity:'epic',   name:'聖靈契約', desc:'聖靈數量 +1/級（聖靈會自動射擊敵人）',
    apply:(s,lv)=>{ s.spiritCount += lv; } },
  { id:'s2', school:'summon', rarity:'common', name:'靈體強化', desc:'聖靈傷害 +25%/級、射速 +10%/級',
    apply:(s,lv)=>{ s.spiritDmgMul += stack(lv, .25, .15, .09); s.spiritRateMul += .10*lv; } },
  { id:'s3', school:'summon', rarity:'common', name:'守護光環', desc:'女神受到的傷害 -3%/級',
    apply:(s,lv)=>{ s.goddessDmgTakenMul -= stack(lv, .03, .018, .011); } },
  { id:'s4', school:'summon', rarity:'rare',   name:'雙生聖靈', desc:'2 級起聖靈 +1，聖靈傷害 +15%/級',
    apply:(s,lv)=>{ s.spiritCount += (lv>=2?1:0); s.spiritDmgMul += stack(lv, .15, .09, .05); } },
  { id:'s5', school:'summon', rarity:'rare',   name:'聖靈王冠', desc:'聖靈射速 +20%/級',
    apply:(s,lv)=>{ s.spiritRateMul += stack(lv, .20, .12, .07); } },
  { id:'s6', school:'summon', rarity:'common', name:'聖靈之歌', desc:'女神每秒回復 0.2%/級 最大 HP',
    apply:(s,lv)=>{ s.goddessRegenPct += stack(lv, .002, .0012, .0007); } },
  // ---- 節奏 ----
  { id:'r1', school:'rhythm', rarity:'common', name:'疾風步', desc:'移動速度 +8%/級',
    apply:(s,lv)=>{ s.moveMul += stack(lv, .08, .048, .028); } },
  { id:'r2', school:'rhythm', rarity:'common', name:'經驗共鳴', desc:'經驗取得 +15%/級',
    apply:(s,lv)=>{ s.xpMul += stack(lv, .15, .09, .05); } },
  { id:'r3', school:'rhythm', rarity:'common', name:'黃金律動', desc:'金幣取得 +15%/級',
    apply:(s,lv)=>{ s.goldMul += stack(lv, .15, .09, .05); } },
  { id:'r4', school:'rhythm', rarity:'rare',   name:'連鎖節拍', desc:'1 級箭矢彈射 +1、3 級再 +1',
    apply:(s,lv)=>{ s.bounce += (lv>=1?1:0)+(lv>=3?1:0); } },
  { id:'r5', school:'rhythm', rarity:'rare',   name:'時流加速', desc:'射速 +6%/級、移速 +5%/級',
    apply:(s,lv)=>{ s.rateMul += stack(lv, .06, .036, .021); s.moveMul += stack(lv, .05, .03, .018); } },
  { id:'r6', school:'rhythm', rarity:'epic',   name:'命運輪轉', desc:'能力與祝福改為四選一，暴擊率 +3%/級',
    apply:(s,lv)=>{ if (lv>=1) s.pickCount = 4; s.critC += .03*lv; } },
];

// ---------- 局內能力池（22 種；GDD 1.3 原型 ≥20） ----------
// stackable: 可重複抽取上限；apply(s) 套用到「本局」stats
export const ABILITIES = [
  { id:'a01', rarity:'rare',   name:'多重射擊', max:3, desc:'同時射出 +1 支箭', apply:s=>{ s.arrows+=1; } },
  { id:'a02', rarity:'rare',   name:'彈射箭',   max:2, desc:'箭矢命中後彈射到附近敵人 +1 次', apply:s=>{ s.bounce+=1; } },
  { id:'a03', rarity:'rare',   name:'穿透箭',   max:2, desc:'箭矢穿透 +1 名敵人', apply:s=>{ s.pierce+=1; } },
  { id:'a04', rarity:'epic',   name:'斜射箭',   max:1, desc:'左右各多一支 60% 傷害的斜射箭', apply:s=>{ s.sideArrows+=1; } },
  { id:'a05', rarity:'common', name:'火焰箭',   max:3, desc:'命中附帶燃燒（每秒 30% 攻擊力，3 秒）', apply:s=>{ s.burnDps+=0.30; } },
  { id:'a06', rarity:'common', name:'寒冰箭',   max:2, desc:'命中使敵人緩速 25%（2 秒）', apply:s=>{ s.slowPct+=0.25; } },
  { id:'a07', rarity:'rare',   name:'雷電箭',   max:2, desc:'命中 20% 機率引發連鎖閃電', apply:s=>{ s.chainChance+=0.20; } },
  { id:'a08', rarity:'common', name:'攻擊加速', max:4, desc:'射速 +15%', apply:s=>{ s.rateMul+=0.15; } },
  { id:'a09', rarity:'common', name:'強力箭',   max:4, desc:'傷害 +20%', apply:s=>{ s.dmgMul+=0.20; } },
  { id:'a10', rarity:'common', name:'疾跑之靴', max:3, desc:'移動速度 +12%', apply:s=>{ s.moveMul+=0.12; } },
  { id:'a11', rarity:'common', name:'暴擊強化', max:3, desc:'暴擊率 +10%', apply:s=>{ s.critC+=0.10; } },
  { id:'a12', rarity:'rare',   name:'暴擊傷害', max:3, desc:'暴擊傷害 +40%', apply:s=>{ s.critDmg+=0.40; } },
  { id:'a13', rarity:'common', name:'女神護盾', max:3, desc:'立即為女神補上 15% 最大 HP 護盾', apply:(s,g)=>{ g.addShield(g.goddessMaxHp()*0.15); } },
  { id:'a14', rarity:'rare',   name:'女神治癒', max:3, desc:'立即回復女神 20% 最大 HP', apply:(s,g)=>{ g.healGoddess(g.goddessMaxHp()*0.20); } },
  { id:'a15', rarity:'common', name:'生命上限', max:3, desc:'守護者最大 HP +25 並回復 25', apply:(s,g)=>{ s.playerMaxHpBonus+=25; g.healPlayer(25); } },
  { id:'a16', rarity:'common', name:'快速復活', max:2, desc:'倒地復活時間 -30%', apply:s=>{ s.reviveMul*=0.70; } },
  { id:'a17', rarity:'rare',   name:'擊退之箭', max:2, desc:'箭矢附帶擊退效果', apply:s=>{ s.knockback+=1.2; } },
  { id:'a18', rarity:'common', name:'經驗增幅', max:3, desc:'經驗取得 +20%', apply:s=>{ s.xpMul+=0.20; } },
  { id:'a19', rarity:'common', name:'黃金嗅覺', max:3, desc:'金幣取得 +25%', apply:s=>{ s.goldMul+=0.25; } },
  { id:'a20', rarity:'rare',   name:'汲取之箭', max:2, desc:'擊殺敵人回復守護者 1 HP', apply:s=>{ s.killHeal+=1; } },
  { id:'a21', rarity:'epic',   name:'聖光新星', max:2, desc:'每 12 秒女神釋放聖光新星，重創周圍敵人', apply:s=>{ s.novaEvery = s.novaEvery>0 ? Math.max(6, s.novaEvery-3) : 12; } },
  { id:'a22', rarity:'rare',   name:'巨人殺手', max:2, desc:'對菁英與 Boss 傷害 +30%', apply:s=>{ s.bossDmgMul+=0.30; } },
];

// ---------- 遺物（原型最小版 4 件、2 槽；GDD 2.2 / 9.1） ----------
export const RELICS = [
  { id:'relic_thorn',  rarity:'rare',   name:'荊棘聖杯', desc:'女神受擊時反彈 15% 傷害給攻擊者',
    apply:s=>{ s.reflectPct += 0.15; } },
  { id:'relic_candle', rarity:'rare',   name:'雙生燭台', desc:'守護者射速 +20%，但女神護盾取得 -30%（與生命聖泉衝突）',
    conflicts:'relic_spring', apply:s=>{ s.rateMul += 0.20; s.shieldGainMul *= 0.70; } },
  { id:'relic_spring', rarity:'rare',   name:'生命聖泉', desc:'女神每秒回復 0.4% 最大 HP（與雙生燭台衝突）',
    conflicts:'relic_candle', apply:s=>{ s.goddessRegenPct += 0.004; } },
  { id:'relic_feather',rarity:'common', name:'疾風羽冠', desc:'移動速度 +15%、經驗取得 +10%',
    apply:s=>{ s.moveMul += 0.15; s.xpMul += 0.10; } },
];

// ---------- 裝備：單一武器線（GDD 4.2 / 9.1） ----------
export const WEAPON_LINE = {
  name: '守護者長弓',
  tiers: [
    { tier:1, rarity:'普通', dmgBonus: 0.00, color:'#B8BDC4' },
    { tier:2, rarity:'優秀', dmgBonus: 0.15, color:'#17B978' },
    { tier:3, rarity:'稀有', dmgBonus: 0.35, color:'#38B6FF' },
    { tier:4, rarity:'史詩', dmgBonus: 0.60, color:'#B45CFF' },
    { tier:5, rarity:'傳說', dmgBonus: 1.00, color:'#FF9F1C' },
  ],
  mergePityMax: 4, // 升階進度條：合成 4 次必出指定下一級（GDD 4.2）
};

// ---------- 敵人（5 種基礎體型；GDD 8.1） ----------
// target: 'goddess' 直撲女神 / 'player' 鎖定守護者
export const ENEMIES = {
  imp:     { name:'尖刺魔',   hp: 22, dmg: 6,  speed: 2.6, range: 1.6, atkCd: 1.0, xp: 1, gold: 2, scale: 1.0, target:'goddess' },
  runner:  { name:'疾行獸',   hp: 14, dmg: 4,  speed: 4.0, range: 1.5, atkCd: 0.8, xp: 1, gold: 2, scale: 0.85, target:'goddess' },
  spitter: { name:'吐息魔',   hp: 18, dmg: 5,  speed: 2.0, range: 7.0, atkCd: 1.8, xp: 2, gold: 3, scale: 1.0, target:'goddess', ranged: true, projSpeed: 9 },
  brute:   { name:'重甲魔像', hp: 90, dmg: 12, speed: 1.4, range: 1.9, atkCd: 1.4, xp: 4, gold: 6, scale: 1.5, target:'goddess' },
  assassin:{ name:'影襲者',   hp: 20, dmg: 8,  speed: 3.4, range: 1.5, atkCd: 0.9, xp: 2, gold: 4, scale: 0.95, target:'player' },
  boss:    { name:'尖角君主', hp: 1400, dmg: 16, speed: 1.6, range: 2.6, atkCd: 1.2, xp: 40, gold: 120, scale: 3.0, target:'goddess', boss: true },
  miniboss:{ name:'魔像統領', hp: 420, dmg: 13, speed: 1.5, range: 2.2, atkCd: 1.3, xp: 16, gold: 45, scale: 2.1, target:'goddess', boss: true },
};

// 波次預算：房間 r（1..10）→ 每波敵人組合由預算點組裝
export function waveComp(room, wave, trial) {
  const budget = (10 + room * 5 + wave * 3) * (trial ? 1.25 : 1);
  const pool = ['imp', 'imp', 'runner'];
  if (room >= 2) pool.push('spitter');
  if (room >= 3) pool.push('assassin');
  if (room >= 4) pool.push('brute');
  const cost = { imp: 3, runner: 2, spitter: 4, assassin: 4, brute: 9 };
  const list = [];
  let b = budget;
  while (b > 0 && list.length < 26) {
    const t = pool[Math.floor(Math.random() * pool.length)];
    if (cost[t] > b && list.length > 3) break;
    list.push(t); b -= cost[t];
  }
  return list;
}

export const ROOM_COUNT = 10;         // 第 1 章 10 房（任務規格）
export const WAVES_PER_ROOM = 5;      // 每房 5 波（GDD 1.2）
export const BOSS_ROOM = 10;
export const MINIBOSS_ROOM = 5;

// ---------- 經濟／體力（GDD 第五節，起始值） ----------
export const ECON = {
  energyMax: 30,
  energyWinCost: 5,
  energyFailCost: 2,          // 失敗扣半（取整）
  energyRegenSec: 30,         // 原型加速：正式版 600 秒（10 分鐘），原型為便於測試改 30 秒
  progressRefundEvery: 5,     // 每推進 5 個新關卡返還 5 體力
  progressRefundAmt: 5,
  blessingRerollGold: [50, 100, 200], // 章內遞增、封頂 200
  blessingFreeRerollsPerChapter: 3,
  abilityFreeRerollsPerRoom: 2,
  rarePityDraws: 3,           // 連續 3 次全普通 → 第 4 次保證稀有以上
  epicPityDraws: 10,          // 每 10 次出選保證 1 次史詩選項
  stardustPerMaxedBlessing: 10,
};

export const RARITY_WEIGHT = { common: 60, rare: 30, epic: 10 };
export const RARITY_NAME = { common: '普通', rare: '稀有', epic: '史詩' };
export const RARITY_COLOR = { common: '#B8BDC4', rare: '#38B6FF', epic: '#B45CFF' };

export function rollRarity(weights) {
  const w = weights || RARITY_WEIGHT;
  const total = w.common + w.rare + w.epic;
  let r = Math.random() * total;
  if ((r -= w.epic) < 0) return 'epic';
  if ((r -= w.rare) < 0) return 'rare';
  return 'common';
}
