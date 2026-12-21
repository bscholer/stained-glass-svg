// glass3d geometry core: parts -> flat glass pieces, seams, thickness trims.
// Pure ES module, no DOM. Units are inches; x right, y up, z toward the viewer.
//
// A scene is a list of parts. Every part is a solid made of flat faces and
// one or more convex "cells" (its volume). Where parts overlap, each face is
// cut back to the region outside every other part's volume, so parts trim each
// other the way a glazier would: a steeple on a tower, a base pushed into a
// star. Flat decorations (doors, windows, a rooster) are separate pieces that
// sit on a face and are not cut.
//
// polygonClipping (MIT, vendored) does the 2D boolean step; pass it in or
// expose it as globalThis.polygonClipping.

export const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => scl(a, 1 / len(a));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const centroid = (vs) => scl(vs.reduce(add, [0, 0, 0]), 1 / vs.length);
export const area2 = (pts) => {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
};
export const vec = { sub, add, scl, dot, cross, len, nrm };

// ---------------------------------------------------------------------------
// part catalogue
// ---------------------------------------------------------------------------
// Each type lists its editable params (label, min, max, step, default).
// `stack: true` means other parts can sit on top of it.
export const PART_TYPES = {
  prism: {
    label: "walls", stack: true,
    params: {
      sides: { label: "sides", min: 3, max: 12, step: 1, def: 4 },
      w: { label: "width", min: 0.5, max: 24, step: 0.05, def: 4 },
      d: { label: "depth", min: 0.5, max: 24, step: 0.05, def: 4 },
      h: { label: "height", min: 0.25, max: 24, step: 0.05, def: 3 },
      top: { label: "top size (× base)", min: 0, max: 1.5, step: 0.005, def: 1 },
      twist: { label: "corner angle", min: 0, max: 90, step: 1, def: 0, unit: "°" },
    },
    flags: { capTop: { label: "glass top", def: false }, capBottom: { label: "glass bottom", def: false } },
  },
  gable: {
    label: "gable roof", stack: true,
    params: {
      w: { label: "span", min: 0.5, max: 24, step: 0.05, def: 4 },
      d: { label: "length", min: 0.5, max: 24, step: 0.05, def: 4 },
      h: { label: "rise", min: 0.2, max: 12, step: 0.05, def: 2 },
    },
    flags: {},
  },
  star: {
    label: "star", stack: true,
    params: {
      points: { label: "points", min: 4, max: 9, step: 1, def: 5 },
      R: { label: "tip radius", min: 1, max: 12, step: 0.05, def: 4.5 },
      ratio: { label: "inner radius (× tip)", min: 0.25, max: 0.75, step: 0.005, def: 0.45 },
      depth: { label: "center raised", min: 0.2, max: 4, step: 0.05, def: 1 },
    },
    flags: {},
  },
  flat: {
    label: "flat piece", stack: false,
    params: {
      w: { label: "width", min: 0.25, max: 12, step: 0.05, def: 1.2 },
      h: { label: "height", min: 0.25, max: 12, step: 0.05, def: 2 },
      u: { label: "left / right", min: -12, max: 12, step: 0.05, def: 0 },
      v: { label: "up / down", min: -2, max: 24, step: 0.05, def: 0 },
    },
    flags: {},
  },
};

export const FLAT_SHAPES = {
  door: [[-0.5, 0], [0.5, 0], [0.5, 0.72], [0.42, 0.85], [0.25, 0.95], [0, 1], [-0.25, 0.95], [-0.42, 0.85], [-0.5, 0.72]],
  window: [[-0.5, 0], [0.5, 0], [0.5, 0.65], [0.35, 0.86], [0, 1], [-0.35, 0.86], [-0.5, 0.65]],
  rect: [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]],
  round: Array.from({ length: 12 }, (_, i) => [0.5 * Math.cos(2 * Math.PI * i / 12), 0.5 + 0.5 * Math.sin(2 * Math.PI * i / 12)]),
  diamond: [[0, 0], [0.5, 0.5], [0, 1], [-0.5, 0.5]],
  heart: [[0, 0], [0.42, 0.42], [0.5, 0.66], [0.45, 0.86], [0.3, 0.97], [0.13, 0.95], [0, 0.82], [-0.13, 0.95], [-0.3, 0.97], [-0.45, 0.86], [-0.5, 0.66], [-0.42, 0.42]],
  cross: [[-0.15, 0], [0.15, 0], [0.15, 0.56], [0.5, 0.56], [0.5, 0.84], [0.15, 0.84], [0.15, 1], [-0.15, 1], [-0.15, 0.84], [-0.5, 0.84], [-0.5, 0.56], [-0.15, 0.56]],
  rooster: [[-0.45, 0], [0.28, 0], [0.48, 0.33], [0.36, 0.52], [0.5, 0.9], [0.32, 1], [0.2, 0.71], [-0.12, 0.67], [-0.36, 0.9], [-0.56, 0.52]],
  tree: [[0, 1], [0.24, 0.66], [0.13, 0.66], [0.38, 0.33], [0.22, 0.33], [0.5, 0.14], [0.13, 0.14], [0.13, 0], [-0.13, 0], [-0.13, 0.14], [-0.5, 0.14], [-0.22, 0.33], [-0.38, 0.33], [-0.13, 0.66], [-0.24, 0.66]],
};

