import { transform } from 'sucrase';
import type { MeshPiece } from '../types/automind';

export interface ScreenPreviewResult {
  html: string;
  mode: 'html' | 'react-tsx' | 'svg' | 'markdown' | 'code';
  note: string;
  compileError?: string;
}

function escapeScriptClose(text: string): string {
  return text.replace(/<\/script/gi, '<\\/script');
}

function normalizeLookupPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, '').toLowerCase();
}

function renderMarkdownToHtml(md: string): string {
  const escaped = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const lines = escaped.split(/\r?\n/);
  const out: string[] = [];
  let inCode = false;

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      if (!inCode) {
        out.push('<pre><code>');
        inCode = true;
      } else {
        out.push('</code></pre>');
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }
    if (/^###\s+/.test(line)) {
      out.push(`<h3>${line.replace(/^###\s+/, '')}</h3>`);
    } else if (/^##\s+/.test(line)) {
      out.push(`<h2>${line.replace(/^##\s+/, '')}</h2>`);
    } else if (/^#\s+/.test(line)) {
      out.push(`<h1>${line.replace(/^#\s+/, '')}</h1>`);
    } else if (/^[-*]\s+/.test(line)) {
      out.push(`<li>${line.replace(/^[-*]\s+/, '')}</li>`);
    } else if (line.trim() === '') {
      out.push('<br />');
    } else {
      out.push(`<p>${line}</p>`);
    }
  }

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:740px;margin:0 auto;padding:24px;color:#0f172a;line-height:1.6;background:#fff}h1,h2,h3{margin-top:1.2em;letter-spacing:-0.02em}pre{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:8px;overflow:auto;font-size:12px}li{margin-left:20px}</style></head><body>${out.join(
    '\n'
  )}</body></html>`;
}

/**
 * Inlines sibling CSS and local JS files from the project into an HTML screen
 * so relative <link> and <script> references render accurately inside srcDoc.
 */
function buildHtmlScreenPreview(piece: MeshPiece, allPieces: MeshPiece[]): ScreenPreviewResult {
  let html = piece.content;
  const byNormPath = new Map<string, MeshPiece>();
  const byBaseName = new Map<string, MeshPiece>();

  for (const p of allPieces) {
    byNormPath.set(normalizeLookupPath(p.name), p);
    const base = p.name.split('/').pop()?.toLowerCase() ?? '';
    if (base && !byBaseName.has(base)) byBaseName.set(base, p);
  }

  let inlinedAssets = 0;

  // Inline local <link rel="stylesheet" href="...">
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi,
    (match, href: string) => {
      if (/^https?:\/\//i.test(href)) return match;
      const clean = normalizeLookupPath(href);
      const base = clean.split('/').pop() ?? '';
      const found = byNormPath.get(clean) ?? byBaseName.get(base);
      if (found) {
        inlinedAssets += 1;
        return `<style>/* Inlined: ${found.name} */\n${found.content}\n</style>`;
      }
      return match;
    }
  );

  // Inline local <script src="..."></script>
  html = html.replace(
    /<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (match, src: string) => {
      if (/^https?:\/\//i.test(src)) return match;
      const clean = normalizeLookupPath(src);
      const base = clean.split('/').pop() ?? '';
      const found = byNormPath.get(clean) ?? byBaseName.get(base);
      if (found) {
        inlinedAssets += 1;
        return `<script>/* Inlined: ${found.name} */\n${escapeScriptClose(found.content)}\n</script>`;
      }
      return match;
    }
  );

  // If the HTML has no <link> to sibling CSS, attach sibling .css files gently if it looks like a fragment
  if (!/<html[\s>]/i.test(html)) {
    const cssText = allPieces
      .filter((p) => p.name.toLowerCase().endsWith('.css'))
      .map((p) => p.content)
      .join('\n');
    html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:system-ui,sans-serif;}${cssText}</style></head><body>${html}</body></html>`;
  }

  return {
    html,
    mode: 'html',
    note:
      inlinedAssets > 0
        ? `Rendered actual HTML screen with ${inlinedAssets} local stylesheet/script asset${inlinedAssets === 1 ? '' : 's'} inlined.`
        : 'Rendered actual HTML screen directly in a sandboxed viewport.',
  };
}

/**
 * Compiles a React TSX/JSX screen (and sibling JS/TS/JSON modules from the same ZIP/project)
 * using Sucrase and renders it live inside a sandboxed preview iframe with graceful shims
 * for external icon/animation libraries.
 */
