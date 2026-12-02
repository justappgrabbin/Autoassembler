import { HardDriveUpload, X } from 'lucide-react';
import type { PendingDriveWrite } from '../types/automind';
import { formatBytes } from '../utils/appQuantizer';

interface DriveConfirmModalProps {
  pending: PendingDriveWrite | null;
  isSubmitting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DriveConfirmModal({
  pending,
  isSubmitting,
  onConfirm,
  onCancel,
}: DriveConfirmModalProps) {
  if (!pending) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-confirm-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <HardDriveUpload className="h-5 w-5 text-blue-700 shrink-0" />
            <h2 id="drive-confirm-title" className="text-base font-semibold text-slate-900">
              {pending.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Cancel Google Drive upload"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-sm text-slate-600">
          <p>{pending.description}</p>

          <dl className="divide-y divide-slate-100 border-y border-slate-200 text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500">File name</dt>
              <dd className="font-mono font-medium text-slate-900">{pending.fileName}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500">Format</dt>
              <dd className="font-mono text-slate-800">{pending.mimeType}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500">Size</dt>
              <dd className="font-mono tabular-nums text-slate-800">
                {formatBytes(pending.byteSize)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500">Destination</dt>
              <dd className="text-slate-800">Your Google Drive (root folder)</dd>
            </div>
          </dl>

          <p className="text-xs text-slate-500">
            This creates a new file in your Google Drive and does not modify or delete any existing
            source files.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isSubmitting ? 'Saving to Drive...' : 'Confirm & Save to Drive'}
          </button>
        </div>
      </div>
    </div>
  );
}
