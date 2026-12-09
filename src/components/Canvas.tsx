import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Grid2x2, ImagePlus, Loader2, Minus, Plus, X } from "lucide-react";
import { layerTransform, type Doc, type Layer } from "../lib/svgDoc";
import type { SetOptions } from "../lib/history";

export type Box = { x: number; y: number; w: number; h: number };
export type Boxes = Map<string, Box>;

/** What the loading card shows while a generation runs. */
export interface GenProgress {
  title: string;
  via: string;
  steps: string[];
  /** Index of the active step. */
  step: number;
  status: string;
  /** Latest one-line note from the agent (may be empty). */
  note: string;
  startedAt: number;
  onCancel: () => void;
}

interface Props {
  doc: Doc;
  selectedId: string | null;
  hoverId: string | null;
  zoom: "fit" | number;
  checker: boolean;
  compare: boolean;
  generating: GenProgress | null;
  onSelect: (id: string | null) => void;
  onLayerChange: (id: string, patch: Partial<Layer>, opts?: SetOptions) => void;
  onBoxes: (boxes: Boxes) => void;
  onZoom: (z: "fit" | number) => void;
  onToggleChecker: () => void;
  onAddImage: () => void;
  onLoadDemo: () => void;
}

const PAD = 56;
const BOTTOM_BAR = 84;

type Gesture =
  | { kind: "move"; id: string; start: DOMPoint; x0: number; y0: number; key: string; moved: boolean }
  | { kind: "scale"; id: string; center: { x: number; y: number }; d0: number; s0: number; key: string }
  | { kind: "rotate"; id: string; center: { x: number; y: number }; a0: number; r0: number; key: string };

