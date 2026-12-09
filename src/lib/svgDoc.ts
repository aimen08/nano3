// Document model: a layered SVG split into independently transformable layers.

export const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

export type LayerKind = "vector" | "text" | "image" | "cta";

export interface Layer {
  id: string;
  name: string;
  kind: LayerKind;
  /** Sanitized SVG markup for this layer (one or more elements, in the doc's user space). */
  content: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

export interface Doc {
  /** viewBox: [minX, minY, width, height] */
  viewBox: [number, number, number, number];
  /** Root-level <defs>/<style> markup shared by all layers. */
  defs: string;
  /** Extra attributes from the original root <svg> worth keeping (e.g. font-family). */
  rootAttrs: Record<string, string>;
  layers: Layer[];
  /** Flattened reference to compare against (model preview PNG or the uploaded flat image). */
  original: string | null;
  source: "blank" | "generated" | "split-vector" | "split-raster" | "file" | "demo";
}

export interface TextRun {
  index: number;
  lines: string[];
}

let idCounter = 0;
export const uid = (p = "l") => `${p}${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export const RATIO_SIZES: Record<string, [number, number]> = {
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
  "9:16": [1080, 1920],
  "16:9": [1920, 1080],
};

export function blankDoc(ratio = "1:1"): Doc {
  const [w, h] = RATIO_SIZES[ratio] ?? RATIO_SIZES["1:1"];
  return { viewBox: [0, 0, w, h], defs: "", rootAttrs: {}, layers: [], original: null, source: "blank" };
}

export function newLayer(partial: Partial<Layer> & Pick<Layer, "content" | "name" | "kind">): Layer {
  return { id: uid(), x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, visible: true, locked: false, ...partial };
}

// ---------------------------------------------------------------------------
// Sanitizing (model output is untrusted markup that we inject into the page)

const BLOCKED_TAGS = new Set(["script", "foreignobject", "iframe", "object", "embed", "audio", "video", "set", "animate", "animatemotion", "animatetransform", "handler", "listener"]);

function sanitizeCss(css: string): string {
  return css
    .replace(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?[^;]*;?/gi, (m, url: string) =>
      /^https:\/\/fonts\.googleapis\.com\//i.test(url) ? m : "",
    )
    .replace(/url\(\s*["']?(https?:)?\/\/(?!fonts\.gstatic\.com)[^)]*\)/gi, "none")
    .replace(/expression\s*\(/gi, "")
    .replace(/javascript:/gi, "");
}

function safeHref(v: string): boolean {
  const s = v.trim().toLowerCase();
  return s.startsWith("#") || /^data:image\/(png|jpe?g|gif|webp|svg\+xml);/.test(s);
}

export function sanitizeTree(root: Element) {
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (BLOCKED_TAGS.has(child.localName.toLowerCase())) {
        child.remove();
        continue;
      }
      walk(child);
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if ((name === "href" || name === "xlink:href" || attr.localName === "href") && !safeHref(attr.value)) el.removeAttributeNode(attr);
      else if (name === "style") el.setAttribute("style", sanitizeCss(attr.value));
    }
    if (el.localName === "style") el.textContent = sanitizeCss(el.textContent ?? "");
  };
  walk(root);
}

// ---------------------------------------------------------------------------
// Parsing

const serializer = () => new XMLSerializer();
const NON_RENDER = new Set(["defs", "style", "title", "desc", "metadata", "sodipodi:namedview"]);

function parseSvgRoot(svgText: string): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(svgText.trim(), "image/svg+xml");
  const err = parsed.querySelector("parsererror");
  const root = parsed.documentElement;
  if (err || !root || root.localName !== "svg") {
    // Try again as HTML (more forgiving with stray entities), then pull the <svg> out.
    const html = new DOMParser().parseFromString(svgText, "text/html");
    const svg = html.querySelector("svg");
    if (!svg) throw new Error("The response was not a valid SVG document.");
    const reparsed = new DOMParser().parseFromString(serializer().serializeToString(svg), "image/svg+xml");
    if (reparsed.querySelector("parsererror")) throw new Error("Could not parse the SVG returned by the model.");
    return reparsed.documentElement as unknown as SVGSVGElement;
  }
  return root as unknown as SVGSVGElement;
}

function num(v: string | null | undefined): number | null {
  if (!v) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function readViewBox(root: Element): [number, number, number, number] {
  const vb = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (vb && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return vb as [number, number, number, number];
  const w = num(root.getAttribute("width")) ?? 1024;
  const h = num(root.getAttribute("height")) ?? 1024;
  return [0, 0, w, h];
}

export function prettifyName(raw: string): string {
  const s = raw
    .replace(/^(layer|lyr|grp|group|g)[-_ ]+/i, "")
    .replace(/^layer(?=[A-Z])/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/\s+\d+$/, (m) => m)
    .trim();
  if (!s) return raw;
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

function labelOf(el: Element): string | null {
  const label =
    el.getAttribute("data-name") ??
    el.getAttribute("inkscape:label") ??
    el.getAttributeNS("http://www.inkscape.org/namespaces/inkscape", "label") ??
    el.getAttribute("aria-label") ??
    el.querySelector(":scope > title")?.textContent ??
    el.getAttribute("id");
  return label && label.trim() ? label.trim() : null;
}

function nameFor(el: Element, fallbackIndex: number): string {
  const label = labelOf(el);
  if (label) return prettifyName(label);
  const text = el.localName === "text" ? el.textContent : el.querySelector("text")?.textContent;
  if (text && text.trim()) return `“${text.trim().replace(/\s+/g, " ").slice(0, 24)}”`;
  if (el.localName === "image" || el.querySelector("image")) return `Image ${fallbackIndex}`;
  return `Group ${fallbackIndex}`;
}

function kindFor(el: Element): LayerKind {
  if (el.localName === "text") return "text";
  if (el.localName === "image") return "image";
  const shapes = el.querySelectorAll("path,rect,circle,ellipse,polygon,polyline,line,image,use");
  const texts = el.querySelectorAll("text");
  if (texts.length && shapes.length <= 4) return "text";
  if (el.querySelector("image") && shapes.length <= 2) return "image";
  return "vector";
}

function copyAttrsExcept(from: Element, to: Element, except: string[]) {
  for (const a of Array.from(from.attributes)) if (!except.includes(a.name)) to.setAttribute(a.name, a.value);
}

/** Collect the elements that should become layers, unwrapping single wrapper groups. */
function layerCandidates(root: Element): Element[] {
  let parent: Element = root;
  let inherited: Element | null = null; // accumulated wrapper attributes (transform, styles)
  for (;;) {
    const kids = Array.from(parent.children).filter((c) => !NON_RENDER.has(c.localName));
    const only = kids[0];
    const isPlainWrapper =
      kids.length === 1 &&
      only.localName === "g" &&
      !/^layer/i.test(only.getAttribute("id") ?? "") &&
      Array.from(only.children).filter((c) => !NON_RENDER.has(c.localName)).length > 1;
    if (!isPlainWrapper) {
      if (!inherited) return kids;
      // Re-wrap each child so the unwrapped group's transform/style still applies.
      return kids.map((k) => {
        const g = root.ownerDocument.createElementNS(SVG_NS, "g");
        copyAttrsExcept(inherited!, g, ["id", "data-name", "inkscape:label"]);
        g.appendChild(k.cloneNode(true));
        const label = labelOf(k);
        if (label) g.setAttribute("data-name", label);
        return g;
      });
    }
    // Hoist defs nested in the wrapper up to the root so they stay shared.
    for (const d of Array.from(only.children)) if (d.localName === "defs" || d.localName === "style") root.insertBefore(d, root.firstChild);
    if (inherited) {
      // Compose nested wrappers: outer attrs + inner attrs (transform concatenated).
      const merged = root.ownerDocument.createElementNS(SVG_NS, "g");
      copyAttrsExcept(inherited, merged, []);
      for (const a of Array.from(only.attributes)) {
        if (a.name === "transform" && merged.getAttribute("transform")) merged.setAttribute("transform", `${merged.getAttribute("transform")} ${a.value}`);
        else merged.setAttribute(a.name, a.value);
      }
      inherited = merged;
    } else inherited = only;
    parent = only;
  }
}

const INHERITABLE_ROOT_ATTRS = ["font-family", "font-size", "font-weight", "fill", "stroke", "style", "class"];

export function parseLayeredSvg(svgText: string, source: Doc["source"], original: string | null = null): Doc {
  const root = parseSvgRoot(svgText);
  sanitizeTree(root);
  const viewBox = readViewBox(root);

  const rootAttrs: Record<string, string> = {};
  for (const a of INHERITABLE_ROOT_ATTRS) {
    const v = root.getAttribute(a);
    if (v) rootAttrs[a] = v;
  }

  const candidates = layerCandidates(root);
  const defs = Array.from(root.children)
    .filter((c) => c.localName === "defs" || c.localName === "style")
    .map((c) => serializer().serializeToString(c))
    .join("\n");

  const layers: Layer[] = [];
  let shapeRun: Element[] = [];
  let groupN = 0;
  const flushRun = () => {
    if (!shapeRun.length) return;
    groupN++;
    const first = shapeRun[0];
    const coversCanvas =
      layers.length === 0 &&
      first.localName === "rect" &&
      (num(first.getAttribute("width")) ?? 0) >= viewBox[2] * 0.95 &&
      (num(first.getAttribute("height")) ?? 0) >= viewBox[3] * 0.95;
    layers.push(
      newLayer({
        name: coversCanvas ? "Background" : shapeRun.length === 1 ? nameFor(first, groupN) : `Shapes ${groupN}`,
        kind: "vector",
        content: shapeRun.map((e) => serializer().serializeToString(e)).join(""),
      }),
    );
    shapeRun = [];
  };

  for (const el of candidates) {
    const tag = el.localName;
    if (tag === "g" || tag === "text" || tag === "image" || tag === "svg" || tag === "a" || tag === "switch") {
      flushRun();
      groupN++;
      layers.push(newLayer({ name: nameFor(el, groupN), kind: kindFor(el), content: serializer().serializeToString(el) }));
    } else {
      shapeRun.push(el);
    }
  }
  flushRun();

  // Disambiguate duplicate names.
  const seen = new Map<string, number>();
  for (const l of layers) {
    const n = (seen.get(l.name) ?? 0) + 1;
    seen.set(l.name, n);
    if (n > 1) l.name = `${l.name} ${n}`;
  }
  // Lock a full-bleed background by default so dragging on the canvas doesn't move it by accident.
  if (layers.length > 1 && /background|^bg\b|backdrop/i.test(layers[0].name)) layers[0].locked = true;

  return { viewBox, defs, rootAttrs, layers, original, source };
}

export function docFromRasterLayers(dataUrls: string[], size: [number, number], original: string): Doc {
  const [w, h] = size;
  const layers = dataUrls.map((url, i) =>
    newLayer({
      name: i === 0 ? "Background" : `Element ${i}`,
      kind: "image",
      locked: i === 0,
      content: `<image href="${url}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none"/>`,
    }),
  );
  return { viewBox: [0, 0, w, h], defs: "", rootAttrs: {}, layers, original, source: "split-raster" };
}

// ---------------------------------------------------------------------------
// Serializing

export function layerTransform(l: Pick<Layer, "x" | "y" | "scale" | "rotation">, cx: number, cy: number): string {
  const parts = [`translate(${round(l.x)} ${round(l.y)})`];
  if (l.rotation || l.scale !== 1) {
    parts.push(`translate(${round(cx)} ${round(cy)})`);
    if (l.rotation) parts.push(`rotate(${round(l.rotation)})`);
    if (l.scale !== 1) parts.push(`scale(${round(l.scale, 4)})`);
    parts.push(`translate(${round(-cx)} ${round(-cy)})`);
  }
  return parts.join(" ");
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function rootAttrString(doc: Doc): string {
  return Object.entries(doc.rootAttrs)
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join("");
}

/** Build a standalone SVG string (used for export). `centers` maps layer id -> pivot. */
export function serializeDoc(doc: Doc, centers: Map<string, { cx: number; cy: number }>, extraDefs = ""): string {
  const [x, y, w, h] = doc.viewBox;
  const body = doc.layers
    .filter((l) => l.visible)
    .map((l) => {
      const c = centers.get(l.id) ?? { cx: 0, cy: 0 };
      const op = l.opacity < 1 ? ` opacity="${round(l.opacity, 3)}"` : "";
      return `<g data-layer="${escAttr(l.name)}" transform="${layerTransform(l, c.cx, c.cy)}"${op}>${l.content}</g>`;
    })
    .join("\n");
  return `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"${rootAttrString(doc)}>\n${extraDefs}${doc.defs}\n${body}\n</svg>`;
}