function buildReactTsxScreenPreview(piece: MeshPiece, allPieces: MeshPiece[]): ScreenPreviewResult {
  const compiledModules: Record<string, string> = {};
  const jsonModules: Record<string, string> = {};
  let compileError: string | undefined;

  const compileOne = (code: string, fileName: string): string => {
    const res = transform(code, {
      transforms: ['typescript', 'jsx', 'imports'],
      jsxRuntime: 'classic',
      jsxPragma: 'React.createElement',
      jsxFragmentPragma: 'React.Fragment',
      filePath: fileName,
    });
    return res.code;
  };

  try {
    compiledModules[piece.name] = compileOne(piece.content, piece.name);
  } catch (err) {
    compileError = err instanceof Error ? err.message : 'TSX compilation failed';
  }

  // Compile sibling JS/TS/JSX/TSX/JSON modules from the project so local imports work
  for (const sibling of allPieces) {
    if (sibling.id === piece.id) continue;
    const lower = sibling.name.toLowerCase();
    if (lower.endsWith('.json')) {
      jsonModules[sibling.name] = sibling.content;
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(lower) && !lower.endsWith('.d.ts')) {
      try {
        compiledModules[sibling.name] = compileOne(sibling.content, sibling.name);
      } catch {
        // Ignore broken sibling files so they don't block previewing the target screen
      }
    }
  }

  const siblingCss = allPieces
    .filter((p) => p.name.toLowerCase().endsWith('.css'))
    .map((p) => p.content.replace(/@import\s+["']tailwindcss["'];?/g, ''))
    .join('\n');

  const payload = escapeScriptClose(
    JSON.stringify({
      entryName: piece.name,
      compiledModules,
      jsonModules,
      compileError: compileError ?? null,
    })
  );

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Screen Preview — ${piece.name.replace(/</g, '&lt;')}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #ffffff; color: #0f172a; }
    .preview-error { padding: 20px; font-family: ui-monospace, monospace; font-size: 12px; color: #991b1b; background: #fef2f2; border-bottom: 1px solid #fecaca; white-space: pre-wrap; }
    ${siblingCss}
  </style>
</head>
<body>
  <div id="root"></div>
  <script>
    (function () {
      var DATA = ${payload};
      var rootEl = document.getElementById('root');

      function showError(title, msg) {
        rootEl.innerHTML = '<div class="preview-error"><strong>' + title + '</strong>\\n\\n' + String(msg).replace(/</g, '&lt;') + '</div>';
      }

      if (DATA.compileError) {
        showError('Screen compile error in ' + DATA.entryName, DATA.compileError);
        return;
      }

      if (!window.React || !window.ReactDOM) {
        showError('Preview runtime unavailable', 'React CDN failed to load in this sandbox.');
        return;
      }

      var React = window.React;
      var moduleCache = {};

      // Clean inline SVG fallback icon proxy for lucide-react / heroicons / etc.
      var IconProxy = new Proxy({}, {
        get: function (_t, prop) {
          if (prop === '__esModule') return true;
          return function FallbackIcon(props) {
            var cls = (props && props.className) || 'w-4 h-4';
            return React.createElement('svg', {
              className: cls,
              viewBox: '0 0 24 24',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
              'aria-hidden': 'true'
            }, React.createElement('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }));
          };
        }
      });

      // Motion fallback proxy so motion.div / motion.section render as regular elements
      var MotionTagProxy = new Proxy({}, {
        get: function (_t, tag) {
          return React.forwardRef(function MotionShim(props, ref) {
            var clean = {};
            if (props) {
              Object.keys(props).forEach(function (k) {
                if (['initial','animate','exit','transition','whileHover','whileTap','layout','variants'].indexOf(k) === -1) {
                  clean[k] = props[k];
                }
              });
            }
            clean.ref = ref;
            return React.createElement(typeof tag === 'string' ? tag : 'div', clean);
          });
        }
      });

      var GenericPkgProxy = new Proxy(function () { return null; }, {
        get: function (_t, prop) {
          if (prop === '__esModule') return true;
          if (prop === 'default') return GenericPkgProxy;
          if (prop === 'motion') return MotionTagProxy;
          if (prop === 'AnimatePresence') return function (p) { return p.children || null; };
          return GenericPkgProxy;
        },
        apply: function () { return null; }
      });

      function resolveLocalPath(fromPath, request) {
        if (!request.startsWith('.') && !request.startsWith('@/') && !request.startsWith('/')) {
          return null;
        }
        var cleanedReq = request.replace(/^@\//, '').replace(/^\//, '');
        var fromParts = fromPath.replace(/\\\\/g, '/').split('/');
        fromParts.pop();
        if (request.startsWith('.')) {
          var reqParts = request.split('/');
          reqParts.forEach(function (part) {
            if (part === '.' || part === '') return;
            if (part === '..') fromParts.pop();
            else fromParts.push(part);
          });
          cleanedReq = fromParts.join('/');
        }
        var candidates = [
          cleanedReq,
          cleanedReq + '.tsx',
          cleanedReq + '.ts',
          cleanedReq + '.jsx',
          cleanedReq + '.js',
          cleanedReq + '.json',
          cleanedReq + '/index.tsx',
          cleanedReq + '/index.ts',
          cleanedReq + '/index.js'
        ];
        var keys = Object.keys(DATA.compiledModules).concat(Object.keys(DATA.jsonModules));
        for (var i = 0; i < candidates.length; i++) {
          var cand = candidates[i].toLowerCase();
          for (var j = 0; j < keys.length; j++) {
            if (keys[j].toLowerCase() === cand || keys[j].toLowerCase().endsWith('/' + cand)) {
              return keys[j];
            }
          }
        }
        return null;
      }

      function requireModule(fromPath, request) {
        if (request === 'react') return React;
        if (request === 'react-dom' || request === 'react-dom/client') return window.ReactDOM;
        if (request.indexOf('lucide-react') !== -1 || request.indexOf('heroicons') !== -1) return IconProxy;
        if (request === 'motion/react' || request === 'framer-motion' || request === 'motion') {
          return { __esModule: true, motion: MotionTagProxy, AnimatePresence: function (p) { return p.children || null; } };
        }
        if (/\\.css$/i.test(request)) return {};

        var resolved = resolveLocalPath(fromPath, request);
        if (!resolved) return GenericPkgProxy;

        if (moduleCache[resolved]) return moduleCache[resolved].exports;

        if (DATA.jsonModules[resolved]) {
          try {
            var parsed = JSON.parse(DATA.jsonModules[resolved]);
            moduleCache[resolved] = { exports: parsed };
            return parsed;
          } catch (e) {
            return {};
          }
        }

        var code = DATA.compiledModules[resolved];
        if (!code) return GenericPkgProxy;

        var mod = { exports: {} };
        moduleCache[resolved] = mod;
        try {
          var fn = new Function('require', 'module', 'exports', 'React', code);
          fn(function (req) { return requireModule(resolved, req); }, mod, mod.exports, React);
        } catch (err) {
          console.error('Module error:', resolved, err);
        }
        return mod.exports;
      }

      try {
        var entryExports = requireModule(DATA.entryName, './' + DATA.entryName.split('/').pop());
        if (!entryExports || entryExports === GenericPkgProxy) {
          var entryMod = { exports: {} };
          moduleCache[DATA.entryName] = entryMod;
          var fn = new Function('require', 'module', 'exports', 'React', DATA.compiledModules[DATA.entryName]);
          fn(function (req) { return requireModule(DATA.entryName, req); }, entryMod, entryMod.exports, React);
          entryExports = entryMod.exports;
        }

        var Component = entryExports.default;
        if (typeof Component !== 'function') {
          var exportKeys = Object.keys(entryExports || {});
          for (var i = 0; i < exportKeys.length; i++) {
            var candidate = entryExports[exportKeys[i]];
            if (typeof candidate === 'function' && /^[A-Z]/.test(exportKeys[i])) {
              Component = candidate;
              break;
            }
          }
        }

        if (typeof Component !== 'function') {
          showError(
            'No top-level React screen component exported in ' + DATA.entryName,
            'This file compiled cleanly, but does not export a default or capitalized React component to mount.'
          );
          return;
        }

        class PreviewErrorBoundary extends React.Component {
          constructor(props) { super(props); this.state = { error: null }; }
          static getDerivedStateFromError(error) { return { error: error }; }
          render() {
            if (this.state.error) {
              return React.createElement('div', { className: 'preview-error' },
                'Runtime preview error in ' + DATA.entryName + ':\\n\\n' + (this.state.error.message || String(this.state.error)) +
                '\\n\\nTip: This screen may require specific props or external state from its parent App.'
              );
            }
            return this.props.children;
          }
        }

        var root = window.ReactDOM.createRoot(rootEl);
        root.render(React.createElement(PreviewErrorBoundary, null, React.createElement(Component, {})));
      } catch (err) {
        showError('Failed to render ' + DATA.entryName, err && err.message ? err.message : String(err));
      }
    })();
  </script>
</body>
</html>`;

  return {
    html,
    mode: 'react-tsx',
    compileError,
    note: compileError
      ? `Compilation error detected in ${piece.name}.`
      : `Compiled React/TSX screen with ${Object.keys(compiledModules).length - 1} sibling module${
          Object.keys(compiledModules).length - 1 === 1 ? '' : 's'
        } available in-memory.`,
  };
}

export function buildActualScreenPreview(
  piece: MeshPiece,
  allPieces: MeshPiece[]
): ScreenPreviewResult {
  const lower = piece.name.toLowerCase();

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return buildHtmlScreenPreview(piece, allPieces);
  }

  if (lower.endsWith('.tsx') || lower.endsWith('.jsx')) {
    return buildReactTsxScreenPreview(piece, allPieces);
  }

  if (lower.endsWith('.svg')) {
    return {
      html: `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;padding:24px}svg{max-width:100%;max-height:85vh;height:auto}</style></head><body>${piece.content}</body></html>`,
      mode: 'svg',
      note: 'Rendered SVG screen/graphic asset.',
    };
  }

  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return {
      html: renderMarkdownToHtml(piece.content),
      mode: 'markdown',
      note: 'Rendered formatted Markdown document.',
    };
  }

  // Heuristic: JS/TS file that appears to contain JSX or HTML template
  if (/<[A-Za-z][^>]*>/.test(piece.content) && /\.(js|ts)$/i.test(lower)) {
    return buildReactTsxScreenPreview(piece, allPieces);
  }

  return {
    html: `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,monospace;font-size:12px;padding:18px;white-space:pre-wrap;line-height:1.6}</style></head><body>${piece.content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')}</body></html>`,
    mode: 'code',
    note: 'Non-UI module displayed as formatted source.',
  };
}
