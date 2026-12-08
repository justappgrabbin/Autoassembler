import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FolderSync,
  GitBranch,
  Languages,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  EngineRuntimeMode,
  MeshPiece,
  SolverFile,
  TranslationScope,
} from '../types/automind';

interface RepoTranslatorViewProps {
  appName: string;
  pieces: MeshPiece[];
  runtimeMode: EngineRuntimeMode;
  isImporting: boolean;
  canUndoApply: boolean;
  onChangeRuntimeMode: (mode: EngineRuntimeMode) => void;
  onApplyTranslatedFilesToWorkspace: (files: SolverFile[], summary: string) => void;
  onUndoApply: () => void;
  onUploadLocalFiles: (files: FileList, stayOnCurrentPage?: boolean) => Promise<void>;
  onGoToAssembler: () => void;
  onGoToTestRunner: () => void;
}

interface TranslatorEntry {
  path: string;
  pieceId?: string;
  originalContent: string;
  translatedContent: string;
  status: 'untranslated' | 'translating' | 'translated' | 'unchanged' | 'error';
  segmentsFound: number;
  segmentsTranslated: number;
  error?: string;
}

const NON_LATIN_REGEX =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\u0900-\u097f]/;

function hasNonEnglishChars(text: string): boolean {
  return NON_LATIN_REGEX.test(text);
}

function piecesToEntries(pieces: MeshPiece[]): TranslatorEntry[] {
  const seen = new Set<string>();
  const out: TranslatorEntry[] = [];
  for (const p of pieces) {
    let relPath = (p.normalizedPath || p.name || 'file.txt')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!relPath || relPath.includes('..')) {
      relPath = p.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `file_${out.length}.txt`;
    }
    if (seen.has(relPath)) relPath = `${out.length}_${relPath}`;
    seen.add(relPath);
    out.push({
      path: relPath,
      pieceId: p.id,
      originalContent: p.content || '',
      translatedContent: p.content || '',
      status: 'untranslated',
      segmentsFound: 0,
      segmentsTranslated: 0,
    });
  }
  return out;
}

const CHINESE_SAMPLE_FILES: SolverFile[] = [
  {
    path: 'README.md',
    content: `# 智能网格控制器 (Swarm Mesh Controller)

## 项目简介
这是一个轻量级的自动化节点调度工具，用于管理本地与云端模块。

## 快速开始
1. 安装依赖：运行 \`npm install\`
2. 启动项目：运行 \`npm run dev\`
3. 在浏览器中打开 \`http://localhost:3000\` 查看控制面板。

\`\`\`bash
# 启动开发服务器
npm run dev
\`\`\`

## 功能特性
- 实时状态监控与错误提示
- 支持导出配置文件与本地保存
`,
  },
  {
    path: 'src/DashboardScreen.tsx',
    content: `import React, { useState } from 'react';

// 仪表盘主组件：展示节点运行状态
export default function DashboardScreen() {
  const [status, setStatus] = useState('运行中');

  // 切换服务状态
  const handleToggle = () => {
    setStatus((prev) => (prev === '运行中' ? '已暂停' : '运行中'));
  };

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-xl font-bold">系统控制面板</h1>
      <p className="text-sm text-slate-600">当前状态：{status}</p>
      <button onClick={handleToggle} className="rounded bg-blue-700 px-4 py-2 text-white">
        切换状态
      </button>
    </div>
  );
}
`,
  },
  {
    path: 'config.json',
    content: `{
  "appTitle": "智能网格应用",
  "welcomeMessage": "欢迎使用控制面板，请点击开始按钮。",
  "defaultMode": "auto",
  "maxNodes": 16
}
`,
  },
];

const TARGET_LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Japanese',
  'Korean',
  'Portuguese',
];

