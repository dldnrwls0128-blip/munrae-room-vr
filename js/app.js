// 호텔 디 아르떼 문래 A1/A2 객실 VR — 360° Cycles 파노라마 + 자유보행(glb) + WebXR
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';

const $ = s => document.querySelector(s);
const D = await (await fetch('data.json')).json();
const isTouch = matchMedia('(hover:none) and (pointer:coarse)').matches;
const B2T = (x, y, z) => new THREE.Vector3(x, z, -y);   // 도면/블렌더(x동,y북,z위) m -> three
const MM = v => v / 1000;
const EYE = 1.5;

// ---------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
$('#stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.02, 200);
camera.rotation.order = 'YXZ';
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);

// ---------- state
let room = D.rooms[new URLSearchParams(location.search).get('t')] ? new URLSearchParams(location.search).get('t') : D.start;
let mode = 'pano', tod = new URLSearchParams(location.search).get('n') === '1' ? 'night' : 'day';
let cur = null, yaw = 0, pitch = -0.05, fov = innerWidth < innerHeight ? 88 : 72, yawTarget = null, fovKick = 0;
const R = () => D.rooms[room];
const P = id => R().panos.find(p => p.id === id);
const toast = (t, ms = 1600) => { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), ms); };
const ldProgress = (f, m) => { $('#ldbar').style.width = (f * 100).toFixed(0) + '%'; if (m) $('#ldmsg').textContent = m; };

// ---------- panorama sphere (cross-fade)
const texLoader = new THREE.TextureLoader();
const panoMat = new THREE.ShaderMaterial({
  uniforms: { tA: { value: null }, tB: { value: null }, mixv: { value: 0 } },
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: `uniform sampler2D tA; uniform sampler2D tB; uniform float mixv; varying vec3 vDir;
    vec2 eq(vec3 d){ d=normalize(d); float bx=d.x, by=-d.z, bz=d.y; return vec2(0.5+atan(bx,by)/6.28318530718, 0.5+asin(clamp(bz,-1.0,1.0))/3.14159265359); }
    void main(){ vec2 uv=eq(vDir); vec4 a=texture2D(tA,uv); vec4 b=texture2D(tB,uv); gl_FragColor=mix(a,b,mixv);
#include <colorspace_fragment>
}`,
  side: THREE.BackSide, depthWrite: false
});
const panoGroup = new THREE.Group(); scene.add(panoGroup);
const panoSphere = new THREE.Mesh(new THREE.SphereGeometry(30, 96, 64), panoMat); panoSphere.renderOrder = -1; panoGroup.add(panoSphere);
const markers = new THREE.Group(); panoGroup.add(markers);

const texCache = new Map();
const LOWRES = renderer.capabilities.maxTextureSize < 4096 || (isTouch && (navigator.deviceMemory || 4) <= 2);
const panoUrl = (id, t = tod, r = room) => `${LOWRES ? 'panos_m' : 'panos'}/${r}/${t}/${id}.jpg`;
function loadTex(url, onProg) {
  if (texCache.has(url)) return texCache.get(url);
  const pr = new Promise((res, rej) => texLoader.load(url, t => {
    t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
    renderer.initTexture(t); res(t);
  }, onProg, e => { texCache.delete(url); rej(e); }));
  texCache.set(url, pr);
  if (texCache.size > 12) { const k = texCache.keys().next().value; texCache.get(k).then(t => t.dispose()).catch(() => {}); texCache.delete(k); }
  return pr;
}
function fade(tex, ms = 600) {
  return new Promise(res => {
    if (!panoMat.uniforms.tA.value) { panoMat.uniforms.tA.value = tex; panoMat.uniforms.tB.value = tex; return res(); }
    panoMat.uniforms.tB.value = tex; const t0 = performance.now();
    const step = () => { const f = Math.min(1, (performance.now() - t0) / ms); panoMat.uniforms.mixv.value = f * f * (3 - 2 * f);
      if (f < 1) requestAnimationFrame(step); else { panoMat.uniforms.tA.value = tex; panoMat.uniforms.mixv.value = 0; res(); } };
    step();
  });
}