export function defaults(type) {
  const t = PART_TYPES[type];
  const p = {};
  for (const [k, v] of Object.entries(t.params)) p[k] = v.def;
  for (const [k, v] of Object.entries(t.flags)) p[k] = v.def;
  return p;
}

// ---------------------------------------------------------------------------
// placement
// ---------------------------------------------------------------------------
// part = { id, type, on (parent id | null), x, z (offset from parent), lift,
//          rot (deg about y), color, p: {...params}, shape?, face?, mode? }
// Flat pieces: mode "face" sits on parent wall `face`; mode "top" stands on
// the parent's top point (a rooster on a steeple).

export function partHeight(part) {
  const p = part.p;
  if (part.type === "star") return p.R; // anchored at center; top = center + R
  if (part.type === "flat") return 0;
  return p.h;
}

export function placeAll(parts) {
  const byId = new Map(parts.map((q) => [q.id, q]));
  const done = new Map();
  const place = (q, guard = 0) => {
    if (done.has(q.id)) return done.get(q.id);
    let base = [q.x || 0, 0, q.z || 0];
    const par = q.on != null ? byId.get(q.on) : null;
    if (par && guard < 50 && par.type !== "flat") {
      const pp = place(par, guard + 1);
      base = [pp.pos[0] + (q.x || 0), pp.pos[1] + partHeight(par), pp.pos[2] + (q.z || 0)];
    }
    const pos = [base[0], base[1] + (q.lift || 0), base[2]];
    const r = { pos, rot: (q.rot || 0) * DEG };
    done.set(q.id, r);
    return r;
  };
  parts.forEach((q) => place(q));
  return done;
}

const rotY = (v, a) => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
const xf = (pl) => (v) => add(rotY(v, pl.rot), pl.pos);

// ---------------------------------------------------------------------------
// solids
// ---------------------------------------------------------------------------
function plane3(a, b, c, ref) {
  let n = cross(sub(b, a), sub(c, a));
  n = scl(n, 1 / len(n));
  let d = -dot(n, a);
  if (dot(n, ref) + d < 0) { n = scl(n, -1); d = -d; }
  return { n, d }; // inside: dot(n,p)+d >= 0
}

function outwardFace(vs, interior, meta) {
  let n = nrm(cross(sub(vs[1], vs[0]), sub(vs[2], vs[0])));
  if (dot(n, sub(centroid(vs), interior)) < 0) { n = scl(n, -1); vs = vs.slice().reverse(); }
  return { vs, n, ...meta };
}

export function prismRing(p) {
  const N = Math.max(3, Math.round(p.sides)), k = 1 / Math.cos(Math.PI / N);
  const out = [];
  for (let i = 0; i < N; i++) {
    const a = (p.twist || 0) * DEG + Math.PI / N + 2 * Math.PI * i / N - Math.PI / 2;
    out.push([(p.w / 2) * k * Math.cos(a), (p.d / 2) * k * Math.sin(a)]);
  }
  return out;
}

