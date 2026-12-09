import { serializeDoc, type Doc } from "./svgDoc";
import { embeddedFontStyle } from "./fonts";

type Centers = Map<string, { cx: number; cy: number }>;

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function standaloneSvg(doc: Doc, centers: Centers): Promise<string> {
  const draft = serializeDoc(doc, centers);
  const fonts = await embeddedFontStyle(draft).catch(() => "");
  return serializeDoc(doc, centers, fonts);
}

export async function exportSvg(doc: Doc, centers: Centers, name = "layered-ad") {
  const svg = await standaloneSvg(doc, centers);
  download(new Blob([svg], { type: "image/svg+xml" }), `${name}.svg`);
}

export async function rasterize(doc: Doc, centers: Centers, longSide = 2048): Promise<Blob> {
  const svg = await standaloneSvg(doc, centers);
  const [, , w, h] = doc.viewBox;
  const k = Math.max(1, longSide / Math.max(w, h));
  const cw = Math.round(w * k);
  const ch = Math.round(h * k);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("The browser could not render this SVG for export."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, cw, ch);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPng(doc: Doc, centers: Centers, name = "layered-ad") {
  download(await rasterize(doc, centers), `${name}.png`);
}