// ---------- markers
function canvasTex(draw, w = 512, h = 128) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const labelTex = (text, on = false) => canvasTex((g, w, h) => {
  g.font = '700 46px Pretendard, "Apple SD Gothic Neo", sans-serif'; const tw = Math.min(480, g.measureText(text).width + 56);
  g.fillStyle = on ? 'rgba(201,185,154,0.95)' : 'rgba(17,17,17,0.74)'; rr(g, (w - tw) / 2, 24, tw, 80, 40); g.fill();
  g.strokeStyle = 'rgba(216,199,165,0.9)'; g.lineWidth = 3; g.stroke();
  g.fillStyle = on ? '#111' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, 66);
});
const ringTex = canvasTex((g) => {
  const gr = g.createRadialGradient(128, 128, 60, 128, 128, 126); gr.addColorStop(0, '#fff0'); gr.addColorStop(0.55, '#fff0'); gr.addColorStop(0.62, '#fffffff2'); gr.addColorStop(0.8, '#fffffff2'); gr.addColorStop(0.86, '#fff0');
  g.fillStyle = gr; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.fillStyle = '#ffffff59'; g.beginPath(); g.arc(128, 128, 62, 0, 7); g.fill();
}, 256, 256);
// 욕실 블록(X1,880–3,325, Y0–2,420)에 가려지는 지점은 표시 안 함
function blocked(a, b) { for (let i = 1; i < 40; i++) { const t = i / 40, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; if (x > 1880 && y < 2420) return true; } return false; }
function buildMarkers(id) {
  markers.clear(); const p = P(id);
  for (const q of R().panos) {
    // r7: 욕실 파노는 지정 링크(only)로만 연결 (욕실 블록 차폐 판정 예외)
    const lk = (p.only && p.only.includes(q.id)) || (q.only && q.only.includes(p.id));
    if (q.id === id || (p.only && !lk) || (q.only && !lk) || (!lk && blocked(p, q))) continue;
    const rel = B2T(MM(q.x - p.x), MM(q.y - p.y), MM(q.floor - p.z) + 0.01);
    const g = new THREE.Group(); g.position.copy(rel); g.userData.to = q.id;
    const dist = Math.hypot(rel.x, rel.z); const sc = THREE.MathUtils.clamp(dist * 0.1, 0.16, 0.34);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthTest: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(sc * 2); ring.renderOrder = 2; g.add(ring);
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(q.name), transparent: true, depthTest: false, depthWrite: false }));
    const ls = THREE.MathUtils.clamp(dist * 0.13, 0.2, 0.5); lab.scale.set(ls * 4, ls, 1); lab.position.y = Math.min(0.5, 0.2 + dist * 0.05); lab.renderOrder = 3; g.add(lab);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(sc * 1.4, sc * 1.4, 1.0, 16), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.4; g.add(hit);
    g.userData.ring = ring; g.userData.base = sc * 2; markers.add(g);
  }
}

// ---------- in-VR menu (A1 / A2 / 주간·야간 / 보행)
const vrMenu = new THREE.Group(); vrMenu.visible = false; scene.add(vrMenu);
const menuItems = [['a1', 'A1'], ['a2', 'A2'], ['b1', 'B'], ['c1', 'C'], ['dn', '주간/야간'], ['mode', '360°/보행']];
menuItems.forEach(([k, t], i) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.055), new THREE.MeshBasicMaterial({ map: labelTex(t), transparent: true, depthTest: false }));
  m.position.set((i - (menuItems.length - 1) / 2) * 0.235, 0, 0); m.renderOrder = 5; m.userData.menu = k; vrMenu.add(m);
});
function refreshMenu() { vrMenu.children.forEach(m => { const k = m.userData.menu; const on = (k === room) || (k === 'dn' && tod === 'night') || (k === 'mode' && mode === 'walk'); m.material.map.dispose(); m.material.map = labelTex(menuItems.find(x => x[0] === k)[1], on); }); }
function placeMenu() {   // 사용자 앞 아래쪽(허리 높이)에 메뉴
  const cp = new THREE.Vector3(), cq = new THREE.Quaternion(); camera.getWorldPosition(cp); camera.getWorldQuaternion(cq);
  const e = new THREE.Euler().setFromQuaternion(cq, 'YXZ'); const fwd = new THREE.Vector3(-Math.sin(e.y), 0, -Math.cos(e.y));
  vrMenu.position.copy(cp).addScaledVector(fwd, 0.55); vrMenu.position.y = cp.y - 0.55; vrMenu.rotation.set(-0.6, e.y, 0, 'YXZ');
}