// Returns { faces: [{vs, n, kind, open?}], cells: [[plane...]], top: point, walls: [face index...] }
export function solidOf(part, pl) {
  const T = xf(pl), p = part.p;
  if (part.type === "prism") {
    const ring = prismRing(p), N = ring.length, s = Math.max(0, p.top);
    const bot = ring.map(([x, z]) => T([x, 0, z]));
    const top = ring.map(([x, z]) => T([x * s, p.h, z * s]));
    const apex = T([0, p.h, 0]);
    const inside = T([0, p.h * 0.35, 0]);
    const faces = [], walls = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const vs = s < 1e-3 ? [bot[i], bot[j], apex] : [bot[i], bot[j], top[j], top[i]];
      walls.push(faces.length);
      faces.push(outwardFace(vs, inside, { kind: s < 1e-3 ? "steeple" : "wall", wall: i }));
    }
    if (p.capBottom) faces.push(outwardFace(bot.slice(), inside, { kind: "bottom" }));
    if (p.capTop && s >= 1e-3) faces.push(outwardFace(top.slice(), inside, { kind: "top" }));
    const cell = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      cell.push(plane3(bot[i], bot[j], s < 1e-3 ? apex : top[j], inside));
    }
    cell.push(plane3(bot[0], bot[1], bot[2], inside));
    if (s >= 1e-3) cell.push(plane3(top[0], top[1], top[2], inside));
    return { faces, cells: [cell], top: apex, walls };
  }
  if (part.type === "gable") {
    const w = p.w / 2, d = p.d / 2, h = p.h;
    const A = T([-w, 0, d]), B = T([w, 0, d]), C = T([w, 0, -d]), D = T([-w, 0, -d]);
    const Rf = T([0, h, d]), Rb = T([0, h, -d]);
    const inside = T([0, h * 0.3, 0]);
    const faces = [
      outwardFace([B, C, Rb, Rf], inside, { kind: "roof", wall: 0 }),
      outwardFace([D, A, Rf, Rb], inside, { kind: "roof", wall: 1 }),
      outwardFace([A, B, Rf], inside, { kind: "gable", wall: 2 }),
      outwardFace([C, D, Rb], inside, { kind: "gable", wall: 3 }),
    ];
    const cell = [plane3(B, C, Rb, inside), plane3(D, A, Rf, inside), plane3(A, B, Rf, inside), plane3(C, D, Rb, inside), plane3(A, B, C, inside)];
    return { faces, cells: [cell], top: T([0, h, 0]), walls: [2, 0, 3, 1] };
  }
  if (part.type === "star") {
    const n = Math.max(3, Math.round(p.points)), R = p.R, r = R * p.ratio, h = p.depth;
    const P = [];
    for (let k = 0; k < 2 * n; k++) {
      const a = Math.PI / 2 + Math.PI * k / n, rad = k % 2 ? r : R;
      P.push(T([rad * Math.cos(a), rad * Math.sin(a), 0]));
    }
    const O = T([0, 0, 0]), Cf = T([0, 0, h]), Cb = T([0, 0, -h]);
    const faces = [], cells = [];
    for (let k = 0; k < 2 * n; k++) {
      const a = P[k], b = P[(k + 1) % (2 * n)];
      faces.push(outwardFace([Cf, a, b], O, { kind: k % 2 ? "star facet" : "star facet", side: "front", k }));
      faces.push(outwardFace([Cb, a, b], O, { kind: "star facet", side: "back", k }));
      const c = centroid([O, a, b]);
      const ax = T([0, 0, 1]), up = sub(ax, O);
      cells.push([plane3(O, a, add(O, up), c), plane3(a, b, add(a, up), c), plane3(b, O, add(b, up), c),
        plane3(Cf, a, b, c), plane3(Cb, a, b, c)]);
    }
    return { faces, cells, top: P[0], walls: [] };
  }
  return { faces: [], cells: [], top: pl.pos, walls: [] };
}

// world-space polygon of a flat decoration
export function flatPolygon(part, parentSolid, pl) {
  const p = part.p, shape = FLAT_SHAPES[part.shape] || FLAT_SHAPES.rect;
  if (part.mode === "face" && parentSolid && parentSolid.walls.length) {
    const fi = parentSolid.walls[((part.face || 0) % parentSolid.walls.length + parentSolid.walls.length) % parentSolid.walls.length];
    const f = parentSolid.faces[fi];
    // bottom edge = the two lowest vertices
    const vs = f.vs;
    let best = 0, bl = Infinity;
    vs.forEach((v, i) => { const w = vs[(i + 1) % vs.length]; const s = v[1] + w[1]; if (s < bl) { bl = s; best = i; } });
    const b0 = vs[best], b1 = vs[(best + 1) % vs.length];
    const ex = nrm(sub(b1, b0));
    let ey = cross(f.n, ex);
    if (ey[1] < 0) ey = scl(ey, -1);
    const o = scl(add(b0, b1), 0.5); // in the face plane: openings are set into the wall
    const pts = shape.map(([sx, sy]) => add(o, add(scl(ex, p.u + sx * p.w), scl(ey, p.v + sy * p.h))));
    return { vs: pts, n: f.n, rod: null };
  }
  // standing on the parent's top point, facing +z rotated by the part's rot
  const topPt = parentSolid ? parentSolid.top : pl.pos;
  const a = pl.rot, ex = [Math.cos(a), 0, -Math.sin(a)], ey = [0, 1, 0];
  const rodLen = 0.35;
  const o = add(topPt, [0, rodLen + p.v, 0]);
  const pts = shape.map(([sx, sy]) => add(o, add(scl(ex, p.u + sx * p.w), scl(ey, sy * p.h))));
  return { vs: pts, n: cross(ex, ey), rod: [topPt, o] };
}

// ---------------------------------------------------------------------------
// 2D helpers
// ---------------------------------------------------------------------------
function basisFor(vs, n) {
  let bi = 0, bl = -1;
  vs.forEach((v, i) => { const L = len(sub(vs[(i + 1) % vs.length], v)); if (L > bl) { bl = L; bi = i; } });
  const o = vs[bi], e1 = nrm(sub(vs[(bi + 1) % vs.length], o)), e2 = cross(n, e1);
  return {
    o, e1, e2, n,
    to2: (v) => { const d = sub(v, o); return [dot(d, e1), dot(d, e2)]; },
    to3: ([u, w]) => add(o, add(scl(e1, u), scl(e2, w))),
  };
}

function clipPoly(poly, pl) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = dot(pl.n, a) + pl.d, db = dot(pl.n, b) + pl.d;
    if (da >= -1e-9) out.push(a);
    if ((da >= -1e-9) !== (db >= -1e-9)) { const t = da / (da - db); out.push(add(a, scl(sub(b, a), t))); }
  }
  return out;
}
const clipAll = (poly, planes) => planes.reduce((q, pl) => (q.length >= 3 ? clipPoly(q, pl) : q), poly);

