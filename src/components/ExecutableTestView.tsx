import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Download,
  Play,
  RotateCcw,
  Send,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AssembledApp,
  MeshPiece,
  RuntimeTestLog,
  ScreenCheckResult,
  SuggestedLayoutConfig,
} from '../types/automind';
import { buildSuggestedAppHtml } from '../utils/autoAssembler';
import { buildExecutableTestHtml } from '../utils/executableRunner';
import { PreviewStage } from './PreviewStage';

interface ExecutableTestViewProps {
  appName: string;
  pieces: MeshPiece[];
  assembled: AssembledApp;
  suggestedLayout: SuggestedLayoutConfig;
  activeGalleryName: string | null;
  onOpenSaveModal: () => void;
  onOpenClearModal: () => void;
  onGoToAssembler: () => void;
  onGoToGallery: () => void;
  onLoadReferenceTemplate: () => void;
}

export function ExecutableTestView({
  appName,
  pieces,
  assembled,
  suggestedLayout,
  activeGalleryName,
  onOpenSaveModal,
  onOpenClearModal,
  onGoToAssembler,
  onGoToGallery,
  onLoadReferenceTemplate,
}: ExecutableTestViewProps) {
  const [runTarget, setRunTarget] = useState<'suggested' | 'signal-shell'>(
    suggestedLayout.navItems.some((n) => n.pieceId) ? 'suggested' : 'signal-shell'
  );
  const [runCounter, setRunCounter] = useState(1);
  const [consoleTab, setConsoleTab] = useState<'console' | 'checks' | 'signal'>('console');
  const [logFilter, setLogFilter] = useState<'all' | 'error' | 'log' | 'nav'>('all');
  const [logs, setLogs] = useState<RuntimeTestLog[]>([]);
  const [activeScreenLabel, setActiveScreenLabel] = useState<string>('');
  const [isSmokeTesting, setIsSmokeTesting] = useState(false);

  // Custom event / signal injector state
  const [signalName, setSignalName] = useState('automind:signal');
  const [signalPayloadText, setSignalPayloadText] = useState(
    '{\n  "action": "ping",\n  "source": "test-runner"\n}'
  );
  const [signalError, setSignalError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const smokeTimersRef = useRef<number[]>([]);

  const testableScreens = useMemo(
    () => suggestedLayout.navItems.filter((n) => Boolean(n.pieceId)),
    [suggestedLayout.navItems]
  );

  const [screenChecks, setScreenChecks] = useState<ScreenCheckResult[]>([]);

  // Keep screen check rows synced with current layout screens
  useEffect(() => {
    setScreenChecks(
      testableScreens.map((item) => ({
        navId: item.id,
        label: item.label,
        status: 'untested',
      }))
    );
  }, [testableScreens]);

  const sessionId = useMemo(
    () => `exec_${runTarget}_${runCounter}`,
    [runTarget, runCounter]
  );

  const executableHtml = useMemo(
    () =>
      buildExecutableTestHtml({
        appName,
        layout: suggestedLayout,
        allPieces: pieces,
        assembled,
        mode: runTarget,
        sessionId,
      }),
    [appName, suggestedLayout, pieces, assembled, runTarget, sessionId]
  );

  // Listen for live runtime telemetry from the running executable iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || data.type !== 'AUTOMIND_TEST_EVENT' || data.sessionId !== sessionId) return;

      const level = (data.level || 'log') as RuntimeTestLog['level'];
      const source = String(data.source || 'App');
      const message = String(data.message || '');
      const timestamp = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      setLogs((prev) => [
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp,
          level,
          source,
          message,
        },
        ...prev.slice(0, 149),
      ]);

      if (data.extra?.kind === 'nav-switch' && data.extra.label) {
        setActiveScreenLabel(String(data.extra.label));
      }

      if (data.extra?.kind === 'screen-ready') {
        const loadMs = Number(data.extra.loadMs) || 1;
        setScreenChecks((prev) =>
          prev.map((chk) =>
            chk.label === source
              ? {
                  ...chk,
                  status: chk.status === 'error' ? 'error' : 'passed',
                  loadMs,
                }
              : chk
          )
        );
      }

      if (level === 'error') {
        setScreenChecks((prev) =>
          prev.map((chk) =>
            chk.label === source || chk.label === activeScreenLabel
              ? {
                  ...chk,
                  status: 'error',
                  errorMessage: message,
                }
              : chk
          )
        );
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [sessionId, activeScreenLabel]);

  // Cleanup any running smoke test timers on unmount
  useEffect(() => {
    return () => {
      smokeTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const handleRestartRuntime = () => {
    smokeTimersRef.current.forEach((id) => window.clearTimeout(id));
    smokeTimersRef.current = [];
    setIsSmokeTesting(false);
    setLogs([]);
    setScreenChecks(
      testableScreens.map((item) => ({
        navId: item.id,
        label: item.label,
        status: 'untested',
      }))
    );
    setRunCounter((c) => c + 1);
  };

  const handleJumpToScreen = (navId: string) => {
    if (runTarget !== 'suggested') {
      setRunTarget('suggested');
    }
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'AUTOMIND_TEST_CMD',
        sessionId,
        action: 'navigate',
        navId,
      },
      '*'
    );
  };

  const handleRunSmokeTest = () => {
    if (testableScreens.length === 0) return;
    if (runTarget !== 'suggested') {
      setRunTarget('suggested');
    }
    smokeTimersRef.current.forEach((id) => window.clearTimeout(id));
    smokeTimersRef.current = [];

    setConsoleTab('checks');
    setIsSmokeTesting(true);
    setScreenChecks(
      testableScreens.map((item) => ({
        navId: item.id,
        label: item.label,
        status: 'running',
      }))
    );

    testableScreens.forEach((screen, idx) => {
      const timerId = window.setTimeout(() => {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: 'AUTOMIND_TEST_CMD',
            sessionId,
            action: 'navigate',
            navId: screen.id,
          },
          '*'
        );
        if (idx === testableScreens.length - 1) {
          const doneId = window.setTimeout(() => setIsSmokeTesting(false), 650);
          smokeTimersRef.current.push(doneId);
        }
      }, idx * 750);
      smokeTimersRef.current.push(timerId);
    });
  };

  const handleSendSignal = (e: React.FormEvent) => {
    e.preventDefault();
    setSignalError(null);
    let parsed: unknown = signalPayloadText;
    try {
      parsed = JSON.parse(signalPayloadText);
    } catch {
      setSignalError('Payload must be valid JSON.');
      return;
    }

    if (runTarget === 'suggested') {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'AUTOMIND_TEST_CMD',
          sessionId,
          action: 'dispatch-signal',
          eventName: signalName.trim() || 'automind:signal',
          payload: parsed,
        },
        '*'
      );
    } else {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'AUTOMIND_TEST_SIGNAL',
          eventName: signalName.trim() || 'automind:signal',
          payload: parsed,
        },
        '*'
      );
    }
    setConsoleTab('console');
  };

  const handleDownloadRunnableHtml = () => {
    const cleanHtml =
      runTarget === 'suggested' && testableScreens.length > 0
        ? buildSuggestedAppHtml(appName, suggestedLayout, pieces)
        : assembled.standaloneHtml;
    const blob = new Blob([cleanHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app'}-runnable.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const errorCount = logs.filter((l) => l.level === 'error').length;
  const passedChecksCount = screenChecks.filter((c) => c.status === 'passed').length;

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return logs;
    if (logFilter === 'error') return logs.filter((l) => l.level === 'error' || l.level === 'warn');
    if (logFilter === 'nav') return logs.filter((l) => l.level === 'nav' || l.level === 'event');
    return logs.filter((l) => l.level === 'log' || l.level === 'info');
  }, [logs, logFilter]);

  if (pieces.length === 0) {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Executable Test Runner
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Run your assembled application live, verify every screen renders without errors, and
            inspect real runtime console logs.
          </p>
        </div>

        <section className="rounded-lg border border-slate-200 bg-white px-4 py-10 sm:px-6 sm:py-14 text-center">
          <p className="text-base font-semibold text-slate-900">No app loaded to execute yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Load a saved project from your Gallery, assemble files in Mesh Assembler, or try the
            Reference Template to test live execution right away.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onGoToGallery}
              className="min-h-[44px] w-full sm:w-auto rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              Open App Gallery
            </button>
            <button
              type="button"
              onClick={onGoToAssembler}
              className="min-h-[44px] w-full sm:w-auto rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Open Mesh Assembler
            </button>
            <button
              type="button"
              onClick={onLoadReferenceTemplate}
              className="min-h-[44px] w-full sm:w-auto rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Load Reference Template
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Execution Toolbar */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              {appName} — Live Test Runner
            </h1>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {testableScreens.length} screen{testableScreens.length === 1 ? '' : 's'} ·{' '}
              {errorCount === 0 ? '0 errors' : `${errorCount} error${errorCount === 1 ? '' : 's'}`}
              {activeGalleryName ? ` · Gallery: ${activeGalleryName}` : ''}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600">
            Execute your assembled app live, run an automated screen smoke test, and inspect real
            console logs, errors, and events.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full xl:w-auto shrink-0">
          <button
            type="button"
            onClick={handleRunSmokeTest}
            disabled={isSmokeTesting || testableScreens.length === 0}
            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            {isSmokeTesting ? 'Testing Screens...' : 'Run Smoke Test'}
          </button>
          <button
            type="button"
            onClick={handleRestartRuntime}
            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restart App
          </button>
          <button
            type="button"
            onClick={handleDownloadRunnableHtml}
            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download HTML
          </button>
          <button
            type="button"
            onClick={onOpenSaveModal}
            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save to Gallery
          </button>
          <button
            type="button"
            onClick={onOpenClearModal}
            className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Restart Project
          </button>
        </div>
      </div>

      {/* Live Executable App Stage (Always ON TOP on mobile and desktop) */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden flex flex-col min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2 sm:px-4">
          <div className="flex w-full sm:w-auto overflow-x-auto rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setRunTarget('suggested');
                setRunCounter((c) => c + 1);
              }}
              className={`flex-1 sm:flex-none min-h-[40px] sm:min-h-[30px] rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                runTarget === 'suggested'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Multi-Screen App ({testableScreens.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setRunTarget('signal-shell');
                setRunCounter((c) => c + 1);
              }}
              className={`flex-1 sm:flex-none min-h-[40px] sm:min-h-[30px] rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                runTarget === 'signal-shell'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Signal Shell Runtime
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            {activeScreenLabel && runTarget === 'suggested' && (
              <span className="truncate">Active: {activeScreenLabel}</span>
            )}
            <span className="font-mono tabular-nums">Run #{runCounter}</span>
          </div>
        </div>

        <PreviewStage
          iframeKey={sessionId}
          iframeRef={iframeRef}
          title={`${appName} Live Executable Test`}
          srcDoc={executableHtml}
          defaultHeight="tall"
          metaText={runTarget === 'suggested' ? 'Executable Multi-Screen App' : 'Signal Shell'}
        />
      </section>

      {/* Live Test Console, Screen Checks & Signal Injector (stacked cleanly below the app) */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 sm:px-4">
          <div className="flex w-full sm:w-auto overflow-x-auto rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setConsoleTab('console')}
              className={`inline-flex flex-1 sm:flex-none min-h-[40px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                consoleTab === 'console'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Console ({logs.length})
              {errorCount > 0 && (
                <span className="font-mono text-red-600 font-semibold">· {errorCount} err</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setConsoleTab('checks')}
              className={`inline-flex flex-1 sm:flex-none min-h-[40px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                consoleTab === 'checks'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Screen Checks ({passedChecksCount}/{screenChecks.length})
            </button>
            <button
              type="button"
              onClick={() => setConsoleTab('signal')}
              className={`inline-flex flex-1 sm:flex-none min-h-[40px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                consoleTab === 'signal'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              Send Event
            </button>
          </div>

          {consoleTab === 'console' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md bg-slate-100 p-0.5">
                {(['all', 'error', 'log', 'nav'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setLogFilter(f)}
                    className={`min-h-[36px] sm:min-h-[28px] rounded px-2.5 py-1 text-xs font-medium capitalize ${
                      logFilter === f
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f === 'error' ? 'Errors' : f === 'nav' ? 'Nav' : f}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setLogs([])}
                className="min-h-[36px] sm:min-h-[28px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Clear Logs
              </button>
            </div>
          )}
        </div>

        {consoleTab === 'console' && (
          <div className="max-h-[280px] overflow-y-auto bg-slate-950 font-mono text-xs text-slate-200 divide-y divide-slate-800/80">
            {filteredLogs.length === 0 ? (
              <div className="px-4 py-8 text-center text-slate-400">
                Interact with the running app above or tap &ldquo;Run Smoke Test&rdquo; to inspect
                live console logs, clicks, navigation timing, and runtime errors.
              </div>
            ) : (
              filteredLogs.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 px-3.5 py-2 ${
                    entry.level === 'error'
                      ? 'bg-red-950/50 text-red-200'
                      : entry.level === 'warn'
                      ? 'bg-amber-950/40 text-amber-200'
                      : entry.level === 'nav'
                      ? 'text-sky-300'
                      : 'text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 shrink-0 text-[11px] opacity-75">
                    <span className="tabular-nums">{entry.timestamp}</span>
                    <span className="uppercase">{entry.level}</span>
                    <span>·</span>
                    <span>{entry.source}</span>
                  </div>
                  <div className="min-w-0 break-words">{entry.message}</div>
                </div>
              ))
            )}
          </div>
        )}

        {consoleTab === 'checks' && (
          <div className="divide-y divide-slate-100">
            {screenChecks.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No front-end screens linked yet. Open Mesh Assembler → Edit Layout &amp; Links to
                add screens.
              </div>
            ) : (
              screenChecks.map((chk) => (
                <div
                  key={chk.navId}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {chk.status === 'passed' ? (
                        <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                      ) : chk.status === 'error' ? (
                        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                      ) : (
                        <span className="h-2.5 w-2.5 rounded-full bg-slate-300 shrink-0" />
                      )}
                      <span className="truncate text-sm font-medium text-slate-900">
                        {chk.label}
                      </span>
                    </div>
                    <div className="mt-0.5 pl-6 text-xs text-slate-500 font-mono tabular-nums">
                      {chk.status === 'passed'
                        ? `Passed · mounted in ${chk.loadMs ?? 1}ms`
                        : chk.status === 'running'
                        ? 'Loading screen...'
                        : chk.status === 'error'
                        ? `Error: ${chk.errorMessage ?? 'Runtime error detected'}`
                        : 'Untested — tap Run Smoke Test or Jump'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJumpToScreen(chk.navId)}
                    className="min-h-[40px] sm:min-h-[32px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Jump to Screen
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {consoleTab === 'signal' && (
          <form onSubmit={handleSendSignal} className="p-4 space-y-3">
            <p className="text-xs text-slate-600">
              Dispatch a live <span className="font-mono">CustomEvent</span> directly into the
              running screen to test message handlers and reactive hooks.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="test-signal-name" className="block text-xs font-medium text-slate-700">
                  Event Name
                </label>
                <input
                  id="test-signal-name"
                  type="text"
                  value={signalName}
                  onChange={(e) => setSignalName(e.target.value)}
                  className="w-full min-h-[42px] sm:min-h-[36px] rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label htmlFor="test-signal-payload" className="block text-xs font-medium text-slate-700">
                  JSON Payload
                </label>
                <textarea
                  id="test-signal-payload"
                  rows={3}
                  value={signalPayloadText}
                  onChange={(e) => setSignalPayloadText(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            {signalError && <p className="text-xs font-medium text-red-600">{signalError}</p>}
            <button
              type="submit"
              className="inline-flex min-h-[44px] sm:min-h-[36px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Send className="h-3.5 w-3.5" />
              Dispatch Live Event
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
