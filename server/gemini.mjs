// Nano Banana 3 client + HTTP handlers shared by the Vite dev server and the prod server.
//
// API reference: https://ai.google.dev/gemini-api/docs/image-generation
//   - model: gemini-nano-banana-3 (v1beta Interactions endpoint)
//   - generation_config.image_config.task = "svg_layering"  -> layered SVG + flattened PNG preview
//   - plain image request with a decomposition prompt       -> 3-6 full-canvas PNG layers (z-order)

import https from "node:https";
import fs from "node:fs/promises";
import path from "node:path";

export const MODEL = "gemini-nano-banana-3";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";
const UPSTREAM_TIMEOUT_MS = 10 * 60 * 1000; // docs: allow >= 300s; complex layouts can take minutes
const MAX_BODY_BYTES = 80 * 1024 * 1024;

const ASPECT_RATIOS = ["1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9"];
const IMAGE_SIZES = ["1K", "2K", "4K"];
const THINKING = ["minimal", "medium", "high"];

// ---------------------------------------------------------------------------
// Prompt scaffolding

const LAYER_STRUCTURE = [
  "Structure the SVG as editable layers:",
  "put every element inside top-level <g> groups, one group per logical layer, ordered back-to-front;",
  'give each group an id of the form "layer-<name>" (for example layer-background, layer-hero-product,',
  "layer-headline, layer-benefits, layer-cta);",
  "keep all copy as live <text>/<tspan> elements (never outlined paths) so it stays editable.",
].join(" ");

function generatePrompt(prompt, refCount, structureHint) {
  let text = prompt.trim();
  if (refCount > 0) {
    text += `\n\nUse the ${refCount} attached reference image${refCount > 1 ? "s" : ""} for the product, brand look and style.`;
  }
  if (structureHint) text += `\n\n${LAYER_STRUCTURE}`;
  return text;
}

function splitVectorPrompt(notes, structureHint) {
  let text =
    "Recreate this flat image as a layered, editable SVG that matches it as closely as possible: " +
    "same composition, colors, typography and exact copy. Separate the background, each product or object, " +
    "and each block of text into its own layer.";
  if (notes.trim()) text += `\n\nLayer notes: ${notes.trim()}`;
  if (structureHint) text += `\n\n${LAYER_STRUCTURE}`;
  return text;
}

function splitRasterPrompt(notes) {
  const lead =
    "Decompose this image into separate full-canvas registered layers, keeping every element at its EXACT " +
    "original pixel coordinates and scale (do not re-center, enlarge, or crop any layer): ";
  if (notes.trim()) return lead + notes.trim();
  return (
    lead +
    "(1) the clean, fully inpainted background with all foreground subjects and text removed, " +
    "(2) the main product or subject isolated at its exact original position and size on a transparent background, " +
    "(3) all headline and body text lettering isolated at its exact original position and size on a transparent background, " +
    "(4) any remaining badges, buttons, icons or decorative elements isolated at their exact original position and size on a transparent background."
  );
}

// ---------------------------------------------------------------------------
// Upstream call

