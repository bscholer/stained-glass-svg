// glass3d UI: templates, freeform parts, inspector, three.js preview, exports.
import * as THREE from "/static/vendor/three.module.min.js";
import { OrbitControls } from "/static/vendor/OrbitControls.js";
import { buildModel, PART_TYPES, FLAT_SHAPES, defaults, area2, trimFor, seamGap } from "./geom.js";
import { PRESETS, GLASS, FRONT } from "./presets.js";
import { cricutSVG, labeledSVG, editorSheet } from "./export.js";

const $ = (id) => document.getElementById(id);
const KEY = "glass2svg-3d";
const STATUS_TEXT = { ok: "solderable", wide: "wide V, lots of solder", sharp: "very sharp, fragile", collide: "pieces collide" };
const STATUS_COLOR = { ok: 0x2f8f6f, wide: 0xd07a12, sharp: 0xd07a12, collide: 0xc0392b };

const S = {
  parts: [], sel: null, nextId: 1, undo: [], seams: true,
  thickness: 0.118, ref: "outside", trim: true, model: null,
};

function loadPolygonClipping() {
  if (globalThis.polygonClipping) return Promise.resolve();
  return new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = "/static/vendor/polygon-clipping.umd.min.js";
    s.onload = ok; s.onerror = () => bad(new Error("could not load polygon-clipping"));
    document.head.append(s);
  });
}

// ---------------------------------------------------------------------------
// state helpers
// ---------------------------------------------------------------------------
const part = (id) => S.parts.find((p) => p.id === id);
const snapshot = () => JSON.stringify({ parts: S.parts, sel: S.sel, nextId: S.nextId });
function pushUndo() { S.undo.push(snapshot()); if (S.undo.length > 80) S.undo.shift(); $("g3undo").disabled = false; }
function undo() {
  const s = S.undo.pop(); if (!s) return;
  const o = JSON.parse(s); S.parts = o.parts; S.sel = o.sel; S.nextId = o.nextId;
  $("g3undo").disabled = !S.undo.length;
  update(true);
}
// a design: everything needed to rebuild the model exactly. The same shape
// is cached in localStorage and saved/opened as a .glass3d.json file.
const FORMAT = "glass2svg-3d", VERSION = 1;
function designDoc() {
  return { format: FORMAT, version: VERSION, saved: new Date().toISOString(), parts: S.parts, nextId: S.nextId,
    glass: { thickness: S.thickness, ref: S.ref, trim: S.trim }, view: { seams: S.seams } };
}
// accepts a design file or the older localStorage shape; throws on junk
function checkDesign(o) {
  if (!o || typeof o !== "object" || !Array.isArray(o.parts)) throw new Error("not a 3D design file");
  if (o.format && o.format !== FORMAT) throw new Error("not a 3D design file");
  if (o.version > VERSION) throw new Error("this design was saved by a newer version of the app");
  for (const p of o.parts) if (!p || typeof p.id !== "number" || !(p.type in PART_TYPES) || typeof p.p !== "object") throw new Error("the design has a part this app doesn't know");
}
function applyDesign(o) {
  checkDesign(o);
  const g = o.glass || o;
  S.parts = o.parts;
  S.nextId = Math.max(o.nextId || 0, ...o.parts.map((p) => p.id + 1), 1);
  if (+g.thickness > 0 && +g.thickness < 1) S.thickness = +g.thickness;
  if (g.ref === "outside" || g.ref === "center") S.ref = g.ref;
  if (typeof g.trim === "boolean") S.trim = g.trim;
  if (o.view && typeof o.view.seams === "boolean") S.seams = o.view.seams;
  S.sel = null;
}
function syncGlassControls() {
  $("g3t").value = String(S.thickness);
  if ($("g3t").value !== String(S.thickness)) { // a custom thickness: show it as an option
    $("g3t").append(el("option", { value: String(S.thickness) }, `${S.thickness}″`));
    $("g3t").value = String(S.thickness);
  }
  $("g3ref").value = S.ref; $("g3trim").checked = S.trim;
  $("g3seams").classList.toggle("on", S.seams);
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(designDoc())); } catch (e) { /* private mode */ }
}
function descendants(id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) { grew = false; for (const p of S.parts) if (p.on != null && out.has(p.on) && !out.has(p.id)) { out.add(p.id); grew = true; } }
  return out;
}
function partName(p) {
  if (p.type === "flat") return p.shape || "flat piece";
  if (p.type === "prism") return p.p.top < 1e-3 ? "steeple" : p.p.top < 0.98 ? "tapered walls" : (p.p.capTop && p.p.capBottom ? "box" : "walls");
  return PART_TYPES[p.type].label;
}

