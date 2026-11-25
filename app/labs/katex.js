/**
 * Bilingual Markdown + KaTeX math renderer for BARQ Labs.
 * Uses vendored `window.katex` from `app/vendor/katex/katex.min.js` when loaded,
 * with a clean mono fallback if KaTeX has not yet initialized.
 */

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderTex(tex, displayMode) {
  const clean = tex.trim();
  const katexObj = typeof window !== 'undefined' ? window.katex : null;
  if (katexObj && typeof katexObj.renderToString === 'function') {
    try {
      const html = katexObj.renderToString(clean, {
        displayMode,
        throwOnError: false,
        strict: false,
      });
      return displayMode
        ? `<div class="bl-math-block" dir="ltr">${html}</div>`
        : `<span class="bl-math-inline" dir="ltr">${html}</span>`;
    } catch {
      // fall through to mono fallback
    }
  }
  const tag = displayMode ? 'div' : 'span';
  const cls = displayMode ? 'bl-math-block bl-math-fallback mono' : 'bl-math-inline bl-math-fallback mono';
  return `<${tag} class="${cls}" dir="ltr">${escapeHtml(clean)}</${tag}>`;
}

function formatInline(text) {
  // Protect inline code `...` and inline math $...$ before formatting **bold**
  const tokens = [];
  const stash = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000TOK${idx}\u0000`;
  };

  let s = String(text ?? '');
  s = s.replace(/`([^`]+)`/g, (_, code) => stash(`<code class="bl-code" dir="ltr">${escapeHtml(code)}</code>`));
  s = s.replace(/\$([^$\n]+?)\$/g, (_, tex) => stash(renderTex(tex, false)));

  s = escapeHtml(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  return s.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] ?? '');
}

/**
 * Render Markdown with `$$...$$` display math and `$...$` inline math to HTML.
 * @param {string} src
 * @returns {string}
 */
export function renderRichMathHtml(src) {
  if (!src) return '';

  // Extract display math blocks $$...$$ first
  const blocks = [];
  const withPlaceholders = String(src).replace(/\$\$([\s\S]*?)\$\$/g, (_, tex) => {
    const idx = blocks.length;
    blocks.push(renderTex(tex, true));
    return `\n\u0000MATHBLK${idx}\u0000\n`;
  });

  const lines = withPlaceholders.split(/\r?\n/);
  const out = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeLists();
      continue;
    }

    const blkMatch = line.match(/^\u0000MATHBLK(\d+)\u0000$/);
    if (blkMatch) {
      closeLists();
      out.push(blocks[Number(blkMatch[1])] ?? '');
      continue;
    }

    const ulMatch = line.match(/^[-•]\s+(.*)$/);
    if (ulMatch) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul class="bl-list">'); inUl = true; }
      out.push(`<li>${formatInline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol class="bl-list">'); inOl = true; }
      out.push(`<li>${formatInline(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    // Replace any inline math block placeholder inside paragraph text
    const para = line.replace(/\u0000MATHBLK(\d+)\u0000/g, (_, idx) => blocks[Number(idx)] ?? '');
    out.push(`<p>${formatInline(para)}</p>`);
  }

  closeLists();
  return out.join('\n');
}

/**
 * Render rich markdown+math into a target DOM element.
 */
export function renderRichMath(el, markdown) {
  if (!el) return;
  el.innerHTML = renderRichMathHtml(markdown);
}

/**
 * Invoke callback once KaTeX finishes loading (dynamically injects vendored
 * `app/vendor/katex/katex.min.js` if the host HTML did not include it).
 */
let katexLoadPromise = null;

export function onKatexReady(cb) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.katex && typeof window.katex.renderToString === 'function') return;

  if (!katexLoadPromise) {
    katexLoadPromise = new Promise((resolve) => {
      const existing = Array.from(document.querySelectorAll('script'))
        .find((s) => (s.getAttribute('src') || '').includes('katex.min.js'));
      if (existing) {
        if (window.katex && typeof window.katex.renderToString === 'function') {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        window.addEventListener('load', () => resolve(), { once: true });
        return;
      }

      // Host page didn't include katex.min.js — load vendored local asset
      const script = document.createElement('script');
      script.src = new URL('../vendor/katex/katex.min.js', import.meta.url).href;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => resolve();
      document.head?.appendChild(script);
    });
  }

  katexLoadPromise.then(() => {
    if (window.katex && typeof window.katex.renderToString === 'function') cb();
  });
}