export function Canvas(props: Props) {
  const { doc, selectedId, hoverId, zoom, checker, compare, generating } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const rootGRef = useRef<SVGGElement>(null);
  const [stage, setStage] = useState({ w: 800, h: 600 });
  const [boxes, setBoxes] = useState<Boxes>(new Map());
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const gesture = useRef<Gesture | null>(null);
  const [vx, vy, vw, vh] = doc.viewBox;

  // ---- stage size / zoom
  useLayoutEffect(() => {
    const el = stageRef.current!;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setStage({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const fitZoom = Math.max(0.05, Math.min((stage.w - PAD * 2) / vw, (stage.h - PAD - BOTTOM_BAR) / vh));
  const z = zoom === "fit" ? fitZoom : zoom;

  // ---- root attributes inherited from the source SVG (font-family, fill, class…)
  useLayoutEffect(() => {
    const g = rootGRef.current!;
    for (const a of Array.from(g.attributes)) if (a.name !== "class") g.removeAttribute(a.name);
    for (const [k, v] of Object.entries(doc.rootAttrs)) g.setAttribute(k === "class" ? "class" : k, v);
  }, [doc.rootAttrs]);

  // ---- measure each layer's untransformed bbox (pivot for scale/rotation, selection frame)
  const measure = useCallback(() => {
    const svg = svgRef.current;
    if (!svg) return;
    setBoxes((prev) => {
      const next: Boxes = new Map();
      let changed = prev.size !== doc.layers.length;
      for (const l of doc.layers) {
        const el = svg.querySelector<SVGGraphicsElement>(`[data-layer-id="${l.id}"] > .layer-content`);
        let b: Box | undefined = prev.get(l.id);
        if (el && l.visible) {
          try {
            const bb = el.getBBox();
            if (bb.width || bb.height) b = { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
          } catch {
            /* not rendered */
          }
        }
        b ??= { x: vx, y: vy, w: vw, h: vh };
        const p = prev.get(l.id);
        if (!p || p.x !== b.x || p.y !== b.y || p.w !== b.w || p.h !== b.h) changed = true;
        next.set(l.id, b);
      }
      return changed ? next : prev;
    });
  }, [doc.layers, vx, vy, vw, vh]);

  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    const onFonts = () => measure();
    document.fonts?.addEventListener?.("loadingdone", onFonts);
    return () => document.fonts?.removeEventListener?.("loadingdone", onFonts);
  }, [measure]);
  useEffect(() => {
    props.onBoxes(boxes);
  }, [boxes]); // eslint-disable-line react-hooks/exhaustive-deps

  const centerOf = (id: string) => {
    const b = boxes.get(id);
    return b ? { cx: b.x + b.w / 2, cy: b.y + b.h / 2 } : { cx: 0, cy: 0 };
  };

  // ---- pointer math
  const toSvg = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  };

  const beginMove = (e: React.PointerEvent, layer: Layer) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    props.onSelect(layer.id);
    if (layer.locked) return;
    svgRef.current!.setPointerCapture(e.pointerId);
    gesture.current = { kind: "move", id: layer.id, start: toSvg(e), x0: layer.x, y0: layer.y, key: `g:${Date.now()}`, moved: false };
  };

  const beginHandle = (e: React.PointerEvent, layer: Layer, kind: "scale" | "rotate") => {
    e.stopPropagation();
    svgRef.current!.setPointerCapture(e.pointerId);
    const { cx, cy } = centerOf(layer.id);
    const center = { x: cx + layer.x, y: cy + layer.y };
    const p = toSvg(e);
    const key = `g:${Date.now()}`;
    if (kind === "scale") gesture.current = { kind, id: layer.id, center, d0: Math.hypot(p.x - center.x, p.y - center.y) || 1, s0: layer.scale, key };
    else gesture.current = { kind, id: layer.id, center, a0: Math.atan2(p.y - center.y, p.x - center.x), r0: layer.rotation, key };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const p = toSvg(e);
    if (g.kind === "move") {
      let nx = g.x0 + (p.x - g.start.x);
      let ny = g.y0 + (p.y - g.start.y);
      if (e.shiftKey) {
        if (Math.abs(p.x - g.start.x) > Math.abs(p.y - g.start.y)) ny = g.y0;
        else nx = g.x0;
      }
      if (!g.moved && Math.hypot((p.x - g.start.x) * z, (p.y - g.start.y) * z) < 2) return;
      g.moved = true;
      // Snap the layer's center to the artboard's center lines.
      const { cx, cy } = centerOf(g.id);
      const tol = 6 / z;
      const snapV = Math.abs(cx + nx - (vx + vw / 2)) < tol;
      const snapH = Math.abs(cy + ny - (vy + vh / 2)) < tol;
      if (snapV) nx = vx + vw / 2 - cx;
      if (snapH) ny = vy + vh / 2 - cy;
      setGuides((s) => (s.v === snapV && s.h === snapH ? s : { v: snapV, h: snapH }));
      props.onLayerChange(g.id, { x: nx, y: ny }, { coalesce: g.key });
    } else if (g.kind === "scale") {
      const d = Math.hypot(p.x - g.center.x, p.y - g.center.y);
      const s = Math.min(20, Math.max(0.05, (g.s0 * d) / g.d0));
      props.onLayerChange(g.id, { scale: Math.round(s * 1000) / 1000 }, { coalesce: g.key });
    } else {
      const a = Math.atan2(p.y - g.center.y, p.x - g.center.x);
      let r = g.r0 + ((a - g.a0) * 180) / Math.PI;
      r = ((((r + 180) % 360) + 360) % 360) - 180;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      props.onLayerChange(g.id, { rotation: Math.round(r * 10) / 10 }, { coalesce: g.key });
    }
  };

  const endGesture = () => {
    gesture.current = null;
    setGuides({ v: false, h: false });
  };

  // ---- wheel zoom (pinch / ctrl+wheel)
  useEffect(() => {
    const el = stageRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const next = Math.min(8, Math.max(0.05, z * Math.exp(-e.deltaY * 0.01)));
      props.onZoom(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [z]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = doc.layers.find((l) => l.id === selectedId && l.visible) ?? null;
  const hovered = hoverId && hoverId !== selectedId ? doc.layers.find((l) => l.id === hoverId && l.visible) : null;
  const artW = vw * z;
  const artH = vh * z;

  return (
    <div
      className="stage"
      ref={stageRef}
      onPointerDown={(e) => {
        if (e.button === 0) props.onSelect(null);
      }}
    >
      <div className="stage-scroll">
        <div className="artboard-wrap" style={{ width: artW, height: artH }}>
          <svg
            ref={svgRef}
            className={`artboard${checker ? " checker" : ""}`}
            viewBox={`${vx} ${vy} ${vw} ${vh}`}
            width={artW}
            height={artH}
            onPointerMove={onPointerMove}
            onPointerUp={endGesture}
            onPointerCancel={endGesture}
          >
            <g dangerouslySetInnerHTML={{ __html: doc.defs }} />
            <g ref={rootGRef}>
              {doc.layers.map((l) => {
                const c = centerOf(l.id);
                return <LayerView key={l.id} layer={l} cx={c.cx} cy={c.cy} onPointerDown={beginMove} />;
              })}
            </g>
            {hovered && <Frame layer={hovered} box={boxes.get(hovered.id)} z={z} hover />}
            {selected && (
              <Frame
                layer={selected}
                box={boxes.get(selected.id)}
                z={z}
                onScale={(e) => beginHandle(e, selected, "scale")}
                onRotate={(e) => beginHandle(e, selected, "rotate")}
              />
            )}
            {guides.v && <line x1={vx + vw / 2} x2={vx + vw / 2} y1={vy} y2={vy + vh} className="guide" />}
            {guides.h && <line x1={vx} x2={vx + vw} y1={vy + vh / 2} y2={vy + vh / 2} className="guide" />}
          </svg>

          {compare && doc.original && (
            <div className="compare">
              <img src={doc.original} alt="Original flat image" />
              <span className="compare-tag">Original</span>
            </div>
          )}

          {!doc.layers.length && !generating && (
            <div className="empty" onPointerDown={(e) => e.stopPropagation()}>
              <div className="empty-title">Your layered design appears here</div>
              <div className="empty-sub">Generate an ad, split a flat image, or add elements from the right panel.</div>
              <button className="link-btn" onClick={props.onLoadDemo}>
                Load a demo layered SVG
              </button>
            </div>
          )}

          {generating && <GeneratingOverlay {...generating} />}
        </div>
      </div>

      <div className="bottom-bar" onPointerDown={(e) => e.stopPropagation()}>
        <button className={`pill-btn${checker ? " active" : ""}`} onClick={props.onToggleChecker} title="Show transparency">
          <Grid2x2 size={14} /> Checkerboard
        </button>
        <span className="sep" />
        <button className="icon-btn sm" onClick={() => props.onZoom(Math.max(0.05, z / 1.25))} title="Zoom out">
          <Minus size={14} />
        </button>
        <button className="pill-btn mono" onClick={() => props.onZoom("fit")} title="Fit to screen">
          {zoom === "fit" ? "Fit" : `${Math.round(z * 100)}%`}
        </button>
        <button className="icon-btn sm" onClick={() => props.onZoom(Math.min(8, z * 1.25))} title="Zoom in">
          <Plus size={14} />
        </button>
        <span className="sep" />
        <button className="pill-btn" onClick={props.onAddImage}>
          <ImagePlus size={14} /> Add Image
        </button>
      </div>
    </div>
  );
}

const LayerView = memo(function LayerView({ layer, cx, cy, onPointerDown }: { layer: Layer; cx: number; cy: number; onPointerDown: (e: React.PointerEvent, l: Layer) => void }) {
  return (
    <g
      data-layer-id={layer.id}
      transform={layerTransform(layer, cx, cy)}
      opacity={layer.opacity < 1 ? layer.opacity : undefined}
      style={{ display: layer.visible ? undefined : "none", cursor: layer.locked ? "default" : "move" }}
      onPointerDown={(e) => onPointerDown(e, layer)}
    >
      <g className="layer-content" dangerouslySetInnerHTML={{ __html: layer.content }} />
    </g>
  );
});

function Frame({ layer, box, z, hover, onScale, onRotate }: { layer: Layer; box?: Box; z: number; hover?: boolean; onScale?: (e: React.PointerEvent) => void; onRotate?: (e: React.PointerEvent) => void }) {
  if (!box) return null;
  const k = z * layer.scale; // screen px per local unit
  const hs = 9 / k;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const corners: [number, number, string][] = [
    [box.x, box.y, "nwse-resize"],
    [box.x + box.w, box.y, "nesw-resize"],
    [box.x, box.y + box.h, "nesw-resize"],
    [box.x + box.w, box.y + box.h, "nwse-resize"],
  ];
  const stemTop = box.y - 26 / k;
  return (
    <g transform={layerTransform(layer, cx, cy)} className={hover ? "frame hover" : "frame"}>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} className="frame-rect" />
      {!hover && !layer.locked && (
        <>
          <line x1={cx} x2={cx} y1={box.y} y2={stemTop} className="frame-rect" />
          <circle cx={cx} cy={stemTop} r={hs * 0.6} className="handle rotate" onPointerDown={onRotate} />
          {corners.map(([x, y, cursor], i) => (
            <rect key={i} x={x - hs / 2} y={y - hs / 2} width={hs} height={hs} rx={hs * 0.2} className="handle" style={{ cursor }} onPointerDown={onScale} />
          ))}
        </>
      )}
    </g>
  );
}

function GeneratingOverlay(g: GenProgress) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - g.startedAt) / 1000));
  return (
    <div className="generating" onPointerDown={(e) => e.stopPropagation()}>
      <div className="gen-card" role="status" aria-live="polite">
        <div className="gen-head">
          <Loader2 size={16} className="spin" />
          <div className="gen-title">
            <b>{g.title}</b>
            <span>{g.via}</span>
          </div>
          <span className="gen-time mono">
            {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
          </span>
          <button className="icon-btn sm" onClick={g.onCancel} title="Cancel">
            <X size={13} />
          </button>
        </div>
        <ol className="gen-steps">
          {g.steps.map((label, i) => (
            <li key={label} className={i < g.step ? "done" : i === g.step ? "active" : undefined}>
              <i />
              <em>{label}</em>
            </li>
          ))}
        </ol>
        <div className="gen-status" key={`s:${g.status}`} title={g.status}>
          {g.status}
        </div>
        <div className="gen-note" key={`n:${g.note}`}>
          {g.note}
        </div>
      </div>
    </div>
  );
}
