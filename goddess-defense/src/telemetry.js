// ============================================================
// 留存量測埋點（本機 localStorage；不註冊、不收個資）
// 指標定義依 GDD 9.2：第一關完成率、第二關啟動率、單次時長中位、次日回訪
// ============================================================
const KEY = 'gd_telemetry_v1';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; }
}
function store(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* 容量滿則丟棄最舊事件 */ }
}

export function initTelemetry() {
  let d = load();
  if (!d) {
    d = {
      deviceId: 'dev-' + Math.random().toString(36).slice(2, 10),
      firstSeenDay: dayStr(Date.now()),
      events: [],        // {t, sid, type, ...}
      sessions: [],      // {sid, start, end}
    };
    store(d);
  }
  const sid = 's-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const now = Date.now();
  d.sessions.push({ sid, start: now, end: now });
  if (d.sessions.length > 200) d.sessions = d.sessions.slice(-200);
  store(d);
  const close = () => {
    const dd = load(); if (!dd) return;
    const s = dd.sessions.find(x => x.sid === sid);
    if (s) { s.end = Date.now(); store(dd); }
  };
  window.addEventListener('beforeunload', close);
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  return { deviceId: d.deviceId, sessionId: sid };
}

export function logEvent(sid, type, extra) {
  const d = load(); if (!d) return;
  d.events.push(Object.assign({ t: Date.now(), sid, type }, extra || {}));
  if (d.events.length > 4000) d.events = d.events.slice(-4000);
  store(d);
}

export function dayStr(ts) {
  const dt = new Date(ts);
  return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
}

function median(arr) {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// 計算全部判讀指標（stats 面板與主畫面共用）
export function computeStats() {
  const d = load();
  if (!d) return null;
  const ev = d.events;
  const roomStarts = {};   // room -> starts
  const roomClears = {};
  ev.forEach(e => {
    if (e.type === 'room_start') roomStarts[e.room] = (roomStarts[e.room] || 0) + 1;
    if (e.type === 'room_clear') roomClears[e.room] = (roomClears[e.room] || 0) + 1;
  });
  const r1Start = roomStarts[1] || 0, r1Clear = roomClears[1] || 0, r2Start = roomStarts[2] || 0;
  const sessionDurMin = d.sessions
    .filter(s => s.end > s.start)
    .map(s => (s.end - s.start) / 60000);
  const runsPerSession = d.sessions.map(s => ev.filter(e => e.sid === s.sid && e.type === 'room_start').length);
  // 次日回訪：firstSeenDay 的隔天是否有任何事件或 session
  const first = d.firstSeenDay;
  const nextDay = dayStr(new Date(first + 'T12:00:00').getTime() + 86400000);
  const activeDays = new Set(d.sessions.map(s => dayStr(s.start)));
  ev.forEach(e => activeDays.add(dayStr(e.t)));
  const returnedNextDay = activeDays.has(nextDay);
  const today = dayStr(Date.now());
  const pastFirstDay = today > first; // 是否已跨過第一天（次日回訪才有判讀意義）
  return {
    deviceId: d.deviceId,
    firstSeenDay: first,
    totalEvents: ev.length,
    totalSessions: d.sessions.length,
    roomStarts, roomClears,
    room1CompletionRate: r1Start ? r1Clear / r1Start : null,
    room2StartRate: r1Clear ? r2Start / r1Clear : null,
    sessionMedianMin: sessionDurMin.length ? median(sessionDurMin) : null,
    sessionDurationsMin: sessionDurMin.map(x => Math.round(x * 10) / 10),
    maxRunsInSession: runsPerSession.length ? Math.max(...runsPerSession) : 0,
    runsPerSession,
    activeDays: [...activeDays].sort(),
    returnedNextDay, pastFirstDay,
    qualifiedPlayers: r1Clear, // 「玩滿第一關」= 有效玩家（GDD 9.2 分母）
  };
}

// GDD 9.2 留存門檻（先行採用建議值）
export const GATES = [
  { key: 'returnedNextDay',    name: '次日回訪率',     target: '≥ 20%（有玩滿第一關者）', note: '本機單裝置只能判讀「有／無回訪」，百分比需 ≥100 樣本' },
  { key: 'sessionMedianMin',   name: '單次遊玩時長中位', target: '≥ 4 分鐘', fmt: v => v == null ? '—' : v.toFixed(1) + ' 分' },
  { key: 'room1CompletionRate',name: '第一關完成率',   target: '≥ 60%', fmt: v => v == null ? '—' : Math.round(v * 100) + '%' },
  { key: 'room2StartRate',     name: '第二關啟動率',   target: '≥ 45%（祝福層成立指標）', fmt: v => v == null ? '—' : Math.round(v * 100) + '%' },
  { key: 'qualifiedPlayers',   name: '有效樣本（玩滿第一關）', target: '≥ 100 才判讀', fmt: v => String(v) },
];