export const RepoTranslatorView: React.FC<RepoTranslatorViewProps> = ({
  appName,
  pieces,
  runtimeMode,
  isImporting,
  canUndoApply,
  onChangeRuntimeMode,
  onApplyTranslatedFilesToWorkspace,
  onUndoApply,
  onUploadLocalFiles,
  onGoToAssembler,
  onGoToTestRunner,
}) => {
  const [entries, setEntries] = useState<TranslatorEntry[]>(() => piecesToEntries(pieces));
  const [sourceLabel, setSourceLabel] = useState<string>(
    pieces.length > 0 ? `${appName} workspace` : 'No repository loaded yet'
  );
  const [githubUrl, setGithubUrl] = useState('');
  const [isImportingGithub, setIsImportingGithub] = useState(false);

  // Translation settings
  const [scope, setScope] = useState<TranslationScope>('docs-comments-ui');
  const [targetLanguage, setTargetLanguage] = useState('English');

  // File browser & diff viewer state
  const [filterMode, setFilterMode] = useState<'needs' | 'all' | 'translated'>('needs');
  const [fileSearch, setFileSearch] = useState('');
  const [selectedPath, setSelectedPath] = useState<string>(() => entries[0]?.path || '');
  const [viewMode, setViewMode] = useState<'split' | 'result'>('split');

  // Batch translation state
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [appliedToWorkspace, setAppliedToWorkspace] = useState(false);

  const stopBatchRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep selectedPath valid
  useEffect(() => {
    if (entries.length === 0) {
      setSelectedPath('');
      return;
    }
    if (!entries.some((e) => e.path === selectedPath)) {
      const firstNonEnglish = entries.find((e) => hasNonEnglishChars(e.originalContent));
      setSelectedPath(firstNonEnglish?.path || entries[0].path);
    }
  }, [entries, selectedPath]);

  const stats = useMemo(() => {
    let nonEnglish = 0;
    let translated = 0;
    let segmentsTranslated = 0;
    for (const e of entries) {
      if (hasNonEnglishChars(e.originalContent)) nonEnglish++;
      if (e.status === 'translated') {
        translated++;
        segmentsTranslated += e.segmentsTranslated;
      }
    }
    return { total: entries.length, nonEnglish, translated, segmentsTranslated };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterMode === 'needs' && !hasNonEnglishChars(e.originalContent)) return false;
      if (filterMode === 'translated' && e.status !== 'translated') return false;
      if (q && !e.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, filterMode, fileSearch]);

  const activeEntry = useMemo(
    () => entries.find((e) => e.path === selectedPath) ?? null,
    [entries, selectedPath]
  );

  const handleSyncWorkspace = () => {
    const next = piecesToEntries(pieces);
    if (next.length === 0) {
      setErrorMessage(
        'Your main workspace has no files loaded yet. Paste a public GitHub repo URL, upload a ZIP, or load the Chinese sample below.'
      );
      return;
    }
    setEntries(next);
    setSourceLabel(`${appName} workspace`);
    setErrorMessage(null);
    setNoticeMessage(
      `Synced ${next.length} files from workspace (${next.filter((e) => hasNonEnglishChars(e.originalContent)).length} contain non-English text).`
    );
    setAppliedToWorkspace(false);
  };

  const handleLoadChineseSample = () => {
    const next: TranslatorEntry[] = CHINESE_SAMPLE_FILES.map((f) => ({
      path: f.path,
      originalContent: f.content,
      translatedContent: f.content,
      status: 'untranslated',
      segmentsFound: 0,
      segmentsTranslated: 0,
    }));
    setEntries(next);
    setSourceLabel('Sample Chinese Repository');
    setSelectedPath(next[0].path);
    setFilterMode('needs');
    setErrorMessage(null);
    setNoticeMessage(
      'Loaded sample Chinese repository (README.md, DashboardScreen.tsx, config.json). Click Translate All to test code-safe English translation.'
    );
    setAppliedToWorkspace(false);
  };

  const handleImportGitHubRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubUrl.trim() || isImportingGithub || isBatchRunning) return;

    setIsImportingGithub(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    try {
      const response = await fetch('/api/github/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl: githubUrl.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        repoName?: string;
        owner?: string;
        branch?: string;
        files?: SolverFile[];
        skippedCount?: number;
        nonEnglishFileCount?: number;
        error?: string;
      };
      if (!response.ok || !Array.isArray(data.files)) {
        throw new Error(data.error || `GitHub import failed (HTTP ${response.status}).`);
      }
      const next: TranslatorEntry[] = data.files.map((f) => ({
        path: f.path,
        originalContent: f.content,
        translatedContent: f.content,
        status: 'untranslated',
        segmentsFound: 0,
        segmentsTranslated: 0,
      }));
      setEntries(next);
      setSourceLabel(`${data.owner}/${data.repoName} (${data.branch})`);
      const firstNonEng = next.find((f) => hasNonEnglishChars(f.originalContent));
      setSelectedPath(firstNonEng?.path || next[0]?.path || '');
      setFilterMode(firstNonEng ? 'needs' : 'all');
      setAppliedToWorkspace(false);
      setNoticeMessage(
        `Imported ${next.length} readable files from ${data.owner}/${data.repoName} (${data.nonEnglishFileCount ?? 0} contain non-English text).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to import repository.');
    } finally {
      setIsImportingGithub(false);
    }
  };

  const handleUploadHere = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);

    const arr = Array.from(fileList);
    const loaded: TranslatorEntry[] = [];

    for (const file of arr) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        try {
          const buf = await file.arrayBuffer();
          const zip = await JSZip.loadAsync(buf);
          for (const entry of Object.values(zip.files)) {
            if (entry.dir) continue;
            const relPath = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
            if (
              !relPath ||
              relPath.includes('..') ||
              /(?:^|\/)(?:node_modules|\.git|dist|build)\//.test(relPath)
            ) {
              continue;
            }
            const text = await entry.async('string');
            if (text.length > 400_000 || text.includes('\0')) continue;
            loaded.push({
              path: relPath,
              originalContent: text,
              translatedContent: text,
              status: 'untranslated',
              segmentsFound: 0,
              segmentsTranslated: 0,
            });
          }
        } catch (err) {
          setErrorMessage(
            err instanceof Error ? err.message : `Could not extract ${file.name}.`
          );
        }
      } else {
        const text = await file.text();
        loaded.push({
          path: file.name,
          originalContent: text,
          translatedContent: text,
          status: 'untranslated',
          segmentsFound: 0,
          segmentsTranslated: 0,
        });
      }
    }

    await onUploadLocalFiles(fileList, true);
    if (loaded.length > 0) {
      setEntries(loaded);
      setSourceLabel(arr.length === 1 ? arr[0].name : `${arr.length} uploaded files`);
      const firstNonEng = loaded.find((f) => hasNonEnglishChars(f.originalContent));
      setSelectedPath(firstNonEng?.path || loaded[0].path);
      setFilterMode(firstNonEng ? 'needs' : 'all');
      setAppliedToWorkspace(false);
      setNoticeMessage(
        `Loaded ${loaded.length} files (${loaded.filter((f) => hasNonEnglishChars(f.originalContent)).length} contain non-English text).`
      );
    }
    e.target.value = '';
  };

  const translateOneEntry = async (entry: TranslatorEntry): Promise<boolean> => {
    setEntries((prev) =>
      prev.map((item) =>
        item.path === entry.path ? { ...item, status: 'translating', error: undefined } : item
      )
    );

    try {
      const response = await fetch('/api/translate/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: entry.path,
          content: entry.originalContent,
          targetLanguage,
          scope,
          runtimeMode,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        translatedContent?: string;
        segmentsFound?: number;
        segmentsTranslated?: number;
        changed?: boolean;
        error?: string;
      };
      if (!response.ok || typeof data.translatedContent !== 'string') {
        throw new Error(data.error || `Translation failed (HTTP ${response.status}).`);
      }
      setEntries((prev) =>
        prev.map((item) =>
          item.path === entry.path
            ? {
                ...item,
                translatedContent: data.translatedContent!,
                segmentsFound: data.segmentsFound ?? 0,
                segmentsTranslated: data.segmentsTranslated ?? 0,
                status: data.changed ? 'translated' : 'unchanged',
                error: undefined,
              }
            : item
        )
      );
      setAppliedToWorkspace(false);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Translation failed.';
      setEntries((prev) =>
        prev.map((item) =>
          item.path === entry.path ? { ...item, status: 'error', error: msg } : item
        )
      );
      setErrorMessage(`${entry.path}: ${msg}`);
      return false;
    }
  };

  const handleTranslateAllNonEnglish = async () => {
    const targets = entries.filter((e) => hasNonEnglishChars(e.originalContent));
    if (targets.length === 0 || isBatchRunning) return;

    stopBatchRef.current = false;
    setIsBatchRunning(true);
    setErrorMessage(null);
    setNoticeMessage(null);
    setBatchProgress({ current: 0, total: targets.length });

    let succeeded = 0;
    for (let i = 0; i < targets.length; i++) {
      if (stopBatchRef.current) break;
      const target = targets[i];
      setSelectedPath(target.path);
      setBatchProgress({ current: i + 1, total: targets.length });
      const ok = await translateOneEntry(target);
      if (ok) succeeded++;
      else break;
    }

    setIsBatchRunning(false);
    setBatchProgress(null);
    if (!stopBatchRef.current && succeeded > 0) {
      setNoticeMessage(
        `Finished translating ${succeeded} of ${targets.length} non-English ${targets.length === 1 ? 'file' : 'files'} into ${targetLanguage} while keeping code syntax intact.`
      );
    }
  };

  const handleStopBatch = () => {
    stopBatchRef.current = true;
    setIsBatchRunning(false);
    setBatchProgress(null);
  };

  const handleRevertFile = (path: string) => {
    setEntries((prev) =>
      prev.map((item) =>
        item.path === path
          ? {
              ...item,
              translatedContent: item.originalContent,
              status: 'untranslated',
              segmentsTranslated: 0,
              error: undefined,
            }
          : item
      )
    );
  };

  const handleManualEditTranslated = (path: string, nextContent: string) => {
    setEntries((prev) =>
      prev.map((item) =>
        item.path === path
          ? {
              ...item,
              translatedContent: nextContent,
              status: nextContent !== item.originalContent ? 'translated' : 'untranslated',
            }
          : item
      )
    );
  };

  const handleApplyToWorkspace = () => {
    if (entries.length === 0) return;
    const files: SolverFile[] = entries.map((e) => ({
      path: e.path,
      content: e.translatedContent,
      pieceId: e.pieceId,
    }));
    onApplyTranslatedFilesToWorkspace(
      files,
      `Applied ${stats.translated} ${targetLanguage}-translated file${stats.translated === 1 ? '' : 's'} from ${sourceLabel}`
    );
    setAppliedToWorkspace(true);
  };

  const handleDownloadTranslatedZip = async () => {
    if (entries.length === 0) return;
    const zip = new JSZip();
    for (const e of entries) {
      zip.file(e.path, e.translatedContent);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = sourceLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'repo';
    a.download = `${slug}-${targetLanguage.toLowerCase()}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".zip,.md,.txt,.ts,.tsx,.js,.jsx,.mjs,.json,.html,.css,.py,.go,.rs,.java,.yaml,.yml,.xml"
        onChange={handleUploadHere}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Repo Translator
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Import a GitHub repository or translate your loaded files—strictly changing human-readable words in docs, comments, or UI labels to English while leaving code logic untouched.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isImporting || isBatchRunning}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-4 w-4 text-blue-700" />
            Upload Repo ZIP
          </button>

          {isBatchRunning ? (
            <button
              type="button"
              onClick={handleStopBatch}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 whitespace-nowrap"
            >
              <Square className="h-4 w-4" />
              Stop ({batchProgress ? `${batchProgress.current}/${batchProgress.total}` : '...'})
            </button>
          ) : (
            <button
              type="button"
              disabled={stats.nonEnglish === 0 || isImportingGithub}
              onClick={handleTranslateAllNonEnglish}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Languages className="h-4 w-4" />
              Translate All ({stats.nonEnglish})
            </button>
          )}
        </div>
      </div>

      {/* GitHub Importer & Translation Controls */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
        <form onSubmit={handleImportGitHubRepo} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <GitBranch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={githubUrl}
              disabled={isImportingGithub || isBatchRunning}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="Paste public GitHub repo URL (e.g. https://github.com/owner/repo)"
              className="w-full min-h-[44px] rounded-md border border-slate-300 bg-white pl-9 pr-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
            />
          </div>
          <button
            type="submit"
            disabled={!githubUrl.trim() || isImportingGithub || isBatchRunning}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isImportingGithub ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <GitBranch className="h-4 w-4" />
            )}
            {isImportingGithub ? 'Importing...' : 'Import GitHub Repo'}
          </button>
        </form>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBatchRunning || pieces.length === 0}
              onClick={handleSyncWorkspace}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <FolderSync className="h-3.5 w-3.5" />
              Sync Workspace ({pieces.length})
            </button>
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={handleLoadChineseSample}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
            >
              Load Chinese Sample
            </button>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {sourceLabel} · {stats.total} files · {stats.nonEnglish} non-English
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600">
            <label className="inline-flex items-center gap-1.5">
              <span>Scope</span>
              <select
                disabled={isBatchRunning}
                value={scope}
                onChange={(e) => setScope(e.target.value as TranslationScope)}
                className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
              >
                <option value="docs-only">Docs &amp; Markdown Only (Strictly Words)</option>
                <option value="docs-and-comments">Docs + Code Comments</option>
                <option value="docs-comments-ui">Docs + Comments + UI Text</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span>To</span>
              <select
                disabled={isBatchRunning}
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
              >
                {TARGET_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </label>

            <div
              role="group"
              aria-label="Translation engine mode"
              className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5"
            >
              <button
                type="button"
                disabled={isBatchRunning}
                onClick={() => onChangeRuntimeMode('llm')}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  runtimeMode === 'llm'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                With LLM
              </button>
              <button
                type="button"
                disabled={isBatchRunning}
                onClick={() => onChangeRuntimeMode('headless')}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  runtimeMode === 'headless'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 text-teal-700" />
                Headless (Glossary)
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Error / Notice Strips */}
      {errorMessage && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {noticeMessage && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-medium text-teal-900">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 mt-0.5 text-teal-700 shrink-0" />
            <span>{noticeMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            className="underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Delivery Action Bar (shown when repo/files are loaded) */}
      {entries.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs font-mono tabular-nums text-slate-700">
            Translated {stats.translated}/{stats.nonEnglish} non-English files ·{' '}
            {stats.segmentsTranslated} text segments updated · Code syntax preserved
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={handleApplyToWorkspace}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {appliedToWorkspace ? 'Loaded in Workspace' : 'Send to Workspace'}
            </button>

            {canUndoApply && (
              <button
                type="button"
                onClick={onUndoApply}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
            )}

            <button
              type="button"
              disabled={isBatchRunning}
              onClick={handleDownloadTranslatedZip}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download ZIP
            </button>

            <button
              type="button"
              onClick={onGoToAssembler}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Layers className="h-3.5 w-3.5" />
              Assembler
            </button>

            <button
              type="button"
              onClick={onGoToTestRunner}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Play className="h-3.5 w-3.5" />
              Test Runner
            </button>
          </div>
        </section>
      )}

      {/* Main 2-Column File & Diff Workbench */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {entries.length === 0 ? (
          <div className="mx-auto max-w-lg px-6 py-14 text-center space-y-3">
            <Languages className="mx-auto h-9 w-9 text-slate-300" />
            <h2 className="text-base font-semibold text-slate-900">
              Translate Chinese &amp; non-English repositories safely
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Paste a public GitHub URL above, upload a repository ZIP, or click{' '}
              <strong>Load Chinese Sample</strong> to see how AutoMind translates strictly the human-readable words while keeping imports, variables, and code syntax untouched.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={handleLoadChineseSample}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Languages className="h-4 w-4" />
                Load Chinese Sample Repo
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4" />
                Upload Repo ZIP
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[480px]">
            {/* Left File List */}
            <div className="border-b lg:border-b-0 lg:border-r border-slate-200 lg:col-span-4 p-3 space-y-3">
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
                {(
                  [
                    { id: 'needs', label: 'Non-English', count: stats.nonEnglish },
                    { id: 'all', label: 'All Files', count: stats.total },
                    { id: 'translated', label: 'Translated', count: stats.translated },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`flex-1 inline-flex min-h-[36px] items-center justify-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      filterMode === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-400">
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={fileSearch}
                  onChange={(e) => setFileSearch(e.target.value)}
                  placeholder="Filter files..."
                  className="w-full min-h-[38px] rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-base sm:text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                {filteredEntries.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No files match this filter.
                  </p>
                ) : (
                  filteredEntries.map((item) => {
                    const active = item.path === selectedPath;
                    const nonEng = hasNonEnglishChars(item.originalContent);
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => setSelectedPath(item.path)}
                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-2.5 text-left rounded transition-colors ${
                          active ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <span className="truncate font-mono text-xs">{item.path}</span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums shrink-0">
                          {item.status === 'translating' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                          ) : item.status === 'translated' ? (
                            <span className="text-teal-700 font-semibold">Done</span>
                          ) : item.status === 'error' ? (
                            <span className="text-red-600 font-semibold">Err</span>
                          ) : nonEng ? (
                            <span className="text-amber-700">Non-EN</span>
                          ) : (
                            <span className="text-slate-400">EN</span>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Before / After Inspector */}
            <div className="lg:col-span-8 flex flex-col">
              {activeEntry ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                        {activeEntry.path}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        {activeEntry.status === 'translated'
                          ? `${activeEntry.segmentsTranslated}/${activeEntry.segmentsFound} text segments translated`
                          : activeEntry.status === 'unchanged'
                          ? 'No translatable segments in current scope'
                          : hasNonEnglishChars(activeEntry.originalContent)
                          ? 'Contains non-English words ready to translate'
                          : 'Already English'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBatchRunning || activeEntry.status === 'translating'}
                        onClick={() => translateOneEntry(activeEntry)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        {activeEntry.status === 'translating' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Languages className="h-3.5 w-3.5" />
                        )}
                        Translate File
                      </button>

                      {activeEntry.translatedContent !== activeEntry.originalContent && (
                        <button
                          type="button"
                          disabled={isBatchRunning}
                          onClick={() => handleRevertFile(activeEntry.path)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Revert
                        </button>
                      )}

                      <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5">
                        <button
                          type="button"
                          onClick={() => setViewMode('split')}
                          className={`rounded px-2 py-1 text-xs font-medium ${
                            viewMode === 'split'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          Before / After
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewMode('result')}
                          className={`rounded px-2 py-1 text-xs font-medium ${
                            viewMode === 'result'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          Edit Result
                        </button>
                      </div>
                    </div>
                  </div>

                  {viewMode === 'split' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 flex-1">
                      <div className="flex flex-col min-h-[380px]">
                        <div className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600">
                          Original
                        </div>
                        <pre className="flex-1 overflow-auto p-3 font-mono text-xs leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                          {activeEntry.originalContent}
                        </pre>
                      </div>
                      <div className="flex flex-col min-h-[380px]">
                        <div className="border-b border-slate-200 bg-teal-50/60 px-3 py-1.5 text-[11px] font-semibold text-teal-800">
                          Translated ({targetLanguage} · Code Syntax Preserved)
                        </div>
                        <pre className="flex-1 overflow-auto p-3 font-mono text-xs leading-relaxed text-slate-900 whitespace-pre-wrap break-words">
                          {activeEntry.translatedContent}
                        </pre>
                      </div>
                    </div>
                  ) : (
                    <textarea
                      value={activeEntry.translatedContent}
                      onChange={(e) =>
                        handleManualEditTranslated(activeEntry.path, e.target.value)
                      }
                      spellCheck={false}
                      className="flex-1 min-h-[420px] w-full resize-none bg-white p-4 font-mono text-xs leading-relaxed text-slate-900 focus:outline-none"
                    />
                  )}
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
                  Select a file on the left to inspect or translate it.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
