import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  ArrowUpRight,
  BookmarkPlus,
  Code2,
  Cpu,
  Download,
  Eye,
  GitBranch,
  HardDriveUpload,
  LayoutGrid,
  Monitor,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AssembledApp,
  MeshEdge,
  MeshLayer,
  MeshPiece,
  PieceRole,
  ProjectProfile,
  SkippedArchiveEntry,
  SuggestedLayoutConfig,
  UniformizationReport,
} from '../types/automind';
import { LAYER_META, LAYER_ORDER } from '../utils/meshAssembler';
import { formatBytes } from '../utils/appQuantizer';
import { buildActualScreenPreview } from '../utils/screenPreviewer';
import { buildSuggestedAppHtml } from '../utils/autoAssembler';
import { LayoutEditorView } from './LayoutEditorView';
import { PreviewStage } from './PreviewStage';

interface MeshAssemblerViewProps {
  appName: string;
  onAppNameChange: (name: string) => void;
  activeProfile: ProjectProfile;
  pieces: MeshPiece[];
  skippedArchiveEntries: SkippedArchiveEntry[];
  assembled: AssembledApp;
  suggestedLayout: SuggestedLayoutConfig;
  uniformReport: UniformizationReport | null;
  canUndoUniform: boolean;
  lastSavedAt: string | null;
  activeGalleryName: string | null;
  isAuthenticated: boolean;
  onTogglePiece: (id: string) => void;
  onChangePieceLayer: (id: string, layer: MeshLayer) => void;
  onChangePieceRole: (id: string, role: PieceRole) => void;
  onSetAllMetadataIncluded: (included: boolean) => void;
  onUpdatePieceContent: (id: string, content: string) => void;
  onRemovePiece: (id: string) => void;
  onRemovePiecesBatch: (ids: string[]) => void;
  onAddCustomPiece: (name: string, layer: MeshLayer) => void;
  onAddCustomEdge: (fromId: string, toId: string) => void;
  onAutoLayout: () => void;
  onChangeSuggestedLayout: (layout: SuggestedLayoutConfig) => void;
  onResetSuggestedLayout: () => void;
  onCreateBlankScreen: (screenTitle: string) => void;
  onRunUniformFunction: () => void;
  onUndoUniformFunction: () => void;
  onOpenSaveModal: () => void;
  onOpenClearModal: () => void;
  onRequestSaveToDrive: (
    artifactType: 'assembled-html' | 'assembled-manifest' | 'workspace-snapshot',
    overrideHtml?: string
  ) => void;
  onUploadLocalFiles: (files: FileList) => void;
  onGoToLocator: () => void;
  onGoToTestRunner: () => void;
  onGoToQuantizer: () => void;
  onLoadReferenceTemplate: () => void;
}