// ---------- pano navigation
let busy = false;
async function goPano(id, opts = {}) {
  if (busy || (id === cur && !opts.force)) return; busy = true;
  const p = P(id);
  try {
    const tex = await loadTex(panoUrl(id), e => { if (!cur && e.total) ldProgress(0.2 + 0.75 * e.loaded / e.total); });
    if (opts.yaw !== undefined) { yaw = tYaw = opts.yaw; pitch = tPitch = -0.05; vYaw = vPitch = 0; }
    else if (cur && !opts.keepYaw) { const c = P(cur); if (c) yawTarget = Math.atan2(p.x - c.x, p.y - c.y); }
    fovKick = cur ? -6 : 0;
    cur = id; buildMarkers(id); updateUI();
    await fade(tex, opts.instant ? 1 : 650);
    R().panos.forEach(q => loadTex(panoUrl(q.id)).catch(() => {}));      // 같은 시간대 프리로드
    loadTex(panoUrl(id, tod === 'day' ? 'night' : 'day')).catch(() => {});
  } catch (e) { toast('이미지를 불러오지 못했어요'); console.warn(e); }
  busy = false;
}
async function setTod(t) {
  tod = t; $('#btnDN em').textContent = t === 'day' ? '주간' : '야간'; $('#btnDN .ic').textContent = t === 'day' ? '☀︎' : '☾';
  $('#btnDN').classList.toggle('on', t === 'night');
  if (mode === 'pano' && cur) { const tex = await loadTex(panoUrl(cur)); await fade(tex, 900); R().panos.forEach(q => loadTex(panoUrl(q.id)).catch(() => {})); }
  else applyWalkLights();
  refreshMenu();
}
async function setRoom(r) {
  if (r === room && cur) return; room = r; cur = null;
  document.querySelectorAll('.typesw button').forEach(b => b.classList.toggle('on', b.dataset.room === r));
  $('#mmImg').src = `img/plan_${r}.webp`; $('#mmTitle').textContent = `${R().name} 평면`; $('#info').innerHTML = R().info;
  buildRooms(); buildDots();
  if (mode === 'walk') { await loadWalk(); const s = P(R().start); placeRig(s.x, s.y); yaw = s.yaw0; }
  else await goPano(R().start, { yaw: P(R().start).yaw0 });
  toast(R().name); refreshMenu(); updateUI();
}

