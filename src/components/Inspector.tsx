import { useLayoutEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, ImageUp, Plus, RotateCcw, Trash2 } from "lucide-react";
import { listTextRuns, type Doc, type Layer } from "../lib/svgDoc";
import type { SetOptions } from "../lib/history";

export interface RunInfo {
  model: string;
  elapsedMs: number;
  savedTo: string | null;
  text: string;
  mode: string;
}

interface Props {
  doc: Doc;
  layer: Layer | null;
  lastRun: RunInfo | null;
  onPatch: (id: string, patch: Partial<Layer>, opts?: SetOptions) => void;
  onEditText: (id: string, index: number, edit: { lines?: string[]; fontSize?: number; fill?: string }, opts?: SetOptions) => void;
  onMove: (id: string, dir: 1 | -1) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAddHeadline: () => void;
  onAddCta: () => void;
  onUploadImage: () => void;
}

const KIND_TITLE = { vector: "Vector Layer", text: "Text Layer", image: "Image Layer", cta: "Button Layer" } as const;

export function Inspector(p: Props) {
  if (!p.layer) return <CanvasCard {...p} />;
  return <LayerCard {...p} layer={p.layer} />;
}

function CanvasCard(p: Props) {
  const [, , w, h] = p.doc.viewBox;
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h3>Canvas</h3>
          <span className="muted mono">
            {Math.round(w)}×{Math.round(h)}
          </span>
        </div>
        <p className="hint">Select any layer to edit it, or add a new element.</p>
        <button className="outline-btn" onClick={p.onAddHeadline}>
          <Plus size={14} /> Add Headline
        </button>
        <button className="outline-btn" onClick={p.onAddCta}>
          <Plus size={14} /> Add CTA Button
        </button>
        <button className="outline-btn" onClick={p.onUploadImage}>
          <ImageUp size={14} /> Upload Image
        </button>
        <p className="hint small">
          Drag to move · Corners to resize · Top handle rotates · <kbd>⌫</kbd> delete · <kbd>⌘Z</kbd> undo · <kbd>⇧</kbd> snaps
        </p>
      </section>
      {p.lastRun && (
        <section className="card">
          <div className="card-head">
            <h3>Last run</h3>
            <span className="muted mono">{(p.lastRun.elapsedMs / 1000).toFixed(1)}s</span>
          </div>
          <dl className="facts">
            <dt>Model</dt>
            <dd className="mono">{p.lastRun.model}</dd>
            <dt>Task</dt>
            <dd className="mono">
              {p.lastRun.mode === "split-raster" ? "layer decomposition" : "svg_layering"}
            </dd>
            <dt>Layers</dt>
            <dd>{p.doc.layers.length}</dd>
            {p.lastRun.savedTo && (
              <>
                <dt>Saved</dt>
                <dd className="mono small ellipsis" title={p.lastRun.savedTo}>
                  {p.lastRun.savedTo}
                </dd>
              </>
            )}
          </dl>
          {p.lastRun.text && <p className="model-note">{p.lastRun.text}</p>}
        </section>
      )}
    </>
  );
}

function toHex(c: string): string {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(c)) return ("#" + c.slice(1).replace(/./g, (x) => x + x)).toUpperCase();
  const m = c.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (m) return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  return "";
}