export function MeshAssemblerView({
  appName,
  onAppNameChange,
  activeProfile,
  pieces,
  skippedArchiveEntries,
  assembled,
  suggestedLayout,
  uniformReport,
  canUndoUniform,
  lastSavedAt,
  activeGalleryName,
  isAuthenticated,
  onTogglePiece,
  onChangePieceLayer,
  onChangePieceRole,
  onSetAllMetadataIncluded,
  onUpdatePieceContent,
  onRemovePiece,
  onRemovePiecesBatch,
  onAddCustomPiece,
  onAddCustomEdge,
  onAutoLayout,
  onChangeSuggestedLayout,
  onResetSuggestedLayout,
  onCreateBlankScreen,
  onRunUniformFunction,
  onUndoUniformFunction,
  onOpenSaveModal,
  onOpenClearModal,
  onRequestSaveToDrive,
  onUploadLocalFiles,
  onGoToLocator,
  onGoToTestRunner,
  onGoToQuantizer,
  onLoadReferenceTemplate,
}: MeshAssemblerViewProps) {
  const screenPieces = useMemo(
    () => pieces.filter((p) => p.role === 'screen'),
    [pieces]
  );
  const corePieces = useMemo(
    () => pieces.filter((p) => p.role !== 'metadata'),
    [pieces]
  );
  const metadataPieces = useMemo(
    () => pieces.filter((p) => p.role === 'metadata'),
    [pieces]
  );

  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [massDeleteMode, setMassDeleteMode] = useState(false);
  const [deleteSelectedIds, setDeleteSelectedIds] = useState<Set<string>>(new Set());
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(
    screenPieces[0]?.id ?? pieces[0]?.id ?? null
  );
  const [selectedScreenId, setSelectedScreenId] = useState<string | null>(
    screenPieces[0]?.id ?? null
  );
  const [activeTab, setActiveTab] = useState<
    'suggested' | 'screens' | 'preview' | 'source' | 'manifest'
  >('suggested');
  const [manifestSubView, setManifestSubView] = useState<'manifest' | 'uniform'>('manifest');
  const [pieceBucket, setPieceBucket] = useState<'core' | 'metadata' | 'skipped'>('core');
  const [showMobileSvgGraph, setShowMobileSvgGraph] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [showAddPieceForm, setShowAddPieceForm] = useState(false);
  const [newPieceName, setNewPieceName] = useState('');
  const [newPieceLayer, setNewPieceLayer] = useState<MeshLayer>('mesh-core');
  const assemblerFileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep selected screen valid as pieces are added or removed
  useEffect(() => {
    if (screenPieces.length > 0 && !screenPieces.some((s) => s.id === selectedScreenId)) {
      setSelectedScreenId(screenPieces[0].id);
    }
  }, [screenPieces, selectedScreenId]);

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) ?? pieces[0] ?? null,
    [pieces, selectedPieceId]
  );

  const activeScreenPiece = useMemo(() => {
    if (selectedScreenId) {
      const match = pieces.find((p) => p.id === selectedScreenId);
      if (match) return match;
    }
    return screenPieces[0] ?? selectedPiece ?? null;
  }, [pieces, screenPieces, selectedScreenId, selectedPiece]);

  const actualScreenPreview = useMemo(() => {
    if (activeTab !== 'screens' || !activeScreenPiece) return null;
    return buildActualScreenPreview(activeScreenPiece, pieces);
  }, [activeTab, activeScreenPiece, pieces]);

  const suggestedAppHtml = useMemo(() => {
    if (activeTab !== 'suggested') return '';
    if (suggestedLayout.navItems.length === 0) return assembled.standaloneHtml;
    return buildSuggestedAppHtml(appName, suggestedLayout, pieces);
  }, [activeTab, appName, suggestedLayout, pieces, assembled.standaloneHtml]);

  const getExportSuggestedHtml = () => {
    if (suggestedLayout.navItems.length === 0) return assembled.standaloneHtml;
    return suggestedAppHtml || buildSuggestedAppHtml(appName, suggestedLayout, pieces);
  };

  const canvasHeight = useMemo(() => {
    if (corePieces.length === 0) return 260;
    const maxY = Math.max(...corePieces.map((p) => p.y), 200);
    return Math.max(280, maxY + 110);
  }, [corePieces]);

  const getLayerLabel = (layer: MeshLayer) =>
    activeProfile.layerLabels[layer] ?? LAYER_META[layer]?.label ?? layer;

  const handleNodeClick = (pieceId: string) => {
    if (linkSourceId) {
      if (linkSourceId !== pieceId) {
        onAddCustomEdge(linkSourceId, pieceId);
      }
      setLinkSourceId(null);
      return;
    }
    setSelectedPieceId(pieceId);
    const clicked = pieces.find((p) => p.id === pieceId);
    if (clicked?.role === 'screen') {
      setSelectedScreenId(clicked.id);
    }
  };

  const handleDownloadHtml = () => {
    const htmlOutput = getExportSuggestedHtml();
    const blob = new Blob([htmlOutput], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app'}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app';
    zip.file('index.html', getExportSuggestedHtml());
    zip.file('runtime-shell.html', assembled.standaloneHtml);
    zip.file('layout.config.json', JSON.stringify(suggestedLayout, null, 2));
    zip.file('automind.manifest.json', assembled.manifestJson);
    if (uniformReport) {
      zip.file('uniform-runtime.js', uniformReport.uniformModuleCode);
    }

    const modulesFolder = zip.folder('modules');
    if (modulesFolder) {
      for (const piece of assembled.pieces) {
        const layerFolder = modulesFolder.folder(piece.layer);
        layerFolder?.file(piece.normalizedPath ?? piece.name, piece.content);
      }
    }

    const separatedMeta = pieces.filter((p) => p.role === 'metadata' && !p.included);
    if (separatedMeta.length > 0) {
      const metaFolder = zip.folder('_separated_metadata');
      for (const piece of separatedMeta) {
        metaFolder?.file(piece.normalizedPath ?? piece.name, piece.content);
      }
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-bundle.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreatePiece = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPieceName.trim();
    if (!trimmed) return;
    onAddCustomPiece(trimmed, newPieceLayer);
    setNewPieceName('');
    setShowAddPieceForm(false);
  };

  const hiddenFileInput = (
    <input
      ref={assemblerFileInputRef}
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
  );

  if (pieces.length === 0) {
    return (
      <div className="space-y-6">
        {hiddenFileInput}
        <div className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Project &amp; Mesh Assembler
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Combine files or <span className="font-mono text-slate-800">.zip</span> archives,
            separate assumed metadata without losing anything, preview actual screens, and run the
            Uniform Function.
          </p>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white px-4 py-10 sm:px-6 sm:py-14 text-center">
          <p className="text-base font-semibold text-slate-900">No pieces loaded into the assembler</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Import files or .zip archives from Google Drive or your device, or load the Reference
            Template to test actual screen previews, metadata separation, and quantization.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onGoToLocator}
              className="min-h-[44px] w-full sm:w-auto rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Open Drive Locator
            </button>
            <button
              type="button"
              onClick={() => assemblerFileInputRef.current?.click()}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4 text-slate-500" />
              Import Local .zip / Files
            </button>
            <button
              type="button"
              onClick={onLoadReferenceTemplate}
              className="min-h-[44px] w-full sm:w-auto rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Load Reference Template
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (isEditingLayout) {
    return (
      <LayoutEditorView
        appName={appName}
        pieces={pieces}
        layout={suggestedLayout}
        onChangeLayout={onChangeSuggestedLayout}
        onResetToSuggested={onResetSuggestedLayout}
        onCreateBlankScreen={onCreateBlankScreen}
        onBackToAssembler={() => {
          setIsEditingLayout(false);
          setActiveTab('suggested');
        }}
      />
    );
  }

  const visibleBucketPieces = pieceBucket === 'metadata' ? metadataPieces : corePieces;
  const formattedSavedTime = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  return (
    <div className="space-y-6">
      {hiddenFileInput}

      {/* Header & Primary Controls */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="app-name-input" className="sr-only">
              Assembled App Name
            </label>
            <input
              id="app-name-input"
              type="text"
              value={appName}
              onChange={(e) => onAppNameChange(e.target.value)}
              className="w-full sm:w-auto max-w-full min-h-[44px] rounded-md border border-slate-300 bg-white px-3 py-1.5 font-display text-lg sm:text-xl font-semibold tracking-tight text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {assembled.pieces.length} active · {screenPieces.length} screens ·{' '}
              {metadataPieces.length} assumed metadata · {formatBytes(assembled.totalBytes)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span>
              {activeGalleryName
                ? `Gallery: ${activeGalleryName}`
                : formattedSavedTime
                ? `Auto-saved at ${formattedSavedTime}`
                : 'Workspace auto-saves in this browser'}
            </span>
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => onRequestSaveToDrive('workspace-snapshot')}
                className="inline-flex min-h-[36px] sm:min-h-0 items-center font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Back Up to Drive
              </button>
            )}
            <button
              type="button"
              onClick={onOpenClearModal}
              className="inline-flex min-h-[36px] sm:min-h-0 items-center font-medium text-slate-500 hover:text-red-600 whitespace-nowrap"
            >
              Clear Workspace
            </button>
          </div>

          {uniformReport && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-teal-800">
              <span className="font-medium">
                Uniform function active: {uniformReport.normalizedCount} normalized ·{' '}
                {uniformReport.duplicatesMuted} duplicate
                {uniformReport.duplicatesMuted === 1 ? '' : 's'} muted ·{' '}
                {uniformReport.metadataSeparatedCount} metadata separated ·{' '}
                {uniformReport.uniformHooksBound} uniform hooks bound
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('manifest');
                  setManifestSubView('uniform');
                }}
                className="font-semibold underline hover:text-teal-950"
              >
                View uniform-runtime.js
              </button>
              {canUndoUniform && (
                <button
                  type="button"
                  onClick={onUndoUniformFunction}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  <RotateCcw className="h-3 w-3" />
                  Undo
                </button>
              )}
            </div>
          )}

          {assembled.mountVerification && (
            <div
              className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-xs ${
                assembled.mountVerification.operationalStatus === 'operational'
                  ? 'border-teal-200 bg-teal-50/70 text-teal-900'
                  : assembled.mountVerification.operationalStatus === 'interface-only'
                  ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                  : 'border-red-200 bg-red-50/80 text-red-900'
              }`}
            >
              <span className="font-mono font-semibold uppercase">
                {assembled.mountVerification.operationalStatus === 'operational'
                  ? 'OPERATIONAL APP'
                  : assembled.mountVerification.operationalStatus === 'interface-only'
                  ? 'INTERFACE-ONLY SHELL'
                  : 'INCOMPLETE MOUNT'}
              </span>
              <span>·</span>
              <span>{assembled.mountVerification.summary}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full xl:w-auto shrink-0">
          <button
            type="button"
            onClick={onGoToTestRunner}
            className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            Run &amp; Test App
          </button>
          <button
            type="button"
            onClick={onOpenSaveModal}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save to Gallery
          </button>
          <button
            type="button"
            onClick={() => setIsEditingLayout(true)}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-blue-700 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100 whitespace-nowrap shrink-0"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit Layout &amp; Links
          </button>
          <button
            type="button"
            onClick={onRunUniformFunction}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-teal-700" />
            Uniform Function
          </button>
          <button
            type="button"
            onClick={() => assemblerFileInputRef.current?.click()}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            Import .zip / Files
          </button>
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export HTML
          </button>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Archive className="h-3.5 w-3.5" />
            Export ZIP
          </button>
          {isAuthenticated && (
            <button
              type="button"
              onClick={() =>
                onRequestSaveToDrive(
                  'assembled-html',
                  suggestedLayout.navItems.length > 0 ? getExportSuggestedHtml() : undefined
                )
              }
              className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <HardDriveUpload className="h-3.5 w-3.5 text-blue-700" />
              Save to Drive
            </button>
          )}
          <button
            type="button"
            onClick={onGoToQuantizer}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Cpu className="h-3.5 w-3.5 text-blue-700" />
            Quantize App
          </button>
          <button
            type="button"
            onClick={onOpenClearModal}
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restart Project
          </button>
        </div>
      </div>

      {/* Main Split Workspace: On mobile, stack the Preview Screens ON TOP of the Piece Triage Menu */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Live Preview Screens / Source Editor / Manifest (FIRST on mobile, right on desktop) */}
        <section className="order-1 xl:order-2 rounded-lg border border-slate-200 bg-white xl:col-span-7 flex flex-col min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5 sm:px-4">
            <div className="flex w-full sm:w-auto overflow-x-auto rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('suggested')}
                className={`inline-flex flex-1 sm:flex-none min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'suggested'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                {suggestedLayout.isCustomized ? 'Custom App' : 'Suggested App'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('screens')}
                className={`inline-flex flex-1 sm:flex-none min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'screens'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Single Screen ({screenPieces.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`inline-flex flex-1 sm:flex-none min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Signal Shell
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('source')}
                className={`inline-flex flex-1 sm:flex-none min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'source'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Source
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manifest')}
                className={`flex-1 sm:flex-none min-h-[42px] sm:min-h-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'manifest'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Manifest
              </button>
            </div>

            {activeTab === 'manifest' && isAuthenticated && (
              <button
                type="button"
                onClick={() => onRequestSaveToDrive('assembled-manifest')}
                className="min-h-[40px] sm:min-h-[36px] text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
              >
                Save Manifest to Drive
              </button>
            )}
          </div>

          <div className="flex-1 flex flex-col min-h-[360px]">
            {activeTab === 'suggested' && (
              <div className="flex flex-col flex-1">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 border-b border-slate-200 bg-blue-50/60 px-3.5 py-2 sm:px-4">
                  <div className="min-w-0 text-xs text-slate-700">
                    <span className="font-semibold text-blue-900">
                      {suggestedLayout.isCustomized
                        ? 'Customized Layout: '
                        : 'Auto-Assembled Suggestion: '}
                    </span>
                    {suggestedLayout.isCustomized
                      ? `${suggestedLayout.navItems.filter((n) => n.visibleInNav).length} front nav links · ${suggestedLayout.screenLinks.length} jump links`
                      : suggestedLayout.summary}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsEditingLayout(true)}
                      className="inline-flex flex-1 sm:flex-none min-h-[40px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      Edit Layout &amp; Links
                    </button>
                    {suggestedLayout.isCustomized && (
                      <button
                        type="button"
                        onClick={onResetSuggestedLayout}
                        className="inline-flex min-h-[40px] sm:min-h-[32px] items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                        Re-Suggest
                      </button>
                    )}
                  </div>
                </div>

                <PreviewStage
                  iframeKey={`suggested-${suggestedLayout.navStyle}-${suggestedLayout.navItems.length}-${suggestedLayout.screenLinks.length}-${suggestedLayout.generatedAt}`}
                  title="Auto-Assembled Multi-Screen App Preview"
                  srcDoc={suggestedAppHtml}
                  metaText={`${suggestedLayout.navItems.filter((n) => n.visibleInNav).length} screens linked`}
                />
              </div>
            )}

            {activeTab === 'screens' && (
              <div className="flex flex-col flex-1">
                {/* Screen picker strip */}
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2 sm:px-4">
                  <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
                    <label
                      htmlFor="actual-screen-select"
                      className="text-xs font-medium text-slate-600 whitespace-nowrap"
                    >
                      Screen:
                    </label>
                    <select
                      id="actual-screen-select"
                      value={activeScreenPiece?.id ?? ''}
                      onChange={(e) => {
                        setSelectedScreenId(e.target.value);
                        setSelectedPieceId(e.target.value);
                      }}
                      className="min-w-0 flex-1 sm:flex-none sm:max-w-sm min-h-[40px] sm:min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-base sm:text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                    >
                      {screenPieces.length > 0 && (
                        <optgroup label="Detected UI Screens">
                          {screenPieces.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Other Files (Preview / Inspect)">
                        {pieces
                          .filter((p) => p.role !== 'screen')
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </div>
                  {actualScreenPreview && (
                    <span className="text-xs text-slate-500 truncate">
                      {actualScreenPreview.note}
                    </span>
                  )}
                </div>

                {actualScreenPreview ? (
                  <PreviewStage
                    iframeKey={`${activeScreenPiece?.id}-${activeScreenPiece?.byteSize}`}
                    title={`Actual Screen Preview — ${activeScreenPiece?.name ?? 'Screen'}`}
                    srcDoc={actualScreenPreview.html}
                    metaText={activeScreenPiece?.name ?? 'Screen'}
                  />
                ) : (
                  <div className="py-16 px-4 text-center text-sm text-slate-500">
                    Select any HTML, TSX, JSX, SVG, or Markdown file to preview its rendered screen.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'preview' && (
              <PreviewStage
                iframeKey={`signal-${assembled.pieces.length}-${assembled.totalBytes}`}
                title="Live Assembled Application Preview"
                srcDoc={assembled.standaloneHtml}
                metaText="Interactive Signal Shell"
              />
            )}

            {activeTab === 'source' && selectedPiece && (
              <div className="flex h-[52vh] min-h-[360px] max-h-[520px] sm:h-[520px] sm:max-h-none flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3.5 py-2 sm:px-4 text-xs text-slate-600">
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-slate-900 break-all">
                      {selectedPiece.name}
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>
                      {selectedPiece.role === 'metadata'
                        ? `Assumed metadata (${selectedPiece.metadataReason ?? 'scaffolding'})`
                        : selectedPiece.role === 'screen'
                        ? `Screen · ${getLayerLabel(selectedPiece.layer)}`
                        : `Core · ${getLayerLabel(selectedPiece.layer)}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selectedPiece.role === 'metadata' ? (
                      <button
                        type="button"
                        onClick={() => onChangePieceRole(selectedPiece.id, 'core')}
                        className="inline-flex min-h-[36px] sm:min-h-0 items-center font-medium text-blue-700 hover:underline whitespace-nowrap"
                      >
                        Promote to Core
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onChangePieceRole(selectedPiece.id, 'metadata')}
                        className="inline-flex min-h-[36px] sm:min-h-0 items-center font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                      >
                        Move to Metadata
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  value={selectedPiece.content}
                  onChange={(e) => onUpdatePieceContent(selectedPiece.id, e.target.value)}
                  spellCheck={false}
                  aria-label={`Source editor for ${selectedPiece.name}`}
                  className="flex-1 w-full resize-none bg-slate-950 p-3.5 sm:p-4 font-mono text-sm sm:text-xs leading-relaxed text-slate-100 focus:outline-none rounded-b-lg"
                />
              </div>
            )}

            {activeTab === 'manifest' && (
              <div className="flex h-[52vh] min-h-[360px] max-h-[520px] sm:h-[520px] sm:max-h-none flex-col">
                {uniformReport && (
                  <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3.5 py-2 sm:px-4">
                    <button
                      type="button"
                      onClick={() => setManifestSubView('manifest')}
                      className={`min-h-[38px] sm:min-h-0 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                        manifestSubView === 'manifest'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      automind.manifest.json
                    </button>
                    <button
                      type="button"
                      onClick={() => setManifestSubView('uniform')}
                      className={`min-h-[38px] sm:min-h-0 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                        manifestSubView === 'uniform'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      uniform-runtime.js
                    </button>
                  </div>
                )}
                <pre className="flex-1 overflow-auto bg-slate-950 p-3.5 sm:p-4 font-mono text-xs leading-relaxed text-slate-100 rounded-b-lg">
                  {manifestSubView === 'uniform' && uniformReport
                    ? uniformReport.uniformModuleCode
                    : assembled.manifestJson}
                </pre>
              </div>
            )}
          </div>
        </section>

        {/* Piece Triage & Assumed Metadata Separator Menu (SECOND on mobile, left on desktop) */}
        <section className="order-2 xl:order-1 rounded-lg border border-slate-200 bg-white xl:col-span-5 flex flex-col min-w-0 overflow-hidden">
          <div className="border-b border-slate-200 px-3.5 py-3 sm:px-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                ZIP &amp; Drive Pieces ({pieces.length})
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMassDeleteMode((v) => !v);
                    setDeleteSelectedIds(new Set());
                  }}
                  className={`inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    massDeleteMode
                      ? 'border-red-600 bg-red-50 text-red-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-red-200 hover:text-red-700'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {massDeleteMode ? 'Done' : 'Mass Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddPieceForm((v) => !v)}
                  className="inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1 rounded-md px-2 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Piece
                </button>
              </div>
            </div>

            {/* Lossless Bucket Tabs: Core & Screens | Assumed Metadata | Archive Ledger */}
            <div className="flex w-full overflow-x-auto rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setPieceBucket('core');
                  setDeleteSelectedIds(new Set());
                }}
                className={`flex-1 min-h-[42px] sm:min-h-[36px] rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  pieceBucket === 'core'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Core &amp; Screens ({corePieces.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPieceBucket('metadata');
                  setDeleteSelectedIds(new Set());
                }}
                className={`flex-1 min-h-[42px] sm:min-h-[36px] rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  pieceBucket === 'metadata'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Assumed Metadata ({metadataPieces.length})
              </button>
              {skippedArchiveEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPieceBucket('skipped')}
                  className={`flex-1 min-h-[42px] sm:min-h-[36px] rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    pieceBucket === 'skipped'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Archive Log ({skippedArchiveEntries.length})
                </button>
              )}
            </div>
          </div>

          {massDeleteMode && pieceBucket !== 'skipped' && (
            <div className="border-b border-red-200 bg-red-50/70 px-3.5 py-3 sm:px-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
                <span className="font-semibold">
                  Mass Delete Mode — select pieces below or use quick actions:
                </span>
                <span className="font-mono tabular-nums">
                  {deleteSelectedIds.size} selected
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setDeleteSelectedIds(new Set(visibleBucketPieces.map((p) => p.id)))
                  }
                  className="min-h-[36px] sm:min-h-[30px] rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Select All ({visibleBucketPieces.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDeleteSelectedIds(
                      new Set(visibleBucketPieces.filter((p) => !p.included).map((p) => p.id))
                    )
                  }
                  className="min-h-[36px] sm:min-h-[30px] rounded border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Select Unchecked ({visibleBucketPieces.filter((p) => !p.included).length})
                </button>
                {deleteSelectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setDeleteSelectedIds(new Set())}
                    className="min-h-[36px] sm:min-h-[30px] rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    None
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={deleteSelectedIds.size === 0}
                  onClick={() => {
                    onRemovePiecesBatch(Array.from(deleteSelectedIds));
                    setDeleteSelectedIds(new Set());
                  }}
                  className="inline-flex min-h-[42px] sm:min-h-[34px] items-center justify-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Selected ({deleteSelectedIds.size})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMassDeleteMode(false);
                    setDeleteSelectedIds(new Set());
                    onOpenClearModal();
                  }}
                  className="inline-flex min-h-[42px] sm:min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Delete All &amp; Restart
                </button>
              </div>
            </div>
          )}

          {showAddPieceForm && (
            <form
              onSubmit={handleCreatePiece}
              className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-3 sm:px-4"
            >
              <input
                type="text"
                value={newPieceName}
                onChange={(e) => setNewPieceName(e.target.value)}
                placeholder="e.g. DashboardScreen.tsx"
                className="min-w-0 flex-1 min-h-[44px] sm:min-h-0 rounded-md border border-slate-300 bg-white px-3 py-2 sm:px-2.5 sm:py-1.5 text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <select
                value={newPieceLayer}
                onChange={(e) => setNewPieceLayer(e.target.value as MeshLayer)}
                className="min-h-[44px] sm:min-h-0 rounded-md border border-slate-300 bg-white px-2.5 py-2 sm:px-2 sm:py-1.5 text-base sm:text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                {LAYER_ORDER.map((l) => (
                  <option key={l} value={l}>
                    {getLayerLabel(l)}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-0 rounded-md bg-blue-700 px-3 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                Create
              </button>
            </form>
          )}

          {/* Contextual explainer bar for Assumed Metadata */}
          {pieceBucket === 'metadata' && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
              <span>
                Separated automatically so configs &amp; lockfiles stay out of your app until you
                inspect them. Nothing is deleted.
              </span>
              {metadataPieces.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSetAllMetadataIncluded(true)}
                    className="font-semibold underline hover:text-amber-950"
                  >
                    Include All
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onSetAllMetadataIncluded(false)}
                    className="font-semibold underline hover:text-amber-950"
                  >
                    Exclude All
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Skipped Binary / System Archive Ledger */}
          {pieceBucket === 'skipped' ? (
            <div className="overflow-y-auto max-h-[500px] divide-y divide-slate-100">
              <div className="bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                Every binary, dependency folder, or OS system entry found inside your ZIP files is
                logged here for full visibility.
              </div>
              {skippedArchiveEntries.map((entry) => (
                <div key={entry.id} className="px-4 py-2.5 space-y-0.5">
                  <div className="truncate font-mono text-xs font-medium text-slate-800">
                    {entry.path}
                  </div>
                  <div className="text-xs text-slate-500">
                    {entry.archiveName} · {entry.detail}
                    {entry.size > 0 ? ` · ${formatBytes(entry.size)}` : ''}
                  </div>
                </div>
              ))}
            </div>
          ) : visibleBucketPieces.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              {pieceBucket === 'metadata'
                ? 'No assumed metadata files (package.json, lockfiles, configs, READMEs) were detected in your current pieces.'
                : 'No core or screen pieces yet. Check Assumed Metadata if a file was separated there.'}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-y-auto max-h-[500px]">
              {visibleBucketPieces.map((piece) => {
                const isSelected = selectedPiece?.id === piece.id;
                const isMarkedForDelete = deleteSelectedIds.has(piece.id);
                const toggleDeleteMark = () => {
                  setDeleteSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(piece.id)) next.delete(piece.id);
                    else next.add(piece.id);
                    return next;
                  });
                };

                return (
                  <li
                    key={piece.id}
                    className={`px-3.5 py-3 sm:px-4 transition-colors ${
                      massDeleteMode && isMarkedForDelete
                        ? 'bg-red-50/80'
                        : isSelected
                        ? 'bg-blue-50/60'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={massDeleteMode ? isMarkedForDelete : piece.included}
                          onChange={() =>
                            massDeleteMode ? toggleDeleteMark() : onTogglePiece(piece.id)
                          }
                          aria-label={
                            massDeleteMode
                              ? `Select ${piece.name} to delete`
                              : `Include ${piece.name}`
                          }
                          className={`mt-1 h-5 w-5 sm:h-4 sm:w-4 rounded border-slate-300 shrink-0 ${
                            massDeleteMode
                              ? 'text-red-600 focus:ring-red-600'
                              : 'text-blue-700 focus:ring-blue-600'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (massDeleteMode) {
                              toggleDeleteMark();
                              return;
                            }
                            setSelectedPieceId(piece.id);
                            if (piece.role === 'screen') {
                              setSelectedScreenId(piece.id);
                              setActiveTab('screens');
                            } else {
                              setActiveTab('source');
                            }
                          }}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="truncate text-sm font-medium text-slate-900">
                            {piece.name}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums break-words">
                            {piece.role === 'screen'
                              ? 'Screen'
                              : piece.role === 'metadata'
                              ? piece.metadataReason ?? 'Assumed metadata'
                              : piece.archiveOrigin
                              ? `ZIP (${piece.archiveOrigin})`
                              : piece.source === 'drive'
                              ? 'Drive'
                              : 'Local'}{' '}
                            · {formatBytes(piece.byteSize)}
                            {piece.isDuplicateOf ? ` · duplicate of ${piece.isDuplicateOf}` : ''}
                          </div>
                        </button>
                      </div>

                      {!massDeleteMode && (
                        <div className="flex items-center justify-end gap-1.5 pl-7 sm:pl-0 shrink-0">
                          {piece.role === 'metadata' ? (
                            <button
                              type="button"
                              onClick={() => onChangePieceRole(piece.id, 'core')}
                              title="Promote to Core App"
                              className="inline-flex min-h-[42px] sm:min-h-[34px] items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              Promote
                            </button>
                          ) : (
                            <select
                              aria-label={`Layer for ${piece.name}`}
                              value={piece.layer}
                              onChange={(e) =>
                                onChangePieceLayer(piece.id, e.target.value as MeshLayer)
                              }
                              className="min-h-[42px] sm:min-h-[34px] rounded border border-slate-200 bg-white px-2.5 py-1 text-base sm:text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                            >
                              {LAYER_ORDER.map((l) => (
                                <option key={l} value={l}>
                                  {LAYER_META[l].shortLabel}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            onClick={() => onRemovePiece(piece.id)}
                            aria-label={`Remove ${piece.name}`}
                            className="flex min-h-[42px] min-w-[42px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded border border-slate-200 sm:border-transparent text-slate-500 sm:text-slate-400 hover:bg-slate-100 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Dependency Graph Section (stacked cleanly below preview/triage on phones, full canvas on desktop) */}
      <section className="rounded-lg border border-slate-200 bg-white min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-3.5 py-3 sm:px-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">
              Dependency Graph &amp; Layer Ownership
            </h2>
            <p className="text-xs text-slate-500">
              {linkSourceId
                ? 'Select a destination node to wire a custom directed dependency link.'
                : 'Shows which layer each active core/screen piece belongs to and how modules reference each other.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowMobileSvgGraph((v) => !v)}
              className="md:hidden flex-1 sm:flex-none inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {showMobileSvgGraph ? 'Stacked Map' : 'Graph Canvas'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (linkSourceId) {
                  setLinkSourceId(null);
                } else if (selectedPiece) {
                  setLinkSourceId(selectedPiece.id);
                }
              }}
              className={`flex-1 sm:flex-none inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                linkSourceId
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              {linkSourceId ? 'Cancel Link' : 'Wire Link'}
            </button>
            <button
              type="button"
              onClick={onAutoLayout}
              className="hidden md:inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Auto-Layout
            </button>
          </div>
        </div>

        {/* Mobile Vertical Dependency Map */}
        {!showMobileSvgGraph && (
          <div className="divide-y divide-slate-200 md:hidden">
            {LAYER_ORDER.map((layer) => {
              const layerPieces = corePieces.filter((p) => p.layer === layer);
              if (layerPieces.length === 0) return null;
              return (
                <div key={layer} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {getLayerLabel(layer)}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-500">
                      {layerPieces.length} {layerPieces.length === 1 ? 'piece' : 'pieces'}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {layerPieces.map((piece) => {
                      const outgoing = assembled.edges.filter((e) => e.fromId === piece.id);
                      const incoming = assembled.edges.filter((e) => e.toId === piece.id);
                      const isSelected = selectedPiece?.id === piece.id;
                      return (
                        <button
                          key={piece.id}
                          type="button"
                          onClick={() => handleNodeClick(piece.id)}
                          className={`w-full rounded-md border p-3 text-left transition-colors ${
                            linkSourceId === piece.id
                              ? 'border-teal-600 bg-teal-50/50'
                              : isSelected
                              ? 'border-blue-600 bg-blue-50/60'
                              : 'border-slate-200 bg-slate-50/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">
                              {piece.name}
                            </span>
                            <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0">
                              {formatBytes(piece.byteSize)}
                            </span>
                          </div>
                          {(outgoing.length > 0 || incoming.length > 0) && (
                            <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                              {outgoing.slice(0, 2).map((e) => {
                                const target = pieces.find((p) => p.id === e.toId);
                                return (
                                  <div key={e.id} className="truncate font-mono text-[11px]">
                                    → {target?.name ?? 'module'} ({e.label})
                                  </div>
                                );
                              })}
                              {incoming.slice(0, 2).map((e) => {
                                const src = pieces.find((p) => p.id === e.fromId);
                                return (
                                  <div
                                    key={e.id}
                                    className="truncate font-mono text-[11px] text-slate-500"
                                  >
                                    ← from {src?.name ?? 'module'}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Desktop (and optional mobile toggle) Interactive SVG Graph */}
        <div
          className={`${showMobileSvgGraph ? 'block' : 'hidden md:block'} overflow-x-auto bg-slate-50/60`}
        >
          <svg
            viewBox={`0 0 1120 ${canvasHeight}`}
            className="min-w-[880px] w-full block"
            role="img"
            aria-label="Project module dependency topology graph"
          >
            <defs>
              <marker
                id="mesh-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
              </marker>
            </defs>

            {LAYER_ORDER.map((layer) => {
              const meta = LAYER_META[layer];
              return (
                <g key={layer}>
                  <line
                    x1={meta.columnX - 18}
                    y1={16}
                    x2={meta.columnX - 18}
                    y2={canvasHeight - 16}
                    stroke="#e2e8f0"
                    strokeDasharray="3 4"
                  />
                  <text x={meta.columnX} y={34} fontSize="11" fontWeight="600" fill="#475569">
                    {getLayerLabel(layer)}
                  </text>
                </g>
              );
            })}

            {assembled.edges.map((edge: MeshEdge) => {
              const from = corePieces.find((p) => p.id === edge.fromId);
              const to = corePieces.find((p) => p.id === edge.toId);
              if (!from || !to) return null;
              const startX = from.x + 168;
              const startY = from.y + 32;
              const endX = to.x;
              const endY = to.y + 32;
              const midX = (startX + endX) / 2;
              const pathD = `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`;

              return (
                <g key={edge.id}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={edge.inferred ? '#94a3b8' : '#1d4ed8'}
                    strokeWidth={edge.inferred ? 1.4 : 2}
                    markerEnd="url(#mesh-arrow)"
                  />
                </g>
              );
            })}

            {corePieces.map((piece) => {
              const isSelected = selectedPiece?.id === piece.id;
              const isLinkOrigin = linkSourceId === piece.id;
              const accent = (LAYER_META[piece.layer] ?? LAYER_META['automind-engine']).accent;
              const displayName =
                piece.name.length > 22 ? `${piece.name.slice(0, 20)}...` : piece.name;

              return (
                <g
                  key={piece.id}
                  transform={`translate(${piece.x}, ${piece.y})`}
                  onClick={() => handleNodeClick(piece.id)}
                  className="cursor-pointer"
                  opacity={piece.included ? 1 : 0.45}
                >
                  <rect
                    width={168}
                    height={64}
                    rx={6}
                    fill="#ffffff"
                    stroke={isLinkOrigin ? '#0f766e' : isSelected ? '#1d4ed8' : '#cbd5e1'}
                    strokeWidth={isSelected || isLinkOrigin ? 2 : 1}
                  />
                  <rect width={168} height={4} rx={2} fill={accent} />
                  <text x={12} y={28} fontSize="12" fontWeight="600" fill="#0f172a">
                    {displayName}
                  </text>
                  <text
                    x={12}
                    y={47}
                    fontSize="10.5"
                    fill="#64748b"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {piece.role === 'screen' ? 'Screen' : 'Core'} · {formatBytes(piece.byteSize)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>
    </div>
  );
}
