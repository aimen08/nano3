export type Mode = "generate" | "split-vector" | "split-raster";

export interface InlineImage {
  mime_type: string;
  data: string; // base64, no data: prefix
}

export interface GenerateRequest {
  mode: Mode;
  prompt: string;
  references: InlineImage[];
  source?: InlineImage;
  aspectRatio: string;
  imageSize: "1K" | "2K" | "4K";
  thinkingLevel: "minimal" | "medium" | "high";
  structureHint: boolean;
}

export interface GenerateResponse {
  mode: Mode;
  model: string;
  elapsedMs: number;
  text: string;
  svg?: string;
  preview?: string | null;
  layers?: string[];
  savedTo?: string | null;
  interactionId?: string | null;
}

const KEY_STORAGE = "layer-studio.gemini-key";

export function getBrowserKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function setBrowserKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* storage unavailable */
  }
}

export interface ServerStatus {
  model: string;
  hasServerKey: boolean;
}

export async function fetchStatus(): Promise<ServerStatus> {
  const res = await fetch("/api/status");
  if (!res.ok) throw new Error("Local API server is not running");
  return res.json();
}

/** POST /api/generate: one Nano Banana 3 request, answered with one JSON body. */
export async function generate(req: GenerateRequest, signal?: AbortSignal): Promise<GenerateResponse> {
  const key = getBrowserKey();
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { "x-gemini-key": key } : {}) },
    body: JSON.stringify(req),
    signal,
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || json.error) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}

/** Read a File as an inline image, downscaling very large inputs to keep requests reasonable. */
export async function fileToInline(file: File, maxSide = 2048): Promise<{ inline: InlineImage; dataUrl: string; size: [number, number] }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  const size: [number, number] = [img.naturalWidth, img.naturalHeight];
  let out = dataUrl;
  let mime = file.type || "image/png";
  const supported = ["image/png", "image/jpeg", "image/webp"];
  if (Math.max(...size) > maxSide || !supported.includes(mime)) {
    const k = Math.min(1, maxSide / Math.max(...size));
    const c = document.createElement("canvas");
    c.width = Math.round(size[0] * k);
    c.height = Math.round(size[1] * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    mime = mime === "image/jpeg" ? "image/jpeg" : "image/png";
    out = c.toDataURL(mime, 0.92);
  }
  return { inline: { mime_type: mime, data: out.split(",")[1] }, dataUrl: out, size };
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = src;
  });
}
