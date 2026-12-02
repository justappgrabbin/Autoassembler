import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  EyeOff,
  ExternalLink,
  Home,
  Link2,
  Monitor,
  Plus,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  LayoutNavItem,
  LayoutNavStyle,
  MeshPiece,
  ScreenActionLink,
  SuggestedLayoutConfig,
} from '../types/automind';
import { buildSuggestedAppHtml, humanizeScreenLabel } from '../utils/autoAssembler';

interface LayoutEditorViewProps {
  appName: string;
  pieces: MeshPiece[];
  layout: SuggestedLayoutConfig;
  onChangeLayout: (next: SuggestedLayoutConfig) => void;
  onResetToSuggested: () => void;
  onCreateBlankScreen: (screenTitle: string) => void;
  onBackToAssembler: () => void;
}

const NAV_STYLE_OPTIONS: Array<{ id: LayoutNavStyle; label: string; hint: string }> = [
  { id: 'top-bar', label: 'Top Bar', hint: 'Horizontal links across header' },
  { id: 'side-menu', label: 'Side Menu', hint: 'Sidebar links (best for 5+ screens)' },
  { id: 'bottom-tabs', label: 'Bottom Tabs', hint: 'Thumb-friendly mobile tab bar' },
];

export function LayoutEditorView({
  appName,
  pieces,
  layout,
  onChangeLayout,
  onResetToSuggested,
  onCreateBlankScreen,
  onBackToAssembler,
}: LayoutEditorViewProps) {
  const [viewport, setViewport] = useState<'desktop' | 'phone'>('desktop');
  const [editorTab, setEditorTab] = useState<'screens' | 'links' | 'new'>('screens');

  // Add front nav link state
  const [addMode, setAddMode] = useState<'piece' | 'external' | 'blank'>('piece');
  const [selectedAddPieceId, setSelectedAddPieceId] = useState<string>('');
  const [customLinkLabel, setCustomLinkLabel] = useState('');
  const [customExternalUrl, setCustomExternalUrl] = useState('https://');
  const [newBlankTitle, setNewBlankTitle] = useState('');

  // Cross-screen action link state
  const [fromPieceId, setFromPieceId] = useState<string>(
    layout.navItems.find((n) => n.isHome)?.pieceId ?? layout.navItems[0]?.pieceId ?? ''
  );
  const [targetPieceId, setTargetPieceId] = useState<string>('');
  const [actionLinkLabel, setActionLinkLabel] = useState('');
  const [actionExternalUrl, setActionExternalUrl] = useState('');

  const pieceById = useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);

  const unlinkedPieces = useMemo(() => {
    const usedIds = new Set(layout.navItems.map((n) => n.pieceId).filter(Boolean));
    return pieces.filter((p) => !usedIds.has(p.id));
  }, [pieces, layout.navItems]);

  const linkedScreenItems = useMemo(
    () => layout.navItems.filter((n) => Boolean(n.pieceId)),
    [layout.navItems]
  );

  const liveHtml = useMemo(
    () => buildSuggestedAppHtml(appName, layout, pieces),
    [appName, layout, pieces]
  );

  const commit = (partial: Partial<SuggestedLayoutConfig>) => {
    onChangeLayout({
      ...layout,
      ...partial,
      isCustomized: true,
    });
  };

  const handleMoveNavItem = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= layout.navItems.length) return;
    const next = [...layout.navItems];
    const [moved] = next.splice(index, 1);
    next.splice(nextIndex, 0, moved);
    commit({ navItems: next });
  };

  const handleSetHome = (navId: string) => {
    const next = layout.navItems.map((item) => ({
      ...item,
      isHome: item.id === navId,
    }));
    commit({ navItems: next });
  };

  const handleRenameItem = (navId: string, label: string) => {
    const next = layout.navItems.map((item) =>
      item.id === navId ? { ...item, label } : item
    );
    commit({ navItems: next });
  };

  const handleToggleVisible = (navId: string) => {
    const next = layout.navItems.map((item) =>
      item.id === navId ? { ...item, visibleInNav: !item.visibleInNav } : item
    );
    commit({ navItems: next });
  };

  const handleDeleteNavItem = (navId: string) => {
    const removed = layout.navItems.find((item) => item.id === navId);
    const remaining = layout.navItems.filter((item) => item.id !== navId);
    if (removed?.isHome && remaining.length > 0) {
      const firstScreen = remaining.find((r) => r.pieceId);
      if (firstScreen) firstScreen.isHome = true;
    }
    const nextLinks = removed?.pieceId
      ? layout.screenLinks.filter(
          (l) => l.fromPieceId !== removed.pieceId && l.targetPieceId !== removed.pieceId
        )
      : layout.screenLinks;

    commit({ navItems: remaining, screenLinks: nextLinks });
  };

  const handleAddNavEntry = (e: React.FormEvent) => {
    e.preventDefault();

    if (addMode === 'blank') {
      const title = newBlankTitle.trim();
      if (!title) return;
      onCreateBlankScreen(title);
      setNewBlankTitle('');
      setEditorTab('screens');
      return;
    }

    if (addMode === 'external') {
      const url = customExternalUrl.trim();
      const label = customLinkLabel.trim() || 'External Link';
      if (!url || !/^https?:\/\//i.test(url)) return;
      const newItem: LayoutNavItem = {
        id: `ext_${Date.now()}`,
        label,
        visibleInNav: true,
        isHome: false,
        autoAddedLink: false,
        externalUrl: url,
        description: 'Custom external front-end link',
      };
      commit({ navItems: [...layout.navItems, newItem] });
      setCustomLinkLabel('');
      setCustomExternalUrl('https://');
      setEditorTab('screens');
      return;
    }

    const chosenId = selectedAddPieceId || unlinkedPieces[0]?.id;
    if (!chosenId) return;
    const piece = pieceById.get(chosenId);
    if (!piece) return;

    const newItem: LayoutNavItem = {
      id: `nav_${piece.id}_${Date.now()}`,
      pieceId: piece.id,
      label: customLinkLabel.trim() || humanizeScreenLabel(piece.name),
      visibleInNav: true,
      isHome: layout.navItems.length === 0,
      autoAddedLink: false,
      description: 'Manually added to front-end layout',
    };
    commit({ navItems: [...layout.navItems, newItem] });
    setSelectedAddPieceId('');
    setCustomLinkLabel('');
    setEditorTab('screens');
  };

  const handleAddScreenActionLink = (e: React.FormEvent) => {
    e.preventDefault();
    const sourceId = fromPieceId || linkedScreenItems[0]?.pieceId;
    if (!sourceId) return;

    const ext = actionExternalUrl.trim();
    if (ext && /^https?:\/\//i.test(ext)) {
      const link: ScreenActionLink = {
        id: `slink_${Date.now()}`,
        fromPieceId: sourceId,
        externalUrl: ext,
        label: actionLinkLabel.trim() || 'Open Link',
        autoGenerated: false,
      };
      commit({ screenLinks: [...layout.screenLinks, link] });
      setActionLinkLabel('');
      setActionExternalUrl('');
      return;
    }

    const destId =
      targetPieceId || linkedScreenItems.find((n) => n.pieceId !== sourceId)?.pieceId;
    if (!destId || destId === sourceId) return;
    const destNav = linkedScreenItems.find((n) => n.pieceId === destId);

    const link: ScreenActionLink = {
      id: `slink_${Date.now()}`,
      fromPieceId: sourceId,
      targetPieceId: destId,
      label: actionLinkLabel.trim() || `Go to ${destNav?.label ?? 'Screen'}`,
      autoGenerated: false,
    };
    commit({ screenLinks: [...layout.screenLinks, link] });
    setActionLinkLabel('');
    setTargetPieceId('');
  };

  const handleDeleteScreenLink = (linkId: string) => {
    commit({
      screenLinks: layout.screenLinks.filter((l) => l.id !== linkId),
    });
  };

  return (
    <div className="space-y-6">
      {/* Editor Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackToAssembler}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Assembler
            </button>
            <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-slate-900">
              Edit Layout &amp; Front-End Links
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-600">
            Reorder screens, add front-end navigation links so hidden screens appear up front,
            wire screen-to-screen buttons, or remove pieces. Changes auto-save live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetToSuggested}
            className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Re-Run Auto-Suggest
          </button>
          <button
            type="button"
            onClick={onBackToAssembler}
            className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            Done Editing
          </button>
        </div>
      </div>

      {/* Live Split Workspace: Live Preview stacked ON TOP on mobile, right on desktop */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Live Preview Stage (FIRST on mobile) */}
        <section className="order-1 xl:order-2 rounded-lg border border-slate-200 bg-white xl:col-span-7 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
            <div className="text-xs font-semibold text-slate-900">
              Live Layout Preview · {layout.navItems.filter((n) => n.visibleInNav).length} front nav
              links · {layout.screenLinks.length} screen jump links
            </div>
            <div className="inline-flex rounded-md bg-slate-100 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
                  viewport === 'desktop'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Full
              </button>
              <button
                type="button"
                onClick={() => setViewport('phone')}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
                  viewport === 'phone'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Phone
              </button>
            </div>
          </div>

          <div className="flex justify-center bg-slate-100/70 p-3 sm:p-4 rounded-b-lg">
            <iframe
              key={`${layout.navStyle}-${layout.showBrandHeader}-${layout.navItems.length}-${layout.screenLinks.length}`}
              title="Live Customized Layout Preview"
              sandbox="allow-scripts"
              srcDoc={liveHtml}
              className={`h-[440px] sm:h-[540px] border border-slate-200 bg-white rounded-md transition-all ${
                viewport === 'phone' ? 'w-[390px] max-w-full shadow-md' : 'w-full'
              }`}
            />
          </div>
        </section>

        {/* Interactive Layout & Links Controls (SECOND on mobile) */}
        <section className="order-2 xl:order-1 rounded-lg border border-slate-200 bg-white xl:col-span-5 flex flex-col">
          {/* Navigation Shell Style Picker */}
          <div className="border-b border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Front Navigation Layout
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={layout.showBrandHeader}
                  onChange={(e) => commit({ showBrandHeader: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                Show app title
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {NAV_STYLE_OPTIONS.map((opt) => {
                const active = layout.navStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => commit({ navStyle: opt.id })}
                    className={`min-h-[42px] rounded-md border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500 leading-tight hidden sm:block">
                      {opt.hint}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Editor Sub-Tabs */}
            <div className="inline-flex w-full rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setEditorTab('screens')}
                className={`flex-1 min-h-[36px] rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  editorTab === 'screens'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Screens &amp; Nav ({layout.navItems.length})
              </button>
              <button
                type="button"
                onClick={() => setEditorTab('links')}
                className={`flex-1 min-h-[36px] rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  editorTab === 'links'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Screen Links ({layout.screenLinks.length})
              </button>
              <button
                type="button"
                onClick={() => setEditorTab('new')}
                className={`flex-1 min-h-[36px] rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  editorTab === 'new'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                + Add Screen / Link
              </button>
            </div>
          </div>

          {/* Tab 1: Reorder, Rename, Set Home, Toggle Front Visibility, Delete */}
          {editorTab === 'screens' && (
            <div className="divide-y divide-slate-100 overflow-y-auto max-h-[460px]">
              {layout.navItems.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500">
                  No screens in this layout yet. Open &ldquo;+ Add Screen / Link&rdquo; to attach
                  pieces or create a new screen.
                </div>
              ) : (
                layout.navItems.map((item, idx) => {
                  const piece = item.pieceId ? pieceById.get(item.pieceId) : null;
                  return (
                    <div key={item.id} className="p-3.5 space-y-2.5 hover:bg-slate-50/70">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) => handleRenameItem(item.id, e.target.value)}
                          aria-label={`Front nav label for ${item.label}`}
                          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveNavItem(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move ${item.label} up`}
                            className="flex min-h-[34px] min-w-[32px] items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveNavItem(idx, 1)}
                            disabled={idx === layout.navItems.length - 1}
                            aria-label={`Move ${item.label} down`}
                            className="flex min-h-[34px] min-w-[32px] items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 truncate text-slate-500 font-mono">
                          {piece ? piece.name : item.externalUrl}
                          {item.autoAddedLink ? ' · auto-linked' : ''}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.pieceId && (
                            <button
                              type="button"
                              onClick={() => handleSetHome(item.id)}
                              className={`inline-flex min-h-[32px] items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors ${
                                item.isHome
                                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <Home className="h-3 w-3" />
                              {item.isHome ? 'Home' : 'Set Home'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleVisible(item.id)}
                            title={
                              item.visibleInNav
                                ? 'Visible in front navigation'
                                : 'Hidden from front navigation'
                            }
                            className={`inline-flex min-h-[32px] items-center gap-1 rounded border px-2 py-1 text-xs font-medium ${
                              item.visibleInNav
                                ? 'border-teal-600/40 bg-teal-50/70 text-teal-800'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            {item.visibleInNav ? (
                              <>
                                <Eye className="h-3 w-3" />
                                In Nav
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3" />
                                Hidden
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteNavItem(item.id)}
                            aria-label={`Remove ${item.label} from layout`}
                            className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded border border-slate-200 bg-white text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Tab 2: Cross-Screen Front Action Links */}
          {editorTab === 'links' && (
            <div className="flex flex-col divide-y divide-slate-200">
              <form onSubmit={handleAddScreenActionLink} className="p-4 space-y-3 bg-slate-50/70">
                <div className="text-xs font-semibold text-slate-900">
                  Add Front-End Jump Link Button on a Screen
                </div>
                <p className="text-xs text-slate-600">
                  Place a clickable link bar at the top of any screen so users can jump straight to
                  another screen (even one hidden from the main nav) or an external URL.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Show Link On Screen
                    </label>
                    <select
                      value={fromPieceId}
                      onChange={(e) => setFromPieceId(e.target.value)}
                      className="w-full min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      {linkedScreenItems.map((item) => (
                        <option key={item.id} value={item.pieceId}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Jump To Screen
                    </label>
                    <select
                      value={targetPieceId}
                      onChange={(e) => setTargetPieceId(e.target.value)}
                      className="w-full min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      <option value="">Select destination screen...</option>
                      {linkedScreenItems
                        .filter((item) => item.pieceId !== fromPieceId)
                        .map((item) => (
                          <option key={item.id} value={item.pieceId}>
                            {item.label}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={actionLinkLabel}
                    onChange={(e) => setActionLinkLabel(e.target.value)}
                    placeholder="Button text (e.g. Open Settings)"
                    className="w-full min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                  <input
                    type="url"
                    value={actionExternalUrl}
                    onChange={(e) => setActionExternalUrl(e.target.value)}
                    placeholder="Or external https:// URL"
                    className="w-full min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Add Front Link Button
                </button>
              </form>

              <div className="divide-y divide-slate-100 overflow-y-auto max-h-[260px]">
                {layout.screenLinks.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No cross-screen jump links yet. Add one above to connect screens directly on
                    the front end.
                  </div>
                ) : (
                  layout.screenLinks.map((lnk) => {
                    const fromNav = linkedScreenItems.find((n) => n.pieceId === lnk.fromPieceId);
                    const toNav = linkedScreenItems.find((n) => n.pieceId === lnk.targetPieceId);
                    return (
                      <div
                        key={lnk.id}
                        className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">{lnk.label}</div>
                          <div className="text-slate-500 truncate font-mono text-[11px]">
                            On {fromNav?.label ?? 'Screen'} →{' '}
                            {toNav ? toNav.label : lnk.externalUrl}
                            {lnk.autoGenerated ? ' · auto-added' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteScreenLink(lnk.id)}
                          aria-label={`Delete link ${lnk.label}`}
                          className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Tab 3: Add Existing Piece to Front Nav, Create Blank Screen, or Add External URL */}
          {editorTab === 'new' && (
            <form onSubmit={handleAddNavEntry} className="p-4 space-y-4">
              <div className="grid grid-cols-3 gap-1.5 rounded-md bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setAddMode('piece')}
                  className={`min-h-[34px] rounded px-2 py-1 text-xs font-medium ${
                    addMode === 'piece' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Link File
                </button>
                <button
                  type="button"
                  onClick={() => setAddMode('blank')}
                  className={`min-h-[34px] rounded px-2 py-1 text-xs font-medium ${
                    addMode === 'blank' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  New Screen
                </button>
                <button
                  type="button"
                  onClick={() => setAddMode('external')}
                  className={`min-h-[34px] rounded px-2 py-1 text-xs font-medium ${
                    addMode === 'external' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  External URL
                </button>
              </div>

              {addMode === 'piece' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600">
                    Surface any imported file into the front-end navigation bar as a viewable
                    screen.
                  </p>
                  {unlinkedPieces.length === 0 ? (
                    <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-500">
                      Every imported piece is already in your layout!
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Select Piece to Link
                        </label>
                        <select
                          value={selectedAddPieceId || unlinkedPieces[0]?.id || ''}
                          onChange={(e) => setSelectedAddPieceId(e.target.value)}
                          className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                        >
                          {unlinkedPieces.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.role})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Front Nav Link Label (optional)
                        </label>
                        <input
                          type="text"
                          value={customLinkLabel}
                          onChange={(e) => setCustomLinkLabel(e.target.value)}
                          placeholder="Auto-named from file if blank"
                          className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>
                      <button
                        type="submit"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add to Front Navigation
                      </button>
                    </>
                  )}
                </div>
              )}

              {addMode === 'blank' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600">
                    Create a brand-new React screen piece and automatically link it into your front
                    navigation bar so you can edit it right away.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Screen Name
                    </label>
                    <input
                      type="text"
                      value={newBlankTitle}
                      onChange={(e) => setNewBlankTitle(e.target.value)}
                      placeholder="e.g. Profile, Settings, Analytics"
                      className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Create &amp; Link Screen
                  </button>
                </div>
              )}

              {addMode === 'external' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600">
                    Add an external link directly into your app&apos;s front-end navigation menu.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Link Label
                    </label>
                    <input
                      type="text"
                      value={customLinkLabel}
                      onChange={(e) => setCustomLinkLabel(e.target.value)}
                      placeholder="e.g. Docs, Support, Website"
                      className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Destination URL
                    </label>
                    <input
                      type="url"
                      value={customExternalUrl}
                      onChange={(e) => setCustomExternalUrl(e.target.value)}
                      placeholder="https://example.com"
                      className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Add External Nav Link
                  </button>
                </div>
              )}
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
