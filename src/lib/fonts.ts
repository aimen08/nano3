// Generated SVGs name fonts (often Google Fonts) without shipping them. We load those
// families into the page for the live editor, and inline them as data: URIs on export,
// because an SVG rasterized through <img> cannot reach page or network fonts.

const GENERIC = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace",
  "inherit", "initial", "arial", "helvetica", "helvetica neue", "times", "times new roman", "georgia", "verdana",
  "courier", "courier new", "-apple-system", "blinkmacsystemfont", "segoe ui", "sf pro display", "sf pro text", "impact",
]);

export function fontFamiliesIn(markup: string): string[] {
  const found = new Set<string>();
  const add = (list: string) => {
    for (const part of list.split(",")) {
      const fam = part.trim().replace(/^['"]+|['"]+$/g, "").trim();
      if (fam && !GENERIC.has(fam.toLowerCase()) && /^[\w\s-]+$/.test(fam)) found.add(fam);
    }
  };
  // Serialized attributes escape inner quotes as &quot; — normalize so ";" inside the entity can't cut a match.
  const text = markup.replace(/&quot;|&#34;/g, "'");
  for (const m of text.matchAll(/font-family\s*=\s*"([^"]*)"/gi)) add(m[1]);
  for (const m of text.matchAll(/font-family\s*=\s*'([^']*)'/gi)) add(m[1]);
  // CSS lives in style="" attributes (no raw double quotes inside) and <style> blocks (may contain them).
  const cssBlocks = [
    ...[...text.matchAll(/style\s*=\s*"([^"]*)"/gi)].map((m) => m[1]),
    ...[...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]),
  ];
  for (const css of cssBlocks) {
    for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) add(m[1]);
    // Shorthand: font: [style] [weight] <size><unit>[/line-height] <family list>
    for (const m of css.matchAll(/(?:^|[\s;{])font\s*:\s*[^;}]*?[\d.]+(?:px|pt|em|rem|%)(?:\/[\d.]+\w*)?\s+([^;}]+)/gi)) add(m[1]);
  }
  return [...found];
}

/** Font weights the markup asks for (attributes, inline styles, <style> rules, `font:` shorthand), plus 400/700. */
export function fontWeightsIn(markup: string): number[] {
  const set = new Set<number>([400, 700]);
  const add = (v: string) => {
    const k = v.toLowerCase();
    const n = k === "bold" || k === "bolder" ? 700 : k === "normal" ? 400 : k === "lighter" ? 300 : Number(k);
    if (n >= 100 && n <= 900) set.add(Math.round(n / 100) * 100);
  };
  const text = markup.replace(/&quot;|&#34;/g, "'");
  for (const m of text.matchAll(/font-weight\s*[:=]\s*["']?\s*(\d{3}|bold|bolder|normal|lighter)\b/gi)) add(m[1]);
  for (const m of text.matchAll(/(?:^|[\s;{"'])font\s*:\s*(?:(?:italic|oblique|normal|small-caps)\s+)*(\d{3}|bold)\s/gi)) add(m[1]);
  return [...set].sort((a, b) => a - b);
}

const cssCache = new Map<string, Promise<string | null>>();

async function tryGoogleCss(query: string): Promise<string | null> {
  try {
    const res = await fetch(`https://fonts.googleapis.com/css2?${query}&display=swap`);
    return res.ok ? await res.text() : null;
  } catch {
    // Google answers a weight the family doesn't have with a 400 that carries no CORS header, so fetch throws.
    return null;
  }
}

async function fetchGoogleCss(family: string, weights: number[]): Promise<string | null> {
  const fam = encodeURIComponent(family).replace(/%20/g, "+");
  const all = await tryGoogleCss(`family=${fam}:wght@${weights.join(";")}`);
  if (all) return all;
  // Some of those weights don't exist for this family (e.g. Plus Jakarta Sans stops at 800): keep the ones that do.
  const each = await Promise.all(weights.map((w) => tryGoogleCss(`family=${fam}:wght@${w}`)));
  const found = each.filter((c): c is string => Boolean(c));
  if (found.length) return found.join("\n");
  return tryGoogleCss(`family=${fam}`);
}

export function googleFontCss(family: string, weights: number[] = [400, 700]): Promise<string | null> {
  const key = `${family}|${weights.join(",")}`;
  if (!cssCache.has(key)) cssCache.set(key, fetchGoogleCss(family, weights));
  return cssCache.get(key)!;
}

const loadedInPage = new Set<string>();

/** Inject Google Fonts CSS for the families and weights the doc uses (best effort). */
export async function loadFontsForPage(markup: string) {
  const weights = fontWeightsIn(markup);
  await Promise.all(
    fontFamiliesIn(markup).map(async (fam) => {
      const key = `${fam}|${weights.join(",")}`;
      if (loadedInPage.has(key)) return;
      loadedInPage.add(key);
      const css = await googleFontCss(fam, weights);
      if (!css) {
        loadedInPage.delete(key);
        return;
      }
      const style = document.createElement("style");
      style.dataset.font = fam;
      style.textContent = css;
      document.head.appendChild(style);
    }),
  );
}

function keepLatinBlocks(css: string): string {
  // Google serves one @font-face per unicode subset, each preceded by a /* subset */ comment.
  const blocks = css.split(/(?=\/\*\s*[\w-]+\s*\*\/)/);
  const latin = blocks.filter((b) => /\/\*\s*latin(-ext)?\s*\*\//.test(b));
  return (latin.length ? latin : blocks).join("\n");
}

async function toDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

/** Returns a <style> block with @font-face rules whose src are inlined data: URIs. */
export async function embeddedFontStyle(markup: string): Promise<string> {
  const rules: string[] = [];
  const weights = fontWeightsIn(markup);
  for (const fam of fontFamiliesIn(markup)) {
    const css = await googleFontCss(fam, weights);
    if (!css) continue;
    let subset = keepLatinBlocks(css);
    const urls = [...new Set([...subset.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]))];
    const datas = await Promise.all(urls.map((u) => toDataUrl(u).catch(() => null)));
    urls.forEach((u, i) => {
      if (datas[i]) subset = subset.split(u).join(datas[i]!);
    });
    rules.push(subset);
  }
  return rules.length ? `<style>${rules.join("\n")}</style>` : "";
}