// ---------- UI: room chips, minimap
function buildRooms() {
  const nav = $('#rooms'); nav.innerHTML = '';
  for (const p of R().panos) { const b = document.createElement('button'); b.textContent = p.name; b.dataset.id = p.id; b.onclick = () => go(p.id); nav.appendChild(b); }
}
const planPct = (x, y) => { const PL = R().plan || D.plan; return [((PL.w / 2 + (x - PL.cx) / PL.mmpp) / PL.w * 100), ((PL.h / 2 - (y - PL.cy) / PL.mmpp) / PL.h * 100)]; };
function buildDots() {
  const box = $('#mmDots'); box.innerHTML = '';
  for (const p of R().panos) { const [l, t] = planPct(p.x, p.y); const d = document.createElement('div'); d.className = 'd'; d.dataset.id = p.id; d.style.left = l + '%'; d.style.top = t + '%'; d.innerHTML = `<span>${p.name}</span>`; d.onclick = () => go(p.id); box.appendChild(d); }
}
function go(id) { if (mode === 'walk') { const p = P(id); placeRig(p.x, p.y); yawTarget = p.yaw0; updateUI(); } else goPano(id); }
function updateUI() {
  const name = mode === 'walk' ? nearestPano().name : (cur ? P(cur).name : '');
  $('#roomTitle').textContent = name;
  document.querySelectorAll('#rooms button').forEach(b => b.classList.toggle('cur', mode === 'pano' && b.dataset.id === cur));
  document.querySelectorAll('#mmDots .d').forEach(b => b.classList.toggle('cur', mode === 'pano' && b.dataset.id === cur));
}
function posMM() { if (mode === 'pano') { const p = P(cur) || P(R().start); return [p.x, p.y]; } const v = new THREE.Vector3(); camera.getWorldPosition(v); return [v.x * 1000, -v.z * 1000]; }
function nearestPano() { const [x, y] = posMM(); return R().panos.reduce((a, b) => Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a); }
function updateMe() {
  const [x, y] = posMM(); const [l, t] = planPct(x, y); const me = $('#mmMe'); me.style.left = l + '%'; me.style.top = t + '%';
  const e = new THREE.Euler().setFromQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()), 'YXZ');
  me.firstElementChild.style.transform = `rotate(${(-e.y) * 180 / Math.PI}deg)`;
}

// ---------- walk mode (glb, 실시간 조명)
const gltf = new GLTFLoader(); const walkGroup = new THREE.Group(); walkGroup.visible = false; scene.add(walkGroup);
const pmrem = new THREE.PMREMGenerator(renderer); const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
let walkRoom = null; const lights = new THREE.Group(); walkGroup.add(lights);
const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshBasicMaterial({ visible: false })); floorPlane.rotation.x = -Math.PI / 2; walkGroup.add(floorPlane);
async function loadWalk() {
  if (walkRoom === room) return;
  const g = await gltf.loadAsync(`model/${room}.glb`);
  walkGroup.children.filter(c => c.userData.model).forEach(c => walkGroup.remove(c));
  g.scene.userData.model = true; g.scene.traverse(o => { if (o.isMesh && o.material) { o.material.envMapIntensity = 0.35; } });
  walkGroup.add(g.scene); walkRoom = room; applyWalkLights();
}
function applyWalkLights() {
  lights.clear(); scene.environment = envTex; const night = tod === 'night';
  scene.background = new THREE.Color(night ? 0x0b1020 : 0xdfe9f5);
  lights.add(new THREE.HemisphereLight(0xfff6ea, 0xb8a48a, night ? 0.12 : 0.55));
  if (!night) { const d = new THREE.DirectionalLight(0xfff2dc, 0.9); d.position.copy(B2T(1.6, 8, 3)); lights.add(d); }
  for (const [x, y] of (R().dls || D.dls)) { const l = new THREE.SpotLight(0xf4f7ff, night ? 3 : 0.6, 5, 1.1, 0.6, 1.5); l.position.copy(B2T(MM(x), MM(y), 2.47)); l.target.position.copy(B2T(MM(x), MM(y), 0)); lights.add(l, l.target); }
  if (night) {
    const warm = 0xffc78a;
    [[3.2, 3.82, 1.25, 3], [3.1, 4.87, 1.05, 1.2], [3.1, 2.97, 1.05, 1.2], [1.66, 5.1, 2.3, 2], [0.15, room === 'a1' ? 2.9 : 4.97, 2.05, 1]].forEach(([x, y, z, i]) => { const l = new THREE.PointLight(warm, i * 0.6, 3, 1.5); l.position.copy(B2T(x, y, z)); lights.add(l); });
  }
}
function walkable(x, y) {   // mm, 대략적 충돌 범위(가구 회피)
  if (x < 650 || x > 3200 || y < 150 || y > 5100) return false;
  if (x > 1860 && y < 2420) return false;                 // 욕실
  if (x > 1200 && y > 3120 && y < 4720) return false;     // 침대
  if (x > 2800 && ((y > 4630 && y < 5110) || (y > 2730 && y < 3210))) return false; // 협탁
  return true;
}
function placeRig(xmm, ymm) { const c = camera.position; rig.position.set(MM(xmm) - (renderer.xr.isPresenting ? c.x : 0), 0, -MM(ymm) - (renderer.xr.isPresenting ? c.z : 0)); }
function moveBy(v) { const [x, y] = posMM(); const nx = x + v.x * 1000, ny = y - v.z * 1000; if (walkable(nx, ny)) rig.position.add(v); else if (walkable(nx, y)) rig.position.x += v.x; else if (walkable(x, ny)) rig.position.z += v.z; }
async function setMode(m) {
  if (m === mode) return;
  if (m === 'walk') {
    toast('3D 모델 불러오는 중…'); await loadWalk();
    const p = P(cur || R().start); mode = 'walk'; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9; panoGroup.visible = false; walkGroup.visible = true; placeRig(p.x, p.y);
    $('#walkHelp').classList.remove('hidden'); if (isTouch) $('#joy').classList.remove('hidden'); setTimeout(() => $('#walkHelp').classList.add('hidden'), 6000);
    $('#btnMode em').textContent = '360°'; $('#btnMode .ic').textContent = '◉'; toast('자유보행: 실시간 조명이라 360°보다 단순해요', 2500);
  } else {
    const n = nearestPano(); mode = 'pano'; renderer.toneMapping = THREE.NoToneMapping; walkGroup.visible = false; panoGroup.visible = true; rig.position.set(0, 0, 0);
    scene.background = null; scene.environment = null; $('#walkHelp').classList.add('hidden'); $('#joy').classList.add('hidden');
    $('#btnMode em').textContent = '자유보행'; $('#btnMode .ic').textContent = '🚶'; cur = null; await goPano(n.id, { keepYaw: true, force: true });
  }
  $('#btnMode').classList.toggle('on', mode === 'walk'); refreshMenu(); updateUI();
}

