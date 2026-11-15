// Build the OSL logo from Questra's own logo outlines (brand/source/questra-outlines.json).
//   npm run brand           → brand/logo/*.svg and brand/logo/osl-parts.json
//   npm run brand -- --png  → also PNGs (needs Playwright's Chromium: npx playwright install chromium)
//
// Construction, in Questra's units (cap height 2.63→282.74, x-height 78.42→282.74, stems ~44):
// - O: Questra's Q ring with its tail replaced by a smooth inner arc and a filled centre, a selected radio
//   button. Three form rows cut into its left side where the Q's do, each led by a round radio dot
//   instead of Questra's checkbox square.
// - S and L: drawn to the Q's height and stroke. The S has flat, horizontally cut terminals like Questra's
//   lowercase s; the L's outer corner is rounded to echo the O.
// - Lowercase for the stacked Open / Survey / Language lockup: Questra's u, e, r and a as drawn; n (u turned
//   180°), p (a mirrored, with a descender) and g (a with a descender hook) derived from them; v and y drawn
//   as diagonals at the same stroke.
// Colours: Questra slate and chalk for the letters. The accent #ff5099 is Questra coral (#ff505d, hue 355°)
// shifted 20° toward magenta at the same saturation and lightness.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "logo");
const SRC = JSON.parse(
  readFileSync(path.join(HERE, "source/questra-outlines.json"), "utf8"),
);
export const ACCENT = "#ff5099",
  SLATE = "#103743",
  CHALK = "#fcfcf5";
const TOP = 2.63,
  XH = 78.42,
  BASE = 282.74,
  DESC = 395,
  SW = 44.5;

// The radio-button O: the Q's outer contour and left terminals, with a smooth inner arc in place of its tail.
const O_RING =
  "M361.04,142.72c0,80.09-61.54,140.02-143.23,140.02c-46.98,0-87.49-20.29-113.32-52.9h71.58" +
  "c12.45,5.92,26.64,9.18,41.74,9.18c54.07,0,95.14-41.07,95.14-95.5c0-54.44-41.07-95.51-95.14-95.51" +
  "c-15.1,0-29.29,3.27-41.74,9.19h-73.68C128.1,23.47,169.53,2.63,217.81,2.63c81.69,0,143.23,60,143.23,140.09Z";
const O_W = 361.04;
const DOTS = [
  [12.34, 94.19],
  [37, 143.52],
  [12.34, 192.86],
];