function loadPreset(key) {
  pushUndo();
  S.parts = PRESETS[key].make();
  S.nextId = Math.max(0, ...S.parts.map((p) => p.id)) + 1;
  S.sel = null;
  update(true, true);
}

// what a new part sits on: the selection if it can carry parts, else the table
function stackTarget() {
  const s = S.sel != null && part(S.sel);
  return s && PART_TYPES[s.type].stack ? s : null;
}
function footprint(par) {
  if (!par) return { w: 3, d: 3, sides: 4, twist: 0 };
  if (par.type === "prism") { const k = Math.max(par.p.top, 0.05); return { w: par.p.w * k, d: par.p.d * k, sides: par.p.sides, twist: par.p.twist }; }
  if (par.type === "gable") return { w: par.p.w * 0.4, d: par.p.w * 0.4, sides: 4, twist: 0 };
  return { w: 1.5, d: 1.5, sides: 4, twist: 0 };
}

const ADDERS = {
  walls: { label: "walls", make: (par) => { const f = footprint(par); return { type: "prism", color: GLASS.clear, p: { ...defaults("prism"), w: f.w, d: f.d, sides: f.sides, twist: f.twist, h: 3 } }; } },
  tower: { label: "tower", make: (par) => { const f = footprint(par); return { type: "prism", color: GLASS.sky, p: { ...defaults("prism"), w: Math.min(f.w, 2), d: Math.min(f.d, 2), h: 5 } }; } },
  roof: { label: "gable roof", make: (par) => { const f = footprint(par); return { type: "gable", color: GLASS.wine, p: { ...defaults("gable"), w: f.w, d: f.d, h: Math.max(0.8, f.w * 0.45) } }; } },
  steeple: { label: "steeple", make: (par) => { const f = footprint(par); return { type: "prism", color: GLASS.teal, p: { ...defaults("prism"), w: f.w, d: f.d, sides: f.sides, twist: f.twist, h: Math.max(1.5, f.w * 1.6), top: 0 } }; } },
  tapered: { label: "tapered", make: (par) => { const f = footprint(par); return { type: "prism", color: GLASS.green, p: { ...defaults("prism"), w: f.w, d: f.d, sides: f.sides, twist: f.twist, h: 3, top: 0.6 } }; } },
  star: { label: "star", make: () => ({ type: "star", color: GLASS.white, p: defaults("star") }) },
  door: { flat: "door", w: 1, h: 1.9 }, window: { flat: "window", w: 0.8, h: 1.3, v: 0.9 }, round: { flat: "round", w: 1, h: 1, v: 1 },
  heart: { flat: "heart", w: 1, h: 1, v: 0.8 }, tree: { flat: "tree", w: 1, h: 1.4, v: 0.4 }, diamond: { flat: "diamond", w: 0.8, h: 1.1, v: 0.8 },
  rooster: { flat: "rooster", top: true, w: 1.2, h: 1 }, cross: { flat: "cross", top: true, w: 0.8, h: 1.2 },
};

function addPart(key) {
  const a = ADDERS[key];
  if (a.flat) {
    const s = S.sel != null && part(S.sel);
    const host = s && s.type !== "flat" ? s : null;
    if (!host) { hint("Select a part first, then add a door, window or topper to it.", true); return; }
    pushUndo();
    const face = host.type === "gable" ? 0 : FRONT;
    const np = {
      id: S.nextId++, type: "flat", shape: a.flat, on: host.id, mode: a.top ? "top" : "face", face: a.top ? 0 : face,
      x: 0, z: 0, lift: 0, rot: a.top ? 90 : 0, color: a.flat === "door" || a.flat === "rooster" ? GLASS.amber : GLASS.gold,
      p: { ...defaults("flat"), w: a.w, h: a.h, v: a.v || 0 },
    };
    S.parts.push(np); S.sel = np.id;
  } else {
    pushUndo();
    const par = stackTarget();
    const base = a.make(par);
    let x = 0, z = 0;
    if (!par && S.parts.length) { // beside everything else on the table
      const m = S.model;
      const xs = m ? m.pieces.flatMap((p) => p.rings2[0].map((q) => p.basis.to3(q)[0])) : [0];
      x = Math.max(...xs, 0) + 2.5;
    }
    const np = { id: S.nextId++, on: par ? par.id : null, x, z, lift: 0, rot: 0, ...base };
    // adding onto a part that already carries something (a tower with a
    // steeple) slides the new part in between, like adding a storey
    if (par) for (const c of S.parts) if (c.on === par.id && c.type !== "flat") c.on = np.id;
    S.parts.push(np); S.sel = np.id;
  }
  update(true);
}

