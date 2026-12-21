// Geometry tests for the 3D builder: node --test tests/js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
globalThis.polygonClipping = require("../../static/vendor/polygon-clipping.umd.min.js");
const G = await import("../../static/glass3d/geom.js");
const { PRESETS } = await import("../../static/glass3d/presets.js");
const E = await import("../../static/glass3d/export.js");

const near = (a, b, tol = 0.05) => Math.abs(a - b) < tol;
const angleCounts = (m) => {
  const out = {};
  for (const s of m.seams) { const k = s.theta.toFixed(1); out[k] = (out[k] || 0) + 1; }
  return out;
};

test("a closed box has 12 right-angle seams and gets trimmed by the glass thickness", () => {
  const box = { id: 1, type: "prism", on: null, x: 0, z: 0, lift: 0, rot: 0, color: "#ccc",
    p: { ...G.defaults("prism"), w: 4, d: 4, h: 4, capTop: true, capBottom: true } };
  const m = G.buildModel([box], { thickness: 0.125 });
  assert.equal(m.pieces.length, 6);
  assert.equal(m.seams.length, 12);
  for (const s of m.seams) assert.ok(near(s.theta, 90, 0.01));
  // every edge of every face is on a 90° outward fold: trimmed by t·tan(45°) = t
  for (const p of m.pieces) assert.ok(near(G.area2(p.cut2[0]), (4 - 0.25) ** 2, 1e-6));
  assert.equal(m.groups.length, 1);
  assert.equal(m.groups[0].count, 6);
});

test("trim and solder gap follow the fold angle", () => {
  const t = 0.118;
  assert.ok(near(G.trimFor(90, t), t, 1e-9));
  assert.equal(G.trimFor(180, t), 0);
  assert.equal(G.trimFor(210, t), 0); // inward folds don't collide on the outside-face model
  assert.ok(G.trimFor(210, t, "center") > 0); // ...but do when the model is the glass middle
  assert.ok(near(G.seamGap(90, t), 2 * t * Math.SQRT1_2, 1e-9));
  assert.equal(G.seamStatus({ theta: 124.9 }, { thickness: t }), "ok");
  assert.equal(G.seamStatus({ theta: 124.9 }, { thickness: t, trim: false }), "collide");
  assert.equal(G.seamStatus({ theta: 40 }, { thickness: t }), "sharp");
});

test("star topper matches the hand-built star's angles and keeps the base cut into it", () => {
  const m = G.buildModel(PRESETS.star.make());
  const a = angleCounts(m);
  assert.equal(a["124.9"], 10); // point ridges
  assert.equal(a["60.1"], 10); // outer rim
  assert.equal(a["210.3"], 8); // valleys (2 are taken by the base)
  // where the base swallows the bottom point, the leftover facets are long
  // thin wedges: flagged as fragile points, but nothing unbuildable
  for (const p of m.pieces) assert.deepEqual(p.issues.filter((k) => k !== "point"), []);
  assert.ok(m.pieces.filter((p) => p.issues.length).length <= 4);
  const total = m.groups.reduce((s, g) => s + g.count, 0);
  assert.equal(total, m.pieces.length);
});

test("every template builds into cuttable pieces and exports", () => {
  for (const [name, pr] of Object.entries(PRESETS)) {
    const m = G.buildModel(pr.make());
    if (name !== "star") assert.deepEqual(m.warnings, [], name);
    for (const p of m.pieces) assert.equal(p.rings2.length, 1, `${name}: a piece has a hole`);
    assert.ok(!m.pieces.some((p) => p.trimFailed), name);
    if (!m.pieces.length) continue;
    const svg = E.cricutSVG(m);
    assert.match(svg, /^<svg[^>]+width="[\d.]+in"/);
    assert.equal((svg.match(/<path /g) || []).length, m.groups.length, name);
    assert.match(E.labeledSVG(m, name), /Angle gauges|pieces/);
    const sheet = E.editorSheet(m);
    assert.equal(sheet.pieces.length, m.groups.length);
  }
});