function postJson(url, body, headers, signal) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body));
    const req = https.request(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": payload.length, ...headers },
        timeout: UPSTREAM_TIMEOUT_MS,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Nano Banana 3 did not answer within ${UPSTREAM_TIMEOUT_MS / 60000} minutes`)));
    req.on("error", reject);
    if (signal) {
      if (signal.aborted) req.destroy(new Error("Cancelled"));
      signal.addEventListener("abort", () => req.destroy(new Error("Cancelled")), { once: true });
    }
    req.end(payload);
  });
}

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

/**
 * @param {object} opts
 * @param {"generate"|"split-vector"|"split-raster"} opts.mode
 */
export async function runNanoBanana(opts, apiKey, signal) {
  const mode = opts.mode ?? "generate";
  const refs = Array.isArray(opts.references) ? opts.references.slice(0, 14) : [];
  const aspect = pick(opts.aspectRatio, ASPECT_RATIOS, "1:1");
  const size = pick(opts.imageSize, IMAGE_SIZES, "2K");
  const thinking = pick(opts.thinkingLevel, THINKING, mode === "split-raster" ? "high" : "medium");
  const structureHint = opts.structureHint !== false;

  const imagePart = (img) => ({ type: "image", mime_type: img.mime_type, data: img.data });
  let input;
  let generation_config;
  let response_format;

  if (mode === "generate") {
    if (!opts.prompt?.trim()) throw httpError(400, "Write a prompt first.");
    input = [...refs.map(imagePart), { type: "text", text: generatePrompt(opts.prompt, refs.length, structureHint) }];
    generation_config = { image_config: { task: "svg_layering" }, thinking_level: thinking };
    response_format = { type: "image", aspect_ratio: aspect, image_size: size };
  } else if (mode === "split-vector") {
    if (!opts.source?.data) throw httpError(400, "Upload an image to split.");
    input = [imagePart(opts.source), ...refs.map(imagePart), { type: "text", text: splitVectorPrompt(opts.prompt ?? "", structureHint) }];
    generation_config = { image_config: { task: "svg_layering" }, thinking_level: thinking };
    response_format = { type: "image", aspect_ratio: aspect, image_size: size };
  } else if (mode === "split-raster") {
    if (!opts.source?.data) throw httpError(400, "Upload an image to split.");
    input = [imagePart(opts.source), { type: "text", text: splitRasterPrompt(opts.prompt ?? "") }];
    generation_config = { thinking_level: thinking };
    response_format = { type: "image", aspect_ratio: aspect, mime_type: "image/png", image_size: size };
  } else {
    throw httpError(400, `Unknown mode: ${mode}`);
  }

  // Mirrors the documented request shapes: svg_layering asks for text+image modalities; decomposition omits it.
  const body =
    mode === "split-raster"
      ? { model: MODEL, input, generation_config, response_format }
      : { model: MODEL, input, response_modalities: ["text", "image"], generation_config, response_format };
  const started = Date.now();
  const res = await postJson(ENDPOINT, body, { "x-goog-api-key": apiKey, "Api-Revision": API_REVISION }, signal);
  const elapsedMs = Date.now() - started;

  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw httpError(502, `Unexpected response from Gemini API (HTTP ${res.status}): ${res.text.slice(0, 400)}`);
  }
  const upstreamError = Array.isArray(json) ? json.find((x) => x?.error)?.error : json.error;
  if (res.status < 200 || res.status >= 300 || upstreamError) {
    const msg = upstreamError?.message ?? `HTTP ${res.status}`;
    throw httpError(res.status >= 400 ? res.status : 502, `Gemini API: ${msg}`, json);
  }

  const images = [];
  const texts = [];
  for (const step of json.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const item of step.content ?? []) {
      if (item.type === "image" && item.data) images.push({ mime: String(item.mime_type ?? "image/png"), data: item.data });
      else if (item.type === "text" && item.text) texts.push(item.text);
    }
  }

  const result = { mode, model: MODEL, elapsedMs, text: texts.join("\n").trim(), usage: json.usage ?? null, interactionId: json.id ?? null };

  if (mode === "split-raster") {
    const layers = images.filter((i) => !i.mime.includes("svg"));
    if (!layers.length) throw httpError(502, "Nano Banana 3 returned no layer images." + (result.text ? ` Model said: ${result.text.slice(0, 300)}` : ""), json);
    result.layers = layers.map((i) => `data:${i.mime};base64,${i.data}`);
  } else {
    const svgItem = images.find((i) => i.mime.includes("svg"));
    const preview = images.find((i) => !i.mime.includes("svg"));
    let svg = svgItem ? Buffer.from(svgItem.data, "base64").toString("utf8") : null;
    if (!svg) {
      // Defensive fallback: some responses may carry the SVG markup as text.
      const m = result.text.match(/<svg[\s\S]*<\/svg>/i);
      if (m) svg = m[0];
    }
    if (!svg) throw httpError(502, "Nano Banana 3 returned no SVG." + (result.text ? ` Model said: ${result.text.slice(0, 300)}` : ""), json);
    result.svg = svg;
    result.preview = preview ? `data:${preview.mime};base64,${preview.data}` : null;
  }

  result.request = { ...body, input: summarizeInput(input) };
  result.rawResponse = stripBase64(json);
  return result;
}

function summarizeInput(input) {
  return input.map((p) => (p.type === "image" ? { type: "image", mime_type: p.mime_type, bytes: Math.round((p.data.length * 3) / 4) } : p));
}

function stripBase64(json) {
  return JSON.parse(
    JSON.stringify(json, (k, v) => (k === "data" && typeof v === "string" && v.length > 200 ? `<${Math.round((v.length * 3) / 4)} bytes base64>` : v)),
  );
}

function httpError(status, message, upstream) {
  const e = new Error(message);
  e.status = status;
  if (upstream) e.upstream = stripBase64(upstream);
  return e;
}

// ---------------------------------------------------------------------------
// Persist every generation locally so outputs can be inspected/re-opened later.

async function saveGeneration(rootDir, result) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(rootDir, "generations", `${stamp}-${result.mode}`);
  await fs.mkdir(dir, { recursive: true });
  const writes = [fs.writeFile(path.join(dir, "request.json"), JSON.stringify(result.request, null, 2))];
  writes.push(fs.writeFile(path.join(dir, "response.json"), JSON.stringify(result.rawResponse, null, 2)));
  if (result.svg) writes.push(fs.writeFile(path.join(dir, "layered.svg"), result.svg));
  const dataUrlToFile = (url, name) => writes.push(fs.writeFile(path.join(dir, name), Buffer.from(url.split(",")[1], "base64")));
  if (result.preview) dataUrlToFile(result.preview, "preview.png");
  (result.layers ?? []).forEach((l, i) => dataUrlToFile(l, `layer_${i}.png`));
  await Promise.all(writes);
  return path.relative(rootDir, dir);
}

// ---------------------------------------------------------------------------
// Connect-style middleware: /api/status, /api/generate

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(httpError(413, "Request too large (reference images over 80 MB)."));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(obj));
}

export function createApiMiddleware({ getServerKey, rootDir }) {
  return async function apiMiddleware(req, res, next) {
    const url = (req.url ?? "").split("?")[0];
    if (!url.startsWith("/api/")) return next?.();

    if (url === "/api/status" && req.method === "GET") {
      return sendJson(res, 200, { model: MODEL, hasServerKey: Boolean(getServerKey()) });
    }

    if (url === "/api/generate" && req.method === "POST") {
      const controller = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) controller.abort();
      });
      let opts;
      try {
        opts = JSON.parse(await readBody(req));
      } catch (e) {
        return sendJson(res, e.status ?? 400, { error: e.message ?? "Bad request" });
      }

      try {
        const key = String(req.headers["x-gemini-key"] ?? "").trim() || getServerKey();
        if (!key) throw httpError(401, "No Gemini API key. Add one with the API key button, or set GEMINI_API_KEY in .env.");
        const result = await runNanoBanana(opts, key, controller.signal);
        let savedTo = null;
        try {
          savedTo = await saveGeneration(rootDir, result);
        } catch (e) {
          console.warn("[layer-studio] could not save generation:", e.message);
        }
        const { rawResponse, request, ...payload } = result;
        console.log(`[layer-studio] ${result.mode} done in ${(result.elapsedMs / 1000).toFixed(1)}s -> ${savedTo}`);
        return sendJson(res, 200, { ...payload, savedTo });
      } catch (e) {
        if (controller.signal.aborted) return;
        console.error("[layer-studio] generate failed:", e.message);
        return sendJson(res, e.status ?? 500, { error: e.message ?? String(e), upstream: e.upstream ?? null });
      }
    }

    return sendJson(res, 404, { error: "Not found" });
  };
}
