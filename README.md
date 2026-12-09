# Layer Studio

A small layered-ad editor for testing **Nano Banana 3** (`gemini-nano-banana-3`) layer output. Nano Banana 3 returns each object and block of text as its own layer. You can then move, scale, rotate and restyle each layer, or rewrite its text, without regenerating the image.

Features:

- **Generate**: prompt + reference images → `svg_layering` task → a layered SVG with live `<text>`, split into editable layers.
- **Split a flat image**:
  - **Vector SVG**: the image goes through `svg_layering`, which rebuilds it as layers with editable text.
  - **Raster layers**: layer decomposition returns 3–6 full-canvas PNGs (an inpainted background plus transparent foregrounds), stacked as image layers.
- **Edit**: drag, resize from the corners, rotate with the top handle, set opacity, reorder, hide or lock layers. Each text run's copy, size and color can be edited, with undo/redo.
- **Compare Original**: overlay the model's flat PNG preview, or your uploaded source image.
- **Export**: a PNG at 2048px on the long side, or a standalone SVG. Google Fonts the SVG references are embedded in either export.

## Run

Requirements:
- Node.js 22.9 or newer
- A Gemini API key with access to `gemini-nano-banana-3`

```bash
npm install
cp .env.example .env        # optional: put GEMINI_API_KEY=... here
npm run dev                 # http://127.0.0.1:5173
```

Nano Banana 3 is the only model the app calls. Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Add it in one of two ways:
- With the **Add API Key** pill. The key is stored in your browser and sent only to the local server.
- As `GEMINI_API_KEY` in `.env`.

Image generation is billed per image.

Click **Load a demo layered SVG** on the empty canvas to try the editor without spending credits. **Layers → Open SVG** opens any `.svg` file.

Production: `npm run build && npm start`.

## Why there is no Antigravity / Google sign-in mode

An earlier version drove the local Antigravity CLI (`agy acp`) so the app could run on a Google sign-in instead of an API key. It was removed for two reasons:

- In `agy` 1.5.x, Antigravity's `generate_image` tool only accepts `Prompt`, `ImagePaths`, `ImageName`, `AspectRatio` and `OutputPath`. It always returns one flat raster image. There is no `svg_layering` task and no transparent background, so Nano Banana 3 can't return layers that way.
- Any "layers" in that mode were text drawn on top of the flat image by the Antigravity agent (a separate Gemini model), not by Nano Banana 3.

## How the Gemini API is called

All calls go through the local server (`server/gemini.mjs`) to
`POST https://generativelanguage.googleapis.com/v1beta/interactions` with the header `Api-Revision: 2026-05-20`:

```jsonc
{
  "model": "gemini-nano-banana-3",
  "input": [{ "type": "image", "mime_type": "image/png", "data": "<b64>" }, { "type": "text", "text": "…" }],
  "response_modalities": ["text", "image"],
  "generation_config": { "image_config": { "task": "svg_layering" }, "thinking_level": "medium" },
  "response_format": { "type": "image", "aspect_ratio": "1:1", "image_size": "2K" }
}
```

- The SVG (`image/svg+xml`) and the PNG preview come back as `image` items in `steps[type=model_output].content`.
- Raster decomposition sends the same request without the `svg_layering` task, using a "Decompose this image into … full-canvas registered layers" prompt. Each returned PNG becomes one layer, in z-order.
- Every run is saved to `generations/<timestamp>-<mode>/`:
  - `request.json` and `response.json`, with base64 stripped
  - `layered.svg`, `preview.png` and `layer_N.png`

  Use **Open SVG** to reload a saved run.

### Layer detection

- Each top-level `<g>` of the returned SVG becomes a layer.
- Single wrapper groups are unwrapped, and their transform is kept.
- Loose shapes are grouped together. `<text>` and `<image>` elements each become their own layer.
- Names come from `data-name`, `inkscape:label`, `aria-label` or `id`. For example, `layer-hero-wallet` becomes "Hero Wallet".
- By default, the prompt asks the model to name its groups `layer-<name>`. You can turn this off under the settings toggle.
- The SVG is sanitized before it is rendered: scripts, `foreignObject`, event handlers and external URLs are removed. Google Fonts `@import`s are kept.

### Fonts

Nano Banana 3 usually styles its text with Google Fonts, through a `<style>` block and CSS classes. The editor loads each family with exactly the weights the design uses. If a family lacks one of those weights, the editor loads the weights one at a time and keeps the ones that exist. Exports embed the same font files as data URIs, so a PNG or SVG renders identically anywhere.

## Shortcuts

| Key | Action |
| --- | --- |
| Drag / corners / top handle | Move / scale / rotate. Hold <kbd>Shift</kbd> to lock the axis or snap rotation to 15°. |
| <kbd>⌫</kbd> | Delete the layer |
| <kbd>⌘Z</kbd> / <kbd>⇧⌘Z</kbd> | Undo / redo |
| <kbd>⌘D</kbd> | Duplicate |
| <kbd>[</kbd> / <kbd>]</kbd> | Send backward / bring forward |
| Arrows | Nudge 1px (10px with <kbd>Shift</kbd>) |
| <kbd>⌘</kbd> + scroll | Zoom |

## Notes / limits

- `svg_layering` is single-turn only and does not support tools. The server timeout is 10 minutes, since complex 4K layouts can take several minutes.
- The docs only show text-only prompts for `svg_layering`. Generating with a reference image has been tested and works. Splitting an uploaded image to vector also sends an image input with that task, and hasn't been tested against the live API yet.
- Switching the aspect ratio after generating reframes the artboard. A full-bleed background is scaled to cover the new size. For a native layout at the new ratio, generate again.

## Project layout

| Path | What it does |
| --- | --- |
| `server/gemini.mjs` | Nano Banana 3 requests, response parsing, saving runs, and the `/api/*` middleware |
| `server/index.mjs` | Production server: serves `dist/` and the API on `127.0.0.1:5173` |
| `vite.config.ts` | Mounts the same API middleware on the Vite dev server |
| `src/lib/svgDoc.ts` | Parses, sanitizes and serializes layered SVGs, and edits text |
| `src/lib/fonts.ts` | Detects Google Fonts and loads them into the page or embeds them in exports |
| `src/lib/exporter.ts` | SVG and PNG export |
| `src/components/` | Canvas (gestures, loading card), left panel (generate, layers) and inspector |
