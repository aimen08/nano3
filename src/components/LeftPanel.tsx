import { useRef, useState } from "react";
import { ChevronDown, Eye, EyeOff, FileCode2, ImageIcon, Lock, LockOpen, Plus, Scissors, Shapes, Sparkles, Type, Upload, X, RectangleHorizontal } from "lucide-react";
import type { Layer, LayerKind } from "../lib/svgDoc";

export interface RefImage {
  id: string;
  name: string;
  dataUrl: string;
  inline: { mime_type: string; data: string };
}

export interface SplitSource extends RefImage {
  size: [number, number];
}

export interface GenSettings {
  imageSize: "1K" | "2K" | "4K";
  thinkingLevel: "minimal" | "medium" | "high";
  structureHint: boolean;
  splitMode: "vector" | "raster";
}

interface GenerateProps {
  prompt: string;
  setPrompt: (s: string) => void;
  refs: RefImage[];
  onAddRefs: (files: FileList) => void;
  onRemoveRef: (id: string) => void;
  split: SplitSource | null;
  onPickSplit: (file: File) => void;
  onClearSplit: () => void;
  settings: GenSettings;
  setSettings: (s: GenSettings) => void;
  busy: boolean;
  onRun: () => void;
  engineLabel: string;
  engineReady: boolean;
  onOpenEngine: () => void;
}