// ---------------------------------------------------------------------------
// Editing layer content

function parseFragment(content: string): Element {
  const d = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}">${content}</svg>`, "image/svg+xml");
  if (d.querySelector("parsererror")) throw new Error("Layer markup is not valid SVG");
  return d.documentElement;
}

function serializeFragment(root: Element): string {
  const s = serializer();
  return Array.from(root.childNodes)
    .map((n) => s.serializeToString(n))
    .join("")
    .replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "")
    .replace(/ xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/g, "");
}

function lineTspans(text: Element): Element[] {
  return Array.from(text.children).filter((c) => c.localName === "tspan");
}

export function listTextRuns(content: string): TextRun[] {
  if (!content.includes("<text")) return [];
  try {
    const root = parseFragment(content);
    return Array.from(root.querySelectorAll("text")).map((t, index) => {
      const spans = lineTspans(t);
      const lines = spans.length ? spans.map((s) => s.textContent ?? "") : [t.textContent ?? ""];
      return { index, lines };
    });
  } catch {
    return [];
  }
}

/** Map (layer content, text index) -> edited content. */
export function editTextRun(content: string, index: number, edit: { lines?: string[]; fontSize?: number; fill?: string; fontFamily?: string; fontWeight?: string }): string {
  const root = parseFragment(content);
  const t = root.querySelectorAll("text")[index] as SVGElement | undefined;
  if (!t) return content;

  if (edit.lines) {
    const lines = edit.lines.length ? edit.lines : [""];
    const spans = lineTspans(t);
    if (!spans.length && lines.length === 1) {
      t.textContent = lines[0];
    } else {
      // Build/adjust one tspan per line.
      let working = spans;
      if (!working.length) {
        const x = t.getAttribute("x") ?? "0";
        t.textContent = "";
        const first = t.ownerDocument.createElementNS(SVG_NS, "tspan");
        first.setAttribute("x", x);
        t.appendChild(first);
        working = [first];
      }
      while (working.length > lines.length) working.pop()!.remove();
      while (working.length < lines.length) {
        const prev = working[working.length - 1];
        const clone = prev.cloneNode(false) as Element;
        clone.removeAttribute("y");
        clone.setAttribute("dy", "1.2em");
        if (!clone.getAttribute("x") && t.getAttribute("x")) clone.setAttribute("x", t.getAttribute("x")!);
        prev.after(clone);
        working.push(clone);
      }
      working.forEach((s, i) => (s.textContent = lines[i]));
    }
  }

  const styleTargets = [t, ...Array.from(t.querySelectorAll("tspan"))] as SVGElement[];
  if (edit.fontSize != null) {
    t.setAttribute("font-size", String(edit.fontSize));
    t.style.fontSize = `${edit.fontSize}px`;
    for (const s of styleTargets.slice(1)) {
      s.removeAttribute("font-size");
      s.style.removeProperty("font-size");
    }
  }
  if (edit.fill) {
    for (const s of styleTargets) {
      if (s === t || s.hasAttribute("fill") || s.style.fill || s.getAttribute("class")) {
        s.setAttribute("fill", edit.fill);
        s.style.fill = edit.fill;
      }
    }
  }
  if (edit.fontFamily) {
    for (const s of styleTargets) {
      s.removeAttribute("font-family");
      s.style.removeProperty("font-family");
    }
    t.style.fontFamily = edit.fontFamily;
  }
  if (edit.fontWeight) {
    for (const s of styleTargets) {
      s.removeAttribute("font-weight");
      s.style.removeProperty("font-weight");
    }
    t.style.fontWeight = edit.fontWeight;
  }
  return serializeFragment(root);
}

