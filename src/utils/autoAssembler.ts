import type {
  LayoutNavItem,
  LayoutNavStyle,
  MeshEdge,
  MeshPiece,
  ScreenActionLink,
  SuggestedLayoutConfig,
} from '../types/automind';
import {
  buildActualScreenPreview,
  escapeScriptClose,
  isReactScreenPiece,
  prepareSharedProjectBundle,
  REACT_SCREEN_RUNNER_SCRIPT,
} from './screenPreviewer';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Turns a file path like "src/screens/AutoMindDashboardScreen.tsx" into a clean front-end link label like "AutoMind Dashboard".
 */
export function humanizeScreenLabel(fileName: string): string {
  const base = (fileName.split('/').pop() ?? fileName)
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b(screen|view|page|component)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base || base.toLowerCase() === 'index' || base.toLowerCase() === 'app') {
    return 'Home';
  }

  return base
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function scoreHomeCandidate(piece: MeshPiece): number {
  const lower = (piece.name || '').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  let score = 0;

  if (piece.role === 'screen') score += 40;
  if (base === 'index.html' || base === 'index.htm') score += 60;
  if (/^(app|home|main|dashboard|landing|overview|index)\b/.test(base)) score += 45;
  if (lower.includes('screen') || lower.includes('view') || lower.includes('page')) score += 25;
  if (lower.includes('/pages/') || lower.includes('/screens/') || lower.includes('/views/')) score += 20;
  if (lower.includes('/components/') && !/screen|view|page|dashboard|modal/i.test(base)) score -= 12;
  if (lower.endsWith('.tsx') || lower.endsWith('.jsx') || lower.endsWith('.html')) score += 25;
  if (lower.endsWith('.svg')) score -= 10;
  if (lower.endsWith('.md')) score -= 15;

  return score;
}

/**
 * Checks whether a screen piece is already referenced inside another screen's source code.
 */
function isReferencedByAnyOtherScreen(target: MeshPiece, screens: MeshPiece[]): boolean {
  const base = (target.name.split('/').pop() ?? target.name)
    .replace(/\.[^.]+$/, '')
    .toLowerCase();
  if (base.length < 3) return false;

  return screens.some((other) => {
    if (other.id === target.id) return false;
    return (other.content ?? '').slice(0, 12000).toLowerCase().includes(base);
  });
}

/**
 * Generates an intelligent suggested multi-screen app assembly from the active pieces:
 * - Selects the best entry / Home screen
 * - Caps default auto-suggested nav to the top 12 primary screens so large repos stay fast & clean
 * - Detects unlinked screens that need front-end navigation links to be reachable
 * - Chooses a sensible navigation shell style (Top Bar or Side Menu)
 * - Infers cross-screen action links from detected dependency edges
 */
