import { useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  Code2,
  Cpu,
  Download,
  Eye,
  GitBranch,
  HardDriveUpload,
  LayoutGrid,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AssembledApp, MeshEdge, MeshLayer, MeshPiece } from '../types/automind';
import { LAYER_META, LAYER_ORDER } from '../utils/meshAssembler';
import { formatBytes } from '../utils/appQuantizer';

interface MeshAssemblerViewProps {
  appName: string;
  onAppNameChange: (name: string) => void;
  pieces: MeshPiece[];
  assembled: AssembledApp;
  isAuthenticated: boolean;
  onTogglePiece: (id: string) => void;
  onChangePieceLayer: (id: string, layer: MeshLayer) => void;
  onUpdatePieceContent: (id: string, content: string) => void;
  onRemovePiece: (id: string) => void;
  onAddCustomPiece: (name: string, layer: MeshLayer) => void;
  onAddCustomEdge: (fromId: string, toId: string) => void;
  onAutoLayout: () => void;
  onRequestSaveToDrive: (artifactType: 'assembled-html' | 'assembled-manifest') => void;
  onUploadLocalFiles: (files: FileList) => void;
  onGoToLocator: () => void;
  onGoToQuantizer: () => void;
  onLoadReferenceTemplate: () => void;
}

export function MeshAssemblerView({
  appName,
  onAppNameChange,
  pieces,
  assembled,
  isAuthenticated,
  onTogglePiece,
  onChangePieceLayer,
  onUpdatePieceContent,
  onRemovePiece,
  onAddCustomPiece,
  onAddCustomEdge,
  onAutoLayout,
  onRequestSaveToDrive,
  onUploadLocalFiles,
  onGoToLocator,
  onGoToQuantizer,
  onLoadReferenceTemplate,
}: MeshAssemblerViewProps) {
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(pieces[0]?.id ?? null);
  const [activeTab, setActiveTab] = useState<'preview' | 'source' | 'manifest'>('preview');
  const [showMobileSvgGraph, setShowMobileSvgGraph] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [showAddPieceForm, setShowAddPieceForm] = useState(false);
  const [newPieceName, setNewPieceName] = useState('');
  const [newPieceLayer, setNewPieceLayer] = useState<MeshLayer>('mesh-core');
  const assemblerFileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) ?? pieces[0] ?? null,
    [pieces, selectedPieceId]
  );

  const canvasHeight = useMemo(() => {
    if (pieces.length === 0) return 300;
    const maxY = Math.max(...pieces.map((p) => p.y), 220);
    return Math.max(320, maxY + 110);
  }, [pieces]);

  const handleNodeClick = (pieceId: string) => {
    if (linkSourceId) {
      if (linkSourceId !== pieceId) {
        onAddCustomEdge(linkSourceId, pieceId);
      }
      setLinkSourceId(null);
      return;
    }
    setSelectedPieceId(pieceId);
  };

  const handleDownloadHtml = () => {
    const blob = new Blob([assembled.standaloneHtml], { type: 'text/html;charset=utf-8' });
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
    zip.file('index.html', assembled.standaloneHtml);
    zip.file('automind.manifest.json', assembled.manifestJson);

    const modulesFolder = zip.folder('modules');
    if (modulesFolder) {
      for (const piece of assembled.pieces) {
        const layerFolder = modulesFolder.folder(piece.layer);
        layerFolder?.file(piece.name, piece.content);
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
            Automaton Mesh Assembler
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Combine your located Automaton Mesh and AutoMind files or{' '}
            <span className="font-mono text-slate-800">.zip</span> archives into a single coherent,
            runnable AutoMind application.
          </p>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white px-6 py-14 text-center">
          <p className="text-base font-semibold text-slate-900">No pieces loaded into the assembler</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Import Automaton Mesh or AutoMind pieces from Google Drive, unpack a local .zip archive,
            or load the Reference Template to test assembly and quantization right away.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToLocator}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Open Drive Locator
            </button>
            <button
              type="button"
              onClick={() => assemblerFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4 text-slate-500" />
              Import Local .zip / Files
            </button>
            <button
              type="button"
              onClick={onLoadReferenceTemplate}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Load Reference Template
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {hiddenFileInput}
      {/* Header & Primary Export Controls */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="app-name-input" className="sr-only">
              Assembled App Name
            </label>
            <input
              id="app-name-input"
              type="text"
              value={appName}
              onChange={(e) => onAppNameChange(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-display text-xl font-semibold tracking-tight text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {assembled.pieces.length} active pieces · {assembled.edges.length} mesh links ·{' '}
              {formatBytes(assembled.totalBytes)}
            </span>
          </div>
          {assembled.diagnostics.length > 0 && (
            <div className="space-y-1">
              {assembled.diagnostics.map((d, idx) => (
                <p
                  key={idx}
                  className={`text-xs ${
                    d.severity === 'error'
                      ? 'text-red-700'
                      : d.severity === 'warning'
                      ? 'text-amber-700'
                      : 'text-slate-600'
                  }`}
                >
                  {d.message}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => assemblerFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            Import .zip / Files
          </button>
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export HTML
          </button>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Archive className="h-3.5 w-3.5" />
            Export ZIP
          </button>
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => onRequestSaveToDrive('assembled-html')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <HardDriveUpload className="h-3.5 w-3.5 text-blue-700" />
              Save to Drive
            </button>
          )}
          <button
            type="button"
            onClick={onGoToQuantizer}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Cpu className="h-3.5 w-3.5" />
            Quantize App
          </button>
        </div>
      </div>

      {/* Interactive Automaton Mesh Dependency Graph */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Automaton Mesh Dependency Graph
            </h2>
            <p className="text-xs text-slate-500">
              {linkSourceId
                ? 'Select a destination node to wire a custom directed dependency link.'
                : 'Maps which architectural layer each piece belongs to and how modules link via imports, symbols, and pipeline flow.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMobileSvgGraph((v) => !v)}
              className="md:hidden inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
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
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

        {/* Mobile Vertical Dependency Map (stacked cleanly by layer for phone screens) */}
        {!showMobileSvgGraph && (
          <div className="divide-y divide-slate-200 md:hidden">
            {LAYER_ORDER.map((layer) => {
              const layerPieces = pieces.filter((p) => p.layer === layer);
              if (layerPieces.length === 0) return null;
              const meta = LAYER_META[layer];
              return (
                <div key={layer} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{meta.label}</span>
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

        <div className={`${showMobileSvgGraph ? 'block' : 'hidden md:block'} overflow-x-auto bg-slate-50/60`}>
          <svg
            viewBox={`0 0 1120 ${canvasHeight}`}
            className="min-w-[880px] w-full block"
            role="img"
            aria-label="Automaton Mesh module dependency topology graph"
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

            {/* Column lane headers */}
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
                  <text
                    x={meta.columnX}
                    y={34}
                    fontSize="11"
                    fontWeight="600"
                    fill="#475569"
                  >
                    {meta.shortLabel}
                  </text>
                </g>
              );
            })}

            {/* Edges */}
            {assembled.edges.map((edge: MeshEdge) => {
              const from = pieces.find((p) => p.id === edge.fromId);
              const to = pieces.find((p) => p.id === edge.toId);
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

            {/* Nodes */}
            {pieces.map((piece) => {
              const isSelected = selectedPiece?.id === piece.id;
              const isLinkOrigin = linkSourceId === piece.id;
              const accent = LAYER_META[piece.layer].accent;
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
                    {formatBytes(piece.byteSize)}
                    {piece.floatCount > 0 ? ` · ${piece.floatCount}w` : ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Main Split Workspace: On mobile, stack the Live Screen ABOVE the Pieces Menu */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Pieces List & Layer Mapping Menu (second on mobile, left on desktop) */}
        <section className="order-2 xl:order-1 rounded-lg border border-slate-200 bg-white xl:col-span-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Assembled Pieces ({pieces.length})</h2>
            <button
              type="button"
              onClick={() => setShowAddPieceForm((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New Piece
            </button>
          </div>

          {showAddPieceForm && (
            <form
              onSubmit={handleCreatePiece}
              className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3"
            >
              <input
                type="text"
                value={newPieceName}
                onChange={(e) => setNewPieceName(e.target.value)}
                placeholder="e.g. mesh-policy.js"
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <select
                value={newPieceLayer}
                onChange={(e) => setNewPieceLayer(e.target.value as MeshLayer)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                {LAYER_ORDER.map((l) => (
                  <option key={l} value={l}>
                    {LAYER_META[l].shortLabel}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                Create
              </button>
            </form>
          )}

          <ul className="divide-y divide-slate-100 overflow-y-auto max-h-[540px]">
            {pieces.map((piece) => {
              const isSelected = selectedPiece?.id === piece.id;
              return (
                <li
                  key={piece.id}
                  className={`px-4 py-3 transition-colors ${
                    isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={piece.included}
                        onChange={() => onTogglePiece(piece.id)}
                        aria-label={`Include ${piece.name}`}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedPieceId(piece.id)}
                        className="text-left min-w-0"
                      >
                        <div className="truncate text-sm font-medium text-slate-900">
                          {piece.name}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                          {piece.source === 'drive' ? 'Drive' : 'Local'} ·{' '}
                          {formatBytes(piece.byteSize)}
                          {piece.floatCount > 0 ? ` · ${piece.floatCount} floats` : ''}
                        </div>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        aria-label={`Layer for ${piece.name}`}
                        value={piece.layer}
                        onChange={(e) => onChangePieceLayer(piece.id, e.target.value as MeshLayer)}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
                      >
                        {LAYER_ORDER.map((l) => (
                          <option key={l} value={l}>
                            {LAYER_META[l].shortLabel}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onRemovePiece(piece.id)}
                        aria-label={`Remove ${piece.name}`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Live AutoMind App Preview / Source Editor / Manifest Screen (first on mobile, right on desktop) */}
        <section className="order-1 xl:order-2 rounded-lg border border-slate-200 bg-white xl:col-span-7 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5 sm:px-4">
            <div className="inline-flex w-full sm:w-auto overflow-x-auto rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`inline-flex flex-1 sm:flex-none min-h-[38px] sm:min-h-0 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Live App
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('source')}
                className={`inline-flex flex-1 sm:flex-none min-h-[38px] sm:min-h-0 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'source'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Edit Source
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manifest')}
                className={`flex-1 sm:flex-none min-h-[38px] sm:min-h-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                className="min-h-[36px] text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
              >
                Save Manifest to Drive
              </button>
            )}
          </div>

          <div className="flex-1 min-h-[380px] sm:min-h-[460px]">
            {activeTab === 'preview' && (
              <iframe
                title="Live Assembled AutoMind Application Preview"
                sandbox="allow-scripts"
                srcDoc={assembled.standaloneHtml}
                className="h-[400px] sm:h-[480px] lg:h-[520px] w-full border-0 rounded-b-lg bg-white"
              />
            )}

            {activeTab === 'source' && selectedPiece && (
              <div className="flex h-[400px] sm:h-[480px] lg:h-[520px] flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
                  <span className="font-mono font-medium text-slate-900 truncate">
                    {selectedPiece.name}
                  </span>
                  <span className="truncate">
                    Belongs to {LAYER_META[selectedPiece.layer].label} ·{' '}
                    {selectedPiece.extractedSymbols.length} symbols
                  </span>
                </div>
                <textarea
                  value={selectedPiece.content}
                  onChange={(e) => onUpdatePieceContent(selectedPiece.id, e.target.value)}
                  spellCheck={false}
                  aria-label={`Source editor for ${selectedPiece.name}`}
                  className="flex-1 w-full resize-none bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none rounded-b-lg"
                />
              </div>
            )}

            {activeTab === 'manifest' && (
              <pre className="h-[400px] sm:h-[480px] lg:h-[520px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 rounded-b-lg">
                {assembled.manifestJson}
              </pre>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