export function radioO(ink, acc = ACCENT) {
  return (
    `<path d="${O_RING}" fill="${ink}"/><circle cx="217.81" cy="142.8" r="50" fill="${acc}"/>` +
    SRC.formRows.map((d) => `<path d="${d}" fill="${acc}"/>`).join("") +
    DOTS.map(
      ([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="12.34" fill="${acc}"/>`,
    ).join("")
  );
}

const S_W = 226,
  L_W = 176;
export function capS(ink, x0 = 0) {
  const h = SW / 2,
    L = x0 + h,
    R = x0 + S_W - h,
    t = TOP + h,
    b = BASE - h,
    mid = (t + b) / 2,
    c = (L + R) / 2;
  const d =
    `M${R},${t + 66} C${R},${t + 22} ${R - 40},${t} ${c},${t} C${L + 36},${t} ${L},${t + 26} ${L},${t + 62} ` +
    `C${L},${mid - 18} ${L + 44},${mid - 8} ${c},${mid} C${R - 40},${mid + 8} ${R},${mid + 22} ${R},${b - 62} ` +
    `C${R},${b - 22} ${R - 40},${b} ${c},${b} C${L + 36},${b} ${L},${b - 24} ${L},${b - 66}`;
  return `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${SW}" stroke-linecap="butt"/>`;
}
export function capL(ink, x0 = 0) {
  const Ro = 78,
    ri = 33;
  const d =
    `M${x0},${TOP} h${SW} V${BASE - SW - ri} A${ri},${ri} 0 0 0 ${x0 + SW + ri},${BASE - SW} H${x0 + L_W} V${BASE} ` +
    `H${x0 + Ro} A${Ro},${Ro} 0 0 1 ${x0},${BASE - Ro} Z`;
  return `<path d="${d}" fill="${ink}"/>`;
}

// Round-to-round sits tighter than round-to-straight, as in Questra's own spacing (e→s 27, Q→u 31).
const S_X = O_W + 18,
  L_X = S_X + S_W + 30,
  OSL_W = L_X + L_W;
const osl = (ink) => radioO(ink) + capS(ink, S_X) + capL(ink, L_X);

// ── Lowercase, for the stacked lockup ────────────────────────────────────
const poly = (pts) => "M" + pts.map(([x, y]) => `${x},${y}`).join(" L") + " Z";
const V = poly([
  [0, XH],
  [48, XH],
  [95, 212.7],
  [142, XH],
  [190, XH],
  [118.5, BASE],
  [71.5, BASE],
]);
const Y = poly([
  [0, XH],
  [48, XH],
  [95, 212.7],
  [142, XH],
  [190, XH],
  [79.2, DESC],
  [31.2, DESC],
  [71, 281.3],
]);
const A_STEM = [1533.71, 1577.9];
let clipId = 0;
function glyph(ch) {
  // [svg at the source's coordinates, left edge, right edge]
  if (ch === "u") return [`<path d="${SRC.u}"/>`, 392.43, 600];
  if (ch === "e") return [`<path d="${SRC.e}"/>`, 618.22, 833.3];
  if (ch === "r") return [`<path d="${SRC.r}"/>`, 1238.57, 1357.5];
  if (ch === "a") return [`<path d="${SRC.a}"/>`, 1364.05, 1600];
  if (ch === "v") return [`<path d="${V}"/>`, 0, 190];
  if (ch === "y") return [`<path d="${Y}"/>`, 0, 190];
  const id = `osl-cp${++clipId}`;
  if (ch === "n")
    return [
      `<path d="${SRC.u}" transform="rotate(180 ${(392.43 + 600) / 2} ${(XH + BASE) / 2})"/>`,
      392.43,
      600,
    ];
  if (ch === "p") {
    const c = (1364.05 + 1600) / 2,
      m = (x) => 2 * c - x,
      sl = m(A_STEM[1]),
      sr = m(A_STEM[0]);
    return [
      `<clipPath id="${id}"><rect x="${sl}" y="0" width="400" height="400"/></clipPath>` +
        `<g clip-path="url(#${id})"><path d="${SRC.a}" transform="matrix(-1 0 0 1 ${2 * c} 0)"/></g>` +
        `<rect x="${sl}" y="${XH}" width="${sr - sl}" height="${DESC - XH}"/>`,
      sl,
      m(1364.05),
    ];
  }
  if (ch === "g") {
    const [sl, sr] = A_STEM;
    const hook =
      `M${sr},250 V318 C${sr},372 ${sr - 40},${DESC} ${sr - 100},${DESC} C${sr - 148},${DESC} ${sr - 181},${DESC - 18} ${sr - 199},${DESC - 44} ` +
      `L${sr - 160},${DESC - 66} C${sr - 148},${DESC - 50} ${sr - 128},${DESC - 42} ${sr - 102},${DESC - 42} ` +
      `C${sl - 15},${DESC - 42} ${sl},${DESC - 55} ${sl},318 V250 Z`;
    return [
      `<clipPath id="${id}"><rect x="1300" y="0" width="${sr - 1300}" height="400"/></clipPath>` +
        `<g clip-path="url(#${id})"><path d="${SRC.a}"/></g><path d="${hook}"/>`,
      1364.05,
      sr,
    ];
  }
  throw new Error(`no glyph for ${ch}`);
}
const GAP = { r: 10, v: 14, y: 14 };
function word(text, x0) {
  let x = x0;
  return [...text].map((ch) => {
    const [body, l, r] = glyph(ch),
      g = {
        svg: `<g transform="translate(${(x - l).toFixed(2)} 0)">${body}</g>`,
        x0: x,
        x1: x + r - l,
      };
    x += r - l + (GAP[ch] ?? 26);
    return g;
  });
}
const PITCH = 372,
  COL = 104.49;
const ROWS = [
  ["pen", O_W + 31],
  ["urvey", COL + S_W + 28],
  ["anguage", COL + L_W + 26],
];
function stackedParts() {
  const words = ROWS.map(([t, x]) => word(t, x));
  return {
    words,
    width: Math.max(...words.map((w) => w.at(-1).x1)),
    height: 2 * PITCH + DESC,
  };
}
function stacked(ink) {
  const { words, width, height } = stackedParts();
  const caps =
    radioO(ink) +
    `<g transform="translate(0 ${PITCH})">${capS(ink, COL)}</g><g transform="translate(0 ${2 * PITCH})">${capL(ink, COL)}</g>`;
  const low = words
    .map(
      (w, i) =>
        `<g transform="translate(0 ${i * PITCH})" fill="${ink}">${w.map((g) => g.svg).join("")}</g>`,
    )
    .join("");
  return [caps + low, width, height];
}

function svg(body, w, h, bg, pad = 36) {
  const rect = bg
    ? `<rect x="${-pad}" y="${-pad}" width="${w + 2 * pad}" height="${h + 2 * pad}" fill="${bg}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}">${rect}${body}</svg>\n`;
}

mkdirSync(OUT, { recursive: true });
const files = {
  "osl.svg": svg(osl(SLATE), OSL_W, BASE),
  "osl-reversed.svg": svg(osl(CHALK), OSL_W, BASE),
  "osl-on-white.svg": svg(osl(SLATE), OSL_W, BASE, "#ffffff"),
  "osl-on-slate.svg": svg(osl(CHALK), OSL_W, BASE, SLATE),
  "osl-mark.svg": svg(radioO(SLATE), O_W, BASE),
  "osl-mark-reversed.svg": svg(radioO(CHALK), O_W, BASE),
};
for (const [ink, name] of [
  [SLATE, "osl-stacked.svg"],
  [CHALK, "osl-stacked-reversed.svg"],
]) {
  const [body, w, h] = stacked(ink);
  files[name] = svg(body, w, h);
}
for (const [name, text] of Object.entries(files))
  writeFileSync(path.join(OUT, name), text);

// The letters as separate fragments (drawn in currentColor) and their positions, for animating the logo.
const { words, width, height } = stackedParts();
writeFileSync(
  path.join(OUT, "osl-parts.json"),
  JSON.stringify({
    accent: ACCENT,
    o: radioO("currentColor"),
    s: capS("currentColor"),
    l: capL("currentColor"),
    oW: O_W,
    sW: S_W,
    lW: L_W,
    sX: S_X,
    lX: L_X,
    oslW: OSL_W,
    capH: BASE,
    col: COL,
    pitch: PITCH,
    stackW: width,
    stackH: height,
    words: words.map((w) =>
      w.map(({ svg: s, x0, x1 }) => ({ svg: s, x0, x1 })),
    ),
  }) + "\n",
);
console.log(
  `wrote ${Object.keys(files).length} SVGs and osl-parts.json to brand/logo`,
);

if (process.argv.includes("--png")) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch(),
    page = await browser.newPage();
  for (const name of Object.keys(files)) {
    const text = files[name],
      [, , vw, vh] = /viewBox="([^"]+)"/.exec(text)[1].split(" ").map(Number);
    const w = name.includes("mark") ? 1024 : 2000,
      h = Math.round((w * vh) / vw);
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(
      `<body style="margin:0;background:transparent">${text.replace("<svg ", `<svg width="${w}" height="${h}" `)}</body>`,
    );
    await page.screenshot({
      path: path.join(OUT, name.replace(".svg", ".png")),
      omitBackground: true,
      clip: { x: 0, y: 0, width: w, height: h },
    });
  }
  await browser.close();
  console.log("wrote PNGs");
}
