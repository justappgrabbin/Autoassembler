import { useEffect, useState } from 'react';
import { BookmarkPlus, HardDriveUpload, Trash2, X } from 'lucide-react';
import { formatBytes } from '../utils/appQuantizer';

interface SaveClearModalProps {
  mode: 'save' | 'clear' | null;
  appName: string;
  activeGalleryName: string | null;
  pieceCount: number;
  screenCount: number;
  totalBytes: number;
  isAuthenticated: boolean;
  onClose: () => void;
  onSaveToGallery: (params: {
    name: string;
    notes: string;
    asNewCopy: boolean;
  }) => Promise<void> | void;
  onSaveAndClear: (params: { name: string; notes: string }) => Promise<void> | void;
  onClearWithoutSaving: () => Promise<void> | void;
  onBackupToDrive?: () => void;
}

export function SaveClearModal({
  mode,
  appName,
  activeGalleryName,
  pieceCount,
  screenCount,
  totalBytes,
  isAuthenticated,
  onClose,
  onSaveToGallery,
  onSaveAndClear,
  onClearWithoutSaving,
  onBackupToDrive,
}: SaveClearModalProps) {
  const [name, setName] = useState(appName);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mode) {
      setName(appName || 'Untitled App');
      setNotes('');
      setSaving(false);
    }
  }, [mode, appName]);

  if (!mode) return null;

  const handleSave = async (asNewCopy: boolean) => {
    setSaving(true);
    try {
      await onSaveToGallery({
        name: name.trim() || appName || 'Untitled App',
        notes: notes.trim(),
        asNewCopy,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveThenClear = async () => {
    setSaving(true);
    try {
      await onSaveAndClear({
        name: name.trim() || appName || 'Untitled App',
        notes: notes.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleClearOnly = async () => {
    setSaving(true);
    try {
      await onClearWithoutSaving();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-clear-modal-title"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white shadow-xl pb-safe">
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${
                mode === 'save' ? 'bg-teal-50 text-teal-800' : 'bg-red-50 text-red-700'
              }`}
            >
              {mode === 'save' ? (
                <BookmarkPlus className="h-4 w-4" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="save-clear-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                {mode === 'save' ? 'Save App to Gallery' : 'Restart Project?'}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {pieceCount} piece{pieceCount === 1 ? '' : 's'} · {screenCount} screen
                {screenCount === 1 ? '' : 's'} · {formatBytes(totalBytes)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close dialog"
            className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-1 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === 'save' ? (
          <div className="px-5 py-4 space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Save your complete editable workspace, screens, and front-end links into your Gallery
              so you can reopen, test, or switch between multiple apps anytime.
            </p>

            <div className="space-y-1.5">
              <label htmlFor="gallery-save-name" className="block text-xs font-medium text-slate-700">
                App Name
              </label>
              <input
                id="gallery-save-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. AutoMind Dashboard v2"
                className="w-full min-h-[44px] rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gallery-save-notes" className="block text-xs font-medium text-slate-700">
                Short Note (optional)
              </label>
              <input
                id="gallery-save-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Bottom tab layout with 4 screens linked"
                className="w-full min-h-[44px] rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2 pt-2">
              {activeGalleryName ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSave(false)}
                    className="min-h-[46px] w-full rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : `Update "${activeGalleryName}"`}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSave(true)}
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save as New Gallery Copy
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="min-h-[46px] w-full rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save to Gallery'}
                </button>
              )}

              {isAuthenticated && onBackupToDrive && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    onClose();
                    onBackupToDrive();
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <HardDriveUpload className="h-3.5 w-3.5 text-blue-700" />
                  Also Back Up Snapshot to Google Drive
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="px-5 py-4 space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Restarting removes all {pieceCount} active piece{pieceCount === 1 ? '' : 's'} and
              resets the layout so you can start a completely fresh project. Saved apps in your
              Gallery will stay untouched.
            </p>

            {pieceCount > 0 && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
                <label htmlFor="clear-save-name" className="block text-xs font-medium text-slate-700">
                  Save under this name before restarting:
                </label>
                <input
                  id="clear-save-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[42px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-base sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              {pieceCount > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveThenClear}
                  className="min-h-[46px] w-full rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {saving ? 'Saving & Restarting...' : 'Save to Gallery, Then Restart Fresh'}
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={handleClearOnly}
                className="min-h-[44px] w-full rounded-md border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                {pieceCount > 0
                  ? `Delete All ${pieceCount} Pieces & Restart Empty`
                  : 'Restart Empty Project'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
