import { useRef, useState } from 'react';
import {
  Archive,
  Check,
  ChevronRight,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Layers,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import type { DriveFileItem, ProjectProfile } from '../types/automind';
import { formatBytes } from '../utils/appQuantizer';
import { isZipFileItem } from '../utils/zipExtractor';
import { GoogleSignInButton } from './GoogleSignInButton';

interface FolderCrumb {
  id: string;
  name: string;
}

interface DriveLocatorViewProps {
  profiles: ProjectProfile[];
  activeProfile: ProjectProfile;
  onSelectProfile: (profileId: string) => void;
  customKeywordsText: string;
  onCustomKeywordsTextChange: (val: string) => void;
  onApplyCustomKeywords: () => void;
  isAuthenticated: boolean;
  isLoggingIn: boolean;
  onSignIn: () => void;
  locatorMode: 'auto' | 'browse';
  onModeChange: (mode: 'auto' | 'browse') => void;
  files: DriveFileItem[];
  loading: boolean;
  error: string | null;
  searchText: string;
  onSearchTextChange: (val: string) => void;
  onExecuteSearch: () => void;
  mimeFilter: 'all' | 'folders' | 'archives' | 'code' | 'docs';
  onMimeFilterChange: (filter: 'all' | 'folders' | 'archives' | 'code' | 'docs') => void;
  folderPath: FolderCrumb[];
  onOpenFolder: (folder: FolderCrumb) => void;
  onNavigateBreadcrumb: (index: number) => void;
  onRefresh: () => void;
  importedIds: Set<string>;
  importedArchiveIds: Set<string>;
  isImporting: boolean;
  importProgress: string | null;
  onImportFiles: (items: DriveFileItem[]) => void;
  onImportFolderContents: (folder: DriveFileItem) => void;
  onUploadLocalFiles: (files: FileList) => void;
  onLoadReferenceTemplate: () => void;
  onGoToAssembler: () => void;
  onOpenClearModal: () => void;
  assembledCount: number;
}

function formatMimeLabel(mimeType: string, name: string): string {
  if (mimeType === 'application/vnd.google-apps.folder') return 'Folder';
  if (isZipFileItem({ name, mimeType })) return 'ZIP Archive';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType.includes('json')) return 'JSON';
  if (mimeType.includes('javascript')) return 'JavaScript';
  if (mimeType.includes('typescript')) return 'TypeScript';
  if (mimeType.includes('html')) return 'HTML';
  if (mimeType.includes('css')) return 'CSS';
  if (mimeType.includes('markdown')) return 'Markdown';
  if (mimeType.startsWith('text/')) return 'Text';
  return 'File';
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function DriveLocatorView({
  profiles,
  activeProfile,
  onSelectProfile,
  customKeywordsText,
  onCustomKeywordsTextChange,
  onApplyCustomKeywords,
  isAuthenticated,
  isLoggingIn,
  onSignIn,
  locatorMode,
  onModeChange,
  files,
  loading,
  error,
  searchText,
  onSearchTextChange,
  onExecuteSearch,
  mimeFilter,
  onMimeFilterChange,
  folderPath,
  onOpenFolder,
  onNavigateBreadcrumb,
  onRefresh,
  importedIds,
  importedArchiveIds,
  isImporting,
  importProgress,
  onImportFiles,
  onImportFolderContents,
  onUploadLocalFiles,
  onLoadReferenceTemplate,
  onGoToAssembler,
  onOpenClearModal,
  assembledCount,
}: DriveLocatorViewProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectableFiles = files.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
  const allSelectableChecked =
    selectableFiles.length > 0 && selectableFiles.every((f) => selectedIds.has(f.id));

  const toggleSelectAll = () => {
    if (allSelectableChecked) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableFiles.map((f) => f.id)));
    }
  };

  const selectedItems = files.filter((f) => selectedIds.has(f.id));

  const handleImportSelected = () => {
    if (selectedItems.length === 0) return;
    onImportFiles(selectedItems);
    setSelectedIds(new Set());
  };

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingOver) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onUploadLocalFiles(e.dataTransfer.files);
        }
      }}
    >
      {isDraggingOver && (
        <div className="rounded-lg border-2 border-dashed border-blue-600 bg-blue-50/90 px-6 py-5 text-center text-sm font-medium text-blue-900">
          Drop .zip archives or project files anywhere here to unpack and add them to the Mesh Assembler
        </div>
      )}

      {/* Header summary strip */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Locate Project Pieces &amp; ZIP Archives
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Scan Google Drive using customizable project keywords, open folders, or drop local{' '}
            <span className="font-mono text-slate-800">.zip</span> archives. Assumed metadata is
            automatically separated without deleting anything.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={localFileInputRef}
            type="file"
            multiple
            accept=".zip,application/zip,application/x-zip-compressed,.json,.js,.jsx,.ts,.tsx,.html,.css,.md,.txt,.py,.yaml,.yml,.toml,.csv,.svg,.xml,.sql,.sh"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => localFileInputRef.current?.click()}
            className="inline-flex w-full sm:w-auto min-h-[44px] md:min-h-0 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4 text-slate-500" />
            Import Local Files / .zip
          </button>
          {assembledCount > 0 && (
            <>
              <button
                type="button"
                onClick={onOpenClearModal}
                className="inline-flex w-full sm:w-auto min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-4 w-4" />
                Restart Project
              </button>
              <button
                type="button"
                onClick={onGoToAssembler}
                className="inline-flex w-full sm:w-auto min-h-[44px] md:min-h-0 items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Layers className="h-4 w-4" />
                Open Assembler ({assembledCount})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Generalized Project Profile & Keyword Config Bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 overflow-hidden">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              Project Preset:
            </span>
            <div className="flex w-full sm:w-auto overflow-x-auto rounded-md bg-slate-100 p-1 gap-1">
              {profiles.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => onSelectProfile(prof.id)}
                  className={`min-h-[40px] sm:min-h-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeProfile.id === prof.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {prof.name}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onApplyCustomKeywords();
            }}
            className="flex flex-col sm:flex-row flex-1 lg:max-w-md items-stretch sm:items-center gap-2"
          >
            <label htmlFor="profile-keywords-input" className="sr-only">
              Auto-locate keywords
            </label>
            <input
              id="profile-keywords-input"
              type="text"
              value={customKeywordsText}
              onChange={(e) => onCustomKeywordsTextChange(e.target.value)}
              placeholder="Keywords: automaton, mesh, automind..."
              className="min-w-0 flex-1 min-h-[44px] sm:min-h-[38px] rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[44px] sm:min-h-[38px] rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Scan Keywords
            </button>
          </form>
        </div>
      </section>

      {/* Google Drive Auth Gate if not connected */}
      {!isAuthenticated ? (
        <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-8">
          <div className="grid gap-6 sm:gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-3">
              <h2 className="text-lg font-semibold text-slate-900">
                Connect Google Drive to locate your project pieces
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sign in with your Google account to automatically search Drive for files and folders
                matching <span className="font-mono text-slate-900">automaton</span>,{' '}
                <span className="font-mono text-slate-900">mesh</span>, and{' '}
                <span className="font-mono text-slate-900">automind</span>. Google Docs, Sheets,
                JSON configs, and source files are exported directly into the Mesh Assembler.
              </p>
              <div className="pt-2 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                <GoogleSignInButton
                  onClick={onSignIn}
                  disabled={isLoggingIn}
                  label={isLoggingIn ? 'Connecting to Google Drive...' : 'Sign in with Google'}
                />
                <button
                  type="button"
                  onClick={onLoadReferenceTemplate}
                  className="min-h-[44px] rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Load Reference Template
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 border-t border-slate-200 pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
              <p className="text-xs font-medium text-slate-500">What happens after sign-in</p>
              <ol className="mt-3 space-y-2.5 text-sm text-slate-700">
                <li className="flex gap-2.5">
                  <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">01.</span>
                  <span>
                    Read-only scan locates Automaton Mesh and AutoMind files across Drive.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">02.</span>
                  <span>
                    Import individual files or entire folders into the interactive Mesh Assembler.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">03.</span>
                  <span>
                    Quantize weights and bundle the completed AutoMind app, with confirmation before
                    saving back to Drive.
                  </span>
                </li>
              </ol>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-200 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 min-w-0">
              {/* Segmented mode switch */}
              <div className="flex w-full sm:w-auto rounded-md bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => onModeChange('auto')}
                  className={`flex-1 sm:flex-none min-h-[42px] md:min-h-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    locatorMode === 'auto'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Auto-Located Matches
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('browse')}
                  className={`flex-1 sm:flex-none min-h-[42px] md:min-h-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    locatorMode === 'browse'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Browse All Drive
                </button>
              </div>

              {locatorMode === 'browse' && (
                <div className="flex w-full sm:w-auto max-w-full overflow-x-auto rounded-md bg-slate-100 p-1 gap-0.5">
                  {(['all', 'folders', 'archives', 'code', 'docs'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => onMimeFilterChange(f)}
                      className={`min-h-[40px] md:min-h-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        mimeFilter === f
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {f === 'all'
                        ? 'All'
                        : f === 'folders'
                        ? 'Folders'
                        : f === 'archives'
                        ? 'ZIP Archives'
                        : f === 'code'
                        ? 'Code & JSON'
                        : 'Docs'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {locatorMode === 'browse' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onExecuteSearch();
                  }}
                  className="flex w-full sm:w-auto items-center gap-2"
                >
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => onSearchTextChange(e.target.value)}
                      placeholder="Search Drive files..."
                      className="w-full sm:w-56 min-h-[44px] md:min-h-0 rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[44px] md:min-h-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Search
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="flex-1 sm:flex-none inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>

              <button
                type="button"
                onClick={handleImportSelected}
                disabled={selectedItems.length === 0 || isImporting}
                className="flex-1 sm:flex-none min-h-[44px] md:min-h-0 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
              >
                {isImporting
                  ? 'Importing...'
                  : selectedItems.length > 0
                  ? `Add ${selectedItems.length} to Assembler`
                  : 'Add Selected'}
              </button>
            </div>
          </div>

          {/* Folder breadcrumb when browsing inside folders */}
          {locatorMode === 'browse' && folderPath.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600">
              <button
                type="button"
                onClick={() => onNavigateBreadcrumb(-1)}
                className="min-h-[36px] px-1 font-medium text-slate-700 hover:text-blue-700 whitespace-nowrap"
              >
                My Drive
              </button>
              {folderPath.map((crumb, idx) => (
                <span key={crumb.id} className="inline-flex items-center gap-1.5">
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <button
                    type="button"
                    onClick={() => onNavigateBreadcrumb(idx)}
                    className={`min-h-[36px] px-1 hover:text-blue-700 whitespace-nowrap ${
                      idx === folderPath.length - 1 ? 'font-semibold text-slate-900' : ''
                    }`}
                  >
                    {crumb.name}
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Import progress or error banner */}
          {importProgress && (
            <div className="border-b border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800">
              {importProgress}
            </div>
          )}

          {error && (
            <div className="flex items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <span>{error}</span>
              <button
                type="button"
                onClick={onRefresh}
                className="text-xs font-semibold text-red-800 underline whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Mobile Stacked File List (< md) */}
          <div className="divide-y divide-slate-100 md:hidden">
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="p-4 space-y-2">
                  <div className="h-4 w-48 rounded bg-slate-200 animate-pulse" />
                  <div className="h-3 w-32 rounded bg-slate-100 animate-pulse" />
                </div>
              ))
            ) : files.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-slate-900">
                  {locatorMode === 'auto'
                    ? 'No files matching "Automaton Mesh" or "AutoMind" were found automatically.'
                    : 'No files match your current Drive filter.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  {locatorMode === 'auto' && (
                    <button
                      type="button"
                      onClick={() => onModeChange('browse')}
                      className="min-h-[44px] rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white"
                    >
                      Browse All Drive
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onLoadReferenceTemplate}
                    className="min-h-[44px] rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
                  >
                    Load Reference Template
                  </button>
                </div>
              </div>
            ) : (
              files.map((file) => {
                const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                const isZip = !isFolder && isZipFileItem(file);
                const isImported = importedIds.has(file.id) || importedArchiveIds.has(file.id);
                const isChecked = selectedIds.has(file.id);

                return (
                  <div key={file.id} className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      {!isFolder && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${file.name}`}
                          checked={isChecked}
                          onChange={() => toggleSelect(file.id)}
                          className="mt-0.5 h-5 w-5 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {isFolder ? (
                            <Folder className="h-4 w-4 text-amber-600 shrink-0" />
                          ) : isZip ? (
                            <Archive className="h-4 w-4 text-violet-700 shrink-0" />
                          ) : file.mimeType.includes('document') || file.name.endsWith('.md') ? (
                            <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                          ) : (
                            <FileCode2 className="h-4 w-4 text-blue-700 shrink-0" />
                          )}
                          <span className="truncate text-sm font-medium text-slate-900">
                            {file.name}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatMimeLabel(file.mimeType, file.name)}
                          {file.matchReason ? ` · ${file.matchReason}` : ''}
                          {!isFolder && file.size ? ` · ${formatBytes(file.size)}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isFolder ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenFolder({ id: file.id, name: file.name })}
                            className="flex-1 min-h-[44px] rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                          >
                            Open Folder
                          </button>
                          <button
                            type="button"
                            disabled={isImporting}
                            onClick={() => onImportFolderContents(file)}
                            className="flex-1 min-h-[44px] rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                          >
                            Import Folder
                          </button>
                        </>
                      ) : isImported ? (
                        <span className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-teal-700">
                          <Check className="h-4 w-4" />
                          {isZip ? 'ZIP Extracted' : 'In Assembler'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isImporting}
                          onClick={() => onImportFiles([file])}
                          className={`w-full min-h-[44px] rounded-md px-3 py-2 text-xs font-medium text-white disabled:opacity-50 ${
                            isZip ? 'bg-violet-700 hover:bg-violet-800' : 'bg-blue-700 hover:bg-blue-800'
                          }`}
                        >
                          {isZip ? 'Extract ZIP into Assembler' : 'Import Piece'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="w-10 px-4 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all files"
                      checked={allSelectableChecked}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                  </th>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Type &amp; Match</th>
                  <th className="px-3 py-2.5 text-right">Size</th>
                  <th className="px-3 py-2.5 text-right">Modified</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="h-11">
                      <td className="px-4 py-2.5">
                        <div className="h-4 w-4 rounded bg-slate-200 animate-pulse" />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="h-4 w-52 rounded bg-slate-200 animate-pulse" />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="h-3.5 w-32 rounded bg-slate-100 animate-pulse" />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="ml-auto h-3.5 w-14 rounded bg-slate-100 animate-pulse" />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="ml-auto h-3.5 w-20 rounded bg-slate-100 animate-pulse" />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="ml-auto h-6 w-20 rounded bg-slate-100 animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : files.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center">
                      <p className="text-sm font-medium text-slate-900">
                        {locatorMode === 'auto'
                          ? 'No files matching "Automaton Mesh" or "AutoMind" were found automatically.'
                          : 'No files match your current Drive filter.'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {locatorMode === 'auto'
                          ? 'Switch to Browse All Drive to locate files under a different name, upload local pieces, or load the Reference Template.'
                          : 'Try clearing the search query or navigating back to the root Drive folder.'}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                        {locatorMode === 'auto' && (
                          <button
                            type="button"
                            onClick={() => onModeChange('browse')}
                            className="rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            Browse All Drive
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onLoadReferenceTemplate}
                          className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          Load Reference Template
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  files.map((file) => {
                    const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                    const isZip = !isFolder && isZipFileItem(file);
                    const isImported = importedIds.has(file.id) || importedArchiveIds.has(file.id);
                    const isChecked = selectedIds.has(file.id);

                    return (
                      <tr
                        key={file.id}
                        className="h-11 transition-colors hover:bg-slate-50/90"
                      >
                        <td className="px-4 py-2">
                          {!isFolder && (
                            <input
                              type="checkbox"
                              aria-label={`Select ${file.name}`}
                              checked={isChecked}
                              onChange={() => toggleSelect(file.id)}
                              className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {isFolder ? (
                              <Folder className="h-4 w-4 text-amber-600 shrink-0" />
                            ) : isZip ? (
                              <Archive className="h-4 w-4 text-violet-700 shrink-0" />
                            ) : file.mimeType.includes('document') || file.name.endsWith('.md') ? (
                              <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                            ) : (
                              <FileCode2 className="h-4 w-4 text-blue-700 shrink-0" />
                            )}
                            {isFolder ? (
                              <button
                                type="button"
                                onClick={() => onOpenFolder({ id: file.id, name: file.name })}
                                className="truncate font-medium text-slate-900 hover:text-blue-700 hover:underline text-left"
                              >
                                {file.name}
                              </button>
                            ) : (
                              <span className="truncate font-medium text-slate-900">
                                {file.name}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-500 whitespace-nowrap">
                          <span>{formatMimeLabel(file.mimeType, file.name)}</span>
                          {file.matchReason && (
                            <>
                              <span aria-hidden="true" className="mx-1.5 text-slate-300">
                                ·
                              </span>
                              <span className="text-slate-700">{file.matchReason}</span>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                          {isFolder ? '—' : file.size ? formatBytes(file.size) : 'Workspace'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {formatDate(file.modifiedTime)}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          {isFolder ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenFolder({ id: file.id, name: file.name })}
                                className="text-xs font-medium text-slate-600 hover:text-slate-900"
                              >
                                Open
                              </button>
                              <span aria-hidden="true" className="text-slate-300">
                                /
                              </span>
                              <button
                                type="button"
                                disabled={isImporting}
                                onClick={() => onImportFolderContents(file)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                Import Folder
                              </button>
                            </div>
                          ) : isImported ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
                              <Check className="h-3.5 w-3.5" />
                              {isZip ? 'ZIP Extracted' : 'In Assembler'}
                            </span>
                          ) : isZip ? (
                            <button
                              type="button"
                              disabled={isImporting}
                              onClick={() => onImportFiles([file])}
                              className="inline-flex items-center gap-1 text-xs font-medium text-violet-700 hover:text-violet-900 disabled:opacity-50"
                            >
                              <Archive className="h-3.5 w-3.5" />
                              Extract ZIP
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isImporting}
                              onClick={() => onImportFiles([file])}
                              className="text-xs font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                            >
                              Import Piece
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
