// glass3d exports: Cricut cut file, labeled pattern with angle gauges, and a
// sheet of pieces for the 2D editor. All SVG units are inches.
import { flatten, gaugeList, DEG, trimFor, prismRing } from "./geom.js";

const f = (x, d = 4) => (+x.toFixed(d)).toString();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const ringD = (r, ox, oy, H) => "M" + r.map(([x, y]) => `${f(ox + x)} ${f(oy + H - y)}`).join(" L") + " Z";

function templates(model) {
  return model.groups.map((g) => {
    const p = g.rep;
    // flatten the trimmed (cut) outline, and the untrimmed one in the same frame
    const both = flatten([...p.cut2, ...p.rings2]);
    const cut = both.slice(0, p.cut2.length), orig = both.slice(p.cut2.length);
    const all = both.flat();
    const w = Math.max(...all.map((q) => q[0])), h = Math.max(...all.map((q) => q[1]));
    return { g, cut, orig, w, h };
  });
}

// pack boxes into rows no wider than maxW; returns positions
function pack(items, maxW, gap) {
  let x = 0, y = 0, rowH = 0, W = 0;
  const pos = items.map((it) => {
    if (x > 0 && x + it.w > maxW) { x = 0; y += rowH + gap; rowH = 0; }
    const p = { x, y }; x += it.w + gap; rowH = Math.max(rowH, it.h); W = Math.max(W, x - gap);
    return p;
  });
  return { pos, W, H: y + rowH };
}

const label = (g) => `${g.letter}_cut${g.count}${g.flip ? "_flip" + g.flip : ""}`;

export function cricutSVG(model) {
  const tps = templates(model), M = 0.25, gap = 0.3;
  const { pos, W, H } = pack(tps, 11.5, gap);
  const paths = tps.map((t, i) => {
    const d = t.cut.map((r) => ringD(r, M + pos[i].x, M + pos[i].y, t.h)).join(" ");
    return `<path id="${label(t.g)}" d="${d}" fill="none" stroke="#000" stroke-width="0.01" fill-rule="evenodd"/>`;
  });
  const w = W + 2 * M, h = H + 2 * M;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w, 3)}in" height="${f(h, 3)}in" viewBox="0 0 ${f(w, 3)} ${f(h, 3)}">\n${paths.join("\n")}\n</svg>\n`;
}

// gauge card: a notch for outward folds, a point for inward folds
function gauge(theta, x0, y0) {
  const notch = theta < 180, a = notch ? theta : 360 - theta;
  const L = 0.8, half = (a / 2) * DEG, sx = L * Math.sin(half), dy = L * Math.cos(half);
  const W = Math.max(2 * sx + 0.8, 1.6), H = dy + 0.9, cx = x0 + W / 2;
  const pts = notch
    ? [[x0, y0], [cx - sx, y0], [cx, y0 + dy], [cx + sx, y0], [x0 + W, y0], [x0 + W, y0 + H], [x0, y0 + H]]
    : [[cx, y0], [cx + sx, y0 + dy], [x0 + W, y0 + dy], [x0 + W, y0 + H], [x0, y0 + H], [x0, y0 + dy], [cx - sx, y0 + dy]];
  const poly = `<polygon points="${pts.map((q) => f(q[0], 3) + "," + f(q[1], 3)).join(" ")}" fill="#fbf7ea" stroke="#000" stroke-width="0.015"/>`;
  const txt = `<text x="${f(cx, 3)}" y="${f(y0 + H - 0.28, 3)}" font-size="0.2" font-weight="700" text-anchor="middle" fill="#a33">${theta.toFixed(1)}°</text>`;
  return { svg: poly + txt, W, H };
}