export function GeneratePanel(p: GenerateProps) {
  const refInput = useRef<HTMLInputElement>(null);
  const splitInput = useRef<HTMLInputElement>(null);
  const [showSettings, setShowSettings] = useState(false);
  const canRun = !p.busy && (p.split ? true : p.prompt.trim().length > 0);
  const s = p.settings;
  const splitMode = s.splitMode;

  return (
    <section className="card">
      <div className="card-head">
        <h3>{p.split ? "Split into layers" : "Generate"}</h3>
      </div>

      {p.split && (
        <>
          <div className="split-source">
            <img src={p.split.dataUrl} alt="" />
            <div className="split-meta">
              <div className="ellipsis">{p.split.name}</div>
              <div className="muted mono">
                {p.split.size[0]}×{p.split.size[1]}
              </div>
            </div>
            <button className="icon-btn sm" onClick={p.onClearSplit} title="Back to generate">
              <X size={14} />
            </button>
          </div>
          <div className="segmented full">
            <button className={splitMode === "vector" ? "on" : ""} onClick={() => p.setSettings({ ...s, splitMode: "vector" })} title="Vector SVG with editable text">
              Vector SVG
            </button>
            <button className={splitMode === "raster" ? "on" : ""} onClick={() => p.setSettings({ ...s, splitMode: "raster" })} title="Layer decomposition: 3–6 pixel-registered PNG layers">
              Raster layers
            </button>
          </div>
          <p className="hint">
            {splitMode === "raster"
              ? "Pixel-accurate PNG layers with the background inpainted. Text stays raster."
              : "Nano Banana 3 rebuilds the image as an SVG: each object and text block is its own layer."}
          </p>
        </>
      )}

      {!(p.split && s.splitMode === "raster") && (
        <>
          <button className="dashed-btn" onClick={() => refInput.current?.click()}>
            <Plus size={14} /> Add reference images
          </button>
          <input
            ref={refInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) p.onAddRefs(e.target.files);
              e.target.value = "";
            }}
          />
          {p.refs.length > 0 && (
            <div className="thumbs">
              {p.refs.map((r) => (
                <div className="thumb" key={r.id} title={r.name}>
                  <img src={r.dataUrl} alt={r.name} />
                  <button className="thumb-x" onClick={() => p.onRemoveRef(r.id)} aria-label={`Remove ${r.name}`}>
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <textarea
        className="prompt"
        value={p.prompt}
        onChange={(e) => p.setPrompt(e.target.value)}
        placeholder={
          p.split
            ? "Optional: name the elements to separate, e.g. background, the bottle, the headline, the price badge"
            : "Describe the ad… e.g. Facebook ad for an orange steel wallet, Christmas mood, bold headline and three benefits"
        }
        rows={4}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canRun) p.onRun();
        }}
      />

      <button className="settings-toggle" onClick={() => setShowSettings((v) => !v)}>
        <ChevronDown size={13} style={{ transform: showSettings ? "rotate(180deg)" : undefined }} />
        {s.imageSize} · {s.thinkingLevel} thinking{s.structureHint && !(p.split && s.splitMode === "raster") ? " · named layers" : ""}
      </button>
      {showSettings && (
        <div className="settings">
          <label>Resolution</label>
          <div className="segmented">
            {(["1K", "2K", "4K"] as const).map((v) => (
              <button key={v} className={s.imageSize === v ? "on" : ""} onClick={() => p.setSettings({ ...s, imageSize: v })}>
                {v}
              </button>
            ))}
          </div>
          <label>Thinking</label>
          <div className="segmented">
            {(["minimal", "medium", "high"] as const).map((v) => (
              <button key={v} className={s.thinkingLevel === v ? "on" : ""} onClick={() => p.setSettings({ ...s, thinkingLevel: v })}>
                {v}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={s.structureHint} onChange={(e) => p.setSettings({ ...s, structureHint: e.target.checked })} />
            Ask for named <code>layer-*</code> groups
          </label>
        </div>
      )}

      <button className="primary-btn" disabled={!canRun} onClick={p.onRun}>
        {p.split ? <Scissors size={15} /> : <Sparkles size={15} />}
        {p.split ? "Split into Layers" : "Generate Ad"}
      </button>

      <button className={`engine-line${p.engineReady ? "" : " warn"}`} onClick={p.onOpenEngine} title="Gemini API key">
        <span className="dot" /> {p.engineLabel}
      </button>

      {!p.split && (
        <button className="link-btn center" onClick={() => splitInput.current?.click()}>
          <Upload size={12} /> Upload flat ad to split into layers
        </button>
      )}
      <input
        ref={splitInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) p.onPickSplit(f);
          e.target.value = "";
        }}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------

const KIND_ICON: Record<LayerKind, typeof Type> = { text: Type, image: ImageIcon, vector: Shapes, cta: RectangleHorizontal };

interface LayersProps {
  layers: Layer[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onPatch: (id: string, patch: Partial<Layer>) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onAddText: () => void;
  onOpenSvg: (file: File) => void;
}

export function LayersPanel(p: LayersProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const openInput = useRef<HTMLInputElement>(null);
  // Display top-most first; indices below are display indices.
  const rows = [...p.layers].reverse();
  const toModel = (displayIdx: number) => p.layers.length - 1 - displayIdx;

  return (
    <section className="card layers-card">
      <div className="card-head">
        <h3>Layers</h3>
        <div className="head-actions">
          <button className="ghost-btn" onClick={() => openInput.current?.click()} title="Open an .svg file as layers">
            <FileCode2 size={13} /> Open SVG
          </button>
          <button className="ghost-btn" onClick={p.onAddText}>
            <Plus size={13} /> Text
          </button>
        </div>
        <input
          ref={openInput}
          type="file"
          accept="image/svg+xml,.svg"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) p.onOpenSvg(f);
            e.target.value = "";
          }}
        />
      </div>
      {rows.length === 0 && <p className="hint">No layers yet.</p>}
      <ul className="layer-list" onMouseLeave={() => p.onHover(null)}>
        {rows.map((l, i) => {
          const Icon = KIND_ICON[l.kind];
          return (
            <li
              key={l.id}
              className={`layer-row${l.id === p.selectedId ? " selected" : ""}${!l.visible ? " hidden-layer" : ""}${dropAt === i && dragFrom !== null && dragFrom !== i ? (dragFrom < i ? " drop-below" : " drop-above") : ""}`}
              draggable={editing !== l.id}
              onDragStart={(e) => {
                setDragFrom(i);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDropAt(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom !== null && dragFrom !== i) p.onReorder(toModel(dragFrom), toModel(i));
                setDragFrom(null);
                setDropAt(null);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setDropAt(null);
              }}
              onMouseEnter={() => p.onHover(l.id)}
              onClick={() => p.onSelect(l.id)}
            >
              <Icon size={14} className="kind-icon" />
              {editing === l.id ? (
                <input
                  className="rename"
                  autoFocus
                  defaultValue={l.name}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && v !== l.name) p.onPatch(l.id, { name: v });
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <span className="layer-name ellipsis" onDoubleClick={() => setEditing(l.id)} title="Double-click to rename">
                  {l.name}
                </span>
              )}
              <button
                className={`row-btn${l.locked ? " on" : ""}`}
                title={l.locked ? "Unlock" : "Lock position"}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onPatch(l.id, { locked: !l.locked });
                }}
              >
                {l.locked ? <Lock size={13} /> : <LockOpen size={13} />}
              </button>
              <button
                className={`row-btn${!l.visible ? " on" : ""}`}
                title={l.visible ? "Hide" : "Show"}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onPatch(l.id, { visible: !l.visible });
                }}
              >
                {l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