function LayerCard(p: Props & { layer: Layer }) {
  const { layer } = p;
  const runs = useMemo(() => listTextRuns(layer.content), [layer.content]);
  const [styles, setStyles] = useState<{ size: number; fill: string }[]>([]);

  // Font size / color can come from attributes, inline styles or <style> classes,
  // so read the computed values from the rendered canvas.
  useLayoutEffect(() => {
    const host = document.querySelector(`[data-layer-id="${layer.id}"] > .layer-content`);
    const texts = host ? Array.from(host.querySelectorAll("text")) : [];
    setStyles(
      texts.map((t) => {
        const cs = getComputedStyle(t);
        const first = t.querySelector("tspan");
        const fill = toHex(cs.fill) || (first ? toHex(getComputedStyle(first).fill) : "") || "#000000";
        return { size: Math.round(parseFloat(cs.fontSize) * 10) / 10 || 16, fill };
      }),
    );
  }, [layer.id, layer.content]);

  const idx = p.doc.layers.findIndex((l) => l.id === layer.id);
  const isTop = idx === p.doc.layers.length - 1;
  const isBottom = idx === 0;

  return (
    <section className="card inspector">
      <div className="card-head">
        <h3>{KIND_TITLE[layer.kind]}</h3>
      </div>

      <label className="field-label">Name</label>
      <input className="input" value={layer.name} onChange={(e) => p.onPatch(layer.id, { name: e.target.value }, { coalesce: `name-${layer.id}` })} />

      {runs.length > 0 && (
        <>
          <label className="field-label">Editable Text</label>
          <div className="text-runs">
            {runs.map((r) => {
              const st = styles[r.index];
              const key = `text-${layer.id}-${r.index}`;
              return (
                <div className="text-run" key={r.index}>
                  <textarea
                    className="input"
                    rows={Math.max(1, r.lines.length)}
                    value={r.lines.join("\n")}
                    onChange={(e) => p.onEditText(layer.id, r.index, { lines: e.target.value.split("\n") }, { coalesce: key })}
                  />
                  <div className="run-row">
                    <input
                      className="input num"
                      type="number"
                      min={4}
                      max={1000}
                      step={1}
                      value={st?.size ?? ""}
                      title="Font size"
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (v > 0) p.onEditText(layer.id, r.index, { fontSize: v }, { coalesce: `${key}-size` });
                      }}
                    />
                    <ColorField
                      value={st?.fill ?? "#000000"}
                      onChange={(hex) => p.onEditText(layer.id, r.index, { fill: hex }, { coalesce: `${key}-fill` })}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <Slider
        label="Scale"
        value={Math.round(layer.scale * 100)}
        min={5}
        max={300}
        unit="%"
        onChange={(v) => p.onPatch(layer.id, { scale: v / 100 }, { coalesce: `scale-${layer.id}` })}
      />
      <Slider label="Rotation" value={Math.round(layer.rotation)} min={-180} max={180} unit="°" onChange={(v) => p.onPatch(layer.id, { rotation: v }, { coalesce: `rot-${layer.id}` })} />
      <Slider
        label="Opacity"
        value={Math.round(layer.opacity * 100)}
        min={0}
        max={100}
        unit="%"
        onChange={(v) => p.onPatch(layer.id, { opacity: v / 100 }, { coalesce: `op-${layer.id}` })}
      />

      <div className="action-row">
        <button className="icon-btn" disabled={isTop} onClick={() => p.onMove(layer.id, 1)} title="Bring forward ( ] )">
          <ArrowUp size={15} />
        </button>
        <button className="icon-btn" disabled={isBottom} onClick={() => p.onMove(layer.id, -1)} title="Send backward ( [ )">
          <ArrowDown size={15} />
        </button>
        <button className="icon-btn" onClick={() => p.onDuplicate(layer.id)} title="Duplicate (⌘D)">
          <Copy size={15} />
        </button>
        <button
          className="icon-btn"
          disabled={layer.x === 0 && layer.y === 0 && layer.scale === 1 && layer.rotation === 0 && layer.opacity === 1}
          onClick={() => p.onPatch(layer.id, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })}
          title="Reset position, scale, rotation and opacity"
        >
          <RotateCcw size={15} />
        </button>
        <button className="icon-btn danger" onClick={() => p.onDelete(layer.id)} title="Delete (⌫)">
          <Trash2 size={15} />
        </button>
      </div>
    </section>
  );
}

function Slider({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="slider">
      <div className="slider-head">
        <span className="field-label">{label}</span>
        <span className="mono muted">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        style={{ "--pct": `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(label === "Rotation" ? 0 : label === "Opacity" ? 100 : 100)}
      />
    </div>
  );
}

function ColorField({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="color-field">
      <label className="swatch" style={{ background: value }}>
        <input type="color" value={/^#[0-9A-F]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      </label>
      <input
        className="hex mono"
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = e.target.value.trim();
          if (/^#?[0-9a-f]{6}$/i.test(v)) onChange((v.startsWith("#") ? v : `#${v}`).toUpperCase());
        }}
        onBlur={() => setDraft(null)}
        spellCheck={false}
      />
    </div>
  );
}