// ---------- input: drag / tap / wheel (r2: 감쇠·관성, 상하 방향 수정, 페이지 스크롤 차단)
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
const FOV_MIN = 50, FOV_MAX = 90;
let drag = null, pinch = null, tYaw = null, tPitch = null, vYaw = 0, vPitch = 0; const ptrs = new Map();
const cv = renderer.domElement;
const syncT = () => { if (tYaw === null) { tYaw = yaw; tPitch = pitch; } };
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); ptrs.set(e.pointerId, e); cv.setPointerCapture(e.pointerId); syncT(); vYaw = vPitch = 0; yawTarget = null;
  if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), lt: performance.now() };
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), f: fov }; drag = null; }
  hideHint();
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return; e.preventDefault(); ptrs.set(e.pointerId, e);
  if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); fov = THREE.MathUtils.clamp(pinch.f * pinch.d / Math.max(d, 1), FOV_MIN, FOV_MAX); return; }
  if (!drag) return;
  const k = THREE.MathUtils.degToRad(camera.fov) / innerHeight;          // 화면 1px = 시야 1px (손가락에 붙어 움직임)
  const dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k; const now = performance.now(), dtm = Math.max(1, now - drag.lt);
  if (gyroOn) { gyroOff += dx; }                                          // 자이로 중에는 좌우 기준만 보정
  else { tYaw -= dx; tPitch = THREE.MathUtils.clamp(tPitch - dy, -1.4, 1.4); vYaw = -dx / dtm * 16; vPitch = -dy / dtm * 16; }
  drag.x = e.clientX; drag.y = e.clientY; drag.lt = now;
});
const pend = e => {
  ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
  if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8 && performance.now() - drag.t < 500) { vYaw = vPitch = 0; tap(e.clientX, e.clientY); }
  if (drag && performance.now() - drag.lt > 80) vYaw = vPitch = 0;      // 멈춘 뒤 떼면 관성 없음
  drag = null;
};
cv.addEventListener('pointerup', pend); cv.addEventListener('pointercancel', pend);
cv.addEventListener('wheel', e => { e.preventDefault(); const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; fov = THREE.MathUtils.clamp(fov * Math.exp(THREE.MathUtils.clamp(d, -120, 120) * 0.0015), FOV_MIN, FOV_MAX); }, { passive: false });
['gesturestart', 'gesturechange', 'touchmove'].forEach(t => document.addEventListener(t, e => { if (e.target === cv || t !== 'touchmove') e.preventDefault(); }, { passive: false }));
function stepLook(dt) {                                                   // 감쇠 + 관성
  if (tYaw === null) return;
  if (!drag && (Math.abs(vYaw) + Math.abs(vPitch)) > 1e-5) { tYaw += vYaw; tPitch = THREE.MathUtils.clamp(tPitch + vPitch, -1.4, 1.4); const f = Math.pow(0.004, dt); vYaw *= f; vPitch *= f; }
  const a = 1 - Math.pow(0.0005, dt); yaw += (tYaw - yaw) * a; pitch += (tPitch - pitch) * a;
}
cv.addEventListener('dblclick', e => { if (mode !== 'walk') return; const h = pick(e.clientX, e.clientY, [floorPlane]); if (h) teleportTo(h.point); });
function pick(x, y, objs) { ndc.set(x / innerWidth * 2 - 1, -y / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera); return ray.intersectObjects(objs, true)[0]; }
function tap(x, y) { if (mode !== 'pano') return; const h = pick(x, y, markers.children); if (h) { let o = h.object; while (o && !o.userData.to) o = o.parent; if (o) goPano(o.userData.to); } }
function teleportTo(pt) { const x = pt.x * 1000, y = -pt.z * 1000; if (!walkable(x, y)) { toast('이동할 수 없는 위치예요'); return; } placeRig(x, y); updateUI(); }