export function cleanRing(pts, lenTol = 1e-5, crTol = 1e-7, distTol = 0) {
  let r = pts.slice();
  if (r.length > 1 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-9) r.pop();
  let changed = true;
  while (changed && r.length >= 3) {
    changed = false;
    for (let i = 0; i < r.length; i++) {
      const p = r[(i - 1 + r.length) % r.length], c = r[i], n = r[(i + 1) % r.length];
      const L1 = Math.hypot(c[0] - p[0], c[1] - p[1]), L3 = Math.hypot(n[0] - p[0], n[1] - p[1]);
      const cr = (c[0] - p[0]) * (n[1] - c[1]) - (c[1] - p[1]) * (n[0] - c[0]);
      // drop repeated points and points that sit (almost) on the line between their neighbours
      if (L1 < lenTol || Math.abs(cr) < crTol || (L3 > 1e-9 && Math.abs(cr) / L3 < distTol)) { r.splice(i, 1); changed = true; break; }
    }
  }
  return r;
}

export function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function aabb(vs) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const v of vs) for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], v[i]); mx[i] = Math.max(mx[i], v[i]); }
  return { mn, mx };
}
const boxesTouch = (a, b, e = 1e-3) => [0, 1, 2].every((i) => a.mn[i] <= b.mx[i] + e && b.mn[i] <= a.mx[i] + e);

// 2D frame on a face with e2 pointing "up" the face (world +y projected),
// so lead lines can run vertically the way a glazier draws them
function uprightBasis(vs, n) {
  let up = sub([0, 1, 0], scl(n, n[1]));
  if (len(up) < 0.3) up = sub([0, 0, -1], scl(n, -n[2])); // flat faces: "up" = away from the viewer
  const e2 = nrm(up), e1 = cross(e2, n), o = vs[0];
  return {
    o, e1, e2, n,
    to2: (v) => { const d = sub(v, o); return [dot(d, e1), dot(d, e2)]; },
    to3: ([u, w]) => add(o, add(scl(e1, u), scl(e2, w))),
  };
}

const closeRing = (r) => [...r, r[0]];
const polysOf = (res) => res.map((poly) => poly.map((r) => r.slice(0, -1)));

// first hit of a ray (from p along +/-y) with any ring edge, ignoring hits closer than `skip`
function castY(p, dir, rings, skip = 1e-3) {
  let best = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    if ((a[0] - p[0]) * (b[0] - p[0]) > 0) continue; // edge doesn't straddle x
    if (Math.abs(a[0] - b[0]) < 1e-9) { // vertical edge on the ray: take its near end
      for (const q of [a, b]) { const t = (q[1] - p[1]) * dir; if (Math.abs(q[0] - p[0]) < 1e-6 && t > skip && t < best) best = t; }
      continue;
    }
    const y = a[1] + (b[1] - a[1]) * (p[0] - a[0]) / (b[0] - a[0]);
    const t = (y - p[1]) * dir;
    if (t > skip && t < best) best = t;
  }
  return best;
}

// first hit of a ray from p along unit d with any ring edge
function castRay(p, d, rings, skip = 1e-3, info = null) {
  let best = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = a[0] - p[0], wy = a[1] - p[1];
    const t = (wx * ey - wy * ex) / den, u = (wx * d[1] - wy * d[0]) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9 && t > skip && t < best) { best = t; if (info) info.edge = [ex, ey]; }
  }
  return best;
}
function thinRect(a, b, w) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L * w, ny = (b[0] - a[0]) / L * w;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
}

// A deep inside corner (where a roof ridge or another part notches into a
// face, or the crook of a cross) can't be scored: carry one of its edges on
// across the piece, splitting it in two.
function splitNotches(region, pc, W = 2e-4) {
  for (let pass = 0; pass < 3; pass++) {
    const polys2 = polysOf(region), rings2 = polys2.flat(), more = [];
    for (const poly of polys2) {
      // clean first: the cut lines leave hairline steps that look like notches
      let r = cleanRing(poly[0], 0.004, 2e-5, 0.003); if (r.length < 3) continue;
      if (area2(r) < 0) r = r.slice().reverse();
      const n = r.length;
      for (let i = 0; i < n; i++) {
        const p = r[(i - 1 + n) % n], c = r[i], q = r[(i + 1) % n];
        const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]), a2 = Math.atan2(q[1] - c[1], q[0] - c[0]);
        if (((a1 - a2) / DEG + 720) % 360 <= 255) continue;
        // extend one of the corner's edges, the shorter way across, but not
        // one that meets the far side at a needle angle
        let best = null;
        for (const from of [p, q]) {
          const L = Math.hypot(c[0] - from[0], c[1] - from[1]); if (L < 1e-6) continue;
          const d = [(c[0] - from[0]) / L, (c[1] - from[1]) / L];
          const info = {};
          const t = castRay(c, d, rings2, 1e-3, info);
          if (!Number.isFinite(t)) continue;
          const el = Math.hypot(info.edge[0], info.edge[1]);
          const cos = Math.abs(d[0] * info.edge[0] + d[1] * info.edge[1]) / el;
          const meet = Math.acos(Math.min(1, cos)) / DEG; // 90 = square
          if (meet >= 25 && (!best || t < best.t)) best = { t, d, meet };
        }
        if (best && best.t > 0.03) more.push(thinRect(c, [c[0] + best.d[0] * best.t, c[1] + best.d[1] * best.t], W));
      }
    }
    if (!more.length) break;
    try { region = pc.difference(region, ...more.map((c) => [closeRing(c)])); } catch (e) { break; }
  }
  return region;
}