function removeSel() {
  if (S.sel == null) return;
  pushUndo();
  const gone = descendants(S.sel);
  S.parts = S.parts.filter((p) => !gone.has(p.id));
  S.sel = null;
  update(true);
}
function duplicateSel() {
  const s = S.sel != null && part(S.sel); if (!s) return;
  pushUndo();
  const ids = [...descendants(s.id)], map = new Map();
  for (const id of ids) map.set(id, S.nextId++);
  for (const id of ids) {
    const o = JSON.parse(JSON.stringify(part(id)));
    o.id = map.get(id);
    if (map.has(o.on)) o.on = map.get(o.on);
    if (id === s.id) { if (o.type === "flat") o.p.u += o.p.w * 1.4; else o.x += 1; }
    S.parts.push(o);
  }
  S.sel = map.get(s.id);
  update(true);
}

// ---------------------------------------------------------------------------
// three.js
// ---------------------------------------------------------------------------
let renderer, scene, camera, controls, group, raycaster, pointer, ground;
function initThree() {
  const canvas = $("c3d");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  scene = new THREE.Scene();
  scene.background = new THREE.Color("#faf7f0");
  camera = new THREE.PerspectiveCamera(32, 1, 0.1, 500);
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight("#ffffff", "#8a8170", 1.6));
  const key = new THREE.DirectionalLight("#ffffff", 1.6); key.position.set(8, 14, 12); scene.add(key);
  const rim = new THREE.DirectionalLight("#fff1d8", 0.7); rim.position.set(-10, 6, -8); scene.add(rim);
  ground = new THREE.GridHelper(40, 40, 0xbfb6a6, 0xe2dccf); scene.add(ground);
  raycaster = new THREE.Raycaster(); pointer = new THREE.Vector2();
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(group ? group.children.filter((o) => o.userData.partId != null) : [], false)[0];
    S.sel = hit ? hit.object.userData.partId : null;
    renderMeshes(); renderPanels();
  });
  const ro = new ResizeObserver(resize); ro.observe($("stage3d"));
  window.addEventListener("resize", resize);
  resize();
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
}
function resize() {
  const el = $("stage3d");
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

function bounds() {
  const m = S.model;
  const box = new THREE.Box3();
  if (!m || !m.pieces.length) { box.set(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(3, 4, 3)); return box; }
  for (const p of m.pieces) for (const q of p.rings2[0]) box.expandByPoint(new THREE.Vector3(...p.basis.to3(q)));
  return box;
}
function setView(v) {
  const b = bounds(), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
  const r = Math.max(sz.x, sz.y, sz.z) * 0.6 + 1;
  const t = Math.tan((camera.fov / 2) * Math.PI / 180);
  const d = r / t * Math.max(1, 1 / camera.aspect) + r;
  controls.target.copy(c);
  const dir = { front: [0, 0.05, 1], side: [1, 0.05, 0], iso: [0.75, 0.45, 0.9], top: [0.001, 1, 0.02] }[v];
  const n = new THREE.Vector3(...dir).normalize();
  camera.position.copy(c).addScaledVector(n, d);
  controls.update();
}

const tubeGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
function renderMeshes() {
  if (group) { scene.remove(group); group.traverse((o) => { if (o.geometry && o.geometry !== tubeGeo) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  group = new THREE.Group();
  const m = S.model;
  const selSet = S.sel != null ? new Set([S.sel]) : new Set();
  for (const p of m.pieces) {
    const [outer, ...holes] = p.rings2;
    const V2 = (r) => r.map(([u, w]) => new THREE.Vector2(u, w));
    const hs = holes.map((h) => (area2(h) > 0 ? h.slice().reverse() : h));
    const tris = THREE.ShapeUtils.triangulateShape(V2(outer), hs.map(V2));
    const pts = [outer, ...hs].flat().map((q) => p.basis.to3(q));
    const pos = [];
    for (const tr of tris) for (const i of tr) pos.push(...pts[i]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const sel = selSet.has(p.partId), bad = p.issues && p.issues.length;
    const mat = new THREE.MeshStandardMaterial({
      color: p.color || "#e9e4d6", roughness: 0.25, metalness: 0, transparent: true, opacity: 0.78,
      side: THREE.DoubleSide, depthWrite: false,
      emissive: bad ? 0xc0392b : sel ? 0x3e7f74 : 0x000000, emissiveIntensity: bad ? 0.7 : sel ? 0.45 : 0,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.partId = p.partId;
    mesh.renderOrder = p.solid ? 1 : 2;
    group.add(mesh);
  }
  // solder: every piece edge as a thin tube, seams colored by fit
  const silver = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.35 });
  const mats = {};
  const tube = (a, b, mat, rad) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    if (L < 1e-4) return;
    const c = new THREE.Mesh(tubeGeo, mat);
    c.scale.set(rad, L, rad);
    c.position.copy(A).add(B).multiplyScalar(0.5);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    group.add(c);
  };
  const seen = new Set();
  const key = (a, b) => [a, b].map((v) => v.map((x) => x.toFixed(2)).join(",")).sort().join("|");
  if (S.seams) for (const s of m.seams) {
    const st = s.status;
    if (!mats[st]) mats[st] = new THREE.MeshStandardMaterial({ color: STATUS_COLOR[st], metalness: 0.3, roughness: 0.5 });
    tube(s.a, s.b, mats[st], 0.05);
    seen.add(key(s.a, s.b));
  }
  for (const p of m.pieces) for (const r of p.rings2) {
    const r3 = r.map((q) => p.basis.to3(q));
    r3.forEach((a, i) => { const b = r3[(i + 1) % r3.length]; const k = key(a, b); if (seen.has(k)) return; seen.add(k); tube(a, b, silver, 0.035); });
  }
  for (const [a, b] of m.rods) tube(a, b, silver, 0.03);
  scene.add(group);
}

// ---------------------------------------------------------------------------
// panels
// ---------------------------------------------------------------------------
const fmtIn = (x) => `${x.toFixed(2)}″`;
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === "class") e.className = v;
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}

let uid = 0;
// a labelled slider; pushes one undo step per drag
function slider(label, val, min, max, step, onInput, unit = "″") {
  const id = "g3s" + uid++;
  const out = el("output", { for: id }, unit === "″" ? fmtIn(+val) : `${(+val).toFixed(step < 1 ? 2 : 0)}${unit}`);
  let pushed = false;
  const inp = el("input", {
    type: "range", id, min, max, step, value: val,
    on: {
      pointerdown: () => { if (!pushed) { pushUndo(); pushed = true; } },
      keydown: () => { if (!pushed) { pushUndo(); pushed = true; } },
      change: () => { pushed = false; },
      input: (e) => {
        const v = parseFloat(e.target.value);
        out.value = unit === "″" ? fmtIn(v) : `${v.toFixed(step < 1 ? 2 : 0)}${unit}`;
        onInput(v); update(false);
      },
    },
  });
  return el("div", { class: "row" }, el("label", { for: id }, label), inp, out);
}
function checkbox(label, val, on) {
  const id = "g3c" + uid++;
  return el("div", { class: "check" },
    el("input", { type: "checkbox", id, checked: !!val, on: { change: (e) => { pushUndo(); on(e.target.checked); update(true); } } }),
    el("label", { for: id }, label));
}

function renderInspector() {
  const box = $("inspector");
  box.replaceChildren();
  const s = S.sel != null && part(S.sel);
  if (!s) {
    box.append(el("fieldset", { style: "margin-top:0" }, el("legend", {}, "Nothing selected"),
      el("p", { class: "note", style: "opacity:.8" }, "Click a part in the view or the parts list to change its size, move it, or recolor it. Pick a starting shape on the left, or add parts to build your own.")));
    return;
  }
  const fs = el("fieldset", { style: "margin-top:0" }, el("legend", {}, partName(s)));
  // what it sits on
  const others = S.parts.filter((p) => !descendants(s.id).has(p.id) && (s.type === "flat" ? p.type !== "flat" : PART_TYPES[p.type].stack));
  const onSel = el("select", { class: "selnum", id: "g3on", on: { change: (e) => { pushUndo(); s.on = e.target.value === "" ? null : +e.target.value; if (s.on != null) { s.x = 0; s.z = 0; } update(true); } } },
    s.type === "flat" ? null : el("option", { value: "" }, "the table"),
    others.map((p) => el("option", { value: p.id, selected: p.id === s.on }, `${partName(p)} #${p.id}`)));
  fs.append(el("div", { class: "row" }, el("label", { for: "g3on" }, s.type === "flat" ? "on" : "sits on"), onSel));

  if (s.type === "flat") {
    const host = part(s.on);
    const nWalls = host && S.model.solids.get(host.id) ? S.model.solids.get(host.id).walls.length : 0;
    const modeSel = el("select", { class: "selnum", id: "g3mode", on: { change: (e) => { pushUndo(); const v = e.target.value; if (v === "top") { s.mode = "top"; } else { s.mode = "face"; s.face = +v; } update(true); } } },
      Array.from({ length: nWalls }, (_, i) => el("option", { value: i, selected: s.mode === "face" && s.face === i }, faceName(host, i))),
      el("option", { value: "top", selected: s.mode === "top" }, "stands on top"));
    fs.append(el("div", { class: "row" }, el("label", { for: "g3mode" }, "where"), modeSel));
    const shapeSel = el("select", { class: "selnum", id: "g3shape", on: { change: (e) => { pushUndo(); s.shape = e.target.value; update(true); } } },
      Object.keys(FLAT_SHAPES).map((k) => el("option", { value: k, selected: s.shape === k }, k)));
    fs.append(el("div", { class: "row" }, el("label", { for: "g3shape" }, "shape"), shapeSel));
    const T = PART_TYPES.flat.params;
    for (const k of ["w", "h", "u", "v"]) fs.append(slider(T[k].label, s.p[k], T[k].min, T[k].max, T[k].step, (v) => { s.p[k] = v; }));
    if (s.mode === "top") fs.append(slider("turn", s.rot, 0, 359, 1, (v) => { s.rot = v; }, "°"));
  } else {
    const T = PART_TYPES[s.type];
    for (const [k, d] of Object.entries(T.params)) {
      const max = k === "top" && s.type === "prism" ? d.max : d.max;
      fs.append(slider(d.label, s.p[k], d.min, max, d.step, (v) => { s.p[k] = v; }, d.unit || (k === "sides" || k === "points" || k === "ratio" || k === "top" ? "" : "″")));
    }
    for (const [k, d] of Object.entries(T.flags)) fs.append(checkbox(d.label, s.p[k], (v) => { s.p[k] = v; }));
    const range = s.on == null ? 20 : 8;
    fs.append(slider("left / right", s.x, -range, range, 0.05, (v) => { s.x = v; }));
    fs.append(slider("front / back", s.z, -range, range, 0.05, (v) => { s.z = v; }));
    fs.append(slider(s.on == null ? "raise" : "raise / sink in", s.lift, s.type === "star" && s.on == null ? 0 : -10, 10, 0.05, (v) => { s.lift = v; }));
    fs.append(slider("turn", s.rot, 0, 359, 1, (v) => { s.rot = v; }, "°"));
  }
  const sw = el("div", { class: "swatches" }, Object.entries(GLASS).map(([name, c]) =>
    el("button", { type: "button", class: s.color === c ? "on" : "", title: name, "aria-label": name + " glass", style: `background:${c}`, on: { click: () => { pushUndo(); s.color = c; update(true); } } })));
  fs.append(el("div", { style: "font-size:12px;margin-top:8px" }, "glass color"), sw);
  fs.append(el("div", { class: "btnrow" },
    el("button", { type: "button", class: "btn", on: { click: duplicateSel } }, "duplicate"),
    el("button", { type: "button", class: "btn", on: { click: removeSel } }, s.type === "flat" ? "delete" : "delete (and what's on it)")));
  box.append(fs);
}
function faceName(host, i) {
  if (host.type === "prism" && Math.round(host.p.sides) === 4 && !host.p.twist) return ["right side", "front", "left side", "back"][i] + " face";
  if (host.type === "gable") return ["right slope", "left slope", "front gable", "back gable"][i] || `face ${i + 1}`;
  return `face ${i + 1}`;
}

function renderPartList() {
  const box = $("plist"); box.replaceChildren();
  if (!S.parts.length) { box.append(el("p", { class: "note" }, "No parts yet.")); return; }
  const kids = (id) => S.parts.filter((p) => p.on === id);
  const walk = (p, depth) => {
    box.append(el("button", { type: "button", class: p.id === S.sel ? "on" : "", style: `padding-left:${6 + depth * 14}px`, on: { click: () => { S.sel = p.id; renderMeshes(); renderPanels(); } } },
      el("span", { class: "sw", style: `background:${p.color}` }), `${partName(p)} #${p.id}`));
    kids(p.id).forEach((c) => walk(c, depth + 1));
  };
  S.parts.filter((p) => p.on == null || !part(p.on)).forEach((p) => walk(p, 0));
}

function renderPieces() {
  const m = S.model;
  const warn = m.warnings.map((w) => el("div", { class: "warn3d" }, w));
  if (m.pieces.some((p) => p.issues && p.issues.length)) warn.push(el("p", { class: "note", style: "opacity:.8" }, "Problem pieces glow red in the view."));
  else if (m.pieces.length) warn.push(el("div", { class: "warn3d ok" }, "Every piece can be cut: no holes, slivers or deep notches."));
  $("g3warn").replaceChildren(...warn);
  const t = $("g3pieces"); t.replaceChildren();
  const total = m.groups.reduce((s, g) => s + g.count, 0);
  t.append(el("tr", {}, el("td", {}, el("b", {}, `${total} pieces`), ` · ${m.groups.length} templates`), el("td", { class: "r" }, "")));
  for (const g of m.groups) {
    t.append(el("tr", {},
      el("td", {}, el("span", { class: "sw", style: `display:inline-block;width:10px;height:10px;border:1px solid #1a1712;background:${g.color};margin-right:6px` }), `${g.letter}: ${g.kind}`),
      el("td", { class: "r" }, `×${g.count}${g.flip ? ` (flip ${g.flip})` : ""}`)));
  }
  for (const id of ["g3cricut", "g3labeled", "g3edit"]) $(id).disabled = !m.pieces.length;
}

function renderSeams() {
  const m = S.model, t = $("g3seamtbl"); t.replaceChildren();
  const rows = [];
  for (const s of m.seams) {
    if (Math.abs(s.theta - 180) < 0.5) continue;
    const r = rows.find((x) => Math.abs(x.theta - s.theta) < 0.5 && x.status === s.status);
    if (r) r.count++; else rows.push({ theta: s.theta, status: s.status, count: 1 });
  }
  rows.sort((a, b) => a.theta - b.theta);
  if (!rows.length) { t.append(el("tr", {}, el("td", {}, "no folds yet"))); return; }
  t.append(el("tr", {}, el("td", {}, el("b", {}, "angle")), el("td", { class: "r" }, el("b", {}, "trim")), el("td", { class: "r" }, el("b", {}, "gap")), el("td", { class: "r" }, "")));
  for (const r of rows) {
    const trim = S.trim ? trimFor(r.theta, S.thickness, S.ref) : 0;
    t.append(el("tr", {},
      el("td", {}, `${r.theta.toFixed(1)}° ×${r.count}`),
      el("td", { class: "r" }, trim ? fmtIn(trim) : "–"),
      el("td", { class: "r" }, r.status === "collide" ? "overlap" : fmtIn(seamGap(r.theta, S.thickness))),
      el("td", { class: "r st-" + r.status, title: STATUS_TEXT[r.status] }, r.status === "ok" ? "✓" : r.status === "collide" ? "✕" : "●")));
  }
  const bad = rows.filter((r) => r.status !== "ok");
  if (bad.length) t.append(el("tr", {}, el("td", { colspan: 4, class: "st-wide", style: "padding-top:6px" },
    bad.map((r) => `${r.theta.toFixed(1)}°: ${STATUS_TEXT[r.status]}`).join(" · "))));
}

function renderPanels() { renderInspector(); renderPartList(); renderPieces(); renderSeams(); }

function hint(msg, sticky) {
  const h = $("hint3d"); h.textContent = msg;
  clearTimeout(hint.t);
  if (!sticky) return;
  hint.t = setTimeout(() => { h.textContent = "click a part to select it · drag to orbit · wheel to zoom"; }, 3500);
}

// rebuild geometry; full = also rebuild the side panels (not while dragging a slider)
let raf = 0;
function update(full, reframe = false) {
  S.model = buildModel(S.parts, { thickness: S.thickness, ref: S.ref, trim: S.trim });
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    renderMeshes();
    if (full) renderPanels(); else { renderPartList(); renderPieces(); renderSeams(); }
    if (reframe) setView("iso");
  });
  save();
}