export function labeledSVG(model, title = "glass2svg 3D") {
  const tps = templates(model), M = 0.5, PW = 8.5, gap = 0.45, cap = 0.5;
  const t = model.thickness;
  const out = [];
  const T = (x, y, s, size = 0.15, extra = "") => out.push(`<text x="${f(x, 3)}" y="${f(y, 3)}" font-size="${size}" ${extra}>${esc(s)}</text>`);
  let y = M + 0.3;
  T(M, y, title, 0.28, 'font-weight="700"'); y += 0.3;
  const total = model.groups.reduce((s, g) => s + g.count, 0);
  T(M, y, `${total} pieces · ${model.groups.length} templates · glass ${t.toFixed(3)}″ thick`, 0.14, 'fill="#444"'); y += 0.22;
  T(M, y, "Solid line = cut line (already trimmed for glass thickness). Dashed = the shape before trimming.", 0.12, 'fill="#444"'); y += 0.2;
  T(M, y, "“Flip” = cut that many mirrored (matters for glass with a good side).", 0.12, 'fill="#444"');
  out.push(`<rect x="${f(PW - M - 1, 3)}" y="${f(M, 3)}" width="1" height="1" fill="none" stroke="#000" stroke-width="0.01"/>`);
  T(PW - M - 0.5, M + 0.58, "1 inch", 0.13, 'text-anchor="middle"');
  y += 0.45;
  const cells = tps.map((tp) => ({ w: Math.max(tp.w, 1.6), h: tp.h + cap }));
  const { pos, H } = pack(cells, PW - 2 * M, gap);
  tps.forEach((tp, i) => {
    const x0 = M + pos[i].x, y0 = y + pos[i].y, g = tp.g;
    T(x0, y0 + 0.18, `${g.letter}: cut ${g.count}${g.flip ? ` (flip ${g.flip})` : ""}`, 0.18, 'font-weight="700"');
    T(x0, y0 + 0.36, g.kind, 0.12, 'fill="#555"');
    const yy = y0 + cap;
    out.push(`<path d="${tp.orig.map((r) => ringD(r, x0, yy, tp.h)).join(" ")}" fill="none" stroke="#888" stroke-width="0.012" stroke-dasharray="0.06 0.05"/>`);
    out.push(`<path d="${tp.cut.map((r) => ringD(r, x0, yy, tp.h)).join(" ")}" fill="${g.color || "#f4f4f8"}" fill-opacity="0.18" fill-rule="evenodd" stroke="#000" stroke-width="0.02" stroke-linejoin="round"/>`);
    const c = tp.cut[0].reduce((s, q) => [s[0] + q[0] / tp.cut[0].length, s[1] + q[1] / tp.cut[0].length], [0, 0]);
    T(x0 + c[0], yy + tp.h - c[1] + 0.1, g.letter, 0.3, 'font-weight="700" text-anchor="middle" fill="#333"');
  });
  y += H + 0.6;
  const gauges = gaugeList(model);
  if (gauges.length) {
    T(M, y, "Angle gauges", 0.2, 'font-weight="700"'); y += 0.22;
    T(M, y, "Cut from card. Hold one square across a seam while you tack; both glass faces should touch it.", 0.12, 'fill="#444"'); y += 0.25;
    let x = M, rowH = 0;
    for (const gz of gauges) {
      const probe = gauge(gz.theta, 0, 0);
      if (x > M && x + probe.W > PW - M) { x = M; y += rowH + 0.45; rowH = 0; }
      T(x, y + 0.14, `${gz.count} seam${gz.count > 1 ? "s" : ""} · ${gz.theta < 180 ? "outward fold" : "inward fold"}`, 0.11, 'fill="#555"');
      const gg = gauge(gz.theta, x, y + 0.25);
      out.push(gg.svg);
      x += gg.W + 0.3; rowH = Math.max(rowH, gg.H + 0.25);
    }
    y += rowH + 0.3;
  }
  // true-size assembly layouts: build each star face on its outline with a
  // prop under the center, and stand walls on their footprint
  let SW = PW;
  for (const lay of layouts(model)) {
    SW = Math.max(SW, lay.w + 2 * M);
    y += 0.3;
    T(M, y, lay.title, 0.2, 'font-weight="700"'); y += 0.24;
    for (const l of lay.notes) { T(M, y, l, 0.12, 'fill="#444"'); y += 0.19; }
    y += 0.15;
    out.push(`<g transform="translate(${f(M, 3)} ${f(y, 3)})">${lay.svg}</g>`);
    y += lay.h + 0.3;
  }
  const PH = Math.max(11, y + M);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(SW, 3)}in" height="${f(PH, 3)}in" viewBox="0 0 ${f(SW, 3)} ${f(PH, 3)}" font-family="Helvetica, Arial, sans-serif">\n<rect width="${f(SW, 3)}" height="${f(PH, 3)}" fill="#fff"/>\n${out.join("\n")}\n</svg>\n`;
}