// A face, minus where other parts cut into it, with openings (doors,
// windows) set into it. Glass can't have a hole in it, so every opening and
// every hole gets lead lines: one straight up from its highest point and one
// straight down from each side, ending at the next edge or opening. That
// leaves only simple pieces: strips beside the opening, a piece above split
// at the peak, a piece below.
function subdivideFace(face, holes3, openings, pc) {
  const B = uprightBasis(face.vs, face.n);
  let region = null, grid = 0;
  for (const g of [1e-5, 1e-4, 3e-4, 1e-3]) {
    const snap = (q) => [Math.round(q[0] / g) * g, Math.round(q[1] / g) * g];
    const subj = [closeRing(cleanRing(face.vs.map(B.to2).map(snap)))];
    const clips = holes3.filter((h) => h.length >= 3).map((h) => cleanRing(cleanRing(h.map(B.to2)).map(snap)))
      .filter((r) => r.length >= 3 && Math.abs(area2(r)) > 1e-5).map((r) => [closeRing(r)]);
    try { region = clips.length ? pc.difference(subj, ...clips) : [subj]; grid = g; break; } catch (e) { region = null; }
  }
  if (!region) return [];
  const out = [];
  const push = (rings, meta) => {
    rings = rings.map((r) => cleanRing(r, 0.004, 2e-5, 0.003)).filter((r) => r.length >= 3);
    if (!rings.length) return;
    let outer = rings[0];
    if (area2(outer) < 0) outer = outer.slice().reverse();
    const holes = rings.slice(1).map((h) => (area2(h) > 0 ? h.slice().reverse() : h));
    const A = area2(outer) - holes.reduce((s2, h) => s2 + Math.abs(area2(h)), 0);
    if (A < 0.01) return;
    out.push({ basis: B, n: face.n, rings2: [outer, ...holes], area: A, ...meta });
  };
  // openings become their own pieces, clipped to the face
  const openPolys = [];
  for (const o of openings) {
    const ring = cleanRing(o.vs.map(B.to2));
    if (ring.length < 3) continue;
    let r = ring; if (area2(r) < 0) r = r.slice().reverse();
    let res;
    try { res = pc.intersection(region, [closeRing(r)]); } catch (e) { continue; }
    for (const poly of polysOf(res)) {
      openPolys.push(poly[0]);
      for (const bit of polysOf(splitNotches([poly.map(closeRing)], pc))) push(bit, { opening: o.part });
    }
  }
  try { if (openPolys.length) region = pc.difference(region, ...openPolys.map((r) => [closeRing(r)])); } catch (e) { /* keep uncut */ }
  // everything a lead line has to connect to the outside edge
  const polys = polysOf(region);
  const allRings = polys.flat();
  const islands = [...openPolys, ...polys.flatMap((p) => p.slice(1))];
  const W = 2e-4; // cut width; seams are matched with a 0.01" tolerance
  const cutters = [];
  const line = (x, y0, y1) => { if (Math.abs(y1 - y0) > 0.03 && Number.isFinite(y1)) cutters.push([[x - W, Math.min(y0, y1)], [x + W, Math.min(y0, y1)], [x + W, Math.max(y0, y1)], [x - W, Math.max(y0, y1)]]); };
  for (const r of islands) {
    const xs = r.map((q) => q[0]), ys = r.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const tol = 1e-3;
    const ymax = Math.max(...ys);
    const top = r.filter((q) => q[1] > ymax - tol).sort((a, b) => Math.abs(a[0] - cx) - Math.abs(b[0] - cx))[0];
    const xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys);
    const left = r.filter((q) => q[0] < xmin + tol).sort((a, b) => a[1] - b[1])[0];
    const right = r.filter((q) => q[0] > xmax - tol).sort((a, b) => a[1] - b[1])[0];
    const up = castY(top, 1, allRings); line(top[0], top[1], top[1] + up);
    // square-bottomed openings (doors, arched windows): lines down both sides.
    // Rounded bottoms (a round window, a heart): one line down from the lowest point.
    const flatBottom = left[1] < ymin + 0.02 && right[1] < ymin + 0.02 && xmax - xmin > 0.05;
    const downs = flatBottom ? [left, right]
      : [r.filter((q) => q[1] < ymin + tol).sort((a, b) => Math.abs(a[0] - cx) - Math.abs(b[0] - cx))[0]];
    for (const q of downs) { const dn = castY(q, -1, allRings); line(q[0], q[1], q[1] - dn); }
  }
  if (cutters.length) {
    try { region = pc.difference(region, ...cutters.map((c) => [closeRing(c)])); } catch (e) { /* keep */ }
  }
  region = splitNotches(region, pc);
  for (const poly of polysOf(region)) push(poly, {});
  return out;
}