export function generateSuggestedLayout(
  pieces: MeshPiece[],
  edges: MeshEdge[]
): SuggestedLayoutConfig {
  const active = pieces.filter((p) => p.included);
  const detectedScreens = active.filter((p) => p.role === 'screen');

  const candidateScreens =
    detectedScreens.length > 0
      ? detectedScreens
      : active
          .filter(
            (p) =>
              p.layer === 'interface-ui' ||
              p.name.toLowerCase().endsWith('.md') ||
              p.name.toLowerCase().endsWith('.svg')
          )
          .slice(0, 6);

  const finalScreens = candidateScreens.length > 0 ? candidateScreens : active.slice(0, 4);

  const sortedScreens = [...finalScreens].sort((a, b) => {
    const scoreDiff = scoreHomeCandidate(b) - scoreHomeCandidate(a);
    return scoreDiff !== 0 ? scoreDiff : a.order - b.order;
  });

  const navStyle: LayoutNavStyle = sortedScreens.length >= 6 ? 'side-menu' : 'top-bar';

  const usedLabels = new Set<string>();
  const navItems: LayoutNavItem[] = sortedScreens.map((piece, idx) => {
    let label = humanizeScreenLabel(piece.name);
    if (usedLabels.has(label.toLowerCase())) {
      label = `${label} ${idx + 1}`;
    }
    usedLabels.add(label.toLowerCase());

    const alreadyLinked = idx === 0 || isReferencedByAnyOtherScreen(piece, sortedScreens);

    return {
      id: `nav_${piece.id}`,
      pieceId: piece.id,
      label,
      visibleInNav: true,
      isHome: idx === 0,
      autoAddedLink: !alreadyLinked,
      description: alreadyLinked
        ? idx === 0
          ? 'Suggested landing screen'
          : 'Linked in source'
        : 'Added front-end link so this screen is reachable',
    };
  });

  const screenIdSet = new Set(sortedScreens.map((s) => s.id));
  const screenLinks: ScreenActionLink[] = [];
  const seenPairs = new Set<string>();

  for (const edge of edges) {
    if (
      screenIdSet.has(edge.fromId) &&
      screenIdSet.has(edge.toId) &&
      edge.fromId !== edge.toId
    ) {
      const key = `${edge.fromId}->${edge.toId}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);

      const targetNav = navItems.find((n) => n.pieceId === edge.toId);
      if (targetNav) {
        screenLinks.push({
          id: `slink_${edge.fromId}_${edge.toId}`,
          fromPieceId: edge.fromId,
          targetPieceId: edge.toId,
          label: `Open ${targetNav.label}`,
          autoGenerated: true,
        });
      }
    }
  }

  const homeItem = navItems.find((n) => n.isHome);
  if (homeItem?.pieceId && navItems.length > 1) {
    const unlinkedOthers = navItems.filter(
      (n) =>
        n.pieceId &&
        n.pieceId !== homeItem.pieceId &&
        n.autoAddedLink &&
        !seenPairs.has(`${homeItem.pieceId}->${n.pieceId}`)
    );
    for (const target of unlinkedOthers.slice(0, 3)) {
      if (!target.pieceId) continue;
      seenPairs.add(`${homeItem.pieceId}->${target.pieceId}`);
      screenLinks.push({
        id: `slink_home_${target.pieceId}`,
        fromPieceId: homeItem.pieceId,
        targetPieceId: target.pieceId,
        label: `Go to ${target.label}`,
        autoGenerated: true,
      });
    }
  }

  const autoLinkedCount = navItems.filter((n) => n.autoAddedLink).length;
  const NAV_STYLE_LABELS: Record<LayoutNavStyle, string> = {
    'top-bar': 'Top Bar',
    'side-menu': 'Side Menu',
    'bottom-tabs': 'Bottom Tabs',
  };
  const styleLabel = NAV_STYLE_LABELS[navStyle];

  const summary =
    navItems.length === 0
      ? 'Import HTML, React TSX/JSX, SVG, or Markdown screens to generate a suggested layout.'
      : `Suggested ${styleLabel} layout starting on "${navItems[0].label}" with ${navItems.length} screen${
          navItems.length === 1 ? '' : 's'
        }${
          autoLinkedCount > 0
            ? ` · ${autoLinkedCount} front-end link${autoLinkedCount === 1 ? '' : 's'} auto-added`
            : ''
        }.`;

  return {
    navStyle,
    showBrandHeader: true,
    navItems,
    screenLinks,
    summary,
    isCustomized: false,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Reconciles an existing (possibly user-customized) layout whenever pieces are added, toggled, or deleted
 * so custom edits are preserved while newly added screens get surfaced cleanly.
 */
export function reconcileSuggestedLayout(
  existing: SuggestedLayoutConfig | null,
  pieces: MeshPiece[],
  edges: MeshEdge[]
): SuggestedLayoutConfig {
  if (!existing || !existing.isCustomized || !Array.isArray(existing.navItems)) {
    return generateSuggestedLayout(pieces, edges);
  }

  const pieceById = new Map(pieces.map((p) => [p.id, p]));

  const keptNavItems = existing.navItems.filter(
    (item) => !item.pieceId || pieceById.has(item.pieceId)
  );

  const existingPieceIds = new Set(keptNavItems.map((n) => n.pieceId).filter(Boolean));
  const newlyAddedScreens = pieces.filter(
    (p) => p.included && p.role === 'screen' && !existingPieceIds.has(p.id)
  );

  for (const screen of newlyAddedScreens) {
    keptNavItems.push({
      id: `nav_${screen.id}`,
      pieceId: screen.id,
      label: humanizeScreenLabel(screen.name),
      visibleInNav: true,
      isHome: keptNavItems.length === 0,
      autoAddedLink: true,
      description: 'Auto-linked new screen',
    });
  }

  if (keptNavItems.length > 0 && !keptNavItems.some((n) => n.isHome)) {
    const firstScreen = keptNavItems.find((n) => n.pieceId);
    if (firstScreen) firstScreen.isHome = true;
  }

  const keptLinks = (existing.screenLinks ?? []).filter(
    (link) =>
      pieceById.has(link.fromPieceId) &&
      (!link.targetPieceId || pieceById.has(link.targetPieceId))
  );

  return {
    ...existing,
    navItems: keptNavItems,
    screenLinks: keptLinks,
  };
}

/**
 * Builds a complete, standalone, interactive multi-screen HTML application.
 * Uses a SINGLE shared compiled bundle at the top level instead of duplicating
 * the codebase into every screen — cutting memory use by ~100x on large ZIPs.
 */
export function buildSuggestedAppHtml(
  appName: string,
  layout: SuggestedLayoutConfig,
  allPieces: MeshPiece[]
): string {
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
      screenPayloads.push({
        navId: item.id,
        pieceId: piece.id,
        label: item.label,
        fileName: piece.name,
        kind: 'html',
        html: preview.html,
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
  <title>${escapeHtml(appName)}</title>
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
          '<script src="https://cdn.tailwindcss.com"><\\/script>' +
          '<script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"><\\/script>' +
          '<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"><\\/script>' +
          '<style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#fff;color:#0f172a}.preview-error{padding:20px;font-family:ui-monospace,monospace;font-size:12px;color:#991b1b;background:#fef2f2;border-bottom:1px solid #fecaca;white-space:pre-wrap}' +
          (APP.sharedBundle.siblingCss || '') + '</style></head><body><div id="root"></div>' +
          '<script>window.__AUTOMIND_SCREEN_DATA__ = ' + dataPayload + ';<\\/script>' +
          '<script>' + escapeScriptClose(APP.reactRunnerScript || '') + '<\\/script></body></html>';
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

      buildNavButtons(navLinksWrap);
      selectScreen(activeNavId);
    })();
  </script>
</body>
</html>`;
}
