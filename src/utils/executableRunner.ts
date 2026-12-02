import type { AssembledApp, MeshPiece, SuggestedLayoutConfig } from '../types/automind';
import {
  buildActualScreenPreview,
  escapeScriptClose,
  isReactScreenPiece,
  prepareSharedProjectBundle,
  REACT_SCREEN_RUNNER_SCRIPT,
} from './screenPreviewer';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildBridgeScriptCode(sourceLabel: string, sessionId: string): string {
  const safeSource = JSON.stringify(sourceLabel);
  const safeSession = JSON.stringify(sessionId);

  return `(function () {
  var SOURCE = ${safeSource};
  var SESSION = ${safeSession};
  var t0 = performance.now();

  function formatArg(arg) {
    if (arg === null) return 'null';
    if (arg === undefined) return 'undefined';
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.message || String(arg);
    try { return JSON.stringify(arg); } catch (e) { return String(arg); }
  }

  function emit(level, message, extra) {
    try {
      var target = window.top || window.parent;
      if (target && target !== window) {
        target.postMessage({
          type: 'AUTOMIND_TEST_EVENT',
          sessionId: SESSION,
          source: SOURCE,
          level: level,
          message: String(message || ''),
          extra: extra || null
        }, '*');
      }
    } catch (e) {}
  }

  ['log', 'info', 'warn', 'error'].forEach(function (method) {
    var orig = console[method];
    console[method] = function () {
      var args = Array.prototype.slice.call(arguments);
      emit(method, args.map(formatArg).join(' '));
      if (orig) return orig.apply(console, arguments);
    };
  });

  window.addEventListener('error', function (ev) {
    var loc = ev.filename ? ' (' + ev.filename.split('/').pop() + ':' + ev.lineno + ')' : '';
    emit('error', (ev.message || 'Runtime error') + loc);
  });

  window.addEventListener('unhandledrejection', function (ev) {
    var reason = ev.reason instanceof Error ? ev.reason.message : formatArg(ev.reason);
    emit('error', 'Unhandled promise rejection: ' + reason);
  });

  window.addEventListener('DOMContentLoaded', function () {
    var ms = Math.max(1, Math.round(performance.now() - t0));
    emit('nav', 'Loaded ' + SOURCE + ' in ' + ms + 'ms', { kind: 'screen-ready', loadMs: ms });
  });

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('button, a, [role="button"], input[type="submit"]') : null;
    if (!el) return;
    var label = (el.innerText || el.getAttribute('aria-label') || el.value || el.tagName).trim().slice(0, 60);
    if (label) {
      emit('event', 'Clicked "' + label + '"');
    }
  }, true);

  window.addEventListener('message', function (ev) {
    var data = ev.data;
    if (!data || data.type !== 'AUTOMIND_TEST_SIGNAL') return;
    try {
      window.dispatchEvent(new CustomEvent(data.eventName || 'automind:signal', { detail: data.payload }));
      emit('event', 'Received test signal "' + (data.eventName || 'automind:signal') + '"');
    } catch (e) {
      emit('error', 'Failed to dispatch test signal: ' + (e && e.message ? e.message : String(e)));
    }
  });
})();`;
}

/**
 * Injects a lightweight runtime telemetry & error bridge into an HTML screen
 * so the Executable Test Page receives live console output, uncaught errors,
 * click breadcrumbs, and mount timings via postMessage.
 */