// ---------------------------------------------------------------------------
// the whole model
// ---------------------------------------------------------------------------
export function buildModel(parts, opts = {}) {
  const pc = opts.polygonClipping || globalThis.polygonClipping;
  const t = opts.thickness ?? 0.118;
  const trimOn = opts.trim !== false;
  const placed = placeAll(parts);
  const solids = new Map();
  for (const q of parts) if (q.type !== "flat") solids.set(q.id, solidOf(q, placed.get(q.id)));

  // grow each cell a hair so faces lying on another part's surface are cut too
  const EPS = 3e-4;
  const cellInfo = [];
  for (const [id, s] of solids) for (const cell of s.cells) {
    const grown = cell.map((pl) => ({ n: pl.n, d: pl.d + EPS }));
    const vs = s.faces.flatMap((f) => f.vs);
    cellInfo.push({ id, planes: grown, box: aabb(vs) });
  }

  // doors and windows are set into a face: group them by host face
  const openingsOn = new Map();
  for (const q of parts) {
    if (q.type !== "flat" || q.mode !== "face") continue;
    const host = solids.get(q.on);
    if (!host || !host.walls.length) continue;
    const fi = host.walls[((q.face || 0) % host.walls.length + host.walls.length) % host.walls.length];
    const f = flatPolygon(q, host, placed.get(q.id));
    const k = q.on + ":" + fi;
    if (!openingsOn.has(k)) openingsOn.set(k, []);
    openingsOn.get(k).push({ vs: f.vs, part: q });
  }
  const pieces = [];
  for (const q of parts) {
    if (q.type === "flat") continue;
    const s = solids.get(q.id);
    s.faces.forEach((f, fi) => {
      const fb = aabb(f.vs);
      const hidden = cellInfo.filter((c) => c.id !== q.id && boxesTouch(fb, c.box)).map((c) => clipAll(f.vs, c.planes)).filter((h) => h.length >= 3);
      for (const pcs of subdivideFace(f, hidden, openingsOn.get(q.id + ":" + fi) || [], pc)) {
        const o = pcs.opening;
        delete pcs.opening;
        pieces.push(o ? { ...pcs, partId: o.id, kind: o.shape || "opening", color: o.color, solid: true, hostId: q.id }
          : { ...pcs, partId: q.id, kind: f.kind, color: q.color, solid: true });
      }
    });
  }
  // toppers standing on a peak (rooster, cross)
  const rods = [];
  for (const q of parts) {
    if (q.type !== "flat" || q.mode === "face") continue;
    const par = parts.find((r) => r.id === q.on);
    const f = flatPolygon(q, par ? solids.get(par.id) : null, placed.get(q.id));
    if (f.rod) rods.push(f.rod);
    let n = nrm(cross(sub(f.vs[1], f.vs[0]), sub(f.vs[2], f.vs[0])));
    const B = basisFor(f.vs, n);
    let ring = cleanRing(f.vs.map(B.to2));
    if (area2(ring) < 0) ring = ring.reverse();
    for (let bit of polysOf(splitNotches([[closeRing(ring)]], pc))) {
      bit = bit.map((r) => cleanRing(r, 0.004, 2e-5, 0.003));
      if (area2(bit[0]) < 0) bit[0] = bit[0].slice().reverse();
      pieces.push({ basis: B, n, rings2: bit, area: area2(bit[0]), partId: q.id, kind: q.shape || "flat", color: q.color, solid: false });
    }
  }
  pieces.forEach((p, i) => { p.index = i; });

  const seams = findSeams(pieces);
  applyTrims(pieces, seams, t, trimOn, opts.ref);
  const groups = groupPieces(pieces);
  const warnings = [];
  for (const p of pieces) p.issues = cuttability(p.rings2);
  const counts = {};
  for (const p of pieces) for (const k of p.issues) counts[k] = (counts[k] || 0) + 1;
  for (const [k, n] of Object.entries(counts)) warnings.push(`${n} piece${n > 1 ? "s" : ""}: ${ISSUE_TEXT[k]}`);
  const bad = pieces.filter((p) => p.trimFailed).length;
  if (bad) warnings.push(`${bad} piece${bad > 1 ? "s are" : " is"} too small for the glass thickness at these angles.`);
  for (const s of seams) s.status = seamStatus(s, opts);
  return { parts, placed, solids, pieces, seams, groups, rods, warnings, thickness: t, ref: opts.ref || "outside", trim: trimOn };
}