// ---------------------------------------------------------------------------
// exports
// ---------------------------------------------------------------------------
function download(text, name, type = "image/svg+xml") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const baseName = () => {
  const roots = S.parts.filter((p) => p.on == null).map(partName);
  return ("glass3d-" + (roots[0] || "model")).replace(/[^a-z0-9-]+/gi, "-");
};

// ---------------------------------------------------------------------------
export async function init() {
  await loadPolygonClipping();
  for (const [k, p] of Object.entries(PRESETS))
    $("presets").append(el("button", { type: "button", on: { click: () => loadPreset(k) } }, p.label));
  for (const [k, a] of Object.entries(ADDERS))
    $("addParts").append(el("button", { type: "button", title: a.flat ? `add a ${k} to the selected part` : `add ${a.label}`, on: { click: () => addPart(k) } }, a.label || k));
  document.querySelectorAll("#main3d [data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("g3seams").onclick = () => { S.seams = !S.seams; $("g3seams").classList.toggle("on", S.seams); renderMeshes(); };
  $("g3undo").onclick = undo;
  $("g3t").onchange = (e) => { S.thickness = +e.target.value; update(true); };
  $("g3ref").onchange = (e) => { S.ref = e.target.value; update(true); };
  $("g3trim").onchange = (e) => { S.trim = e.target.checked; update(true); };
  $("g3cricut").onclick = () => download(cricutSVG(S.model), baseName() + "-cricut.svg");
  $("g3labeled").onclick = () => download(labeledSVG(S.model, partName(S.parts.find((p) => p.on == null) || { type: "prism", p: { top: 1 } })), baseName() + "-pattern.svg");
  $("g3edit").onclick = () => {
    const sh = editorSheet(S.model);
    window.glass2svgShowTab(false);
    window.glass2svgEditor.openPieces(sh.pieces, sh.W, sh.H, baseName() + "-pieces", sh.longEdgeIn);
  };
  $("g3save").onclick = () => download(JSON.stringify(designDoc(), null, 1), baseName() + ".glass3d.json", "application/json");
  $("g3open").onclick = () => $("g3file").click();
  $("g3file").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    let o;
    try { o = JSON.parse(await f.text()); checkDesign(o); } catch (err) {
      hint(`couldn't open ${f.name}: ${err instanceof SyntaxError ? "not a JSON file" : err.message}`, true); return;
    }
    pushUndo();
    applyDesign(o);
    syncGlassControls();
    update(true, true);
    hint(`opened ${f.name}`, true);
  };
  document.addEventListener("keydown", (e) => {
    if ($("main3d").hidden) return;
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "") && document.activeElement.type !== "range";
    if ((e.metaKey || e.ctrlKey) && e.key === "z") { e.preventDefault(); undo(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && !typing && S.sel != null) { e.preventDefault(); removeSel(); }
  });

  let restored = false;
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    if (o) { applyDesign(o); restored = true; }
  } catch (e) { /* ignore a broken cache */ }
  if (!restored) { S.parts = PRESETS.star.make(); S.nextId = 3; }
  syncGlassControls();
  initThree();
  update(true);
  requestAnimationFrame(() => setView("iso"));
  window.glass3dDebug = { S, update, setView, buildModel };
}