export function injectRuntimeTestBridge(
  html: string,
  sourceLabel: string,
  sessionId: string
): string {
  const bridgeScript = `<script>\n${buildBridgeScriptCode(sourceLabel, sessionId)}\n</script>`;

  if (/<head[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>\n${bridgeScript}`);
  }
  if (/<html[\s>]/i.test(html)) {
    return html.replace(/<html([^>]*)>/i, `<html$1><head>${bridgeScript}</head>`);
  }
  return `${bridgeScript}\n${html}`;
}

/**
 * Builds an instrumented, live executable version using a single shared compiled bundle
 * so running large multi-screen apps stays fast and memory-safe on mobile and desktop.
 */
export function buildExecutableTestHtml(params: {
  appName: string;
  layout: SuggestedLayoutConfig;
  allPieces: MeshPiece[];
  assembled: AssembledApp;
  mode: 'suggested' | 'signal-shell';
  sessionId: string;
}): string {
  const { appName, layout, allPieces, assembled, mode, sessionId } = params;

  if (mode === 'signal-shell') {
    return injectRuntimeTestBridge(assembled.standaloneHtml, `${appName} (Signal Shell)`, sessionId);
  }

  const pieceMap = new Map(allPieces.map((p) => [p.id, p]));
  const navPieces = layout.navItems
    .map((item) => (item.pieceId ? pieceMap.get(item.pieceId) : undefined))
    .filter((p): p is MeshPiece => Boolean(p));

  const hasReactScreens = navPieces.some((p) => isReactScreenPiece(p));
  const sharedBundle = hasReactScreens ? prepareSharedProjectBundle(allPieces) : null;

  const screenPayloads: Array<{
    navId: string;
    pieceId: string;
    label: string;
    fileName: string;
    kind: 'react-tsx' | 'html';
    entryName?: string;
    compileError?: string | null;
    html?: string;
    visibleInNav: boolean;
    isHome: boolean;
    quickLinks: Array<{ label: string; targetNavId?: string; externalUrl?: string }>;
  }> = [];

  for (const item of layout.navItems) {
    if (!item.pieceId) continue;
    const piece = pieceMap.get(item.pieceId);
    if (!piece) continue;

    const outgoing = layout.screenLinks
      .filter((lnk) => lnk.fromPieceId === piece.id)
      .map((lnk) => {
        const targetNav = lnk.targetPieceId
          ? layout.navItems.find((n) => n.pieceId === lnk.targetPieceId)
          : undefined;
        return {
          label: lnk.label,
          targetNavId: targetNav?.id,
          externalUrl: lnk.externalUrl,
        };
      })
      .filter((l) => Boolean(l.targetNavId || l.externalUrl));

    if (isReactScreenPiece(piece) && sharedBundle) {
      screenPayloads.push({
        navId: item.id,
        pieceId: piece.id,
        label: item.label,
        fileName: piece.name,
        kind: 'react-tsx',
        entryName: piece.name,
        compileError: sharedBundle.compileErrors[piece.name] ?? null,
        visibleInNav: item.visibleInNav,
        isHome: item.isHome,
        quickLinks: outgoing,
      });
    } else {
      const preview = buildActualScreenPreview(piece, allPieces);
      const instrumentedScreenHtml = injectRuntimeTestBridge(preview.html, item.label, sessionId);
      screenPayloads.push({
        navId: item.id,
        pieceId: piece.id,
        label: item.label,
        fileName: piece.name,
        kind: 'html',
        html: instrumentedScreenHtml,
        visibleInNav: item.visibleInNav,
        isHome: item.isHome,
        quickLinks: outgoing,
      });
    }
  }

  const externalNavItems = layout.navItems
    .filter((n) => !n.pieceId && n.externalUrl && n.visibleInNav)
    .map((n) => ({
      navId: n.id,
      label: n.label,
      externalUrl: n.externalUrl!,
    }));

  const defaultNavId =
    screenPayloads.find((s) => s.isHome)?.navId ?? screenPayloads[0]?.navId ?? '';

  const payloadJson = escapeScriptClose(
    JSON.stringify({
      appName,
      sessionId,
      navStyle: layout.navStyle,
      showBrandHeader: layout.showBrandHeader,
      defaultNavId,
      screens: screenPayloads,
      externalNavItems,
      sharedBundle: sharedBundle
        ? {
            compiledModules: sharedBundle.compiledModules,
            jsonModules: sharedBundle.jsonModules,
            siblingCss: sharedBundle.siblingCss,
          }
        : null,
      reactRunnerScript: hasReactScreens ? REACT_SCREEN_RUNNER_SCRIPT : '',
    })
  );

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(appName)} — Live Executable</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; height: 100%; width: 100%; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    .app-shell { display: flex; flex-direction: column; height: 100%; width: 100%; overflow: hidden; }
    .app-shell.side-menu { flex-direction: row; }
    @media (max-width: 680px) {
      .app-shell.side-menu { flex-direction: column; }
    }
    .top-nav {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 8px 12px; background: #ffffff; border-bottom: 1px solid #e2e8f0; flex-shrink: 0;
      overflow-x: auto; -webkit-overflow-scrolling: touch;
    }
    .brand { font-weight: 700; font-size: 14px; letter-spacing: -0.02em; color: #0f172a; white-space: nowrap; flex-shrink: 0; }
    .nav-links { display: flex; align-items: center; gap: 4px; overflow-x: auto; -webkit-overflow-scrolling: touch; min-width: 0; }
    .side-nav {
      width: 210px; background: #ffffff; border-right: 1px solid #e2e8f0; padding: 12px 10px;
      display: flex; flex-direction: column; gap: 4px; flex-shrink: 0; overflow-y: auto;
    }
    @media (max-width: 680px) {
      .side-nav { width: 100%; border-right: 0; border-bottom: 1px solid #e2e8f0; flex-direction: row; align-items: center; overflow-x: auto; -webkit-overflow-scrolling: touch; padding: 6px 10px; }
      .side-nav .brand { margin-bottom: 0 !important; margin-right: 6px; }
      .side-nav .nav-btn { width: auto; }
    }
    .bottom-nav {
      display: flex; align-items: center; justify-content: space-around; gap: 4px;
      padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px)); background: #ffffff; border-top: 1px solid #e2e8f0; flex-shrink: 0;
      overflow-x: auto; -webkit-overflow-scrolling: touch;
    }
    .nav-btn {
      border: 1px solid transparent; background: transparent; color: #475569;
      min-height: 38px; padding: 6px 10px; border-radius: 6px; font-size: 12.5px; font-weight: 500;
      cursor: pointer; white-space: nowrap; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex-shrink: 0;
    }
    .side-nav .nav-btn { width: 100%; justify-content: flex-start; }
    .nav-btn:hover { background: #f1f5f9; color: #0f172a; }
    .nav-btn.active { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; font-weight: 600; }
    .viewport-wrap { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; position: relative; }
    .quick-links-bar {
      display: flex; flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; align-items: center; gap: 6px;
      padding: 6px 10px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; font-size: 12px; flex-shrink: 0;
    }
    .quick-links-label { color: #64748b; font-weight: 500; white-space: nowrap; font-size: 11.5px; }
    .quick-link-btn {
      border: 1px solid #cbd5e1; background: #ffffff; color: #1d4ed8;
      min-height: 34px; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 500; cursor: pointer;
      text-decoration: none; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; flex-shrink: 0;
    }
    .quick-link-btn:hover { background: #eff6ff; border-color: #93c5fd; }
    iframe#screen-stage { flex: 1; width: 100%; height: 100%; min-height: 0; border: 0; background: #ffffff; display: block; }
    .empty-state { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; color: #64748b; font-size: 14px; text-align: center; }
    @media (max-width: 520px) {
      .top-nav { padding: 6px 10px; gap: 8px; }
      .nav-btn { min-height: 36px; padding: 5px 9px; font-size: 12px; }
    }
  </style>
</head>
<body>
  <div id="shell" class="app-shell"></div>
  <script>
    (function () {
      var APP = ${payloadJson};
      var shell = document.getElementById('shell');
      var activeNavId = APP.defaultNavId;

      function escapeScriptClose(str) {
        return String(str).replace(/<\\/script/gi, '<\\\\/script');
      }

      function buildBridgeForScreen(sourceLabel) {
        var s = JSON.stringify(sourceLabel);
        var sess = JSON.stringify(APP.sessionId);
        return '(function(){var SOURCE=' + s + ';var SESSION=' + sess + ';var t0=performance.now();' +
          'function fmt(a){if(a===null)return "null";if(a===undefined)return "undefined";if(typeof a==="string")return a;if(a instanceof Error)return a.message||String(a);try{return JSON.stringify(a)}catch(e){return String(a)}}' +
          'function emit(l,m,x){try{var t=window.top||window.parent;if(t&&t!==window){t.postMessage({type:"AUTOMIND_TEST_EVENT",sessionId:SESSION,source:SOURCE,level:l,message:String(m||""),extra:x||null},"*")}}catch(e){}}' +
          '["log","info","warn","error"].forEach(function(m){var o=console[m];console[m]=function(){var a=Array.prototype.slice.call(arguments);emit(m,a.map(fmt).join(" "));if(o)return o.apply(console,arguments)}});' +
          'window.addEventListener("error",function(ev){emit("error",(ev.message||"Runtime error")+(ev.lineno?" (:"+ev.lineno+")":""))});' +
          'window.addEventListener("unhandledrejection",function(ev){emit("error","Unhandled promise rejection: "+(ev.reason instanceof Error?ev.reason.message:fmt(ev.reason)))});' +
          'window.addEventListener("DOMContentLoaded",function(){var ms=Math.max(1,Math.round(performance.now()-t0));emit("nav","Loaded "+SOURCE+" in "+ms+"ms",{kind:"screen-ready",loadMs:ms})});' +
          'document.addEventListener("click",function(ev){var el=ev.target&&ev.target.closest?ev.target.closest("button,a,[role=button],input[type=submit]"):null;if(!el)return;var lbl=(el.innerText||el.getAttribute("aria-label")||el.value||el.tagName).trim().slice(0,60);if(lbl)emit("event","Clicked \\""+lbl+"\\"")},true);' +
          'window.addEventListener("message",function(ev){var d=ev.data;if(!d||d.type!=="AUTOMIND_TEST_SIGNAL")return;try{window.dispatchEvent(new CustomEvent(d.eventName||"automind:signal",{detail:d.payload}));emit("event","Received test signal \\""+(d.eventName||"automind:signal")+"\\"")}catch(e){emit("error","Signal error: "+String(e))}});' +
          '})();';
      }

      function buildScreenHtml(screen) {
        if (screen.kind !== 'react-tsx' || !APP.sharedBundle) {
          return screen.html || '';
        }
        var dataPayload = escapeScriptClose(JSON.stringify({
          entryName: screen.entryName,
          compiledModules: APP.sharedBundle.compiledModules,
          jsonModules: APP.sharedBundle.jsonModules,
          compileError: screen.compileError || null
        }));
        return '<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />' +
          '<script>' + buildBridgeForScreen(screen.label) + '<\\/script>' +
          '<script src="https://cdn.tailwindcss.com"><\\/script>' +
          '<script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"><\\/script>' +
          '<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"><\\/script>' +
          '<style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#fff;color:#0f172a}.preview-error{padding:20px;font-family:ui-monospace,monospace;font-size:12px;color:#991b1b;background:#fef2f2;border-bottom:1px solid #fecaca;white-space:pre-wrap}' +
          (APP.sharedBundle.siblingCss || '') + '</style></head><body><div id="root"></div>' +
          '<script>window.__AUTOMIND_SCREEN_DATA__ = ' + dataPayload + ';<\\/script>' +
          '<script>' + escapeScriptClose(APP.reactRunnerScript || '') + '<\\/script></body></html>';
      }

      function emitHost(level, source, message, extra) {
        try {
          window.parent.postMessage({
            type: 'AUTOMIND_TEST_EVENT',
            sessionId: APP.sessionId,
            level: level,
            source: source,
            message: message,
            extra: extra || null
          }, '*');
        } catch (e) {}
      }

      if (APP.navStyle === 'side-menu') {
        shell.classList.add('side-menu');
      }

      var visibleScreens = APP.screens.filter(function (s) { return s.visibleInNav; });

      function buildNavButtons(container) {
        container.innerHTML = '';
        visibleScreens.forEach(function (scr) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'nav-btn' + (scr.navId === activeNavId ? ' active' : '');
          btn.textContent = scr.label;
          btn.addEventListener('click', function () {
            selectScreen(scr.navId);
          });
          container.appendChild(btn);
        });
        APP.externalNavItems.forEach(function (ext) {
          var a = document.createElement('a');
          a.className = 'nav-btn';
          a.href = ext.externalUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = ext.label + ' ↗';
          container.appendChild(a);
        });
      }

      var navContainer = document.createElement('nav');
      var navLinksWrap = document.createElement('div');

      if (APP.navStyle === 'top-bar') {
        navContainer.className = 'top-nav';
        if (APP.showBrandHeader) {
          var b = document.createElement('div');
          b.className = 'brand';
          b.textContent = APP.appName;
          navContainer.appendChild(b);
        }
        navLinksWrap.className = 'nav-links';
        navContainer.appendChild(navLinksWrap);
      } else if (APP.navStyle === 'side-menu') {
        navContainer.className = 'side-nav';
        if (APP.showBrandHeader) {
          var sb = document.createElement('div');
          sb.className = 'brand';
          sb.style.marginBottom = '8px';
          sb.textContent = APP.appName;
          navContainer.appendChild(sb);
        }
        navLinksWrap = navContainer;
      } else {
        navContainer.className = 'bottom-nav';
        navLinksWrap = navContainer;
      }

      var viewportWrap = document.createElement('div');
      viewportWrap.className = 'viewport-wrap';

      if (APP.navStyle === 'bottom-tabs' && APP.showBrandHeader) {
        var miniTop = document.createElement('div');
        miniTop.className = 'top-nav';
        var mb = document.createElement('div');
        mb.className = 'brand';
        mb.textContent = APP.appName;
        miniTop.appendChild(mb);
        viewportWrap.appendChild(miniTop);
      }

      var quickBar = document.createElement('div');
      quickBar.className = 'quick-links-bar';
      quickBar.style.display = 'none';
      viewportWrap.appendChild(quickBar);

      var stageFrame = document.createElement('iframe');
      stageFrame.id = 'screen-stage';
      stageFrame.setAttribute('sandbox', 'allow-scripts');
      stageFrame.title = 'Active App Screen';
      viewportWrap.appendChild(stageFrame);

      if (APP.navStyle === 'bottom-tabs') {
        shell.appendChild(viewportWrap);
        shell.appendChild(navContainer);
      } else {
        shell.appendChild(navContainer);
        shell.appendChild(viewportWrap);
      }

      function selectScreen(navId) {
        activeNavId = navId;
        buildNavButtons(navLinksWrap);
        var found = APP.screens.find(function (s) { return s.navId === navId; }) || APP.screens[0];
        if (!found) {
          stageFrame.style.display = 'none';
          var empty = document.createElement('div');
          empty.className = 'empty-state';
          empty.textContent = 'No visible screens in this layout yet. Open Edit Layout & Links to add or link screens.';
          viewportWrap.appendChild(empty);
          return;
        }
        emitHost('nav', 'Shell', 'Switched to "' + found.label + '"', {
          kind: 'nav-switch',
          navId: found.navId,
          label: found.label
        });
        stageFrame.srcdoc = buildScreenHtml(found);

        if (found.quickLinks && found.quickLinks.length > 0) {
          quickBar.style.display = 'flex';
          quickBar.innerHTML = '<span class="quick-links-label">Front links on ' + found.label.replace(/</g, '&lt;') + ':</span>';
          found.quickLinks.forEach(function (ql) {
            if (ql.targetNavId) {
              var qb = document.createElement('button');
              qb.type = 'button';
              qb.className = 'quick-link-btn';
              qb.textContent = ql.label + ' →';
              qb.addEventListener('click', function () { selectScreen(ql.targetNavId); });
              quickBar.appendChild(qb);
            } else if (ql.externalUrl) {
              var qa = document.createElement('a');
              qa.className = 'quick-link-btn';
              qa.href = ql.externalUrl;
              qa.target = '_blank';
              qa.rel = 'noopener noreferrer';
              qa.textContent = ql.label + ' ↗';
              quickBar.appendChild(qa);
            }
          });
        } else {
          quickBar.style.display = 'none';
        }
      }

      window.addEventListener('message', function (ev) {
        var data = ev.data;
        if (!data || data.type !== 'AUTOMIND_TEST_CMD' || data.sessionId !== APP.sessionId) return;
        if (data.action === 'navigate' && data.navId) {
          selectScreen(data.navId);
        } else if (data.action === 'dispatch-signal') {
          try {
            if (stageFrame.contentWindow) {
              stageFrame.contentWindow.postMessage({
                type: 'AUTOMIND_TEST_SIGNAL',
                eventName: data.eventName || 'automind:signal',
                payload: data.payload
              }, '*');
            }
          } catch (e) {
            emitHost('error', 'Shell', 'Could not forward signal: ' + String(e));
          }
        }
      });

      buildNavButtons(navLinksWrap);
      selectScreen(activeNavId);
    })();
  </script>
</body>
</html>`;
}