// ---------------------------------------------------------------------------
// can it actually be cut? (the 3D counterpart of the 2D editor's checks)
// ---------------------------------------------------------------------------
export const ISSUE_TEXT = {
  hole: "has a hole in it, which glass can't have. Move the part so it meets an edge.",
  notch: "has a deep inside corner that can't be scored. Add a lead line there or round it off.",
  sliver: "is a sliver under 1/4\" wide, which will break. Move an opening or a part away from the edge.",
  point: "has a needle-sharp point under 20°, which will snap.",
};
export function cuttability(rings, o = {}) {
  const issues = [];
  if (rings.length > 1) issues.push("hole");
  const r = rings[0], n = r.length;
  let per = 0;
  for (let i = 0; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  // width of the rectangle with the same area and perimeter (a long strip's
  // width; a square's side). Slimmer than ~1/4" and it breaks when cut.
  const A = Math.abs(area2(r)), s = per / 2, disc = s * s - 4 * A;
  const width = disc > 0 ? (s - Math.sqrt(disc)) / 2 : Math.sqrt(A);
  if (width < (o.minWidth ?? 0.22)) issues.push("sliver");
  let notch = false, point = false;
  for (let i = 0; i < n; i++) {
    const p = r[(i - 1 + n) % n], c = r[i], q = r[(i + 1) % n];
    const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]), a2 = Math.atan2(q[1] - c[1], q[0] - c[0]);
    let inside = ((a1 - a2) / DEG + 720) % 360; // interior angle (ring is CCW)
    if (inside > (o.maxReflex ?? 255)) notch = true;
    if (inside < (o.minPoint ?? 20) && Math.hypot(p[0] - c[0], p[1] - c[1]) > 0.05 && Math.hypot(q[0] - c[0], q[1] - c[1]) > 0.05) point = true;
  }
  if (notch) issues.push("notch");
  if (point) issues.push("point");
  return issues;
}

// ---------------------------------------------------------------------------
// seams
// ---------------------------------------------------------------------------
function ringEdges3(p) {
  const out = [];
  p.rings2.forEach((r, ri) => {
    const r3 = r.map(p.basis.to3);
    r3.forEach((a, i) => out.push({ a, b: r3[(i + 1) % r3.length], ring: ri, i, piece: p }));
  });
  return out;
}

// inside angle between two pieces along their shared edge (degrees, 0-360)
function insideAngle(e1, e2) {
  const p1 = e1.piece, p2 = e2.piece;
  const dir = nrm(sub(e1.b, e1.a));
  // rings run CCW about the outward normal, so the inside is to the left: n x dir
  const u1 = cross(p1.n, dir);
  const d2 = nrm(sub(e2.b, e2.a));
  const u2 = cross(p2.n, d2);
  const ang = Math.acos(clamp(dot(u1, u2), -1, 1)) / DEG;
  return dot(p1.n, u2) < 0 ? ang : 360 - ang;
}

export function findSeams(pieces) {
  const edges = pieces.filter((p) => p.solid).flatMap(ringEdges3);
  const seams = [];
  const tol = 0.01;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const d = sub(e.b, e.a), L = len(d);
    if (L < 1e-6) continue;
    const u = scl(d, 1 / L);
    for (let j = i + 1; j < edges.length; j++) {
      const f = edges[j];
      if (f.piece === e.piece) continue;
      // f must lie on e's line
      const fa = sub(f.a, e.a), fb = sub(f.b, e.a);
      const ta = dot(fa, u), tb = dot(fb, u);
      if (len(sub(fa, scl(u, ta))) > tol || len(sub(fb, scl(u, tb))) > tol) continue;
      const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(L, Math.max(ta, tb));
      if (hi - lo < 0.05) continue;
      const theta = insideAngle(e, f);
      seams.push({ e, f, theta, length: hi - lo, a: add(e.a, scl(u, lo)), b: add(e.a, scl(u, hi)) });
    }
  }
  return seams;
}

// How much to shorten an edge so square-ground glass of thickness t fits.
// ref "outside": the model is the outside surface; only outward folds collide.
// ref "center": the model is the middle of the glass; both kinds of fold
// collide by half as much.
export const trimFor = (theta, t, ref = "outside") => {
  if (Math.abs(theta - 180) < 0.5) return 0;
  if (ref === "center") return (t / 2) * Math.tan(Math.abs(180 - theta) / 2 * DEG);
  return theta < 180 ? t * Math.tan((180 - theta) / 2 * DEG) : 0;
};

// Width of the V the solder bead fills once the pieces are trimmed so their
// corners meet. It depends only on the fold angle and the glass thickness.
export const seamGap = (theta, t) => 2 * t * Math.sin(Math.abs(180 - theta) / 2 * DEG);

export function seamStatus(s, opts = {}) {
  const t = opts.thickness ?? 0.118, maxGap = opts.maxGap ?? 0.1875, minAngle = opts.minAngle ?? 50;
  if (opts.trim === false && trimFor(s.theta, t, opts.ref) > 0.01) return "collide";
  if (s.theta < minAngle) return "sharp";
  if (seamGap(s.theta, t) > maxGap) return "wide";
  return "ok";
}

// Shorten each edge on an outward fold so the back corners of the two pieces
// meet instead of colliding (square-ground edges). Inward folds need nothing.
function applyTrims(pieces, seams, t, on, ref) {
  for (const p of pieces) { p.trims = p.rings2.map((r) => r.map(() => 0)); p.cut2 = p.rings2; }
  if (!on || t <= 0) return;
  for (const s of seams) {
    const tr = Math.min(trimFor(s.theta, t, ref), 0.6);
    for (const e of [s.e, s.f]) {
      const arr = e.piece.trims[e.ring];
      arr[e.i] = Math.max(arr[e.i], tr);
    }
  }
  for (const p of pieces) {
    if (!p.solid) continue;
    const out = p.rings2.map((ring, ri) => offsetRing(ring, p.trims[ri]));
    if (out.some((r, ri) => !r || Math.abs(area2(r)) < 0.005 || Math.sign(area2(r)) !== Math.sign(area2(p.rings2[ri])))) {
      p.trimFailed = true;
      continue;
    }
    p.cut2 = out;
  }
}

