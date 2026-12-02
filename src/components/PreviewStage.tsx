import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Monitor, Smartphone, ZoomOut } from 'lucide-react';

export type PreviewViewportMode = 'fit' | 'phone' | 'scaled-desktop';
export type PreviewHeightPreset = 'compact' | 'standard' | 'tall';

interface PreviewStageProps {
  iframeKey?: string;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  title: string;
  srcDoc: string;
  defaultViewport?: PreviewViewportMode;
  defaultHeight?: PreviewHeightPreset;
  /** Optional subtle left-side label or metadata in the preview control bar */
  metaText?: string;
  /** Optional right-side extra control rendered before viewport switches */
  extraHeaderControl?: React.ReactNode;
}

const HEIGHT_CLASSES: Record<PreviewHeightPreset, string> = {
  compact: 'h-[42dvh] min-h-[300px] max-h-[420px] sm:h-[400px] sm:max-h-none',
  standard: 'h-[62dvh] min-h-[420px] max-h-[640px] sm:h-[580px] sm:max-h-none',
  tall: 'h-[78dvh] min-h-[520px] max-h-[820px] sm:h-[740px] sm:max-h-none',
};

const SCALED_DESKTOP_WIDTH = 1024;

export const PreviewStage: React.FC<PreviewStageProps> = ({
  iframeKey,
  iframeRef,
  title,
  srcDoc,
  defaultViewport = 'fit',
  defaultHeight = 'standard',
  metaText,
  extraHeaderControl,
}) => {
  const [viewport, setViewport] = useState<PreviewViewportMode>(defaultViewport);
  const [heightPreset, setHeightPreset] = useState<PreviewHeightPreset>(defaultHeight);
  const [isExpanded, setIsExpanded] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Measure preview stage so "Desktop Fit" scales smoothly to any phone or column width
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, viewport, heightPreset]);

  // Escape key closes fullscreen preview
  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  // Compute scale factor when in scaled-desktop mode
  const availableWidth = Math.max(240, stageSize.width);
  const scaleFactor =
    viewport === 'scaled-desktop' && availableWidth < SCALED_DESKTOP_WIDTH
      ? Math.max(0.28, availableWidth / SCALED_DESKTOP_WIDTH)
      : 1;

  const heightClass = isExpanded ? 'flex-1 min-h-0 h-full' : HEIGHT_CLASSES[heightPreset];

  const controlsBar = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-2 sm:px-4">
      <div className="flex items-center gap-2 min-w-0">
        {metaText ? (
          <span className="truncate text-xs font-medium text-slate-600">{metaText}</span>
        ) : (
          <span className="text-xs font-medium text-slate-500">Preview</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
        {extraHeaderControl}

        {/* Viewport Width / Scale Mode */}
        <div
          className="inline-flex rounded-md bg-slate-200/70 p-0.5 shrink-0"
          role="group"
          aria-label="Preview viewport mode"
        >
          <button
            type="button"
            onClick={() => setViewport('fit')}
            title="Fill available preview width"
            className={`inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              viewport === 'fit'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Monitor className="h-3.5 w-3.5" />
            Fit
          </button>
          <button
            type="button"
            onClick={() => setViewport('phone')}
            title="390px mobile frame"
            className={`inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              viewport === 'phone'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            Phone
          </button>
          <button
            type="button"
            onClick={() => setViewport('scaled-desktop')}
            title="Scale a 1024px desktop layout to fit this box"
            className={`inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded px-2.5 sm:px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              viewport === 'scaled-desktop'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ZoomOut className="h-3.5 w-3.5" />
            Scale
          </button>
        </div>

        {/* Preview Height Presets (when inline, not fullscreen) */}
        {!isExpanded && (
          <div
            className="inline-flex rounded-md bg-slate-200/70 p-0.5 shrink-0"
            role="group"
            aria-label="Preview box height"
          >
            {(['compact', 'standard', 'tall'] as PreviewHeightPreset[]).map((preset) => {
              const label = preset === 'compact' ? 'S' : preset === 'standard' ? 'M' : 'L';
              const fullLabel =
                preset === 'compact'
                  ? 'Compact height'
                  : preset === 'standard'
                  ? 'Standard height'
                  : 'Tall height';
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setHeightPreset(preset)}
                  title={fullLabel}
                  aria-label={fullLabel}
                  className={`min-h-[38px] min-w-[34px] sm:min-h-[30px] sm:min-w-[28px] rounded px-2 py-1 text-xs font-medium transition-colors ${
                    heightPreset === preset
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {/* Fullscreen Expand / Collapse */}
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-label={isExpanded ? 'Exit fullscreen preview' : 'Expand preview fullscreen'}
          title={isExpanded ? 'Exit fullscreen preview' : 'Expand preview fullscreen'}
          className="inline-flex min-h-[38px] sm:min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
        >
          {isExpanded ? (
            <>
              <Minimize2 className="h-3.5 w-3.5" />
              Close
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Expand</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  const stageCanvas = (
    <div
      ref={stageRef}
      className={`relative w-full overflow-hidden flex justify-center items-stretch ${heightClass} ${
        viewport === 'phone'
          ? 'bg-slate-100/80 p-2 sm:p-4'
          : viewport === 'scaled-desktop'
          ? 'bg-slate-100/80 p-0'
          : 'bg-white p-0 sm:bg-slate-100/70 sm:p-2.5'
      } ${isExpanded ? '' : 'rounded-b-lg'}`}
    >
      {viewport === 'scaled-desktop' ? (
        <div
          className="relative w-full h-full overflow-hidden bg-white"
          style={{ maxWidth: `${SCALED_DESKTOP_WIDTH}px` }}
        >
          <iframe
            ref={iframeRef}
            key={iframeKey}
            title={title}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            style={{
              width: `${SCALED_DESKTOP_WIDTH}px`,
              height: `${Math.ceil((stageSize.height || 520) / scaleFactor)}px`,
              transform: `scale(${scaleFactor})`,
              transformOrigin: 'top left',
            }}
            className="border-0 bg-white block"
          />
        </div>
      ) : (
        <iframe
          ref={iframeRef}
          key={iframeKey}
          title={title}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          className={`h-full bg-white transition-all ${
            viewport === 'phone'
              ? 'w-[390px] max-w-full rounded-xl border-2 border-slate-300 shadow-md'
              : 'w-full border-0 sm:rounded-md sm:border sm:border-slate-200'
          }`}
        />
      )}
    </div>
  );

  if (isExpanded) {
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col bg-white pb-safe"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {controlsBar}
        <div className="flex-1 min-h-0 flex flex-col">{stageCanvas}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-w-0">
      {controlsBar}
      {stageCanvas}
    </div>
  );
};
