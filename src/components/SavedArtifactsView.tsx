import { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  HardDriveUpload,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DriveFileItem, SavedGalleryApp } from '../types/automind';
import { formatBytes } from '../utils/appQuantizer';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SavedArtifactsViewProps {
  galleryApps: SavedGalleryApp[];
  activeGalleryId: string | null;
  hasWorkspacePieces: boolean;
  onOpenSaveModal: () => void;
  onOpenClearModal: () => void;
  onLoadGalleryApp: (app: SavedGalleryApp, goToSection: 'assembler' | 'test') => void;
  onDuplicateGalleryApp: (app: SavedGalleryApp) => void;
  onDeleteGalleryApp: (id: string) => void;
  onDeleteGalleryAppsBatch: (ids: string[]) => void;
  onImportWorkspaceJson: (file: File) => void;
  onLoadReferenceTemplate: () => void;
  isAuthenticated: boolean;
  isLoggingIn: boolean;
  onSignIn: () => void;
  artifacts: DriveFileItem[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onRequestSaveWorkspaceToDrive: () => void;
  onRestoreWorkspaceFromDrive: (file: DriveFileItem) => void;
  restoringFileId: string | null;
}

export function SavedArtifactsView({
  galleryApps,
  activeGalleryId,
  hasWorkspacePieces,
  onOpenSaveModal,
  onOpenClearModal,
  onLoadGalleryApp,
  onDuplicateGalleryApp,
  onDeleteGalleryApp,
  onDeleteGalleryAppsBatch,
  onImportWorkspaceJson,
  onLoadReferenceTemplate,
  isAuthenticated,
  isLoggingIn,
  onSignIn,
  artifacts,
  loading,
  error,
  onRefresh,
  onRequestSaveWorkspaceToDrive,
  onRestoreWorkspaceFromDrive,
  restoringFileId,
}: SavedArtifactsViewProps) {
  const [subTab, setSubTab] = useState<'gallery' | 'drive' | 'guide'>('gallery');
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [massDeleteMode, setMassDeleteMode] = useState(false);
  const [selectedGalleryIds, setSelectedGalleryIds] = useState<Set<string>>(new Set());
  const [confirmMassDelete, setConfirmMassDelete] = useState(false);
  const [livePreviewId, setLivePreviewId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const filteredGallery = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return galleryApps;
    return galleryApps.filter(
      (app) =>
        (app.name ?? '').toLowerCase().includes(q) ||
        (app.notes ?? '').toLowerCase().includes(q) ||
        (app.navStyle ?? '').toLowerCase().includes(q)
    );
  }, [galleryApps, query]);

  const handleDownloadGalleryHtml = (app: SavedGalleryApp) => {
    const blob = new Blob([app.previewHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${app.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app'}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportGalleryJson = (app: SavedGalleryApp) => {
    const blob = new Blob([JSON.stringify(app.snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${app.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app'}.workspace.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportWorkspaceJson(file);
            e.target.value = '';
          }
        }}
      />

      {/* Page Header & Save / Clear Actions */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            App Gallery &amp; Saved Projects
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Save, browse, reopen, and launch your assembled apps into the live test runner. Everything
            stays saved locally in this browser, with optional Google Drive backups.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          {hasWorkspacePieces && (
            <button
              type="button"
              onClick={onOpenSaveModal}
              className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save Current App
            </button>
          )}
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            Import .json
          </button>
          {hasWorkspacePieces && (
            <button
              type="button"
              onClick={onOpenClearModal}
              className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart Project
            </button>
          )}
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex w-full sm:w-auto overflow-x-auto rounded-md bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setSubTab('gallery')}
          className={`flex-1 sm:flex-none min-h-[42px] sm:min-h-[34px] rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'gallery'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          App Gallery ({galleryApps.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('drive')}
          className={`flex-1 sm:flex-none min-h-[42px] sm:min-h-[34px] rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'drive'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Drive Backups ({artifacts.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('guide')}
          className={`flex-1 sm:flex-none min-h-[42px] sm:min-h-[34px] rounded px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'guide'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Quantization Guide
        </button>
      </div>

      {/* TAB 1: VISUAL APP GALLERY */}
      {subTab === 'gallery' && (
        <div className="space-y-4">
          {galleryApps.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search saved apps..."
                    aria-label="Search saved apps"
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-2.5">
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    {filteredGallery.length} of {galleryApps.length} saved
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMassDeleteMode((v) => !v);
                      setSelectedGalleryIds(new Set());
                      setConfirmMassDelete(false);
                    }}
                    className={`inline-flex min-h-[42px] sm:min-h-[36px] items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      massDeleteMode
                        ? 'border-red-600 bg-red-50 text-red-700'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-red-200 hover:text-red-700'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {massDeleteMode ? 'Done Selecting' : 'Mass Delete'}
                  </button>
                </div>
              </div>

              {massDeleteMode && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-red-200 bg-red-50/70 px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-red-900">
                      {selectedGalleryIds.size} selected
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedGalleryIds(new Set(filteredGallery.map((a) => a.id)))
                      }
                      className="min-h-[36px] sm:min-h-[30px] rounded border border-red-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Select All ({filteredGallery.length})
                    </button>
                    {selectedGalleryIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGalleryIds(new Set());
                          setConfirmMassDelete(false);
                        }}
                        className="min-h-[36px] sm:min-h-[30px] rounded border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-50"
                      >
                        None
                      </button>
                    )}
                  </div>

                  {!confirmMassDelete ? (
                    <button
                      type="button"
                      disabled={selectedGalleryIds.size === 0}
                      onClick={() => setConfirmMassDelete(true)}
                      className="inline-flex min-h-[42px] sm:min-h-[34px] items-center justify-center gap-1.5 rounded-md bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Selected ({selectedGalleryIds.size})
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteGalleryAppsBatch(Array.from(selectedGalleryIds));
                          setSelectedGalleryIds(new Set());
                          setConfirmMassDelete(false);
                          setMassDeleteMode(false);
                        }}
                        className="min-h-[42px] sm:min-h-[34px] rounded-md bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
                      >
                        Confirm Delete ({selectedGalleryIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmMassDelete(false)}
                        className="min-h-[42px] sm:min-h-[34px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {galleryApps.length === 0 ? (
            <section className="rounded-lg border border-slate-200 bg-white px-4 py-12 sm:px-6 text-center space-y-4">
              <p className="text-base font-semibold text-slate-900">Your App Gallery is empty</p>
              <p className="mx-auto max-w-md text-sm text-slate-600">
                Save your current assembled project to keep a permanent copy in your Gallery, or
                load the Reference Template to test saving, switching, and running apps.
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-2">
                {hasWorkspacePieces ? (
                  <button
                    type="button"
                    onClick={onOpenSaveModal}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
                  >
                    <BookmarkPlus className="h-4 w-4" />
                    Save Current Workspace to Gallery
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onLoadReferenceTemplate}
                    className="min-h-[44px] rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
                  >
                    Load Reference Template
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-4 w-4" />
                  Import .workspace.json
                </button>
              </div>
            </section>
          ) : filteredGallery.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No saved apps match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredGallery.map((app) => {
                const isActive = app.id === activeGalleryId;
                const isSelectedForDelete = selectedGalleryIds.has(app.id);
                const formattedDate = new Date(app.updatedAt || app.savedAt).toLocaleDateString(
                  undefined,
                  { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
                );
                const toggleSelectCard = () => {
                  setSelectedGalleryIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(app.id)) next.delete(app.id);
                    else next.add(app.id);
                    return next;
                  });
                  setConfirmMassDelete(false);
                };

                return (
                  <article
                    key={app.id}
                    onClick={massDeleteMode ? toggleSelectCard : undefined}
                    className={`flex flex-col rounded-lg border bg-white overflow-hidden transition-colors ${
                      massDeleteMode ? 'cursor-pointer' : ''
                    } ${
                      massDeleteMode && isSelectedForDelete
                        ? 'border-red-600 ring-1 ring-red-600'
                        : isActive
                        ? 'border-blue-600'
                        : 'border-slate-200'
                    }`}
                  >
                    {/* Memory-safe Miniature App Thumbnail (optional single-card Live Preview) */}
                    <div className="relative h-44 w-full overflow-hidden border-b border-slate-200 bg-slate-100">
                      {massDeleteMode && (
                        <div className="absolute left-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-md bg-white/95 shadow-sm border border-slate-300">
                          <input
                            type="checkbox"
                            checked={isSelectedForDelete}
                            onChange={toggleSelectCard}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Select ${app.name} to delete`}
                            className="h-5 w-5 rounded border-slate-300 text-red-600 focus:ring-red-600"
                          />
                        </div>
                      )}

                      {livePreviewId === app.id && app.previewHtml ? (
                        <>
                          <iframe
                            title={`${app.name} miniature preview`}
                            sandbox="allow-scripts"
                            srcDoc={app.previewHtml}
                            tabIndex={-1}
                            className="pointer-events-none block border-0 bg-white"
                            style={{
                              width: '960px',
                              height: '600px',
                              transform: 'scale(0.36)',
                              transformOrigin: 'top left',
                            }}
                          />
                          {!massDeleteMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLivePreviewId(null);
                              }}
                              className="absolute right-2.5 bottom-2.5 z-10 rounded border border-slate-300 bg-white/95 px-2 py-1 text-[11px] font-medium text-slate-700 shadow-xs hover:bg-slate-50"
                            >
                              Stop Preview
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="flex h-full w-full flex-col justify-between bg-slate-50 p-3">
                          {/* Mini App Shell Wireframe */}
                          <div className="flex flex-1 flex-col overflow-hidden rounded-md border border-slate-200 bg-white shadow-xs">
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5">
                              <span className="truncate text-[11px] font-semibold text-slate-800">
                                {app.name || 'Untitled App'}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                {app.navStyle === 'side-menu'
                                  ? 'Side Menu'
                                  : app.navStyle === 'bottom-tabs'
                                  ? 'Bottom Tabs'
                                  : 'Top Bar'}
                              </span>
                            </div>
                            <div className="flex flex-1 flex-col justify-between p-2.5 gap-2">
                              <div className="flex flex-wrap gap-1.5">
                                {(app.snapshot?.suggestedLayout?.navItems ?? [])
                                  .filter((n) => n.visibleInNav)
                                  .slice(0, 4)
                                  .map((nav) => (
                                    <span
                                      key={nav.id}
                                      className="truncate max-w-[110px] rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-800"
                                    >
                                      {nav.label}
                                    </span>
                                  ))}
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                                <span>
                                  {app.screenCount} screen{app.screenCount === 1 ? '' : 's'} ·{' '}
                                  {app.pieceCount} pieces
                                </span>
                                {!massDeleteMode && app.previewHtml && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setLivePreviewId(app.id);
                                    }}
                                    className="font-sans text-[11px] font-medium text-blue-700 hover:underline"
                                  >
                                    Live Peek
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card Content & Unboxed Metadata */}
                    <div className="flex flex-1 flex-col justify-between p-4 space-y-4">
                      <div className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="truncate font-display text-base font-semibold text-slate-900">
                            {app.name}
                          </h2>
                          {isActive && (
                            <span className="text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
                              Open
                            </span>
                          )}
                        </div>
                        {app.notes && (
                          <p className="line-clamp-2 text-xs text-slate-600">{app.notes}</p>
                        )}
                        <div className="text-xs text-slate-500 font-mono tabular-nums pt-0.5">
                          {app.screenCount} screen{app.screenCount === 1 ? '' : 's'} ·{' '}
                          {app.pieceCount} pieces · {formatBytes(app.totalBytes)}
                        </div>
                        <div className="text-xs text-slate-400">Saved {formattedDate}</div>
                      </div>

                      <div className="space-y-2 pt-1 border-t border-slate-100">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => onLoadGalleryApp(app, 'test')}
                            className="inline-flex min-h-[42px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Run &amp; Test
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadGalleryApp(app, 'assembler')}
                            className="inline-flex min-h-[42px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            Open Editor
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-xs">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDownloadGalleryHtml(app)}
                              title="Download standalone runnable HTML"
                              className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded px-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Download className="h-3.5 w-3.5" />
                              HTML
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportGalleryJson(app)}
                              title="Download backup .workspace.json"
                              className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded px-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              JSON
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateGalleryApp(app)}
                              title="Duplicate saved app"
                              className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded px-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copy
                            </button>
                          </div>

                          {confirmDeleteId === app.id ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  onDeleteGalleryApp(app.id);
                                }}
                                className="min-h-[36px] font-semibold text-red-700 underline"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[36px] text-slate-500 underline"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(app.id)}
                              aria-label={`Delete ${app.name}`}
                              className="inline-flex min-h-[38px] min-w-[38px] sm:min-h-[30px] sm:min-w-[30px] items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: GOOGLE DRIVE BACKUPS */}
      {subTab === 'drive' && (
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-5">
            <h2 className="text-sm font-semibold text-slate-900">
              Artifacts &amp; Workspace Snapshots Saved to Google Drive
            </h2>
            {isAuthenticated && (
              <div className="flex flex-wrap items-center gap-2">
                {hasWorkspacePieces && (
                  <button
                    type="button"
                    onClick={onRequestSaveWorkspaceToDrive}
                    className="inline-flex min-h-[40px] sm:min-h-[32px] items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    <HardDriveUpload className="h-3.5 w-3.5" />
                    Back Up to Drive
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="inline-flex min-h-[40px] sm:min-h-[32px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            )}
          </div>

          {!isAuthenticated ? (
            <div className="px-6 py-10 text-center space-y-4">
              <p className="text-sm text-slate-600">
                Sign in with Google to view or restore workspace snapshots, assembled bundles, and
                quantized packages saved to your Google Drive.
              </p>
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Connecting...' : 'Sign in with Google'}
              />
            </div>
          ) : error ? (
            <div className="px-5 py-4 text-sm text-red-700">{error}</div>
          ) : loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-9 rounded bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : artifacts.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-900">No artifacts saved to Drive yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Use &ldquo;Back Up to Drive&rdquo; or &ldquo;Save to Drive&rdquo; from Mesh
                Assembler or App Quantizer to store backups in Google Drive.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 md:hidden">
                {artifacts.map((file) => {
                  const isWorkspace = file.name.toLowerCase().endsWith('.workspace.json');
                  return (
                    <div key={file.id} className="p-4 space-y-2">
                      <div className="font-mono text-xs font-medium text-slate-900 break-all">
                        {file.name}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="truncate">{file.mimeType}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {file.size ? formatBytes(file.size) : '—'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {isWorkspace && (
                          <button
                            type="button"
                            onClick={() => onRestoreWorkspaceFromDrive(file)}
                            disabled={restoringFileId === file.id}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-blue-600 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {restoringFileId === file.id ? 'Restoring...' : 'Restore Workspace'}
                          </button>
                        )}
                        {file.webViewLink && (
                          <a
                            href={file.webViewLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[42px] items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
                          >
                            Open in Drive
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="px-5 py-2.5">File Name</th>
                      <th className="px-3 py-2.5">Format</th>
                      <th className="px-3 py-2.5 text-right">Size</th>
                      <th className="px-5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {artifacts.map((file) => {
                      const isWorkspace = file.name.toLowerCase().endsWith('.workspace.json');
                      return (
                        <tr key={file.id} className="h-11 hover:bg-slate-50/80">
                          <td className="px-5 py-2 font-mono text-xs font-medium text-slate-900">
                            {file.name}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-500">{file.mimeType}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-600">
                            {file.size ? formatBytes(file.size) : '—'}
                          </td>
                          <td className="px-5 py-2 text-right">
                            <div className="inline-flex items-center gap-3">
                              {isWorkspace && (
                                <button
                                  type="button"
                                  onClick={() => onRestoreWorkspaceFromDrive(file)}
                                  disabled={restoringFileId === file.id}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 disabled:opacity-50 whitespace-nowrap"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  {restoringFileId === file.id ? 'Restoring...' : 'Restore'}
                                </button>
                              )}
                              {file.webViewLink ? (
                                <a
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                                >
                                  Open in Drive
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: QUANTIZATION GUIDE */}
      {subTab === 'guide' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              How App Quantization Works
            </h2>
            <p className="mt-1 text-sm text-slate-600 leading-relaxed">
              Strictly speaking, &ldquo;quantization&rdquo; comes from neural networks and signal
              processing (mapping high-precision floating-point weights to low-bit integers). When
              applied to a full application like AutoMind, quantizing the app means compressing
              every layer that consumes storage, bandwidth, and runtime memory:
            </p>
          </div>

          <div className="grid gap-6 border-t border-slate-200 pt-5 md:grid-cols-3">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">
                01. Numeric &amp; Model Weights
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Transition matrices, embeddings, and policy vectors stored as 32-bit floats are
                mapped to FP16 (2 bytes), INT8 (1 byte), or nibble-packed INT4 (0.5 bytes) with
                per-tensor scale and zero-point calibration so they dequantize cleanly at runtime.
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">
                02. Code &amp; Schema Compaction
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Deterministic code cannot be rounded like weights—instead, it is compacted via
                comment stripping, whitespace minification, empty-field pruning, and JSON key
                dictionary interning so repeated topology field names are stored once.
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">
                03. Compact Edge Packaging
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                The assembled Automaton Mesh modules and quantized weights are emitted into a single
                self-contained HTML or <span className="font-mono">.amq.json</span> artifact with an
                inline dequantizer shim ready for offline browsers or low-memory edge devices.
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
