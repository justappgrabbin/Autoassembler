import { ExternalLink, HardDriveUpload, RefreshCw, RotateCcw } from 'lucide-react';
import type { DriveFileItem } from '../types/automind';
import { formatBytes } from '../utils/appQuantizer';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SavedArtifactsViewProps {
  isAuthenticated: boolean;
  isLoggingIn: boolean;
  onSignIn: () => void;
  artifacts: DriveFileItem[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  hasWorkspacePieces: boolean;
  onRequestSaveWorkspaceToDrive: () => void;
  onRestoreWorkspaceFromDrive: (file: DriveFileItem) => void;
  restoringFileId: string | null;
}

export function SavedArtifactsView({
  isAuthenticated,
  isLoggingIn,
  onSignIn,
  artifacts,
  loading,
  error,
  onRefresh,
  hasWorkspacePieces,
  onRequestSaveWorkspaceToDrive,
  onRestoreWorkspaceFromDrive,
  restoringFileId,
}: SavedArtifactsViewProps) {
  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Saved Drive Artifacts &amp; Quantization Guide
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Your active workspace is auto-saved locally in this browser. Sign in to also back up or
            restore full workspace snapshots and quantized packages from Google Drive.
          </p>
        </div>
        {isAuthenticated && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasWorkspacePieces && (
              <button
                type="button"
                onClick={onRequestSaveWorkspaceToDrive}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <HardDriveUpload className="h-3.5 w-3.5" />
                Back Up Workspace to Drive
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Saved Files
            </button>
          </div>
        )}
      </div>

      {/* Saved Drive Artifacts Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Artifacts &amp; Workspace Snapshots Saved to Google Drive
          </h2>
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
              Use &ldquo;Back Up Workspace to Drive&rdquo; or &ldquo;Save to Drive&rdquo; from the
              Mesh Assembler or App Quantizer to store your work in Google Drive.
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
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-blue-600 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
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
                          className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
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

      {/* Honest Technical Reference answering "Can you quantize an app?" */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            How App Quantization Works
          </h2>
          <p className="mt-1 text-sm text-slate-600 leading-relaxed">
            Strictly speaking, "quantization" comes from neural networks and signal processing
            (mapping high-precision floating-point weights to low-bit integers). When applied to a
            full application like AutoMind, quantizing the app means compressing every layer that
            consumes storage, bandwidth, and runtime memory:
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
    </div>
  );
}
