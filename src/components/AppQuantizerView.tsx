import { useMemo, useState } from 'react';
import { Download, HardDriveUpload, Plus, Sliders } from 'lucide-react';
import type {
  AssembledApp,
  QuantizationBitWidth,
  QuantizationOptions,
} from '../types/automind';
import { formatBytes, quantizeAssembledApp } from '../utils/appQuantizer';

interface AppQuantizerViewProps {
  assembled: AssembledApp;
  options: QuantizationOptions;
  onOptionsChange: (next: QuantizationOptions) => void;
  isAuthenticated: boolean;
  onRequestSaveToDrive: (
    artifactType: 'quantized-package' | 'quantized-html',
    content: string,
    fileName: string
  ) => void;
  onInjectWeightTensor: () => void;
  onGoToLocator: () => void;
  onLoadReferenceTemplate: () => void;
}

export function AppQuantizerView({
  assembled,
  options,
  onOptionsChange,
  isAuthenticated,
  onRequestSaveToDrive,
  onInjectWeightTensor,
  onGoToLocator,
  onLoadReferenceTemplate,
}: AppQuantizerViewProps) {
  const [expandedTensorId, setExpandedTensorId] = useState<string | null>(null);

  const result = useMemo(
    () => quantizeAssembledApp(assembled, options),
    [assembled, options]
  );

  const slug =
    assembled.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app';

  const downloadText = (content: string, fileName: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (assembled.pieces.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            App Quantization Studio
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Yes, you can quantize an app across three concrete layers: neural/numeric weight
            precision reduction, source and JSON schema compaction, and compact edge runtime
            packaging.
          </p>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            Assemble at least one piece to run the quantizer
          </p>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            Import your Automaton Mesh and AutoMind files from Google Drive or load the Reference
            Template to measure FP16, INT8, and INT4 quantization error and byte savings live.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToLocator}
              className="min-h-[44px] rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              Open Drive Locator
            </button>
            <button
              type="button"
              onClick={onLoadReferenceTemplate}
              className="min-h-[44px] rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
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
      {/* Header & Clear Answer to "Can you quantize an app?" */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="max-w-3xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            App Quantization Studio
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
            Quantizing an app reduces both embedded numeric weights (converting 32-bit floats in
            your Automaton Mesh and AutoMind configs to FP16, INT8, or nibble-packed INT4 with
            scale/zero-point tables) and runtime code overhead (comment stripping, whitespace
            minification, and JSON key interning).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              downloadText(
                result.quantizedPackageJson,
                `${slug}.${options.bitWidth}.amq.json`,
                'application/json'
              )
            }
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export .amq.json
          </button>
          <button
            type="button"
            onClick={() =>
              downloadText(
                result.quantizedHtml,
                `${slug}-quantized-${options.bitWidth}.html`,
                'text/html'
              )
            }
            className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export Quantized HTML
          </button>
          {isAuthenticated && (
            <button
              type="button"
              onClick={() =>
                onRequestSaveToDrive(
                  'quantized-package',
                  result.quantizedPackageJson,
                  `${slug}.${options.bitWidth}.amq.json`
                )
              }
              className="inline-flex min-h-[44px] md:min-h-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <HardDriveUpload className="h-3.5 w-3.5 text-blue-700" />
              Save to Drive
            </button>
          )}
        </div>
      </div>

      {/* Clean 4-column Tabular Metric Strip (2x2 on phones, 4-across on desktop) */}
      <section className="grid grid-cols-2 divide-slate-200 rounded-lg border border-slate-200 bg-white lg:grid-cols-4">
        <div className="border-b border-r border-slate-200 p-4 sm:p-5 lg:border-b-0">
          <p className="text-xs font-medium text-slate-500">Original Source</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900">
            {formatBytes(result.originalTotalBytes)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {assembled.pieces.length} modules
          </p>
        </div>

        <div className="border-b border-slate-200 p-4 sm:p-5 lg:border-b-0 lg:border-r">
          <p className="text-xs font-medium text-slate-500">
            Quantized ({options.bitWidth.toUpperCase()})
          </p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-blue-700">
            {formatBytes(result.quantizedTotalBytes)}
          </p>
          <p className="mt-1 text-xs font-medium tabular-nums text-teal-700">
            {result.spaceSavedPercent >= 0
              ? `${result.spaceSavedPercent.toFixed(1)}% smaller · ${result.compressionRatio.toFixed(2)}x`
              : `+${Math.abs(result.spaceSavedPercent).toFixed(1)}% header`}
          </p>
        </div>

        <div className="border-r border-slate-200 p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Est. Heap Memory</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900">
            {result.estimatedRamAfterKb.toFixed(1)} KB
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            From {result.estimatedRamBeforeKb.toFixed(1)} KB
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Tensor Fidelity</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900">
            {result.tensors.length > 0 ? `${result.averageSqnrDb.toFixed(1)} dB` : 'No tensors'}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums truncate">
            {result.tensors.length > 0
              ? `RMSE ${result.overallRmse.toExponential(2)}`
              : 'Add weight array'}
          </p>
        </div>
      </section>

      {/* Main Split: Results stacked on top of Profile Menu on mobile */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Quantization Profile Menu (second on mobile, left on desktop) */}
        <section className="order-2 xl:order-1 rounded-lg border border-slate-200 bg-white p-5 xl:col-span-4 space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Sliders className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">Quantization Profile</h2>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Weight Precision Target
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-md bg-slate-100 p-1">
              {(['fp16', 'int8', 'int4'] as QuantizationBitWidth[]).map((bw) => (
                <button
                  key={bw}
                  type="button"
                  onClick={() => onOptionsChange({ ...options, bitWidth: bw })}
                  className={`min-h-[44px] md:min-h-0 rounded py-2 md:py-1.5 text-xs font-semibold uppercase transition-colors whitespace-nowrap ${
                    options.bitWidth === bw
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {bw}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {options.bitWidth === 'fp16'
                ? 'IEEE-754 half-precision floats (2 bytes/weight, minimal loss).'
                : options.bitWidth === 'int8'
                ? '8-bit affine quantization (1 byte/weight, 4x smaller than FP32).'
                : '4-bit nibble-packed quantization (2 weights/byte, 8x smaller than FP32).'}
            </p>
          </div>

          {options.bitWidth !== 'fp16' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Calibration Mapping
              </label>
              <div className="grid grid-cols-2 gap-1.5 rounded-md bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => onOptionsChange({ ...options, symmetric: false })}
                  className={`min-h-[44px] md:min-h-0 rounded py-2 md:py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    !options.symmetric
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Asymmetric
                </button>
                <button
                  type="button"
                  onClick={() => onOptionsChange({ ...options, symmetric: true })}
                  className={`min-h-[44px] md:min-h-0 rounded py-2 md:py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    options.symmetric
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Symmetric
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3 border-t border-slate-200 pt-4">
            <p className="text-xs font-medium text-slate-700">Code &amp; Schema Compaction</p>

            {(
              [
                ['stripComments', 'Strip source comments', 'Removes // and /* */ comments safely'],
                ['minifyWhitespace', 'Minify whitespace', 'Compacts indentation and blank lines'],
                [
                  'internJsonKeys',
                  'Intern repeated JSON keys',
                  `Replaces duplicate keys with compact dictionary tokens (${result.keyDictionaryCount} interned)`,
                ],
                [
                  'pruneEmptyMetadata',
                  'Prune null & empty fields',
                  'Drops empty metadata keys in JSON modules',
                ],
                [
                  'embedDequantizerShim',
                  'Embed runtime dequantizer',
                  'Includes compact JS inflater so quantized HTML runs standalone',
                ],
              ] as const
            ).map(([key, label, hint]) => (
              <label key={key} className="flex min-h-[44px] items-start gap-3 py-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options[key]}
                  onChange={(e) => onOptionsChange({ ...options, [key]: e.target.checked })}
                  className="mt-0.5 h-5 w-5 md:h-4 md:w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                />
                <span className="text-xs">
                  <span className="block font-medium text-slate-800">{label}</span>
                  <span className="block text-slate-500">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        {/* Results: File Compaction & Tensor Verification (first on mobile, right on desktop) */}
        <div className="order-1 xl:order-2 space-y-6 xl:col-span-8">
          {/* Per-file compaction breakdown */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3.5 sm:px-5">
              <h2 className="text-sm font-semibold text-slate-900">Module Compaction Breakdown</h2>
            </div>

            {/* Mobile stacked rows */}
            <div className="divide-y divide-slate-100 md:hidden">
              {result.fileBreakdown.map((row) => (
                <div key={row.name} className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-medium text-slate-900">
                      {row.name}
                    </span>
                    <span
                      className={`font-mono text-xs font-medium tabular-nums shrink-0 ${
                        row.savingsPercent >= 0 ? 'text-teal-700' : 'text-amber-700'
                      }`}
                    >
                      {row.savingsPercent >= 0 ? '-' : '+'}
                      {Math.abs(row.savingsPercent).toFixed(1)}%
                    </span>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-slate-500">
                    {formatBytes(row.beforeBytes)} → {formatBytes(row.afterBytes)} ·{' '}
                    {row.tensorsQuantized} tensor{row.tensorsQuantized === 1 ? '' : 's'}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="px-5 py-2.5">Module</th>
                    <th className="px-3 py-2.5 text-right">Before</th>
                    <th className="px-3 py-2.5 text-right">After</th>
                    <th className="px-3 py-2.5 text-right">Delta</th>
                    <th className="px-5 py-2.5 text-right">Tensors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.fileBreakdown.map((row) => (
                    <tr key={row.name} className="h-10 hover:bg-slate-50/80">
                      <td className="px-5 py-2 font-mono text-xs font-medium text-slate-900">
                        {row.name}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-600">
                        {formatBytes(row.beforeBytes)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-900">
                        {formatBytes(row.afterBytes)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono text-xs font-medium tabular-nums ${
                          row.savingsPercent >= 0 ? 'text-teal-700' : 'text-amber-700'
                        }`}
                      >
                        {row.savingsPercent >= 0 ? '-' : '+'}
                        {Math.abs(row.savingsPercent).toFixed(1)}%
                      </td>
                      <td className="px-5 py-2 text-right font-mono text-xs tabular-nums text-slate-600">
                        {row.tensorsQuantized}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Tensor Accuracy Verification */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Quantized Tensor Verification ({result.tensors.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Real dequantization check comparing original FP32 values against reconstructed{' '}
                  {options.bitWidth.toUpperCase()} outputs.
                </p>
              </div>
              {result.tensors.length === 0 && (
                <button
                  type="button"
                  onClick={onInjectWeightTensor}
                  className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Sample Weight Matrix
                </button>
              )}
            </div>

            {result.tensors.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-600">
                No numeric arrays (4+ floats) were detected inside your current modules. Code and
                JSON compaction are still active above; add a JSON weight matrix or numeric array
                module to test FP16 / INT8 / INT4 tensor quantization directly.
              </div>
            ) : (
              <>
                {/* Mobile stacked tensor cards */}
                <div className="divide-y divide-slate-100 md:hidden">
                  {result.tensors.map((t) => {
                    const isExpanded = expandedTensorId === t.id;
                    return (
                      <div key={t.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-mono text-xs font-medium text-slate-900">
                              {t.sourceFile}
                            </div>
                            <div className="truncate font-mono text-xs text-slate-500">{t.path}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedTensorId(isExpanded ? null : t.id)}
                            className="min-h-[44px] px-2.5 text-xs font-medium text-blue-700 shrink-0"
                          >
                            {isExpanded ? 'Hide' : 'Compare'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-slate-600">
                          <span>{t.count} weights</span>
                          <span>
                            {t.originalBytes} B → {t.quantizedBytes} B
                          </span>
                          <span className="text-teal-700 font-medium">
                            {t.sqnrDb.toFixed(1)} dB
                          </span>
                          <span>RMSE {t.rmse.toExponential(2)}</span>
                        </div>
                        {isExpanded && (
                          <div className="space-y-1.5 rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-200 overflow-x-auto">
                            <div>
                              <span className="text-slate-400">Before: </span>[
                              {t.sampleBefore.map((v) => v.toFixed(4)).join(', ')}]
                            </div>
                            <div>
                              <span className="text-slate-400">After: </span>[
                              {t.sampleAfter.map((v) => v.toFixed(4)).join(', ')}]
                            </div>
                            <div>
                              <span className="text-slate-400">Scale: </span>
                              {t.scale.toExponential(4)}{' '}
                              <span className="text-slate-400">· ZeroPoint: </span>
                              {t.zeroPoint}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop tensor table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                        <th className="px-5 py-2.5">Source &amp; Path</th>
                        <th className="px-3 py-2.5 text-right">Weights</th>
                        <th className="px-3 py-2.5 text-right">
                          FP32 → {options.bitWidth.toUpperCase()}
                        </th>
                        <th className="px-3 py-2.5 text-right">RMSE</th>
                        <th className="px-3 py-2.5 text-right">SQNR</th>
                        <th className="px-5 py-2.5 text-right">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.tensors.map((t) => {
                        const isExpanded = expandedTensorId === t.id;
                        return (
                          <tr key={t.id} className="align-top hover:bg-slate-50/80">
                            <td className="px-5 py-2.5">
                              <div className="font-mono text-xs font-medium text-slate-900">
                                {t.sourceFile}
                              </div>
                              <div className="font-mono text-xs text-slate-500">{t.path}</div>
                              {isExpanded && (
                                <div className="mt-2.5 space-y-1.5 rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-200">
                                  <div>
                                    <span className="text-slate-400">Before: </span>[
                                    {t.sampleBefore.map((v) => v.toFixed(4)).join(', ')}]
                                  </div>
                                  <div>
                                    <span className="text-slate-400">After: </span>[
                                    {t.sampleAfter.map((v) => v.toFixed(4)).join(', ')}]
                                  </div>
                                  <div>
                                    <span className="text-slate-400">Scale: </span>
                                    {t.scale.toExponential(4)}{' '}
                                    <span className="text-slate-400">· ZeroPoint: </span>
                                    {t.zeroPoint}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                              {t.count}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                              {t.originalBytes} B → {t.quantizedBytes} B
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                              {t.rmse.toExponential(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs font-medium tabular-nums text-teal-700">
                              {t.sqnrDb.toFixed(1)} dB
                            </td>
                            <td className="px-5 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => setExpandedTensorId(isExpanded ? null : t.id)}
                                className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
                              >
                                {isExpanded ? 'Hide' : 'Compare'}
                              </button>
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
        </div>
      </div>
    </div>
  );
}