test("a steeple on a tower and a tower against the nave trim each other", () => {
  const m = G.buildModel(PRESETS.chapel.make());
  // the nave's front wall loses the strip the tower covers: narrow pieces remain
  const navePieces = m.pieces.filter((p) => p.partId === 1);
  assert.ok(navePieces.length >= 2);
  assert.equal(m.seams.filter((s) => s.status !== "ok").length, 0);
});

test("offsetRing moves each edge inward by its own amount", () => {
  const sq = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const out = G.offsetRing(sq, [0.1, 0, 0.2, 0]);
  assert.deepEqual(out.map((q) => q.map((x) => +x.toFixed(6))), [[0, 0.1], [2, 0.1], [2, 1.8], [0, 1.8]]);
  assert.equal(G.offsetRing([[0, 0], [1, 0], [0.5, 0.2]], [0.5, 0.5, 0.5]), null);
});

test("windows and doors are set into the wall with lead lines, never a hole", () => {
  const wall = { id: 1, type: "prism", on: null, x: 0, z: 0, lift: 0, rot: 0, color: "#ccc", p: { ...G.defaults("prism"), w: 6, d: 4, h: 5 } };
  const win = { id: 2, type: "flat", shape: "window", on: 1, mode: "face", face: 1, x: 0, z: 0, lift: 0, rot: 0, color: "#fc0", p: { ...G.defaults("flat"), w: 1.2, h: 2, v: 1.5 } };
  const plain = G.buildModel([wall]);
  const m = G.buildModel([wall, win]);
  assert.ok(m.pieces.every((p) => p.rings2.length === 1));
  assert.equal(m.pieces.filter((p) => p.partId === 2).length, 1); // the window is its own piece
  // the front wall splits around it: up from the arch peak to the top, down both sides
  const front = m.pieces.filter((p) => p.partId === 1).length - (plain.pieces.length - 1);
  assert.equal(front, 3, `front wall in ${front} pieces`); // left and right strips, a piece below
  // and the glass adds up: wall + window area is unchanged
  const sum = (mm) => mm.pieces.reduce((s, p) => s + p.area, 0);
  assert.ok(near(sum(m), sum(plain), 0.02));
  assert.deepEqual(m.warnings, []);
});

test("cuttability flags holes, slivers, deep notches and needle points", () => {
  const sq = [[0, 0], [2, 0], [2, 2], [0, 2]];
  assert.deepEqual(G.cuttability([sq]), []);
  assert.deepEqual(G.cuttability([sq, [[0.5, 0.5], [0.5, 1], [1, 1], [1, 0.5]]]), ["hole"]);
  assert.deepEqual(G.cuttability([[[0, 0], [3, 0], [3, 0.1], [0, 0.1]]]), ["sliver"]);
  // an L with a square inside corner
  assert.deepEqual(G.cuttability([[[0, 0], [2, 0], [2, 2], [1.4, 2], [1.4, 0.6], [0, 0.6]]]), ["notch"]);
  assert.deepEqual(G.cuttability([[[0, 0], [4, 0], [0, 1.2]]]), ["point"]);
});

test("a cross topper is split at its crooks into pieces that can be cut", () => {
  const spire = { id: 1, type: "prism", on: null, x: 0, z: 0, lift: 0, rot: 0, color: "#ccc", p: { ...G.defaults("prism"), w: 2, d: 2, h: 3, top: 0 } };
  const cross = { id: 2, type: "flat", shape: "cross", on: 1, mode: "top", face: 0, x: 0, z: 0, lift: 0, rot: 90, color: "#fc0", p: { ...G.defaults("flat"), w: 1.2, h: 2 } };
  const m = G.buildModel([spire, cross]);
  const bits = m.pieces.filter((p) => p.partId === 2);
  assert.equal(bits.length, 3);
  for (const b of bits) assert.deepEqual(b.issues, []);
});
