import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileCode2, KeyRound, Layers3, Redo2, ScanEye, Undo2, X } from "lucide-react";
import { Canvas, type Boxes, type GenProgress } from "./components/Canvas";
import { GeneratePanel, LayersPanel, type GenSettings, type RefImage, type SplitSource } from "./components/LeftPanel";
import { Inspector, type RunInfo } from "./components/Inspector";
import { useHistory, type SetOptions } from "./lib/history";
import {
  blankDoc,
  closestRatio,
  docFromRasterLayers,
  editTextRun,
  makeCtaLayer,
  makeImageLayer,
  makeTextLayer,
  parseLayeredSvg,
  ratioOf,
  reframe,
  uid,
  type Doc,
  type Layer,
} from "./lib/svgDoc";
import { fetchStatus, fileToInline, generate, getBrowserKey, loadImage, setBrowserKey, type Mode, type ServerStatus } from "./lib/api";
import { exportPng, exportSvg } from "./lib/exporter";
import { loadFontsForPage } from "./lib/fonts";
import { DEMO_SVG } from "./lib/demo";

const RATIOS = ["1:1", "4:5", "9:16", "16:9"];

type Toast = { id: string; kind: "info" | "error" | "success"; text: string };

export default function App() {
  const history = useHistory<Doc>(blankDoc("1:1"));
  const doc = history.value;
  const setDoc = history.set;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [checker, setChecker] = useState(false);
  const [compare, setCompare] = useState(false);
  const [ratio, setRatio] = useState("1:1");

  const [prompt, setPrompt] = useState("");
  const [refs, setRefs] = useState<RefImage[]>([]);
  const [split, setSplit] = useState<SplitSource | null>(null);
  const [settings, setSettings] = useState<GenSettings>({ imageSize: "2K", thinkingLevel: "medium", structureHint: true, splitMode: "vector" });
  const [running, setRunning] = useState<(Omit<GenProgress, "onCancel"> & { abort: AbortController }) | null>(null);
  const [lastRun, setLastRun] = useState<RunInfo | null>(null);

  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [browserKey, setKeyState] = useState(getBrowserKey());
  const [keyOpen, setKeyOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const boxesRef = useRef<Boxes>(new Map());
  const imageInput = useRef<HTMLInputElement>(null);

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = uid("t");
    setToasts((t) => [...t, { id, kind, text }]);
    if (kind !== "error") setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  useEffect(() => {
    fetchStatus()
      .then(setStatus)
      .catch(() => toast("Local API server not reachable — run `npm run dev`.", "error"));
  }, [toast]);
  const hasKey = Boolean(browserKey || status?.hasServerKey);

  const selected = useMemo(() => doc.layers.find((l) => l.id === selectedId) ?? null, [doc.layers, selectedId]);
  useEffect(() => {
    if (selectedId && !doc.layers.some((l) => l.id === selectedId)) setSelectedId(null);
  }, [doc.layers, selectedId]);

  // ------------------------------------------------------------------ layer ops
  const patchLayer = useCallback(
    (id: string, patch: Partial<Layer>, opts?: SetOptions) => setDoc((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), opts),
    [setDoc],
  );

  const editText = useCallback(
    (id: string, index: number, edit: { lines?: string[]; fontSize?: number; fill?: string }, opts?: SetOptions) =>
      setDoc((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, content: editTextRun(l.content, index, edit) } : l)) }), opts),
    [setDoc],
  );

  const addLayer = useCallback(
    (layer: Layer) => {
      setDoc((d) => ({ ...d, layers: [...d.layers, layer] }));
      setSelectedId(layer.id);
    },
    [setDoc],
  );

  const moveLayer = useCallback(
    (id: string, dir: 1 | -1) =>
      setDoc((d) => {
        const i = d.layers.findIndex((l) => l.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= d.layers.length) return d;
        const layers = [...d.layers];
        [layers[i], layers[j]] = [layers[j], layers[i]];
        return { ...d, layers };
      }),
    [setDoc],
  );

  const reorder = useCallback(
    (from: number, to: number) =>
      setDoc((d) => {
        const layers = [...d.layers];
        const [m] = layers.splice(from, 1);
        layers.splice(to, 0, m);
        return { ...d, layers };
      }),
    [setDoc],
  );

  const duplicate = useCallback(
    (id: string) => {
      const src = doc.layers.find((l) => l.id === id);
      if (!src) return;
      const off = doc.viewBox[2] * 0.02;
      const copy: Layer = { ...src, id: uid(), name: `${src.name} copy`, x: src.x + off, y: src.y + off, locked: false };
      setDoc((d) => {
        const i = d.layers.findIndex((l) => l.id === id);
        const layers = [...d.layers];
        layers.splice(i + 1, 0, copy);
        return { ...d, layers };
      });
      setSelectedId(copy.id);
    },
    [doc, setDoc],
  );

  const remove = useCallback((id: string) => setDoc((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id) })), [setDoc]);

  // ------------------------------------------------------------------ doc loading
  const loadDoc = useCallback(
    (next: Doc) => {
      setDoc(next);
      setSelectedId(null);
      setZoom("fit");
      setCompare(false);
      const r = ratioOf(next);
      if (r) setRatio(r);
      void loadFontsForPage(next.defs + next.layers.map((l) => l.content).join("") + JSON.stringify(next.rootAttrs));
    },
    [setDoc],
  );

  const openSvgFile = useCallback(
    async (file: File) => {
      try {
        const next = parseLayeredSvg(await file.text(), "file");
        loadDoc(next);
        toast(`Opened ${file.name} · ${next.layers.length} layers`, "success");
      } catch (e) {
        toast((e as Error).message, "error");
      }
    },
    [loadDoc, toast],
  );

  const loadDemo = useCallback(() => {
    loadDoc(parseLayeredSvg(DEMO_SVG, "demo"));
    toast("Demo loaded — click a layer to edit it", "success");
  }, [loadDoc, toast]);

  // ------------------------------------------------------------------ generation
  const addRefs = async (files: FileList) => {
    const items = await Promise.all(
      Array.from(files)
        .slice(0, 14 - refs.length)
        .map(async (f) => {
          const r = await fileToInline(f);
          return { id: uid("r"), name: f.name, dataUrl: r.dataUrl, inline: r.inline };
        }),
    ).catch((e) => {
      toast((e as Error).message, "error");
      return [];
    });
    setRefs((r) => [...r, ...items].slice(0, 14));
  };

  const pickSplit = async (file: File) => {
    if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) return openSvgFile(file);
    try {
      const r = await fileToInline(file);
      setSplit({ id: uid("s"), name: file.name, dataUrl: r.dataUrl, inline: r.inline, size: r.size });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const run = async () => {
    if (running) return;
    if (!hasKey) {
      setKeyOpen(true);
      toast("Nano Banana 3 needs a Gemini API key to return layers.", "info");
      return;
    }
    const mode: Mode = split ? (settings.splitMode === "raster" ? "split-raster" : "split-vector") : "generate";
    const aspectRatio = split ? closestRatio(split.size[0], split.size[1]) : (ratioOf(doc) ?? ratio);
    const abort = new AbortController();
    const title = mode === "generate" ? "Generating layered ad" : mode === "split-vector" ? "Splitting into layers" : "Decomposing into layers";
    setRunning({
      title,
      via: mode === "split-raster" ? "Nano Banana 3 · layer decomposition" : "Nano Banana 3 · svg_layering",
      steps: ["Send", "Nano Banana 3 layers", "Import"],
      step: 1,
      status: "Nano Banana 3 is building the layers…",
      note:
        mode === "split-raster"
          ? "Each element comes back as its own transparent PNG layer, in one response."
          : "Every object and text block comes back as its own layer, in one response.",
      startedAt: Date.now(),
      abort,
    });
    setSelectedId(null);
    try {
      const res = await generate(
        {
          mode,
          prompt,
          references: refs.map((r) => r.inline),
          source: split?.inline,
          aspectRatio,
          imageSize: settings.imageSize,
          thinkingLevel: mode === "split-raster" && settings.thinkingLevel === "medium" ? "high" : settings.thinkingLevel,
          structureHint: settings.structureHint,
        },
        abort.signal,
      );
      setRunning((r) => (r ? { ...r, step: r.steps.length - 1, status: "Importing layers…" } : r));
      let next: Doc;
      if (res.layers) {
        const first = await loadImage(res.layers[0]);
        next = docFromRasterLayers(res.layers, [first.naturalWidth, first.naturalHeight], split!.dataUrl);
      } else {
        next = parseLayeredSvg(res.svg!, mode === "generate" ? "generated" : "split-vector", mode === "generate" ? (res.preview ?? null) : split!.dataUrl);
      }
      loadDoc(next);
      setLastRun({ model: res.model, elapsedMs: res.elapsedMs, savedTo: res.savedTo ?? null, text: res.text, mode });
      toast(`${next.layers.length} layers in ${(res.elapsedMs / 1000).toFixed(0)}s`, "success");
    } catch (e) {
      if (!abort.signal.aborted) toast((e as Error).message, "error");
    } finally {
      setRunning(null);
    }
  };

  // ------------------------------------------------------------------ add elements
  const lightOnDark = doc.layers.length > 0;
  const addHeadline = () =>
    addLayer(makeTextLayer(doc, { text: "YOUR HEADLINE", size: doc.viewBox[2] * 0.075, weight: 800, fill: lightOnDark ? "#FFFFFF" : "#111827", yFrac: 0.16, name: "Headline", letterSpacing: 2 }));
  const addText = () =>
    addLayer(makeTextLayer(doc, { text: "Your text here", size: doc.viewBox[2] * 0.04, weight: 600, fill: lightOnDark ? "#FFFFFF" : "#111827", yFrac: 0.5, name: "Text" }));
  const addCta = () => addLayer(makeCtaLayer(doc));
  const addImageFile = async (file: File) => {
    try {
      const r = await fileToInline(file, 2400);
      addLayer(makeImageLayer(doc, r.dataUrl, r.size, file.name.replace(/\.[^.]+$/, "")));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const changeRatio = (r: string) => {
    setRatio(r);
    if (ratioOf(doc) === r) return;
    const vb = reframe(doc, r);
    // Keep a full-bleed background covering the new artboard (uniform scale about its center).
    const bg = doc.layers[0];
    const box = bg && boxesRef.current.get(bg.id);
    const [ox, oy, ow, oh] = doc.viewBox;
    const fullBleed = box && /background|backdrop|^bg\b/i.test(bg.name) && box.w >= ow * 0.95 && box.h >= oh * 0.95 && box.x <= ox + ow * 0.03 && box.y <= oy + oh * 0.03;
    setDoc((d) => {
      const layers = fullBleed
        ? d.layers.map((l, i) =>
            i === 0
              ? {
                  ...l,
                  scale: Math.max(vb[2] / box.w, vb[3] / box.h),
                  x: vb[0] + vb[2] / 2 - (box.x + box.w / 2),
                  y: vb[1] + vb[3] / 2 - (box.y + box.h / 2),
                }
              : l,
          )
        : d.layers;
      return { ...d, viewBox: vb, layers };
    });
    setZoom("fit");
    if (doc.layers.length) toast(`Canvas reframed to ${r}${fullBleed ? " · background scaled to cover" : ""}. Generate again for a native ${r} layout.`);
  };

  // ------------------------------------------------------------------ export
  const doExport = async (kind: "png" | "svg") => {
    if (!doc.layers.length) return toast("Nothing to export yet.");
    try {
      const centers = new Map([...boxesRef.current].map(([id, b]) => [id, { cx: b.x + b.w / 2, cy: b.y + b.h / 2 }]));
      if (kind === "png") await exportPng(doc, centers);
      else await exportSvg(doc, centers);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  // ------------------------------------------------------------------ keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.closest("input, textarea, select, [contenteditable=true]");
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        history.redo();
        return;
      }
      if (typing) {
        if (e.key === "Escape") (t as HTMLInputElement).blur();
        return;
      }
      if (e.key === "Escape") {
        setSelectedId(null);
        setCompare(false);
        return;
      }
      if (!selected) return;
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        remove(selected.id);
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicate(selected.id);
      } else if (e.key === "]") moveLayer(selected.id, 1);
      else if (e.key === "[") moveLayer(selected.id, -1);
      else if (e.key.startsWith("Arrow") && !selected.locked) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        patchLayer(selected.id, { x: selected.x + dx, y: selected.y + dy }, { coalesce: `nudge-${selected.id}` });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [history, selected, remove, duplicate, moveLayer, patchLayer]);

  const activeRatio = ratioOf(doc);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="logo">
            <Layers3 size={16} />
          </div>
          <span className="brand-name">Layer Studio</span>
          <button className={`key-pill${hasKey ? " ok" : ""}`} onClick={() => setKeyOpen(true)} title="Gemini API key for Nano Banana 3">
            <span className="dot" />
            {hasKey ? "API Key" : "Add API Key"}
          </button>
          <span className="model-tag mono">{status?.model ?? "gemini-nano-banana-3"}</span>
        </div>

        <div className="toolbar">
          <div className="segmented">
            {RATIOS.map((r) => (
              <button key={r} className={(activeRatio ?? "") === r ? "on" : ""} onClick={() => changeRatio(r)} title={`Canvas & generation aspect ratio ${r}`}>
                {r}
              </button>
            ))}
          </div>
          <button className="icon-btn" disabled={!history.canUndo} onClick={history.undo} title="Undo (⌘Z)">
            <Undo2 size={16} />
          </button>
          <button className="icon-btn" disabled={!history.canRedo} onClick={history.redo} title="Redo (⇧⌘Z)">
            <Redo2 size={16} />
          </button>
        </div>

        <div className="top-actions">
          <button className={`outline-btn compact${compare ? " active" : ""}`} disabled={!doc.original} onClick={() => setCompare((c) => !c)} title="Overlay the flat original">
            <ScanEye size={14} /> Compare Original
          </button>
          <button className="outline-btn compact" onClick={() => doExport("svg")} title="Download layered SVG with embedded fonts">
            <FileCode2 size={14} /> SVG
          </button>
          <button className="primary-btn compact" onClick={() => doExport("png")}>
            <Download size={14} /> Export PNG
          </button>
        </div>
      </header>

      <aside className="left">
        <GeneratePanel
          prompt={prompt}
          setPrompt={setPrompt}
          refs={refs}
          onAddRefs={addRefs}
          onRemoveRef={(id) => setRefs((r) => r.filter((x) => x.id !== id))}
          split={split}
          onPickSplit={pickSplit}
          onClearSplit={() => setSplit(null)}
          settings={settings}
          setSettings={setSettings}
          busy={!!running}
          onRun={run}
          engineLabel={hasKey ? "Nano Banana 3 · native layers" : "Add a Gemini API key to run Nano Banana 3"}
          engineReady={hasKey}
          onOpenEngine={() => setKeyOpen(true)}
        />
        <LayersPanel
          layers={doc.layers}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onHover={setHoverId}
          onPatch={(id, patch) => patchLayer(id, patch)}
          onReorder={reorder}
          onAddText={addText}
          onOpenSvg={openSvgFile}
        />
      </aside>

      <main className="center">
        <Canvas
          doc={doc}
          selectedId={selectedId}
          hoverId={hoverId}
          zoom={zoom}
          checker={checker}
          compare={compare}
          generating={running ? { ...running, onCancel: () => running.abort.abort() } : null}
          onSelect={setSelectedId}
          onLayerChange={patchLayer}
          onBoxes={(b) => {
            boxesRef.current = b;
          }}
          onZoom={setZoom}
          onToggleChecker={() => setChecker((c) => !c)}
          onAddImage={() => imageInput.current?.click()}
          onLoadDemo={loadDemo}
        />
      </main>

      <aside className="right">
        <Inspector
          doc={doc}
          layer={selected}
          lastRun={lastRun}
          onPatch={patchLayer}
          onEditText={editText}
          onMove={moveLayer}
          onDuplicate={duplicate}
          onDelete={remove}
          onAddHeadline={addHeadline}
          onAddCta={addCta}
          onUploadImage={() => imageInput.current?.click()}
        />
      </aside>

      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void addImageFile(f);
          e.target.value = "";
        }}
      />

      {keyOpen && (
        <KeyDialog
          status={status}
          currentKey={browserKey}
          onClose={() => setKeyOpen(false)}
          onSave={(k) => {
            setBrowserKey(k);
            setKeyState(k);
            setKeyOpen(false);
            toast(k ? "API key saved in this browser" : status?.hasServerKey ? "Using GEMINI_API_KEY from .env" : "API key removed", k || status?.hasServerKey ? "success" : "info");
          }}
        />
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span>{t.text}</span>
            <button className="icon-btn sm" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss">
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function KeyDialog({
  status,
  currentKey,
  onClose,
  onSave,
}: {
  status: ServerStatus | null;
  currentKey: string;
  onClose: () => void;
  onSave: (key: string) => void;
}) {
  const [key, setKey] = useState(currentKey);
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal" onPointerDown={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h3>
            <KeyRound size={15} /> Gemini API key
          </h3>
          <button className="icon-btn sm" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <p className="hint">
          Layer Studio calls <code>gemini-nano-banana-3</code> with the <code>svg_layering</code> task, so Nano Banana 3 itself returns every object and text block as a
          separate layer. No other model runs. The key stays in this browser and is only sent to the local server. Create one at{" "}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            aistudio.google.com/apikey
          </a>
          .
        </p>
        <input
          className="input mono"
          type="password"
          placeholder={status?.hasServerKey ? "Using GEMINI_API_KEY from .env (paste to override)" : "AIza…"}
          value={key}
          autoFocus
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSave(key.trim())}
        />
        <div className="modal-actions">
          {currentKey && (
            <button className="ghost-btn" onClick={() => onSave("")}>
              Remove key
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="primary-btn compact" onClick={() => onSave(key.trim())}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