// ---------------------------------------------------------------------------
// New elements

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function makeTextLayer(doc: Doc, opts: { text: string; size: number; weight: number; fill: string; yFrac: number; name: string; letterSpacing?: number }): Layer {
  const [vx, vy, w, h] = doc.viewBox;
  const cx = vx + w / 2;
  const y = vy + h * opts.yFrac;
  const ls = opts.letterSpacing ? ` letter-spacing="${opts.letterSpacing}"` : "";
  return newLayer({
    name: opts.name,
    kind: "text",
    content: `<text x="${round(cx)}" y="${round(y)}" text-anchor="middle" dominant-baseline="middle" font-family="Montserrat, Inter, Arial, sans-serif" font-weight="${opts.weight}" font-size="${round(opts.size)}" fill="${opts.fill}"${ls}>${escText(opts.text)}</text>`,
  });
}

export function makeCtaLayer(doc: Doc): Layer {
  const [vx, vy, w, h] = doc.viewBox;
  const bw = Math.round(w * 0.38);
  const bh = Math.round(Math.min(w, h) * 0.095);
  const x = vx + (w - bw) / 2;
  const y = vy + h * 0.86 - bh / 2;
  const fs = Math.round(bh * 0.36);
  return newLayer({
    name: "CTA Button",
    kind: "cta",
    content:
      `<g><rect x="${round(x)}" y="${round(y)}" width="${bw}" height="${bh}" rx="${round(bh / 2)}" fill="#E8492F"/>` +
      `<text x="${round(x + bw / 2)}" y="${round(y + bh / 2)}" text-anchor="middle" dominant-baseline="central" font-family="Montserrat, Inter, Arial, sans-serif" font-weight="800" font-size="${fs}" letter-spacing="${round(fs * 0.08)}" fill="#FFFFFF">SHOP NOW</text></g>`,
  });
}