// ---------- gyro (모바일)
let gyroOn = false, gyroOff = 0, ori = null;
addEventListener('deviceorientation', e => { if (e.alpha !== null) ori = e; });
const zee = new THREE.Vector3(0, 0, 1), q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), eul = new THREE.Euler(), q0 = new THREE.Quaternion();
function gyroQuat(o) { const a = THREE.MathUtils.degToRad(o.alpha), b = THREE.MathUtils.degToRad(o.beta), g = THREE.MathUtils.degToRad(o.gamma); const orient = THREE.MathUtils.degToRad(screen.orientation ? screen.orientation.angle : (window.orientation || 0));
  const q = new THREE.Quaternion().setFromEuler(eul.set(b, a, -g, 'YXZ')); q.multiply(q1); q.multiply(q0.setFromAxisAngle(zee, -orient)); return q; }
$('#btnGyro').onclick = async () => {
  if (!gyroOn && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) { try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return toast('자이로 권한이 필요해요'); } catch (e) { return toast('자이로를 켤 수 없어요'); } }
  gyroOn = !gyroOn; $('#btnGyro').classList.toggle('on', gyroOn);
  if (gyroOn) { setTimeout(() => { if (!ori) { gyroOn = false; $('#btnGyro').classList.remove('on'); toast('이 기기는 자이로를 지원하지 않아요'); } else { const e2 = new THREE.Euler().setFromQuaternion(gyroQuat(ori), 'YXZ'); gyroOff = -yaw - e2.y; } }, 1200); }
  else { const e2 = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'); yaw = tYaw = -e2.y; pitch = tPitch = -e2.x; vYaw = vPitch = 0; }
};

