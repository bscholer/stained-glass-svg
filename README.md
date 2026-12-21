<img src="static/favicon.svg" width="72" align="right" alt="glass2svg logo">

# stained-glass-svg

Convert a JPG/PNG stained-glass drawing into a clean, cut-ready SVG for a
Cricut (or any vinyl/craft cutter). Detects the black lead lines, throws away
color, and emits either:

- **pieces** (default) — every enclosed glass cell as its own closed path,
  so the cutter sees individual shapes
- **lines** — the lead line work as one filled drawing

Purpose-built because general-purpose vectorizers try to be too smart:
they posterize, blur, and merge shapes. This just traces edges — then cleans
them up with a few passes tuned for stained-glass patterns:

- centripetal Catmull-Rom curve fitting (smooth, no overshoot)
- edge straightening: nearly-straight runs snap to true lines, but only when
  corner-bounded, so organic curves stay organic
- bump bridging: little AI-artifact warts on straight edges get shaved off
- sliver/speck filtering: pieces too thin or small to cut are dropped

## Web UI

```bash
uvicorn app:app --port 8080
# or
docker run -p 8080:8080 ghcr.io/bscholer/stained-glass-svg:latest
```

Open http://localhost:8080, drop in a drawing, tweak, download the SVG.

## 3D builder

The **build 3D** tab designs 3D pieces: toppers, lanterns, houses, churches.

- **Start from** a template (star topper, chapel, cottage, lantern) or a blank table.
- **Add parts** freely: walls (any number of sides, straight or tapered), towers,
  gable roofs, steeples, stars. A new part sits on top of the selected one.
  Doors, windows, hearts and other flat pieces are set into a face. Roosters and
  crosses stand on top. Where parts overlap they cut each other back, so a tower
  against a nave or a base pushed up into a star comes out as clean, flat pieces.
- **Buildable pieces**: glass can't have a hole in it, so every opening gets lead
  lines, one straight up from its peak and one down each side (or one down from
  the bottom of a round window), the way real stained-glass churches are leaded.
  Deep inside corners are split by carrying an edge on across the piece. Each
  piece is then checked for holes, slivers under 1/4″, deep notches and needle
  points; problem pieces glow red in the view.
- **Save / open design** downloads a `.glass3d.json` file with the parts and glass
  settings. The current design is also kept in the browser between visits (the
  2D trace settings are too).
- **Glass thickness**: square-ground edges collide on outward folds, which threw
  off the first star topper. Every edge on an outward fold is shortened by
  `t · tan((180° − angle) / 2)` so the back corners of the two pieces meet and
  the solder bead fills the V. The seams table and the colored seams in the
  view flag folds that are very sharp or leave a wide V.
- **Export** a Cricut SVG (one of each template, true inches), a printable
  pattern with angle gauges, or open the pieces in the 2D editor for the
  grinder-bit check and node edits.

The geometry lives in `static/glass3d/geom.js` (no DOM; tested with
`node --test tests/js/*.test.mjs`). three.js and polygon-clipping are vendored
in `static/vendor/`, so the page still makes no third-party requests.

## CLI

```bash
python3 glass2svg.py drawing.png -o template.svg            # pieces mode
python3 glass2svg.py drawing.png -o lines.svg --mode lines  # line art
python3 glass2svg.py --help                                 # all knobs
```

Useful knobs: `--threshold` (ink cutoff, default 95), `--straighten`
(edge-flattening tolerance in px, 0 disables), `--sigma` (smoothing),
`--min-area` / `--min-width` (piece filters).

## Quality evaluation

`eval_svg.py` scores an output SVG against its source image — IoU,
line-width fidelity, and width wobble — by rendering it back to raster
(requires `rsvg-convert`):

```bash
python3 eval_svg.py drawing.png template.svg --diff diff.png
```

## Development

```bash
pip install -r requirements.txt pytest httpx
pytest
```

CI runs tests on every push/PR. Pushes to `main` publish
`ghcr.io/bscholer/stained-glass-svg:latest`; tagging `vX.Y.Z` publishes a
versioned image and cuts a GitHub release.