// move edge i inward (to its left) by d[i]; vertices = intersections of neighbours
export function offsetRing(ring, d) {
  const n = ring.length;
  if (d.every((x) => x === 0)) return ring;
  const lines = ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
    const nx = -ey / L, ny = ex / L; // left normal
    return { p: [a[0] + nx * d[i], a[1] + ny * d[i]], v: [ex / L, ey / L] };
  });
  const out = [];
  for (let i = 0; i < n; i++) {
    const L0 = lines[(i - 1 + n) % n], L1 = lines[i];
    const den = L0.v[0] * L1.v[1] - L0.v[1] * L1.v[0];
    if (Math.abs(den) < 0.02) { out.push(L1.p); continue; } // (nearly) straight through
    const wx = L1.p[0] - L0.p[0], wy = L1.p[1] - L0.p[1];
    const tt = (wx * L1.v[1] - wy * L1.v[0]) / den;
    out.push([L0.p[0] + L0.v[0] * tt, L0.p[1] + L0.v[1] * tt]);
  }
  // reject if any edge flipped direction (piece collapsed)
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], c = out[i], e = out[(i + 1) % n];
    if ((b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1]) <= 0) return null;
  }
  return out;
}

// ---------------------------------------------------------------------------
// templates: identical pieces share one template (mirror images count as flips)
// ---------------------------------------------------------------------------
function seqOf(pts) {
  const m = pts.length;
  return pts.map((c, i) => {
    const p = pts[(i - 1 + m) % m], n = pts[(i + 1) % m];
    const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]), a2 = Math.atan2(n[1] - c[1], n[0] - c[0]);
    let ang = (a1 - a2) / DEG; ang = ((ang % 360) + 360) % 360;
    return { ang, len: Math.hypot(n[0] - c[0], n[1] - c[1]) };
  });
}
const mirrorSeq = (s) => { const m = s.length, out = []; for (let j = m - 1; j >= 0; j--) out.push({ ang: s[j].ang, len: s[(j - 1 + m) % m].len }); return out; };
function seqMatch(a, b) {
  if (a.length !== b.length) return false;
  const m = a.length;
  for (let r = 0; r < m; r++) {
    let ok = true;
    for (let i = 0; i < m && ok; i++) { const x = a[i], y = b[(i + r) % m]; ok = Math.abs(x.ang - y.ang) < 0.8 && Math.abs(x.len - y.len) < 0.02; }
    if (ok) return true;
  }
  return false;
}
export function groupPieces(pieces) {
  const groups = [];
  for (const p of pieces) {
    const s = seqOf(p.cut2[0]);
    const holes = p.cut2.length - 1;
    let g = groups.find((g) => g.holes === holes && g.color === p.color && seqMatch(g.seq, s));
    let flipped = false;
    if (!g) { g = groups.find((g) => g.holes === holes && g.color === p.color && seqMatch(g.seq, mirrorSeq(s))); flipped = !!g; }
    if (!g) { g = { rep: p, seq: s, holes, color: p.color, kind: p.kind, count: 0, flipped: 0, symmetric: seqMatch(s, mirrorSeq(s)), members: [] }; groups.push(g); }
    g.count++; g.members.push(p); if (flipped) g.flipped++;
    p.group = g;
  }
  groups.sort((a, b) => b.count - a.count || b.rep.area - a.rep.area);
  groups.forEach((g, i) => {
    g.letter = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26));
    g.flip = g.symmetric ? 0 : Math.min(g.flipped, g.count - g.flipped);
  });
  return groups;
}

// lay a piece flat with its longest edge along +x and the piece above it
export function flatten(rings) {
  const outer = rings[0];
  let bi = 0, bl = -1;
  outer.forEach((p, i) => { const q = outer[(i + 1) % outer.length]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > bl) { bl = L; bi = i; } });
  const p0 = outer[bi], p1 = outer[(bi + 1) % outer.length];
  const th = -Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
  const rot = (pts) => pts.map(([x, y]) => [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th)]);
  const rs = rings.map(rot);
  const all = rs.flat();
  const minx = Math.min(...all.map((q) => q[0])), miny = Math.min(...all.map((q) => q[1]));
  return rs.map((r) => r.map(([x, y]) => [x - minx, y - miny]));
}

// angle gauges needed to assemble: distinct seam angles
export function gaugeList(model) {
  const list = [];
  for (const s of model.seams) {
    if (Math.abs(s.theta - 180) < 1) continue;
    const g = list.find((x) => Math.abs(x.theta - s.theta) < 0.5);
    if (g) g.count++; else list.push({ theta: s.theta, count: 1 });
  }
  return list.sort((a, b) => a.theta - b.theta);
}