// ---------- buttons
document.querySelectorAll('.typesw button').forEach(b => b.onclick = () => setRoom(b.dataset.room));
$('#btnDN').onclick = () => setTod(tod === 'day' ? 'night' : 'day');
$('#btnMode').onclick = () => setMode(mode === 'pano' ? 'walk' : 'pano');
$('#btnMap').onclick = () => { const m = $('#minimap'); m.classList.toggle('open'); $('#btnMap').classList.toggle('on', m.classList.contains('open')); };
$('#mmClose').onclick = () => $('#btnMap').click();
$('#btnFS').onclick = () => { const d = document; if (!d.fullscreenElement) (d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen)?.call(d.documentElement); else d.exitFullscreen?.(); };
const keys = {}; addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'KeyN') $('#btnDN').click(); if (e.code === 'KeyM') $('#btnMap').click(); }); addEventListener('keyup', e => { keys[e.code] = false; });
const joy = $('#joy'), knob = joy.firstElementChild; let jv = { x: 0, y: 0 }, jid = null;
joy.addEventListener('pointerdown', e => { jid = e.pointerId; joy.setPointerCapture(jid); jmove(e); e.stopPropagation(); });
joy.addEventListener('pointermove', e => { if (e.pointerId === jid) jmove(e); });
const jend = e => { if (e.pointerId === jid) { jid = null; jv = { x: 0, y: 0 }; knob.style.transform = ''; } };
joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend);
function jmove(e) { const r = joy.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } jv = { x, y }; knob.style.transform = `translate(${x * 34}px,${y * 34}px)`; }
function hideHint() { $('#hint').classList.add('hidden'); }

// ---------- WebXR (VR 헤드셋)
if ('xr' in navigator) {
  navigator.xr.isSessionSupported('immersive-vr').then(ok => {
    if (!ok) return; const b = VRButton.createButton(renderer); b.removeAttribute('style'); b.className = 'tbtn vr'; b.innerHTML = '<span class="ic">VR</span><em>VR 입장</em>';
    const obs = new MutationObserver(() => { if (/EXIT|NOT/.test(b.textContent)) b.innerHTML = renderer.xr.isPresenting ? '<span class="ic">VR</span><em>나가기</em>' : '<span class="ic">VR</span><em>VR 입장</em>'; });
    obs.observe(b, { childList: true, characterData: true, subtree: true }); $('#vrSlot').appendChild(b);
  }).catch(() => {});
}
const ctrls = [0, 1].map(i => {
  const c = renderer.xr.getController(i); rig.add(c);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffe2a8 }));
  line.scale.z = 5; c.add(line);
  c.addEventListener('selectend', () => xrSelect(c));
  c.addEventListener('squeezeend', () => setTod(tod === 'day' ? 'night' : 'day'));
  c.addEventListener('connected', e => { c.userData.gp = e.data.gamepad; c.userData.hand = e.data.handedness; });
  return c;
});
const tmpM = new THREE.Matrix4();
function ctrlRay(c) { tmpM.identity().extractRotation(c.matrixWorld); ray.ray.origin.setFromMatrixPosition(c.matrixWorld); ray.ray.direction.set(0, 0, -1).applyMatrix4(tmpM); }
function xrSelect(c) {
  ctrlRay(c);
  const m = ray.intersectObjects(vrMenu.children, false)[0];
  if (m) { const k = m.object.userData.menu; if (D.rooms[k]) setRoom(k); else if (k === 'dn') setTod(tod === 'day' ? 'night' : 'day'); else setMode(mode === 'pano' ? 'walk' : 'pano'); return; }
  if (mode === 'pano') { const h = ray.intersectObjects(markers.children, true)[0]; if (h) { let o = h.object; while (o && !o.userData.to) o = o.parent; if (o) goPano(o.userData.to); } }
  else { const h = ray.intersectObject(floorPlane)[0]; if (h) teleportTo(h.point); }
}
renderer.xr.addEventListener('sessionstart', () => { rig.position.set(0, 0, 0); if (mode === 'walk') { const p = nearestPano(); setTimeout(() => placeRig(p.x, p.y), 50); } vrMenu.visible = true; setTimeout(placeMenu, 300); });
renderer.xr.addEventListener('sessionend', () => { vrMenu.visible = false; rig.position.set(0, 0, 0); if (mode === 'walk') { const p = nearestPano(); placeRig(p.x, p.y); } camera.position.set(0, 0, 0); });
let snapCd = 0, menuCd = 0;
function xrInput(dt) {
  snapCd -= dt;
  for (const c of ctrls) {
    const gp = c.userData.gp; if (!gp || !gp.axes) continue; const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0, ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
    if (Math.abs(ax) > 0.7 && snapCd <= 0) { snapCd = 0.35; const cp = new THREE.Vector3(); camera.getWorldPosition(cp); const a = -Math.sign(ax) * Math.PI / 6; rig.position.sub(cp).applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(cp); rig.rotation.y += a; }
    if (mode === 'walk' && Math.abs(ay) > 0.2 && c.userData.hand === 'left') { const e = new THREE.Euler().setFromQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()), 'YXZ'); const v = new THREE.Vector3(-Math.sin(e.y), 0, -Math.cos(e.y)).multiplyScalar(-ay * 1.2 * dt); moveBy(v); }
    if (gp.buttons[4]?.pressed || gp.buttons[5]?.pressed) { if (menuCd <= 0) { placeMenu(); menuCd = 0.6; } }
  }
  menuCd -= dt;
}

