/* 골프 코스 시뮬레이터 — Google AI Studio(Gemini API) + Three.js 해안 골프 홀 2D/3D 샷 플래너
 * 서버 없이 브라우저에서 Gemini REST API를 직접 호출합니다(BYOK). 키가 없으면 기본 3홀로 플레이. */
import * as THREE from "three";

const $ = (s) => document.querySelector(s);
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const Q = new URLSearchParams(location.search);
const DEMO = Q.has("demo");
const MODELS = ["gemini-4-neon", "gemini-4-carbon", "gemini-helium"];
const state = {
  lang: Q.get("lang") || localStorage.getItem("golf.lang") || "ko",
  key: localStorage.getItem("golf.key") || "",
  model: localStorage.getItem("golf.model") || "gemini-4-neon",
  sound: localStorage.getItem("golf.sound") !== "off",
};
const L = () => I18N[state.lang];
const t = (k, v = {}) => String(L()[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2800); }
function pop(msg) { const el = $("#pop"); el.textContent = msg; el.classList.remove("on"); void el.offsetWidth; el.classList.add("on"); }

/* ---------- Gemini ---------- */
async function gemini(text, schema, temperature = 0.8) {
  if (!state.key) throw new Error(t("needKey"));
  const body = { contents: [{ role: "user", parts: [{ text }] }], generationConfig: { temperature } };
  if (schema) Object.assign(body.generationConfig, { responseMimeType: "application/json", responseSchema: schema });
  const r = await fetch(API + encodeURIComponent(state.model) + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": state.key }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const out = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return schema ? JSON.parse(out) : out;
}

/* ---------- 코스(가상의 해무곶 링크스) ---------- */
const BUILTIN = [
  { id: "h1", par: 4, L: 365, dog: 40, d0: 0.35, d1: 0.8, fw: 34, ocean: 1, cove: false, gr: 15, slope: [0.8, -0.4], light: true,
    bunkers: [{ t: 0.62, s: -1.3, r: 9 }, { t: 0.965, s: 1.15, r: 6 }, { t: 0.99, s: -1.25, r: 5 }] },
  { id: "h2", par: 3, L: 158, dog: 0, d0: 0.3, d1: 0.7, fw: 0, ocean: 1, cove: true, gr: 14, slope: [-0.6, 0.5], light: false,
    bunkers: [{ t: 0.985, s: -1.5, r: 5 }, { t: 1.02, s: 1.4, r: 5 }] },
  { id: "h3", par: 5, L: 492, dog: -35, d0: 0.45, d1: 0.85, fw: 36, ocean: -1, cove: false, gr: 16, slope: [-0.5, -0.6], light: true,
    bunkers: [{ t: 0.48, s: 1.25, r: 10 }, { t: 0.55, s: -1.15, r: 8 }, { t: 0.8, s: 1.2, r: 9 }, { t: 0.975, s: -1.3, r: 6 }] },
];
const DEMO_AI = { id: "ai", par: 4, L: 330, dog: -30, d0: 0.4, d1: 0.8, fw: 30, ocean: -1, cove: false, gr: 13, slope: [0.4, 0.6], light: false, ai: true,
  bunkers: [{ t: 0.93, s: 0, r: 6 }, { t: 0.55, s: 1.2, r: 8 }] };
const CLUBS = [
  { id: "D", carry: 230, ang: 15 }, { id: "W3", carry: 205, ang: 16 }, { id: "I5", carry: 172, ang: 20 }, { id: "I7", carry: 148, ang: 25 },
  { id: "I9", carry: 124, ang: 31 }, { id: "PW", carry: 104, ang: 36 }, { id: "SW", carry: 72, ang: 46 }, { id: "PT", carry: 25, ang: 0 },
];
const SURF = {
  tee: { e: 0.3, f: 0.55, mu: 0.25, col: [0.43, 0.78, 0.35] }, fairway: { e: 0.3, f: 0.55, mu: 0.24, col: [0.37, 0.72, 0.3] },
  rough: { e: 0.18, f: 0.75, mu: 0.6, col: [0.24, 0.52, 0.22] }, green: { e: 0.22, f: 0.6, mu: 0.075, col: [0.45, 0.83, 0.37] },
  fringe: { e: 0.22, f: 0.6, mu: 0.16, col: [0.4, 0.76, 0.33] }, sand: { e: 0.03, f: 0.95, mu: 2.5, col: [0.92, 0.85, 0.64] },
  water: { col: [0.18, 0.5, 0.72] }, ob: { e: 0.15, f: 0.8, mu: 0.8, col: [0.2, 0.42, 0.2] },
};
const GRAV = 9.81, KD = 0.0042, SEA = -5;

let H = null; // 현재 홀
function cx(y) { return H.dog * smooth(H.d0 * H.L, H.d1 * H.L, y); }
const fwHalf = () => (H.fw || 22) / 2;
function coastOff(y) {
  let o = fwHalf() + 24 + 7 * Math.sin(y / 37) + 4 * Math.sin(y / 13 + 1);
  if (H.cove) { const b = smooth(0.16 * H.L, 0.3 * H.L, y) * (1 - smooth(0.7 * H.L, 0.84 * H.L, y)); o -= b * (o + 140); }
  return o;
}
const pin = () => ({ x: cx(H.L), y: H.L });
function bunkerList() {
  return H.bunkers.map((b) => { const y = b.t * H.L; return { x: cx(y) + b.s * (H.fw ? fwHalf() : H.gr), y, r: b.r }; });
}
function surfaceAt(x, y) {
  const d = H.ocean * (x - cx(y));
  if (y < -18 || y > H.L + 42) return "ob";
  if (d > coastOff(y)) return "water";
  if (-d > fwHalf() + 58) return "ob";
  const p = pin(), gd = Math.hypot(x - p.x, y - p.y);
  for (const b of H.bunkersXY) if (Math.hypot((x - b.x) / 1.3, y - b.y) < b.r) return "sand";
  if (gd < H.gr) return "green";
  if (gd < H.gr + 3.5) return "fringe";
  if (Math.abs(x - cx(0)) < 6 && y > -5 && y < 7) return "tee";
  if (H.fw && Math.abs(x - cx(y)) < fwHalf() * (1 - 0.25 * smooth(H.L - 60, H.L - 10, y)) && y > 0.12 * H.L && y < H.L - H.gr) return "fairway";
  return "rough";
}
function heightAt(x, y) {
  if (H.flat) return 0;
  let h = 1.6 * Math.sin(y / 55) + 1.1 * Math.cos(x / 27 + y / 90) + 0.4 * Math.sin(x / 9 + y / 13);
  const d = H.ocean * (x - cx(y)), off = coastOff(y);
  if (d > off - 12) h = lerp(h, -7, smooth(off - 12, off + 2, d));
  const p = pin(), gd = Math.hypot(x - p.x, y - p.y);
  const hc = 1.6 * Math.sin(p.y / 55) + 1.1 * Math.cos(p.x / 27 + p.y / 90);
  const gh = hc + (H.slope[0] * (x - p.x) + H.slope[1] * (y - p.y)) * 0.01;
  h = lerp(h, gh, 1 - smooth(H.gr + 2, H.gr + 9, gd));
  for (const b of H.bunkersXY) { const bd = Math.hypot((x - b.x) / 1.3, y - b.y); if (bd < b.r + 1) h -= 0.5 * (1 - smooth(b.r - 2, b.r + 1, bd)); }
  return h;
}

/* ---------- 사운드 ---------- */
let AC = null, NOISE = null;
function ac() {
  if (!state.sound) return null;
  try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (!NOISE) { NOISE = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const d = NOISE.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return AC; } catch { return null; }
}
function tone(f0, f1, dur, vol = 0.12, type = "triangle", delay = 0) {
  const a = ac(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + delay;
  o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(dur, f, vol = 0.3, type = "bandpass") {
  const a = ac(); if (!a) return;
  const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(), t0 = a.currentTime;
  s.buffer = NOISE; fl.type = type; fl.frequency.value = f; g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  s.connect(fl).connect(g).connect(a.destination); s.start(t0); s.stop(t0 + dur + 0.05);
}
const sfx = {
  hit: (putt) => putt ? tone(900, 700, 0.06, 0.15, "sine") : (noise(0.08, 3000, 0.5, "highpass"), tone(1600, 600, 0.09, 0.12, "square")),
  land: () => noise(0.12, 600, 0.15), splash: () => noise(0.6, 1200, 0.35), sand: () => noise(0.25, 2500, 0.2),
  cup: () => { tone(1200, 1200, 0.08, 0.15, "sine"); tone(1500, 1500, 0.12, 0.12, "sine", 0.09); tone(1900, 1900, 0.25, 0.12, "sine", 0.2); },
  click: () => tone(800, 700, 0.04, 0.05, "square"), tick: () => tone(1300, 1300, 0.02, 0.03, "square"),
};

/* ---------- Three.js ---------- */
const canvas = $("#cv");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#a9d9ef");
scene.fog = new THREE.Fog("#cfe9f3", 180, 620);
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 1500);
scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x4f7a3a, 1.15));
const sunL = new THREE.DirectionalLight(0xfff2d8, 1.5); sunL.position.set(-60, 120, 40); scene.add(sunL);
const W3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y); // 홀 좌표 → 3D
let holeGroup = new THREE.Group(); scene.add(holeGroup);
let water = null, flag = null;
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, emissive: 0x222222 }));
scene.add(ball);
const ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
ballShadow.rotation.x = -Math.PI / 2; scene.add(ballShadow);
const trailGeo = new THREE.BufferGeometry(); const trailPos = new Float32Array(3 * 2000); trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3)); trailGeo.setDrawRange(0, 0);
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xfff27a })); scene.add(trail);
const aimGeo = new THREE.BufferGeometry(); aimGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * 64), 3));
const aimLine = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 2, gapSize: 1.5, transparent: true, opacity: 0.9 })); scene.add(aimLine);
const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 3, 32), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
ring.rotation.x = -Math.PI / 2; scene.add(ring);
const landDot = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.4, 24), new THREE.MeshBasicMaterial({ color: 0xff6b4a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
landDot.rotation.x = -Math.PI / 2; scene.add(landDot);

function disposeGroup(g) { g.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); }); scene.remove(g); }
function buildHole() {
  disposeGroup(holeGroup); holeGroup = new THREE.Group(); scene.add(holeGroup);
  const x0 = -130, x1 = 130, y0 = -40, y1 = H.L + 70, step = 2;
  const nx = Math.round((x1 - x0) / step), ny = Math.round((y1 - y0) / step);
  const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0, nx, ny); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (x0 + x1) / 2, y = -(pos.getZ(i)) + (y0 + y1) / 2;
    const s = surfaceAt(x, y); let h = heightAt(x, y);
    let c = SURF[s].col.slice();
    if (s === "water") { c = [0.55, 0.5, 0.42]; h = Math.min(h, -7); }
    else {
      const d = H.ocean * (x - cx(y)), off = coastOff(y);
      if (d > off - 6) c = [0.86, 0.8, 0.62]; else if (d > off - 12 && s === "rough") c = [0.5, 0.48, 0.4];
      if (s === "fairway" || s === "tee") { const st = Math.floor(y / 9) % 2 ? 1.07 : 0.95; c = c.map((v) => v * st); }
      if (s === "green") { const st = (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? 1.04 : 0.97; c = c.map((v) => v * st); }
      const n = 0.95 + 0.1 * Math.sin(x * 1.7 + y * 2.3) * Math.sin(x * 0.7 - y * 1.1); c = c.map((v) => v * n);
    }
    pos.setXYZ(i, x, h, -y); col.set(c, i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  holeGroup.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })));
  // 바다
  const wg = new THREE.PlaneGeometry(900, 1400, 60, 90); wg.rotateX(-Math.PI / 2);
  water = new THREE.Mesh(wg, new THREE.MeshPhongMaterial({ color: 0x2b7fb4, shininess: 80, transparent: true, opacity: 0.88, flatShading: true }));
  water.position.set(0, SEA, -H.L / 2); water.userData.base = wg.attributes.position.array.slice(); holeGroup.add(water);
  // 핀·깃발
  const p = pin(), ph = heightAt(p.x, p.y);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  pole.position.copy(W3(p.x, p.y, ph + 1.6)); holeGroup.add(pole);
  const fg = new THREE.PlaneGeometry(1.6, 1, 6, 1); fg.translate(0.8, 0, 0);
  flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: 0xe63946, side: THREE.DoubleSide })); flag.position.copy(W3(p.x, p.y, ph + 2.7)); flag.userData.base = fg.attributes.position.array.slice(); holeGroup.add(flag);
  const cup = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), new THREE.MeshBasicMaterial({ color: 0x111111 })); cup.rotation.x = -Math.PI / 2; cup.position.copy(W3(p.x, p.y, ph + 0.03)); holeGroup.add(cup);
  // 티 마커
  for (const s of [-3, 3]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshStandardMaterial({ color: 0x2255ff })); m.position.copy(W3(cx(0) + s, 1, heightAt(cx(0) + s, 1) + 0.3)); holeGroup.add(m); }
  // 나무(OB 쪽)
  const treeGeo = new THREE.ConeGeometry(2.4, 7, 7), trunkGeo = new THREE.CylinderGeometry(0.35, 0.45, 2);
  const tm = new THREE.MeshLambertMaterial({ color: 0x245c35 }), bm = new THREE.MeshLambertMaterial({ color: 0x6b4a2b });
  const trees = new THREE.InstancedMesh(treeGeo, tm, 220), trunks = new THREE.InstancedMesh(trunkGeo, bm, 220);
  let n = 0; const mtx = new THREE.Matrix4(); let sd = 7;
  const r = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let k = 0; k < 900 && n < 220; k++) {
    const y = -30 + r() * (H.L + 90), x = cx(y) - H.ocean * (fwHalf() + 30 + r() * 90);
    if (surfaceAt(x, y) === "water" || Math.hypot(x - p.x, y - p.y) < H.gr + 12) continue;
    const h = heightAt(x, y), sc = 0.7 + r() * 0.8;
    mtx.makeScale(sc, sc, sc).setPosition(x, h + 4.5 * sc, -y); trees.setMatrixAt(n, mtx);
    mtx.makeScale(sc, sc, sc).setPosition(x, h + 1 * sc, -y); trunks.setMatrixAt(n, mtx); n++;
  }
  trees.count = trunks.count = n; holeGroup.add(trees, trunks);
  // 등대
  if (H.light) {
    const ly = H.L * 0.92, lx = cx(ly) + H.ocean * (coastOff(ly) - 9), lh = heightAt(lx, ly);
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 16, 16), new THREE.MeshLambertMaterial({ color: 0xffffff })); body.position.y = 8;
    for (let k = 0; k < 3; k++) { const band = new THREE.Mesh(new THREE.CylinderGeometry(1.62 + (2 - k) * 0.27 + 0.02, 1.62 + (2 - k) * 0.27 + 0.27, 2.4, 16), new THREE.MeshLambertMaterial({ color: 0xd62828 })); band.position.y = 2 + k * 5.3; g.add(band); }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 2, 12), new THREE.MeshBasicMaterial({ color: 0xfff3a0 })); top.position.y = 17;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.7, 2, 12), new THREE.MeshLambertMaterial({ color: 0x333333 })); cap.position.y = 19;
    g.add(body, top, cap); g.position.set(lx, lh, -ly); holeGroup.add(g);
  }
  // 먼 섬
  const isl = new THREE.Mesh(new THREE.ConeGeometry(60, 26, 9), new THREE.MeshLambertMaterial({ color: 0x6d8f7a })); isl.position.set(H.ocean * 330, SEA - 2, -H.L * 0.7); holeGroup.add(isl);
}

