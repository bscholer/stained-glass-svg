// Starting points for the 3D builder. Everything here is ordinary parts, so
// any of it can be resized, moved, deleted or added to afterwards.
import { defaults } from "./geom.js";

export const GLASS = {
  clear: "#e9e4d6", white: "#f3f1f6", ice: "#cfdde3", amber: "#d98e32", gold: "#e6b54a",
  wine: "#94393f", teal: "#3e7f74", sky: "#7899b0", moss: "#7d8f4e", green: "#8fb37a", ink: "#3a332b",
};

// prism wall indices (corner angle 0): 0 right (+x), 1 front (+z), 2 left (-x), 3 back (-z)
export const FRONT = 1;

let nid = 1;
const P = (type, extra = {}, p = {}) => ({
  id: nid++, type, on: null, x: 0, z: 0, lift: 0, rot: 0, color: GLASS.clear,
  ...extra, p: { ...defaults(type), ...p },
});
const flat = (shape, on, extra = {}, p = {}) => P("flat", { shape, on, mode: "face", face: FRONT, ...extra }, p);

export const PRESETS = {
  star: {
    label: "star topper",
    make() {
      nid = 1;
      const base = P("prism", { color: GLASS.green }, { sides: 4, twist: 45, w: 2.69, d: 2.69, h: 5.4, top: 0.526 });
      const star = P("star", { on: base.id, color: GLASS.white }, { R: 4.5, ratio: 0.45, depth: 1 });
      return [base, star];
    },
  },
  chapel: {
    label: "chapel",
    make() {
      nid = 1;
      const nave = P("prism", { color: GLASS.ice }, { w: 4, d: 7, h: 3 });
      const roof = P("gable", { on: nave.id, color: GLASS.wine }, { w: 4, d: 7, h: 2 });
      const tower = P("prism", { z: 4.6, color: GLASS.sky }, { w: 2.2, d: 2.2, h: 7.5 });
      const spire = P("prism", { on: tower.id, color: GLASS.teal }, { w: 2.2, d: 2.2, h: 4, top: 0 });
      const out = [nave, roof, tower, spire];
      out.push(flat("door", tower.id, { color: GLASS.amber }, { w: 1.1, h: 2.2, v: 0 }));
      out.push(flat("round", tower.id, { color: GLASS.gold }, { w: 1.1, h: 1.1, v: 4.4 }));
      for (const face of [0, 2]) for (const u of [-2.2, 0, 2.2]) out.push(flat("window", nave.id, { face, color: GLASS.gold }, { w: 0.8, h: 1.5, u, v: 0.9 }));
      out.push(flat("rooster", spire.id, { mode: "top", rot: 90, color: GLASS.amber }, { w: 1.2, h: 1 }));
      return out;
    },
  },
  cottage: {
    label: "cottage",
    make() {
      nid = 1;
      const house = P("prism", { color: GLASS.clear }, { w: 5, d: 4, h: 2.6 });
      const roof = P("gable", { on: house.id, rot: 90, color: GLASS.wine }, { w: 4, d: 5, h: 1.8 });
      return [house, roof,
        flat("door", house.id, { color: GLASS.amber }, { w: 0.9, h: 1.7 }),
        flat("window", house.id, { color: GLASS.gold }, { w: 0.8, h: 0.9, u: -1.5, v: 0.8 }),
        flat("window", house.id, { color: GLASS.gold }, { w: 0.8, h: 0.9, u: 1.5, v: 0.8 })];
    },
  },
  lantern: {
    label: "lantern",
    make() {
      nid = 1;
      const body = P("prism", { color: GLASS.amber }, { sides: 6, w: 3, d: 3, h: 4.5, capBottom: true });
      const roof = P("prism", { on: body.id, color: GLASS.ink }, { sides: 6, w: 3, d: 3, h: 1.6, top: 0 });
      return [body, roof];
    },
  },
  blank: { label: "blank", make() { nid = 1; return []; } },
};