// ---------- loop
const clock = new THREE.Clock(); let loopN = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta()); const xr = renderer.xr.isPresenting;
  if (yawTarget !== null) { const d = ((yawTarget - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; yaw += d * Math.min(1, dt * 5); tYaw = yaw; tPitch = pitch; vYaw = vPitch = 0; if (Math.abs(d) < 0.002) yawTarget = null; } else stepLook(dt);
  fovKick *= Math.pow(0.02, dt);
  if (!xr) {
    if (gyroOn && ori) { const q = gyroQuat(ori); camera.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), gyroOff)).multiply(q); }
    else camera.rotation.set(-pitch, -yaw, 0);
    const f = fov + fovKick; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
  }
  if (mode === 'pano') {
    const cp = new THREE.Vector3(); camera.getWorldPosition(cp); panoGroup.position.copy(cp);
    const t = performance.now() / 1000; markers.children.forEach((g, i) => g.userData.ring.scale.setScalar(g.userData.base * (1 + 0.06 * Math.sin(t * 3 + i))));
  } else {
    if (!xr) camera.position.set(0, EYE, 0);
    const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - jv.y, str = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + jv.x;
    if (fwd || str) { const sp = (keys.ShiftLeft ? 2 : 1.1) * dt; const v = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(fwd).add(new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(str)); if (v.length() > 1) v.normalize(); moveBy(v.multiplyScalar(sp)); if ((loopN++ % 15) === 0) updateUI(); }
  }
  if (xr) xrInput(dt);
  updateMe();
  renderer.render(scene, camera);
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// ---------- start
window.__vr = { state: () => ({ yaw: +yaw.toFixed(3), pitch: +pitch.toFixed(3), fov: +fov.toFixed(1), gyroOn }), setRoom, setTod, setMode, goPano, look: (y, p = -0.05, f) => { yaw = tYaw = y; pitch = tPitch = p; vYaw = vPitch = 0; yawTarget = null; if (f) fov = f; } };
ldProgress(0.15, '360° 이미지 불러오는 중…');
document.querySelectorAll('.typesw button').forEach(b => b.classList.toggle('on', b.dataset.room === room));
$('#mmImg').src = `img/plan_${room}.webp`; $('#mmTitle').textContent = `${R().name} 평면`; $('#info').innerHTML = R().info;
if (isTouch && innerWidth < 640) { $('#minimap').classList.remove('open'); $('#btnMap').classList.remove('on'); }
if (tod === 'night') { $('#btnDN em').textContent = '야간'; $('#btnDN .ic').textContent = '☾'; $('#btnDN').classList.add('on'); }
buildRooms(); buildDots(); refreshMenu();
const s0 = new URLSearchParams(location.search).get('p');
await goPano(P(s0) ? s0 : R().start, { yaw: P(s0 || R().start)?.yaw0 ?? 0, instant: true });
ldProgress(1, '완료'); setTimeout(() => $('#loader').classList.add('done'), 200);
$('#hint').classList.remove('hidden'); setTimeout(hideHint, 4000);