export function makeImageLayer(doc: Doc, dataUrl: string, natural: [number, number], name: string): Layer {
  const [vx, vy, w, h] = doc.viewBox;
  const fit = Math.min((w * 0.6) / natural[0], (h * 0.6) / natural[1], 1e9);
  const iw = natural[0] * fit;
  const ih = natural[1] * fit;
  return newLayer({
    name,
    kind: "image",
    content: `<image href="${dataUrl}" x="${round(vx + (w - iw) / 2)}" y="${round(vy + (h - ih) / 2)}" width="${round(iw)}" height="${round(ih)}" preserveAspectRatio="xMidYMid meet"/>`,
  });
}

/** Re-frame the artboard to a new aspect ratio, keeping the width and the content centered. */
export function reframe(doc: Doc, ratio: string): Doc["viewBox"] {
  const [a, b] = ratio.split(":").map(Number);
  const [x, y, w, h] = doc.viewBox;
  if (!doc.layers.length) {
    const [nw, nh] = RATIO_SIZES[ratio] ?? [w, (w * b) / a];
    return [0, 0, nw, nh];
  }
  const nh = Math.round((w * b) / a);
  return [x, round(y + (h - nh) / 2), w, nh];
}

export function closestRatio(w: number, h: number, options = ["1:1", "4:5", "3:4", "2:3", "9:16", "5:4", "4:3", "3:2", "16:9"]): string {
  const r = w / h;
  let best = options[0];
  let bestD = Infinity;
  for (const o of options) {
    const [a, b] = o.split(":").map(Number);
    const d = Math.abs(Math.log(a / b / r));
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

export function ratioOf(doc: Doc): string | null {
  const [, , w, h] = doc.viewBox;
  for (const r of Object.keys(RATIO_SIZES)) {
    const [a, b] = r.split(":").map(Number);
    if (Math.abs(w / h - a / b) < 0.01) return r;
  }
  return null;
}