/* ---------- 게임 상태 ---------- */
const G = {
  round: [], hi: 0, scores: [], phase: "menu", ball: { x: 0, y: 0 }, prev: null, stroke: 0, club: 0, power: 100, aim: 0,
  wind: { x: 0, y: 0 }, sim: null, shots: [], meter: 0, view: "back", lastLand: null, putts: 0, longest: 0, msgQ: null, caddie: null,
};
let designed = [];
const holeName = (h) => (h.ai && h.name) ? h.name : L().holes[h.id]?.name || h.name || "?";
const lieOf = (x, y) => { const s = surfaceAt(x, y); return G.stroke === 0 && s === "tee" ? "tee" : s; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angTo = (a, b) => Math.atan2(b.x - a.x, b.y - a.y);

function startHole(i) {
  G.hi = i; H = { ...G.round[i] }; H.bunkersXY = []; H.bunkersXY = bunkerList();
  G.ball = { x: cx(0), y: 0 }; G.prev = null; G.stroke = 0; G.shots = []; G.putts = 0; G.longest = 0; G.caddie = null; G.firstDrive = 0;
  const seed = (i + 1) * 9973 + H.L; const a = (seed % 628) / 100, sp = 1.5 + (seed % 55) / 10;
  G.wind = { x: Math.sin(a) * sp, y: Math.cos(a) * sp };
  buildHole(); buildMap();
  autoClub(); G.phase = "aim"; G.view = "back"; camSnap = true;
  $("#caddieTxt").className = "muted"; $("#caddieTxt").innerHTML = t("caddieEmpty"); $("#applyBtn").hidden = true;
  hud();
}
function autoClub() {
  const p = pin(), d = dist(G.ball, p), lie = lieOf(G.ball.x, G.ball.y);
  G.aim = angTo(G.ball, p);
  if (lie === "green" || (lie === "fringe" && d < 18)) { G.club = 7; G.power = clamp(Math.round((d / 25) * 100 * 1.05), 5, 100); return; }
  if (d > 30 && H.par >= 4 && G.stroke === 0) {
    G.club = 0; const target = Math.min(d, 230);
    if (H.dog) { const y = Math.min(H.L * 0.62, 215); const tp = { x: cx(y) - H.ocean * 3, y }; G.aim = angTo(G.ball, tp); G.power = clamp(Math.round((dist(G.ball, tp) / 230) * 100), 40, 100); return; }
    G.power = clamp(Math.round((target / 230) * 100), 30, 100); return;
  }
  let ci = 6; for (let k = 0; k < 7; k++) if (CLUBS[k].carry * liePen(lie, k) <= d * 1.02) { ci = k; break; }
  G.club = ci; G.power = clamp(Math.round((d / (CLUBS[ci].carry * liePen(lie, ci))) * 100), 20, 100);
}
function liePen(lie, ci) { return lie === "rough" ? 0.86 : lie === "sand" ? (CLUBS[ci]?.id === "SW" ? 0.92 : 0.7) : 1; }
const planDist = () => CLUBS[G.club].id === "PT" ? (G.power / 100) * 25 : CLUBS[G.club].carry * (G.power / 100) * liePen(lieOf(G.ball.x, G.ball.y), G.club);
const target = () => ({ x: G.ball.x + Math.sin(G.aim) * planDist(), y: G.ball.y + Math.cos(G.aim) * planDist() });

/* ---------- 물리 ---------- */
const V0 = {};
function flight(v0, angDeg, aim, curve, wind, from, maxT = 12) {
  const a = (angDeg * Math.PI) / 180;
  let p = { x: from.x, y: from.y, z: heightAt(from.x, from.y) + 0.05 };
  let v = { x: Math.sin(aim) * Math.cos(a) * v0, y: Math.cos(aim) * Math.cos(a) * v0, z: Math.sin(a) * v0 };
  const pts = [{ ...p }], dt = 1 / 120;
  for (let k = 0; k < maxT * 120; k++) {
    const rx = v.x - wind.x, ry = v.y - wind.y, rz = v.z, sp = Math.hypot(rx, ry, rz);
    const hs = Math.hypot(v.x, v.y) || 1;
    v.x += (-KD * sp * rx + (curve * 5.5 * v.y) / hs * (k < 360 ? 1 : 0.6)) * dt;
    v.y += (-KD * sp * ry - (curve * 5.5 * v.x) / hs * (k < 360 ? 1 : 0.6)) * dt;
    v.z += (-KD * sp * rz - GRAV + 0.012 * hs * Math.max(0, 1 - k / 400)) * dt;
    p = { x: p.x + v.x * dt, y: p.y + v.y * dt, z: p.z + v.z * dt };
    if (k % 2 === 0) pts.push({ ...p });
    if (k > 5 && p.z <= heightAt(p.x, p.y)) { p.z = heightAt(p.x, p.y); pts.push({ ...p }); return { p, v, pts }; }
  }
  return { p, v, pts };
}
function calibrate() {
  for (const c of CLUBS) {
    if (c.id === "PT") continue;
    let lo = 10, hi = 120; const save = H;
    H = { ...BUILTIN[0], flat: true, dog: 0, ocean: 1, cove: false, fw: 400, L: 2000, gr: 1, slope: [0, 0], bunkers: [] }; H.bunkersXY = [];
    for (let k = 0; k < 28; k++) { const m = (lo + hi) / 2; const r = flight(m, c.ang, 0, 0, { x: 0, y: 0 }, { x: 0, y: 0 }); const carry = r.p.y; if (carry < c.carry) lo = m; else hi = m; }
    H = save; V0[c.id] = (lo + hi) / 2;
  }
}
function predict() {
  const c = CLUBS[G.club];
  if (c.id === "PT") return { p: target(), pts: [] };
  const lie = lieOf(G.ball.x, G.ball.y);
  return flight(V0[c.id] * Math.sqrt(G.power / 100) * Math.sqrt(liePen(lie, G.club)), c.ang, G.aim, 0, G.wind, G.ball);
}

let roll = null;
function swing(acc) {
  if (G.phase !== "aim" && G.phase !== "swing") return;
  const c = CLUBS[G.club], lie = lieOf(G.ball.x, G.ball.y);
  G.prev = { ...G.ball }; G.stroke++;
  const shot = { club: c.id, power: Math.round(G.power), lie, acc: +acc.toFixed(2), from: { ...G.ball }, pts: [] };
  G.shots.push(shot);
  if (c.id === "PT") {
    G.putts++;
    const d = (G.power / 100) * 25, v0 = Math.sqrt(2 * SURF.green.mu * GRAV * d) * 1.02;
    const a = G.aim + acc * 0.05;
    roll = { x: G.ball.x, y: G.ball.y, vx: Math.sin(a) * v0, vy: Math.cos(a) * v0, t: 0 };
    G.phase = "roll"; sfx.hit(true);
  } else {
    let curve = acc * 1.25 + (lie === "rough" ? (Math.random() - 0.5) * 0.3 : 0);
    if (Math.abs(acc) < 0.12) curve *= 0.25;
    const v0 = V0[c.id] * Math.sqrt(G.power / 100) * Math.sqrt(liePen(lie, G.club));
    const f = flight(v0, c.ang, G.aim + acc * 0.025, curve, G.wind, G.ball);
    G.fly = { pts: f.pts, i: 0, t: 0, v: f.v, end: f.p };
    shot.pts = f.pts.filter((_, k) => k % 3 === 0).map((p) => [p.x, p.y]);
    G.phase = "flight"; sfx.hit(false);
  }
  trailN = 0; $("#meter").hidden = true; hud();
}
function land() {
  const f = G.fly, p = f.end, s = surfaceAt(p.x, p.y);
  const shot = G.shots[G.shots.length - 1];
  shot.carry = Math.round(dist(shot.from, p));
  if (s === "water") { penaltyWater(f.pts); return; }
  if (s === "ob") { penaltyOB(); return; }
  const S = SURF[s];
  if (s === "sand") sfx.sand(); else sfx.land();
  const k = (1 - S.f) * 0.9;
  roll = { x: p.x, y: p.y, vx: f.v.x * k, vy: f.v.y * k, t: 0, bounce: Math.abs(f.v.z) * S.e, z: 0 };
  if (CLUBS[G.club].ang > 30) { roll.vx *= 0.55; roll.vy *= 0.55; }
  G.phase = "roll";
}
function stepRoll(dt) {
  const r = roll; r.t += dt;
  const s = surfaceAt(r.x, r.y);
  if (s === "water") { penaltyWater([{ x: G.ball.x, y: G.ball.y }, { x: r.x, y: r.y }]); return; }
  if (s === "ob") { penaltyOB(); return; }
  r.z = r.z || 0; r.bounce = r.bounce || 0;
  const air = r.z > 0 || r.bounce > 0.6;
  if (air) { r.z += r.bounce * dt; r.bounce -= GRAV * dt; if (r.z <= 0) { r.z = 0; r.bounce = Math.abs(r.bounce) * 0.35; if (r.bounce < 0.6) r.bounce = 0; } }
  const mu = SURF[s].mu, e = 0.3;
  const gx = (heightAt(r.x + e, r.y) - heightAt(r.x - e, r.y)) / (2 * e), gy = (heightAt(r.x, r.y + e) - heightAt(r.x, r.y - e)) / (2 * e);
  let vx = r.vx, vy = r.vy;
  if (!air) {
    vx += -GRAV * gx * 0.9 * dt; vy += -GRAV * gy * 0.9 * dt;
    const sp = Math.hypot(vx, vy), fr = mu * GRAV * dt;
    if (sp <= fr) {
      if (GRAV * 0.9 * Math.hypot(gx, gy) <= mu * GRAV * 1.05 || r.t > 20) { stop(r.x, r.y); return; }
      vx = vy = 0;
    } else { vx -= (vx / sp) * fr; vy -= (vy / sp) * fr; }
  }
  r.vx = vx; r.vy = vy; r.x += vx * dt; r.y += vy * dt;
  const p = pin(), d = Math.hypot(r.x - p.x, r.y - p.y), sp = Math.hypot(vx, vy);
  if (d < 0.24 && sp < 1.9 && !air) { holed(); return; }
  if (d < 0.24 && sp < 3) { r.vx *= 0.6; r.vy *= 0.6; }
  if (r.t > 25) stop(r.x, r.y);
}
function stop(x, y) {
  const shot = G.shots[G.shots.length - 1];
  shot.to = { x, y }; shot.total = Math.round(dist(shot.from, { x, y }));
  if (shot.club === "D" || shot.club === "W3") G.longest = Math.max(G.longest, shot.total);
  G.ball = { x, y }; roll = null;
  const s = surfaceAt(x, y);
  if (shot.club !== "PT") {
    if (s === "green") pop(t("onGreen")); else if (s === "sand") pop(t("sandMsg"));
    else if (shot.total > 200 || (s === "fairway" && shot.total > 120)) pop(t("nice"));
    toast(t("carry", { c: shot.carry ?? shot.total, r: Math.max(0, shot.total - (shot.carry ?? shot.total)) }));
  }
  G.phase = "aim"; autoClub(); G.caddie = null; $("#applyBtn").hidden = true; hud();
}
function penaltyWater(pts) {
  sfx.splash(); pop(t("splash")); G.stroke++;
  let drop = G.prev;
  for (let k = pts.length - 1; k >= 0; k--) { const q = pts[k]; if (surfaceAt(q.x, q.y) !== "water" && surfaceAt(q.x, q.y) !== "ob") { drop = { x: q.x, y: q.y }; break; } }
  // 해안선에서 페어웨이 쪽으로 4m
  for (let k = 0; k < 30 && surfaceAt(drop.x, drop.y) === "water"; k++) drop.x -= H.ocean * 2;
  drop.x -= H.ocean * 4;
  const shot = G.shots[G.shots.length - 1]; shot.penalty = "water";
  G.fly = null; roll = null; setTimeout(() => stop(drop.x, drop.y), 900); G.phase = "wait";
}
function penaltyOB() {
  pop(t("obMsg")); G.stroke++; sfx.land();
  const shot = G.shots[G.shots.length - 1]; shot.penalty = "ob";
  G.fly = null; roll = null; const p = G.prev; setTimeout(() => stop(p.x, p.y), 900); G.phase = "wait";
}
function holed() {
  const p = pin(); roll = null; G.ball = { ...p };
  const shot = G.shots[G.shots.length - 1]; shot.to = { ...p }; shot.total = Math.round(dist(shot.from, p)); shot.holed = true;
  sfx.cup(); pop(t("inHole"));
  G.phase = "done"; G.scores[G.hi] = G.stroke;
  setTimeout(showEnd, 1600);
}
const resultName = (diff, strokes) => strokes === 1 ? (state.lang === "ko" ? "홀인원! 🎉" : "Hole in one! 🎉") : (L().results[String(diff)] ?? t("over", { n: diff }));

/* ---------- 카메라 ---------- */
let camSnap = true; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function updateCamera(dt) {
  let pos, look;
  const b = ballWorld();
  if (G.view === "top" && (G.phase === "aim" || G.phase === "swing")) {
    const midY = H.L / 2; pos = new THREE.Vector3(cx(midY), H.L * 0.95 + 60, -midY + 40); look = new THREE.Vector3(cx(midY), 0, -midY);
  } else if (G.phase === "flight" || G.phase === "roll" || G.phase === "wait") {
    const dir = new THREE.Vector3(Math.sin(G.aim), 0, -Math.cos(G.aim));
    const far = CLUBS[G.club].id === "PT" ? 6 : 26;
    pos = b.clone().addScaledVector(dir, -far).add(new THREE.Vector3(0, CLUBS[G.club].id === "PT" ? 3 : 9, 0));
    look = b.clone().addScaledVector(dir, 14);
  } else {
    const tg = target(), dir = new THREE.Vector3(Math.sin(G.aim), 0, -Math.cos(G.aim));
    const putt = CLUBS[G.club].id === "PT", d = planDist();
    pos = b.clone().addScaledVector(dir, putt ? -7 : -10).add(new THREE.Vector3(0, putt ? 3.2 : 4.5, 0));
    look = putt ? W3(tg.x, tg.y, heightAt(tg.x, tg.y)).lerp(b, 0.2) : b.clone().addScaledVector(dir, Math.min(25, d * 0.5));
  }
  const k = camSnap ? 1 : 1 - Math.exp(-dt * (G.phase === "flight" ? 5 : 2.6));
  camPos.lerp(pos, k); camLook.lerp(look, k); camSnap = false;
  const minH = heightAt(camPos.x, -camPos.z) + 1.5; if (camPos.y < minH) camPos.y = minH;
  camera.position.copy(camPos); camera.lookAt(camLook);
}
function ballWorld() {
  if (G.phase === "flight" && G.fly) { const q = G.fly.pts[Math.min(G.fly.i, G.fly.pts.length - 1)]; return W3(q.x, q.y, q.z + 0.45); }
  if (roll) return W3(roll.x, roll.y, heightAt(roll.x, roll.y) + 0.45 + (roll.z || 0));
  return W3(G.ball.x, G.ball.y, heightAt(G.ball.x, G.ball.y) + 0.45);
}

/* ---------- 2D 플래너 ---------- */
const mapC = $("#map"), mctx = mapC.getContext("2d"), mapImg = document.createElement("canvas");
let MV = { s: 1, ox: 0, oy: 0, x0: -100, y0: -20 };
function buildMap() {
  const Wc = mapC.width, Hc = mapC.height;
  const xs = [], ys = [-20, H.L + 25];
  for (let y = 0; y <= H.L; y += 10) xs.push(cx(y));
  const xmin = Math.min(...xs) - 70, xmax = Math.max(...xs) + 70;
  MV.s = Math.min(Wc / (xmax - xmin), Hc / (ys[1] - ys[0])); MV.x0 = xmin; MV.y0 = ys[0];
  MV.ox = (Wc - (xmax - xmin) * MV.s) / 2; MV.oy = (Hc - (ys[1] - ys[0]) * MV.s) / 2;
  mapImg.width = Wc; mapImg.height = Hc; const c = mapImg.getContext("2d"), img = c.createImageData(Wc, Hc);
  for (let py = 0; py < Hc; py++) for (let px = 0; px < Wc; px++) {
    const w = fromMap(px, py), s = surfaceAt(w.x, w.y); let col = SURF[s].col;
    if (s === "fairway" && Math.floor(w.y / 9) % 2) col = col.map((v) => v * 1.08);
    const i = (py * Wc + px) * 4; img.data[i] = col[0] * 255; img.data[i + 1] = col[1] * 255; img.data[i + 2] = col[2] * 255; img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}
const toMap = (x, y) => [MV.ox + (x - MV.x0) * MV.s, mapC.height - (MV.oy + (y - MV.y0) * MV.s)];
const fromMap = (px, py) => ({ x: MV.x0 + (px - MV.ox) / MV.s, y: MV.y0 + (mapC.height - py - MV.oy) / MV.s });
function drawMap() {
  if (!H) return;
  mctx.drawImage(mapImg, 0, 0);
  // 지난 샷
  mctx.lineWidth = 2; mctx.strokeStyle = "rgba(255,255,255,.9)";
  for (const s of G.shots) { mctx.beginPath(); const a = toMap(s.from.x, s.from.y); mctx.moveTo(a[0], a[1]); for (const q of s.pts) { const m = toMap(q[0], q[1]); mctx.lineTo(m[0], m[1]); } if (s.to) { const m = toMap(s.to.x, s.to.y); mctx.lineTo(m[0], m[1]); } mctx.stroke(); }
  const p = pin(), pm = toMap(p.x, p.y);
  mctx.fillStyle = "#fff"; mctx.fillRect(pm[0] - 1, pm[1] - 12, 2, 12); mctx.fillStyle = "#e63946"; mctx.fillRect(pm[0] + 1, pm[1] - 12, 7, 5);
  const bm = toMap(G.ball.x, G.ball.y);
  if (G.phase === "aim" || G.phase === "swing") {
    const tg = target(), tm = toMap(tg.x, tg.y);
    mctx.setLineDash([4, 4]); mctx.strokeStyle = "#ffe14d"; mctx.lineWidth = 2; mctx.beginPath(); mctx.moveTo(bm[0], bm[1]); mctx.lineTo(tm[0], tm[1]); mctx.stroke(); mctx.setLineDash([]);
    // 분산 타원
    const spread = CLUBS[G.club].id === "PT" ? 1 : planDist() * (lieOf(G.ball.x, G.ball.y) === "rough" ? 0.11 : 0.07);
    mctx.save(); mctx.translate(tm[0], tm[1]); mctx.rotate(G.aim); mctx.strokeStyle = "rgba(255,225,77,.9)"; mctx.fillStyle = "rgba(255,225,77,.18)";
    mctx.beginPath(); mctx.ellipse(0, 0, Math.max(3, spread * MV.s), Math.max(3, spread * 0.6 * MV.s), 0, 0, 7); mctx.fill(); mctx.stroke(); mctx.restore();
    if (G.sim?.p) { const lm = toMap(G.sim.p.x, G.sim.p.y); mctx.fillStyle = "#ff6b4a"; mctx.beginPath(); mctx.arc(lm[0], lm[1], 3.5, 0, 7); mctx.fill(); }
  }
  if (roll || G.fly) { const b = ballWorld(); const m = toMap(b.x, -b.z); mctx.fillStyle = "#fff"; mctx.beginPath(); mctx.arc(m[0], m[1], 4, 0, 7); mctx.fill(); }
  mctx.fillStyle = "#fff"; mctx.strokeStyle = "#000"; mctx.lineWidth = 1.5; mctx.beginPath(); mctx.arc(bm[0], bm[1], 4, 0, 7); mctx.fill(); mctx.stroke();
  // 바람
  const ws = Math.hypot(G.wind.x, G.wind.y), wa = Math.atan2(G.wind.x, G.wind.y);
  mctx.save(); mctx.translate(30, 30); mctx.fillStyle = "rgba(15,61,46,.8)"; mctx.beginPath(); mctx.arc(0, 0, 22, 0, 7); mctx.fill();
  mctx.rotate(wa); mctx.strokeStyle = "#7fd3ff"; mctx.lineWidth = 3; mctx.beginPath(); mctx.moveTo(0, 12); mctx.lineTo(0, -12); mctx.lineTo(-5, -5); mctx.moveTo(0, -12); mctx.lineTo(5, -5); mctx.stroke(); mctx.restore();
  mctx.fillStyle = "#fff"; mctx.font = "700 11px system-ui"; mctx.textAlign = "center"; mctx.fillText(ws.toFixed(1) + "m/s", 30, 64); mctx.textAlign = "left";
}
function mapPick(e) {
  if (G.phase !== "aim") return;
  const r = mapC.getBoundingClientRect();
  const w = fromMap(((e.clientX - r.left) / r.width) * mapC.width, ((e.clientY - r.top) / r.height) * mapC.height);
  setTargetPoint(w);
}
function setTargetPoint(w) {
  const d = dist(G.ball, w), lie = lieOf(G.ball.x, G.ball.y);
  G.aim = angTo(G.ball, w);
  if (lie === "green" || (lie === "fringe" && d < 18)) { G.club = 7; G.power = clamp(Math.round((d / 25) * 100), 3, 100); }
  else {
    let ci = 6; for (let k = 0; k < 7; k++) if (CLUBS[k].carry * liePen(lie, k) <= d * 1.04) { ci = Math.max(0, k - (CLUBS[k].carry * liePen(lie, k) < d * 0.92 ? 1 : 0)); break; }
    if (G.stroke === 0 && H.par === 3) ci = Math.max(ci, 1);
    G.club = ci; G.power = clamp(Math.round((d / (CLUBS[ci].carry * liePen(lie, ci))) * 100), 15, 100);
  }
  sfx.click(); hud();
}
mapC.addEventListener("pointerdown", (e) => { mapPick(e); mapC.setPointerCapture(e.pointerId); mapC._drag = true; });
mapC.addEventListener("pointermove", (e) => { if (mapC._drag) mapPick(e); });
mapC.addEventListener("pointerup", () => (mapC._drag = false));

/* ---------- AI 캐디 ---------- */
const CADDIE_SCHEMA = {
  type: "OBJECT",
  properties: {
    club: { type: "STRING", enum: CLUBS.map((c) => c.id) },
    powerPct: { type: "INTEGER", description: "스윙 힘 10~100(퍼터는 100%=25m 굴림)" },
    aimOffsetM: { type: "NUMBER", description: "핀 방향 기준 좌우 조준 보정(m). 음수=왼쪽, 양수=오른쪽" },
    shape: { type: "STRING", enum: ["straight", "draw", "fade"] },
    advice: { type: "STRING", description: "캐디의 조언 2문장" },
    risk: { type: "STRING", description: "가장 큰 위험 한 줄" },
  },
  required: ["club", "powerPct", "aimOffsetM", "shape", "advice", "risk"],
};
function situation() {
  const p = pin(), d = dist(G.ball, p), a = angTo(G.ball, p);
  const along = G.wind.x * Math.sin(a) + G.wind.y * Math.cos(a), cross = G.wind.x * Math.cos(a) - G.wind.y * Math.sin(a);
  const line = [];
  for (let k = 20; k < d; k += 20) { const q = { x: G.ball.x + Math.sin(a) * k, y: G.ball.y + Math.cos(a) * k }; line.push(`${k}m:${surfaceAt(q.x, q.y)}`); }
  const rel = (q) => { const dx = q.x - G.ball.x, dy = q.y - G.ball.y; return { forwardM: Math.round(dx * Math.sin(a) + dy * Math.cos(a)), rightM: Math.round(dx * Math.cos(a) - dy * Math.sin(a)) }; };
  const coast = []; for (let k = 40; k < d + 20; k += 40) { const q = { x: G.ball.x + Math.sin(a) * k, y: G.ball.y + Math.cos(a) * k }; const off = coastOff(q.y) - H.ocean * (q.x - cx(q.y)); coast.push({ forwardM: k, seaSide: H.ocean > 0 ? "right" : "left", distanceToSeaM: Math.round(off) }); }
  return {
    hole: holeName(H), par: H.par, stroke: G.stroke + 1, lie: lieOf(G.ball.x, G.ball.y), distanceToPinM: Math.round(d),
    wind: { speedMps: +Math.hypot(G.wind.x, G.wind.y).toFixed(1), headwindMps: +(-along).toFixed(1), crossFromLeftMps: +cross.toFixed(1) },
    surfacesOnLine: line, sea: coast, bunkers: H.bunkersXY.map(rel).filter((b) => b.forwardM > 0),
    greenSlopePct: H.slope, clubsCarryM: Object.fromEntries(CLUBS.map((c, i) => [c.id, Math.round(c.carry * liePen(lieOf(G.ball.x, G.ball.y), i))])),
  };
}
async function askCaddie() {
  if (G.phase !== "aim") return;
  const box = $("#caddieTxt");
  let r;
  if (DEMO || !state.key) {
    if (!DEMO) { toast(t("needKey")); openKey(); return; }
    const lie = lieOf(G.ball.x, G.ball.y), D = L().demoCaddie;
    r = lie === "green" || lie === "fringe" ? D[2] : G.stroke === 0 ? (H.par === 5 ? D[3] : H.par === 3 ? { ...D[1], club: "I5", powerPct: Math.round(clamp(dist(G.ball, pin()) / 172 * 100 + 6, 50, 100)) } : D[0]) : D[1];
    if (lie === "green" || lie === "fringe") r = { ...r, powerPct: clamp(Math.round(dist(G.ball, pin()) / 25 * 100 * 1.08), 3, 100) };
    else if (G.stroke > 0) { const d = dist(G.ball, pin()); let ci = 6; for (let k = 0; k < 7; k++) if (CLUBS[k].carry * liePen(lie, k) <= d * 1.08) { ci = k; break; } r = { ...r, club: CLUBS[ci].id, powerPct: clamp(Math.round(d / (CLUBS[ci].carry * liePen(lie, ci)) * 100 + 4), 20, 100) }; }
    r.demo = true;
  } else {
    $("#askBtn").disabled = true; box.className = "muted"; box.textContent = t("asking");
    try {
      r = await gemini(`당신은 해안 링크스 코스의 노련한 캐디입니다. 아래 상황(JSON)을 보고 이번 샷의 클럽·힘·조준을 추천하세요.
- 거리는 미터. clubsCarryM은 현재 라이를 반영한 100% 캐리 거리, 힘은 비례합니다.
- 맞바람(headwindMps>0)이면 거리가 줄고, crossFromLeftMps>0이면 공이 오른쪽으로 밀립니다(반대로 조준 보정).
- 바다(sea.distanceToSeaM이 작을수록 위험)와 벙커를 피하는 현실적인 공략을 고르세요. 퍼터(PT)는 100%=25m 굴림.
- advice와 risk는 ${t("lang")}로, 짧고 구체적으로.
상황: ${JSON.stringify(situation())}`, CADDIE_SCHEMA, 0.5);
    } catch (e) { box.textContent = `${t("fail")}: ${e.message}`; $("#askBtn").disabled = false; return; }
    $("#askBtn").disabled = false;
  }
  G.caddie = r;
  const ci = Math.max(0, CLUBS.findIndex((c) => c.id === r.club));
  const off = +r.aimOffsetM || 0;
  box.className = ""; box.innerHTML = `<div class="rec"><em>${esc(L().clubs[CLUBS[ci].id])}</em><em>${clamp(+r.powerPct || 80, 3, 100)}%</em><em>${off < -0.5 ? t("aimL", { m: Math.abs(off).toFixed(0) }) : off > 0.5 ? t("aimR", { m: off.toFixed(0) }) : t("aimC")}</em>${r.demo ? `<em>${t("srcDemoAI")}</em>` : ""}</div>${esc(r.advice)}<br><small>⚠️ ${esc(r.risk)}</small>`;
  $("#applyBtn").hidden = false;
}
function applyCaddie() {
  const r = G.caddie; if (!r || G.phase !== "aim") return;
  G.club = Math.max(0, CLUBS.findIndex((c) => c.id === r.club)); G.power = clamp(Math.round(+r.powerPct || 80), 3, 100);
  const d = planDist(), base = angTo(G.ball, pin());
  G.aim = base + Math.atan2(+r.aimOffsetM || 0, Math.max(d, 5));
  sfx.click(); hud();
}

/* ---------- 홀 설계 ---------- */
const HOLE_SCHEMA = {
  type: "OBJECT",
  properties: {
    name: { type: "STRING", description: "가상의 홀 이름(실존 골프장 이름 금지)" },
    par: { type: "INTEGER", description: "3, 4, 5" },
    lengthM: { type: "INTEGER", description: "파3 120~190, 파4 300~420, 파5 440~520" },
    doglegM: { type: "INTEGER", description: "-50~50, 양수=오른쪽으로 꺾임" },
    fairwayWidthM: { type: "INTEGER", description: "24~44 (파3은 0)" },
    oceanSide: { type: "STRING", enum: ["left", "right"] },
    carryOverCove: { type: "BOOLEAN", description: "티샷이 만(바다)을 넘겨야 하는지(주로 파3)" },
    lighthouse: { type: "BOOLEAN" },
    greenRadiusM: { type: "INTEGER", description: "11~17" },
    greenSlopePct: { type: "ARRAY", items: { type: "NUMBER" }, description: "[좌우, 앞뒤] 각 -1.2~1.2" },
    bunkers: { type: "ARRAY", items: { type: "OBJECT", properties: { along: { type: "NUMBER", description: "0~1.03 홀 길이 비율" }, side: { type: "NUMBER", description: "-1.6~1.6 페어웨이 반폭 기준 좌우" }, radiusM: { type: "NUMBER", description: "4~11" } }, required: ["along", "side", "radiusM"] } },
    description: { type: "STRING", description: "홀 소개 1~2문장" },
  },
  required: ["name", "par", "lengthM", "doglegM", "fairwayWidthM", "oceanSide", "carryOverCove", "lighthouse", "greenRadiusM", "greenSlopePct", "bunkers", "description"],
};
async function designHole() {
  if (DEMO) { addDesigned({ ...DEMO_AI, name: L().holes.ai.name, desc: L().holes.ai.desc }, true); return; }
  if (!state.key) { toast(t("needKey")); openKey(); return; }
  const btn = $("#designBtn"); btn.disabled = true; $("#designTxt").textContent = t("designing");
  try {
    const theme = $("#themeIn").value.trim() || (state.lang === "ko" ? "바닷바람이 센 해안 절벽 홀" : "a windy seaside cliff hole");
    const r = await gemini(`당신은 골프 코스 설계가입니다. 가상의 해안 골프장 '${state.lang === "ko" ? "해무곶 링크스" : "Seafog Cape Links"}'에 들어갈 새 홀 하나를 설계하세요.
콘셉트: "${theme}". 실존 골프장·브랜드 이름은 쓰지 마세요. 플레이 가능하고 공정한 홀이어야 합니다(티 앞 30m와 그린 위에는 벙커 금지).
name과 description은 ${t("lang")}로.`, HOLE_SCHEMA, 0.9);
    const par = clamp(Math.round(r.par) || 4, 3, 5);
    const Lm = clamp(Math.round(r.lengthM) || 360, par === 3 ? 110 : par === 4 ? 280 : 430, par === 3 ? 200 : par === 4 ? 430 : 530);
    const h = {
      id: "ai" + designed.length, ai: true, name: String(r.name || "AI Hole").slice(0, 30), desc: r.description, par, L: Lm,
      dog: par === 3 ? 0 : clamp(Math.round(r.doglegM) || 0, -50, 50), d0: 0.4, d1: 0.8, fw: par === 3 ? 0 : clamp(Math.round(r.fairwayWidthM) || 32, 24, 44),
      ocean: r.oceanSide === "left" ? -1 : 1, cove: !!r.carryOverCove && par === 3, light: !!r.lighthouse, gr: clamp(Math.round(r.greenRadiusM) || 14, 11, 17),
      slope: [clamp(+r.greenSlopePct?.[0] || 0, -1.2, 1.2), clamp(+r.greenSlopePct?.[1] || 0, -1.2, 1.2)],
      bunkers: (r.bunkers || []).slice(0, 6).map((b) => ({ t: clamp(+b.along || 0.5, 0.15, 1.03), s: clamp(+b.side || 1, -1.6, 1.6), r: clamp(+b.radiusM || 6, 4, 11) })),
    };
    addDesigned(h, false);
  } catch (e) { toast(`${t("fail")}: ${e.message}`); $("#designTxt").textContent = ""; }
  btn.disabled = false;
}
function addDesigned(h, demo) {
  if (designed.some((d) => d.id === h.id)) designed = designed.filter((d) => d.id !== h.id);
  designed.push(h); h.demo = demo;
  $("#designTxt").innerHTML = `<b>${esc(h.name)}</b> · PAR ${h.par} · ${h.L}m — ${esc(h.desc || "")}`;
  $("#srcTag").textContent = demo ? t("srcDemoAI") : t("srcAI");
  toast(t("designed", { n: h.name })); renderHoles();
}

/* ---------- 홀 종료·리뷰 ---------- */
function showEnd() {
  const diff = G.stroke - H.par;
  $("#endTitle").textContent = resultName(diff, G.stroke);
  $("#endKpis").innerHTML = [[t("kStrokes"), G.stroke], [t("kPar"), H.par], [t("kLongest"), (G.longest || G.shots[0]?.total || 0) + "m"], [t("kPutts"), G.putts]].map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${v}</b></div>`).join("");
  scoreTable();
  $("#review").className = "muted"; $("#review").innerHTML = t("reviewEmpty");
  const last = G.hi >= G.round.length - 1;
  $("#nextBtn").textContent = last ? t("finish") : t("next");
  $("#endScr").hidden = false; $("#ctrl").classList.add("off");
}
function scoreTable() {
  const tot = G.scores.reduce((a, b) => a + (b || 0), 0), par = G.round.slice(0, G.scores.length).reduce((a, h) => a + h.par, 0);
  $("#scoreTbl").innerHTML = `<tr><th>${t("tHole")}</th>${G.round.map((_, i) => `<th>${i + 1}</th>`).join("")}<th>${t("tTotal")}</th></tr>
  <tr><td>${t("tPar")}</td>${G.round.map((h) => `<td>${h.par}</td>`).join("")}<td>${G.round.reduce((a, h) => a + h.par, 0)}</td></tr>
  <tr><td><b>${t("tScore")}</b></td>${G.round.map((_, i) => `<td><b>${G.scores[i] ?? "-"}</b></td>`).join("")}<td><b>${tot}</b> (${tot - par >= 0 ? "+" : ""}${tot - par})</td></tr>`;
}
function holeSummary() {
  return { hole: holeName(H), par: H.par, lengthM: H.L, strokes: G.stroke, result: resultName(G.stroke - H.par, G.stroke), putts: G.putts,
    wind: { speedMps: +Math.hypot(G.wind.x, G.wind.y).toFixed(1) },
    shots: G.shots.map((s, i) => ({ n: i + 1, club: s.club, powerPct: s.power, lie: s.lie, timing: s.acc, carryM: s.carry, totalM: s.total, penalty: s.penalty || null, endLie: s.to ? surfaceAt(s.to.x, s.to.y) : null })) };
}
async function genReview() {
  const box = $("#review"), s = holeSummary();
  if (DEMO || !state.key) {
    if (!DEMO) { toast(t("needKey")); openKey(); return; }
    box.className = ""; box.innerHTML = esc(t("demoReview", { hole: s.hole, res: s.result, s: s.strokes, p: s.putts, d: G.shots[0]?.total || 0 })).replace(/\n/g, "<br>"); return;
  }
  $("#reviewBtn").disabled = true; box.className = "muted"; box.textContent = t("reviewing");
  try {
    const text = await gemini(`당신은 다정하지만 정확한 골프 캐디입니다. 아래 홀 기록(JSON)을 보고 ${t("lang")}로 리뷰하세요.
형식: 마크다운 없이 짧은 문단 3개 — ① 한 줄 총평 ② 샷 하나하나에 대한 짧은 코멘트(클럽 선택·타이밍(timing은 0이 완벽, 음수=당김, 양수=밀림)·라이 반영, 숫자 인용) ③ 다음 홀에서 바로 쓸 팁 3가지.
기록: ${JSON.stringify(s)}`, null, 0.7);
    box.className = ""; box.innerHTML = esc(text).replace(/\n/g, "<br>");
  } catch (e) { box.textContent = `${t("fail")}: ${e.message}`; }
  $("#reviewBtn").disabled = false;
}

/* ---------- HUD ---------- */
function hud() {
  if (!H) return;
  $("#hName").textContent = `${t("holeN", { n: G.hi + 1 })} · ${holeName(H)}`;
  $("#hPar").textContent = t("par", { n: H.par }) + " · " + H.L + "m";
  $("#hStroke").textContent = G.stroke + (G.phase === "aim" ? 1 : 0);
  $("#hDist").textContent = Math.round(dist(G.ball, pin())) + "m";
  $("#hLie").textContent = L().lies[lieOf(G.ball.x, G.ball.y)] || "-";
  const ws = Math.hypot(G.wind.x, G.wind.y);
  $("#windV").textContent = ws.toFixed(1) + t("mps");
  $("#windArrow").style.transform = `rotate(${(Math.atan2(G.wind.x, G.wind.y) - G.aim) * 180 / Math.PI}deg)`;
  const tot = G.scores.reduce((a, b) => a + (b || 0), 0);
  $("#hTotal").textContent = G.scores.length ? `${t("tTotal")} ${tot}` : "";
  const c = CLUBS[G.club];
  $("#clubV").textContent = L().clubs[c.id]; $("#carryV").textContent = Math.round(planDist()) + "m";
  $("#powBar").style.width = G.power + "%"; $("#powV").textContent = Math.round(G.power) + "%";
  $("#ctrl").classList.toggle("off", G.phase !== "aim" && G.phase !== "swing");
  $("#viewBtn").textContent = G.view === "top" ? t("viewBack") : t("viewTop");
  G.sim = predict();
}

/* ---------- 입력 ---------- */
const keys = new Set();
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input,select,dialog")) return;
  if (G.phase === "menu" || !H) return;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) e.preventDefault();
  if (e.repeat && e.code !== "ArrowLeft" && e.code !== "ArrowRight" && e.code !== "KeyQ" && e.code !== "KeyE") return;
  keys.add(e.code);
  if (e.code === "Space") pressSwing();
  if (G.phase !== "aim") return;
  if (e.code === "ArrowUp") { G.club = Math.max(0, G.club - 1); sfx.click(); hud(); }
  if (e.code === "ArrowDown") { G.club = Math.min(CLUBS.length - 1, G.club + 1); sfx.click(); hud(); }
  if (e.code === "KeyV") toggleView();
  if (e.code === "KeyC") askCaddie();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
function pressSwing() {
  if (G.phase === "aim") { G.phase = "swing"; G.meter = 0; $("#meter").hidden = false; G.view = "back"; sfx.tick(); hud(); }
  else if (G.phase === "swing") { swing(needlePos()); }
}
const needlePos = () => -Math.cos(G.meter * Math.PI * 1.6);
function toggleView() { G.view = G.view === "top" ? "back" : "top"; hud(); }
document.querySelectorAll("[data-a]").forEach((b) => {
  const a = b.dataset.a;
  const once = () => {
    if (G.phase !== "aim") return;
    if (a === "club-") G.club = Math.max(0, G.club - 1);
    if (a === "club+") G.club = Math.min(CLUBS.length - 1, G.club + 1);
    sfx.click(); hud();
  };
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); if (a.startsWith("club")) once(); else keys.add(a); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => keys.delete(a));
});
$("#swingBtn").onclick = pressSwing;
$("#viewBtn").onclick = toggleView;
$("#askBtn").onclick = askCaddie;
$("#applyBtn").onclick = applyCaddie;

/* ---------- 메뉴 ---------- */
function holeThumb(h, cv) {
  const save = H; H = { ...h }; H.bunkersXY = bunkerList();
  const c = cv.getContext("2d"), W = cv.width, Hh = cv.height, img = c.createImageData(W, Hh);
  const xmin = -90, xmax = 90, ymin = -20, ymax = h.L + 25;
  for (let py = 0; py < Hh; py++) for (let px = 0; px < W; px++) {
    const x = xmin + (px / W) * (xmax - xmin), y = ymax - (py / Hh) * (ymax - ymin), col = SURF[surfaceAt(x, y)].col, i = (py * W + px) * 4;
    img.data[i] = col[0] * 255; img.data[i + 1] = col[1] * 255; img.data[i + 2] = col[2] * 255; img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0); H = save;
}
function roundHoles() { return [...BUILTIN, ...designed]; }
function renderHoles() {
  const list = roundHoles();
  $("#holes").innerHTML = list.map((h, i) => `<div class="hole ${h.ai ? "ai" : ""}"><canvas width="44" height="88"></canvas><div><b>${i + 1}. ${esc(holeName(h))}</b><small>PAR ${h.par} · ${h.L}m</small><small>${esc(h.ai ? h.desc || "" : L().holes[h.id].desc)}</small></div></div>`).join("");
  $("#holes").querySelectorAll("canvas").forEach((cv, i) => holeThumb(list[i], cv));
  $("#holes").style.gridTemplateColumns = `repeat(${Math.min(list.length, innerWidth < 760 ? 1 : 3)},1fr)`;
}
function startRound() {
  ac(); G.round = roundHoles(); G.scores = [];
  $("#startScr").hidden = true; $("#endScr").hidden = true; $("#hud").hidden = false;
  startHole(0);
}
$("#startBtn").onclick = startRound;
$("#designBtn").onclick = designHole;
$("#reviewBtn").onclick = genReview;
$("#nextBtn").onclick = () => {
  if (G.hi >= G.round.length - 1) { const tot = G.scores.reduce((a, b) => a + b, 0), par = G.round.reduce((a, h) => a + h.par, 0); toast(t("roundDone", { s: tot, d: (tot - par >= 0 ? "+" : "") + (tot - par) })); $("#endScr").hidden = true; $("#hud").hidden = true; $("#startScr").hidden = false; G.phase = "menu"; return; }
  $("#endScr").hidden = true; startHole(G.hi + 1);
};
$("#menuBtn").onclick = () => { $("#endScr").hidden = true; $("#hud").hidden = true; $("#startScr").hidden = false; G.phase = "menu"; };

function applyLang() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#soundBtn").textContent = state.sound ? "🔊" : "🔇";
  $("#srcTag").textContent = designed.length ? (designed.at(-1).demo ? t("srcDemoAI") : t("srcAI")) : t("srcBase");
  renderHoles(); if (G.phase !== "menu") hud();
}

/* ---------- API 키 ---------- */
function openKey() {
  $("#keyIn").value = state.key;
  const known = MODELS.includes(state.model);
  $("#modelSel").value = known ? state.model : "custom"; $("#modelCustom").hidden = known; $("#modelCustom").value = known ? "" : state.model;
  $("#keyDlg").showModal();
}
$("#modelSel").onchange = () => { $("#modelCustom").hidden = $("#modelSel").value !== "custom"; };
$("#keyBtn").onclick = openKey;
$("#keySave").onclick = () => {
  state.key = $("#keyIn").value.trim();
  const v = $("#modelSel").value; state.model = v === "custom" ? $("#modelCustom").value.trim() || "gemini-4-neon" : v;
  localStorage.setItem("golf.key", state.key); localStorage.setItem("golf.model", state.model); toast(t("saved"));
};
$("#langBtn").onclick = () => { state.lang = state.lang === "ko" ? "en" : "ko"; localStorage.setItem("golf.lang", state.lang); applyLang(); };
$("#soundBtn").onclick = () => { state.sound = !state.sound; localStorage.setItem("golf.sound", state.sound ? "on" : "off"); applyLang(); };

/* ---------- 루프 ---------- */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 68 : 55; camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
let last = performance.now(), clock = 0, trailN = 0;
function loop(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000); last = ts; clock += dt;
  if (H && G.phase !== "menu") {
    if (G.phase === "aim") {
      let ch = false;
      if (keys.has("ArrowLeft") || keys.has("aimL")) { G.aim -= dt * 0.35; ch = true; }
      if (keys.has("ArrowRight") || keys.has("aimR")) { G.aim += dt * 0.35; ch = true; }
      if (keys.has("KeyE") || keys.has("pow+")) { G.power = Math.min(100, G.power + dt * 40); ch = true; }
      if (keys.has("KeyQ") || keys.has("pow-")) { G.power = Math.max(3, G.power - dt * 40); ch = true; }
      if (ch) hud();
    }
    if (G.phase === "swing") {
      G.meter += dt; const n = needlePos();
      $("#needle").style.left = `calc(${50 + n * 48}% - 2px)`;
      if (G.meter > 3.2) swing(n);
    }
    if (G.phase === "flight" && G.fly) {
      G.fly.t += dt; G.fly.i = Math.floor(G.fly.t * 60);
      const n = Math.min(G.fly.i, G.fly.pts.length - 1);
      while (trailN <= n && trailN < 2000) { const q = G.fly.pts[trailN]; trailPos.set([q.x, q.z + 0.45, -q.y], trailN * 3); trailN++; }
      trailGeo.setDrawRange(0, trailN); trailGeo.attributes.position.needsUpdate = true;
      if (G.fly.i >= G.fly.pts.length - 1) land();
    }
    if (G.phase === "roll" && roll) { const sub = 4; for (let k = 0; k < sub && roll; k++) stepRoll(dt / sub); }
    // 3D 표시
    const b = ballWorld(); ball.position.copy(b);
    ballShadow.position.set(b.x, heightAt(b.x, -b.z) + 0.05, b.z);
    const showAim = G.phase === "aim" || G.phase === "swing";
    aimLine.visible = ring.visible = landDot.visible = showAim; trail.visible = !showAim || G.shots.length > 0;
    if (showAim) {
      const tg = target(), arr = aimGeo.attributes.position.array;
      for (let k = 0; k < 64; k++) { const u = k / 63, x = lerp(G.ball.x, tg.x, u), y = lerp(G.ball.y, tg.y, u); arr[k * 3] = x; arr[k * 3 + 1] = heightAt(x, y) + 0.35 + Math.sin(u * Math.PI) * (CLUBS[G.club].id === "PT" ? 0 : planDist() * 0.12); arr[k * 3 + 2] = -y; }
      aimGeo.attributes.position.needsUpdate = true; aimLine.computeLineDistances();
      ring.position.copy(W3(tg.x, tg.y, heightAt(tg.x, tg.y) + 0.15)); const rs = CLUBS[G.club].id === "PT" ? 0.25 : 1 + planDist() / 120; ring.scale.set(rs, rs, rs);
      if (G.sim?.p && CLUBS[G.club].id !== "PT") { landDot.visible = true; landDot.position.copy(W3(G.sim.p.x, G.sim.p.y, heightAt(G.sim.p.x, G.sim.p.y) + 0.18)); } else landDot.visible = false;
    }
    if (water) { const a = water.geometry.attributes.position, base = water.userData.base; for (let i = 1; i < a.array.length; i += 3 * 3) { const x = base[i - 1], z = base[i + 1]; a.array[i] = Math.sin(x * 0.08 + clock * 1.3) * 0.25 + Math.cos(z * 0.06 + clock) * 0.25; } a.needsUpdate = true; }
    if (flag) { const a = flag.geometry.attributes.position, base = flag.userData.base; for (let i = 0; i < a.count; i++) { const x = base[i * 3]; a.setZ(i, Math.sin(x * 2.5 - clock * 6) * 0.18 * x); } a.needsUpdate = true; }
    updateCamera(dt);
    drawMap();
  } else {
    // 메뉴 배경: 천천히 도는 카메라
    if (H) { const r = 150, a = clock * 0.08; camera.position.set(Math.sin(a) * r, 70, -H.L / 2 + Math.cos(a) * r); camera.lookAt(0, 0, -H.L / 2); }
  }
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

// 스크린샷·녹화용 훅
window.__golf = {
  G, swing, pressSwing, setTargetPoint, autoClub, buildMap, askCaddie, applyCaddie, startRound, startHole, designHole, pin, toggleView, hud,
  get H() { return H; }, needle: needlePos, surfaceAt: (x, y) => surfaceAt(x, y),
};

calibrate();
if (DEMO) { $("#demoBadge").hidden = false; toast(t("demoLoaded")); }
resize(); applyLang();
H = { ...BUILTIN[0] }; H.bunkersXY = bunkerList(); buildHole();
requestAnimationFrame(loop);