// one of each template on a sheet, in editor pixels (PX per inch)
export function editorSheet(model, PX = 100) {
  const tps = templates(model), gap = 0.4, M = 0.3;
  const { pos, W, H } = pack(tps, 16, gap);
  const pieces = tps.map((tp, i) => ({
    rings: tp.cut.map((r) => r.map(([x, y]) => [(M + pos[i].x + x) * PX, (M + pos[i].y + tp.h - y) * PX])),
  }));
  return { pieces, W: (W + 2 * M) * PX, H: (H + 2 * M) * PX, longEdgeIn: Math.max(W, H) + 2 * M };
}

// true-size layouts (inches, origin at top-left of each drawing)
export function layouts(model) {
  const res = [];
  const pts = (ps) => ps.map((q) => f(q[0], 3) + "," + f(q[1], 3)).join(" ");
  for (const part of model.parts) {
    if (part.type === "star") {
      const p = part.p, n = Math.round(p.points), R = p.R, r = R * p.ratio;
      const P = [];
      for (let k = 0; k < 2 * n; k++) { const a = Math.PI / 2 + Math.PI * k / n, rad = k % 2 ? r : R; P.push([rad * Math.cos(a), -rad * Math.sin(a)]); }
      const minx = Math.min(...P.map((q) => q[0])), miny = Math.min(...P.map((q) => q[1]));
      const Q = P.map(([x, yy]) => [x - minx, yy - miny]), c = [-minx, -miny];
      const w = Math.max(...Q.map((q) => q[0])), h = Math.max(...Q.map((q) => q[1]));
      const rimSeams = model.seams.filter((s) => s.e.piece.partId === part.id && s.f.piece.partId === part.id && s.theta < 90);
      const rim = rimSeams.length && model.trim !== false ? trimFor(Math.min(...rimSeams.map((s) => s.theta)), model.thickness, model.ref) : 0;
      let svg = `<polygon points="${pts(Q)}" fill="#f7f7fb" stroke="#000" stroke-width="0.025" stroke-linejoin="round"/>`;
      for (const q of Q) svg += `<line x1="${f(c[0], 3)}" y1="${f(c[1], 3)}" x2="${f(q[0], 3)}" y2="${f(q[1], 3)}" stroke="#888" stroke-width="0.012" stroke-dasharray="0.1 0.07"/>`;
      svg += `<circle cx="${f(c[0], 3)}" cy="${f(c[1], 3)}" r="0.35" fill="#fde9b0" stroke="#c33" stroke-width="0.02"/>`;
      svg += `<text x="${f(c[0], 3)}" y="${f(c[1] + 0.62, 3)}" font-size="0.15" font-weight="700" text-anchor="middle" fill="#c33">prop ${p.depth.toFixed(2)}″ tall</text>`;
      res.push({
        title: `Star layout, true size (part #${part.id})`, w, h, svg,
        notes: [
          `Tape this to a flat board and put a ${p.depth.toFixed(2)}″ prop on the red dot (playdough, coins, a block).`,
          "Lay the facets outside face up, points on the outline, centers meeting on the prop. Dashed lines = ridges and valleys.",
          rim > 0.01 ? `The glass edges sit about ${rim.toFixed(2)}″ inside the outline: that is the thickness trim, and the rim solder fills it.` : "Tack the center and the points, check with the gauges, then solder. Build the back face the same way.",
        ],
      });
    }
    if (part.type === "prism" && part.on == null && part.p.top > 0) {
      const ring = prismRing(part.p).map(([x, z]) => {
        const a = (part.rot || 0) * DEG;
        return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
      });
      const minx = Math.min(...ring.map((q) => q[0])), minz = Math.min(...ring.map((q) => q[1]));
      const Q = ring.map(([x, z]) => [x - minx, z - minz]);
      const w = Math.max(...Q.map((q) => q[0])), h = Math.max(...Q.map((q) => q[1]));
      const svg = `<polygon points="${pts(Q)}" fill="none" stroke="#000" stroke-width="0.025" stroke-linejoin="round"/>` +
        `<text x="${f(w / 2, 3)}" y="${f(h + 0.25, 3)}" font-size="0.13" font-weight="700" text-anchor="middle">FRONT</text>`;
      res.push({ title: `Footprint, true size (part #${part.id})`, w, h: h + 0.3, svg, notes: ["Stand the bottom edges of the walls on this outline while you tack the corners."] });
    }
  }
  return res;
}
