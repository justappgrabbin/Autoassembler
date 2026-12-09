import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  Languages,
  Layers,
  ListChecks,
  Loader2,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import type {
  ArxivImplementationResult,
  ArxivPaper,
  ArxivTargetLanguage,
  EngineRuntimeMode,
  GitHubRepoSummary,
  GitHubRepoTreeResult,
  SolverFile,
} from '../types/automind';

interface ResearchGrabberViewProps {
  runtimeMode: EngineRuntimeMode;
  onChangeRuntimeMode: (mode: EngineRuntimeMode) => void;
  onLoadFilesIntoStudio: (
    files: SolverFile[],
    projectName: string,
    mode: 'replace' | 'merge',
    destination: 'studio' | 'planner' | 'translator' | 'assembler'
  ) => void;
}

const FEATURED_PAPERS = [
  { id: '1706.03762', label: 'Attention Is All You Need' },
  { id: '2006.11239', label: 'Denoising Diffusion (DDPM)' },
  { id: '1707.06347', label: 'Proximal Policy Optimization (PPO)' },
  { id: '1609.02907', label: 'Graph Convolutional Networks (GCN)' },
];

export function ResearchGrabberView({
  runtimeMode,
  onChangeRuntimeMode,
  onLoadFilesIntoStudio,
}: ResearchGrabberViewProps) {
  const [activeTab, setActiveTab] = useState<'github' | 'arxiv'>('github');

  // GitHub Grabber State
  const [ghQuery, setGhQuery] = useState('');
  const [ghLanguage, setGhLanguage] = useState('');
  const [ghSort, setGhSort] = useState<'stars' | 'updated' | 'forks' | 'best-match'>('stars');
  const [ghSearching, setGhSearching] = useState(false);
  const [ghResults, setGhResults] = useState<GitHubRepoSummary[]>([]);
  const [ghRepoInput, setGhRepoInput] = useState('');
  const [ghBranchInput, setGhBranchInput] = useState('');
  const [ghTreeLoading, setGhTreeLoading] = useState(false);
  const [ghTree, setGhTree] = useState<GitHubRepoTreeResult | null>(null);
  const [ghTreeFilter, setGhTreeFilter] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [ghGrabbing, setGhGrabbing] = useState(false);
  const [ghGrabbed, setGhGrabbed] = useState<{
    repoName: string;
    branch: string;
    totalFilesInRepo: number;
    files: SolverFile[];
    skippedBinaryCount: number;
  } | null>(null);
  const [ghError, setGhError] = useState<string | null>(null);

  // arXiv Paper-to-Code State
  const [arxivQuery, setArxivQuery] = useState('');
  const [arxivCategory, setArxivCategory] = useState('');
  const [arxivIdInput, setArxivIdInput] = useState('');
  const [arxivSearching, setArxivSearching] = useState(false);
  const [arxivPapers, setArxivPapers] = useState<ArxivPaper[]>([]);
  const [selectedPaper, setSelectedPaper] = useState<ArxivPaper | null>(null);
  const [targetLang, setTargetLang] = useState<ArxivTargetLanguage>('typescript');
  const [focusNotes, setFocusNotes] = useState('');
  const [implementing, setImplementing] = useState(false);
  const [implResult, setImplResult] = useState<ArxivImplementationResult | null>(null);
  const [previewImplPath, setPreviewImplPath] = useState<string | null>(null);
  const [arxivError, setArxivError] = useState<string | null>(null);

  const filteredTreeBlobs = useMemo(() => {
    if (!ghTree) return [];
    const needle = ghTreeFilter.trim().toLowerCase();
    return ghTree.entries
      .filter((e) => e.type === 'blob')
      .filter((e) => (!needle ? true : e.path.toLowerCase().includes(needle)));
  }, [ghTree, ghTreeFilter]);

  const handleGitHubSearch = async () => {
    if (!ghQuery.trim()) return;
    setGhSearching(true);
    setGhError(null);
    try {
      const res = await fetch('/api/github/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: ghQuery.trim(),
          language: ghLanguage.trim() || undefined,
          sort: ghSort,
          perPage: 12,
        }),
      });
      const data = (await res.json()) as { items?: GitHubRepoSummary[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'GitHub search failed.');
      setGhResults(data.items || []);
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'GitHub search failed.');
    } finally {
      setGhSearching(false);
    }
  };

  const handleInspectTree = async (repoSpec?: string, branch?: string) => {
    const targetRepo = (repoSpec ?? ghRepoInput).trim();
    if (!targetRepo) {
      setGhError('Enter a GitHub repository URL or owner/repo slug first.');
      return;
    }
    setGhRepoInput(targetRepo);
    if (branch) setGhBranchInput(branch);
    setGhTreeLoading(true);
    setGhError(null);
    setGhGrabbed(null);
    try {
      const res = await fetch('/api/github/tree', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: targetRepo,
          branch: (branch ?? ghBranchInput).trim() || undefined,
        }),
      });
      const data = (await res.json()) as GitHubRepoTreeResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not inspect repository files.');
      setGhTree(data);
      setSelectedPaths(new Set());
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Could not inspect repository files.');
    } finally {
      setGhTreeLoading(false);
    }
  };

  const handleGrabGitHub = async (onlySelected: boolean) => {
    const targetRepo = ghTree ? `${ghTree.owner}/${ghTree.repo}` : ghRepoInput.trim();
    if (!targetRepo) {
      setGhError('Enter a GitHub repository URL or owner/repo slug to grab.');
      return;
    }
    setGhGrabbing(true);
    setGhError(null);
    try {
      const res = await fetch('/api/github/grab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: targetRepo,
          branch: (ghTree?.branch || ghBranchInput).trim() || undefined,
          selectedPaths: onlySelected ? Array.from(selectedPaths) : undefined,
        }),
      });
      const data = (await res.json()) as {
        repoName?: string;
        branch?: string;
        totalFilesInRepo?: number;
        files?: SolverFile[];
        skippedBinaryCount?: number;
        error?: string;
      };
      if (!res.ok || !data.files) {
        throw new Error(data.error || 'Failed to grab repository files.');
      }
      setGhGrabbed({
        repoName: data.repoName || targetRepo,
        branch: data.branch || 'main',
        totalFilesInRepo: data.totalFilesInRepo ?? data.files.length,
        files: data.files,
        skippedBinaryCount: data.skippedBinaryCount ?? 0,
      });
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Failed to grab repository files.');
    } finally {
      setGhGrabbing(false);
    }
  };

  const toggleTreePath = (filePath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const handleArxivSearch = async () => {
    if (!arxivQuery.trim()) return;
    setArxivSearching(true);
    setArxivError(null);
    try {
      const res = await fetch('/api/arxiv/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: arxivQuery.trim(),
          category: arxivCategory.trim() || undefined,
          maxResults: 8,
        }),
      });
      const data = (await res.json()) as { papers?: ArxivPaper[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'arXiv search failed.');
      setArxivPapers(data.papers || []);
      if (data.papers && data.papers.length > 0 && !selectedPaper) {
        setSelectedPaper(data.papers[0]);
      }
    } catch (err) {
      setArxivError(err instanceof Error ? err.message : 'arXiv search failed.');
    } finally {
      setArxivSearching(false);
    }
  };

  const handleFetchArxivById = async (idOverride?: string) => {
    const target = (idOverride ?? arxivIdInput).trim();
    if (!target) {
      setArxivError('Enter an arXiv ID (e.g. 1706.03762) or https://arxiv.org/abs/... link.');
      return;
    }
    setArxivIdInput(target);
    setArxivSearching(true);
    setArxivError(null);
    setImplResult(null);
    try {
      const res = await fetch('/api/arxiv/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idOrUrl: target }),
      });
      const data = (await res.json()) as { paper?: ArxivPaper; error?: string };
      if (!res.ok || !data.paper) throw new Error(data.error || 'Could not fetch paper.');
      setSelectedPaper(data.paper);
    } catch (err) {
      setArxivError(err instanceof Error ? err.message : 'Could not fetch paper.');
    } finally {
      setArxivSearching(false);
    }
  };

  const handleImplementPaper = async () => {
    if (!selectedPaper) return;
    setImplementing(true);
    setArxivError(null);
    try {
      const res = await fetch('/api/arxiv/implement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paper: selectedPaper,
          targetLanguage: targetLang,
          focusNotes: focusNotes.trim() || undefined,
          runtimeMode,
        }),
      });
      const data = (await res.json()) as ArxivImplementationResult & { error?: string };
      if (!res.ok || !data.files) {
        throw new Error(data.error || 'Paper-to-Code implementation failed.');
      }
      setImplResult(data);
      setPreviewImplPath(data.files[0]?.path || null);
    } catch (err) {
      setArxivError(err instanceof Error ? err.message : 'Paper-to-Code implementation failed.');
    } finally {
      setImplementing(false);
    }
  };

  const previewImplFile = useMemo(
    () => implResult?.files.find((f) => f.path === previewImplPath) || implResult?.files[0] || null,
    [implResult, previewImplPath]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="text-xs font-mono uppercase tracking-wide text-slate-500">
            OPEN-SOURCE &amp; RESEARCH INGESTION
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            GitHub Grabber &amp; arXiv Paper-to-Code
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Search and selectively grab public GitHub repositories with zero file limits, or turn
            arXiv research papers into verified, runnable code in Headless (No LLM) or LLM mode.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Synthesis runtime mode"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeRuntimeMode('headless')}
              className={`min-h-[38px] rounded px-3 text-xs font-medium transition-colors ${
                runtimeMode === 'headless'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Headless (No LLM)
            </button>
            <button
              type="button"
              onClick={() => onChangeRuntimeMode('llm')}
              className={`min-h-[38px] rounded px-3 text-xs font-medium transition-colors ${
                runtimeMode === 'llm'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              With LLM
            </button>
          </div>
        </div>
      </div>

      {/* Mode Switch Tabs */}
      <div className="flex border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('github')}
          className={`inline-flex min-h-[44px] items-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors ${
            activeTab === 'github'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <GitBranch className="h-4 w-4" />
          GitHub Grabber
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('arxiv')}
          className={`inline-flex min-h-[44px] items-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors ${
            activeTab === 'arxiv'
              ? 'border-blue-700 text-blue-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <BookOpen className="h-4 w-4" />
          arXiv Paper-to-Code
        </button>
      </div>

      {/* TAB 1: GITHUB GRABBER */}
      {activeTab === 'github' && (
        <div className="space-y-5">
          {ghError && (
            <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{ghError}</span>
            </div>
          )}

          {/* Direct Repo Grab & Tree Browser Bar */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Direct Repository Grab (owner/repo or https://github.com/...)
            </div>
            <div className="grid gap-2.5 sm:grid-cols-[1fr_150px_auto_auto]">
              <input
                type="text"
                value={ghRepoInput}
                onChange={(e) => setGhRepoInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleInspectTree()}
                placeholder="karpathy/micrograd or https://github.com/owner/repo"
                className="min-h-[42px] rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="text"
                value={ghBranchInput}
                onChange={(e) => setGhBranchInput(e.target.value)}
                placeholder="Branch (auto)"
                className="min-h-[42px] rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleInspectTree()}
                disabled={ghTreeLoading}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {ghTreeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
                Browse Tree
              </button>
              <button
                type="button"
                onClick={() => handleGrabGitHub(false)}
                disabled={ghGrabbing}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {ghGrabbing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Grab Full Repo
              </button>
            </div>
          </div>

          {/* Search GitHub Public Repositories */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Search Public GitHub Repositories
            </div>
            <div className="grid gap-2.5 sm:grid-cols-[1fr_140px_140px_auto]">
              <input
                type="text"
                value={ghQuery}
                onChange={(e) => setGhQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGitHubSearch()}
                placeholder="Search tools, agents, engines, templates..."
                className="min-h-[42px] rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="text"
                value={ghLanguage}
                onChange={(e) => setGhLanguage(e.target.value)}
                placeholder="Language (e.g. ts)"
                className="min-h-[42px] rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <select
                value={ghSort}
                onChange={(e) => setGhSort(e.target.value as typeof ghSort)}
                className="min-h-[42px] rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                <option value="stars">Most Stars</option>
                <option value="updated">Recently Updated</option>
                <option value="forks">Most Forks</option>
                <option value="best-match">Best Match</option>
              </select>
              <button
                type="button"
                onClick={handleGitHubSearch}
                disabled={ghSearching}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {ghSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Search
              </button>
            </div>

            {ghResults.length > 0 && (
              <div className="grid gap-3 pt-2 md:grid-cols-2">
                {ghResults.map((repo) => (
                  <div
                    key={repo.fullName}
                    className="flex flex-col justify-between gap-2.5 rounded-md border border-slate-200 p-3.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <a
                          href={repo.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-sm font-semibold text-blue-700 hover:underline break-all"
                        >
                          {repo.fullName}
                        </a>
                        <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-slate-600 shrink-0">
                          <Star className="h-3.5 w-3.5 text-amber-500" />
                          {repo.stars.toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {repo.description || 'No description provided.'}
                      </p>
                      <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                        {repo.language && <span>{repo.language}</span>}
                        <span>branch: {repo.defaultBranch}</span>
                        {repo.license && <span>{repo.license}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleInspectTree(repo.fullName, repo.defaultBranch)}
                        className="min-h-[36px] rounded border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Browse Files
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGhRepoInput(repo.fullName);
                          setGhBranchInput(repo.defaultBranch);
                          void handleInspectTree(repo.fullName, repo.defaultBranch);
                        }}
                        className="min-h-[36px] rounded bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        Select Repo
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Selective Tree Inspector */}
          {ghTree && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-mono text-sm font-semibold text-slate-900">
                    {ghTree.owner}/{ghTree.repo} <span className="text-slate-400">@</span>{' '}
                    {ghTree.branch}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {filteredTreeBlobs.length} files shown · {selectedPaths.size} selected
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={ghTreeFilter}
                    onChange={(e) => setGhTreeFilter(e.target.value)}
                    placeholder="Filter paths..."
                    className="min-h-[38px] rounded-md border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPaths(new Set(filteredTreeBlobs.map((e) => e.path)))
                    }
                    className="min-h-[38px] rounded border border-slate-300 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Select Visible
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPaths(new Set())}
                    className="min-h-[38px] rounded border border-slate-300 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGrabGitHub(selectedPaths.size > 0)}
                    disabled={ghGrabbing}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {ghGrabbing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {selectedPaths.size > 0
                      ? `Grab ${selectedPaths.size} Selected`
                      : 'Grab All Files'}
                  </button>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded border border-slate-200">
                {filteredTreeBlobs.slice(0, 400).map((entry) => {
                  const checked = selectedPaths.has(entry.path);
                  return (
                    <label
                      key={entry.path}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTreePath(entry.path)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700"
                        />
                        <FileCode2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono text-slate-800 truncate">{entry.path}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                        {(entry.size / 1024).toFixed(1)} KB
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Grabbed Files Ready Handoff */}
          {ghGrabbed && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-teal-900">
                  <CheckCircle2 className="h-4 w-4 text-teal-700" />
                  Grabbed {ghGrabbed.files.length} text files from {ghGrabbed.repoName} (branch{' '}
                  {ghGrabbed.branch})
                </div>
                <span className="text-xs font-mono text-teal-700 tabular-nums">
                  {ghGrabbed.skippedBinaryCount} binaries skipped
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(ghGrabbed.files, ghGrabbed.repoName, 'replace', 'studio')
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Code2 className="h-4 w-4" />
                  Open in Code Studio (Replace)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(ghGrabbed.files, ghGrabbed.repoName, 'merge', 'studio')
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Folder className="h-4 w-4" />
                  Merge Into Current Workspace
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(ghGrabbed.files, ghGrabbed.repoName, 'replace', 'planner')
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <ListChecks className="h-4 w-4" />
                  Send to Mission Planner
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(
                      ghGrabbed.files,
                      ghGrabbed.repoName,
                      'replace',
                      'translator'
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Languages className="h-4 w-4" />
                  Send to Repo Translator
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(
                      ghGrabbed.files,
                      ghGrabbed.repoName,
                      'replace',
                      'assembler'
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Layers className="h-4 w-4" />
                  Send to Mesh Assembler
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ARXIV PAPER-TO-CODE */}
      {activeTab === 'arxiv' && (
        <div className="space-y-5">
          {arxivError && (
            <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{arxivError}</span>
            </div>
          )}

          {/* Direct arXiv Fetch + Quick Classics */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Fetch Paper by arXiv ID or URL
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                value={arxivIdInput}
                onChange={(e) => setArxivIdInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleFetchArxivById()}
                placeholder="1706.03762 or https://arxiv.org/abs/1706.03762"
                className="min-h-[42px] flex-1 rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleFetchArxivById()}
                disabled={arxivSearching}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {arxivSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
                Fetch Paper
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-slate-500">Quick papers:</span>
              {FEATURED_PAPERS.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => handleFetchArxivById(fp.id)}
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {fp.id} · {fp.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search arXiv */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Search arXiv Research Archive
            </div>
            <div className="grid gap-2.5 sm:grid-cols-[1fr_150px_auto]">
              <input
                type="text"
                value={arxivQuery}
                onChange={(e) => setArxivQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleArxivSearch()}
                placeholder="Search attention, diffusion, graph neural networks, LoRA..."
                className="min-h-[42px] rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <input
                type="text"
                value={arxivCategory}
                onChange={(e) => setArxivCategory(e.target.value)}
                placeholder="Cat (e.g. cs.LG)"
                className="min-h-[42px] rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleArxivSearch}
                disabled={arxivSearching}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {arxivSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Search arXiv
              </button>
            </div>

            {arxivPapers.length > 0 && (
              <div className="divide-y divide-slate-200 rounded border border-slate-200">
                {arxivPapers.map((p) => {
                  const active = selectedPaper?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPaper(p);
                        setImplResult(null);
                      }}
                      className={`flex w-full flex-col gap-1 p-3.5 text-left transition-colors ${
                        active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{p.title}</span>
                        <span className="font-mono text-xs text-slate-500 shrink-0">
                          {p.id} · {p.primaryCategory}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {p.authors.slice(0, 5).join(', ')}
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">{p.summary}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Paper & Synthesis Controls */}
          {selectedPaper && (
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-mono text-xs text-slate-500">
                    <span>arXiv:{selectedPaper.id}</span>
                    <span>·</span>
                    <span>{selectedPaper.primaryCategory}</span>
                    <span>·</span>
                    <a
                      href={selectedPaper.absUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                    >
                      Abstract <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={selectedPaper.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                    >
                      PDF <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {selectedPaper.title}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {selectedPaper.authors.slice(0, 8).join(', ')}
                  </p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-slate-700 bg-slate-50 rounded border border-slate-200 p-3.5">
                {selectedPaper.summary}
              </p>

              <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto] items-end">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Target Language</label>
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value as ArxivTargetLanguage)}
                    className="min-h-[42px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    <option value="typescript">TypeScript (Sandbox Verified)</option>
                    <option value="python">Python 3 (Stdlib + Unittest)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">
                    Optional Implementation Focus
                  </label>
                  <input
                    type="text"
                    value={focusNotes}
                    onChange={(e) => setFocusNotes(e.target.value)}
                    placeholder="e.g. Include causal mask test, benchmark helper, or clean exports..."
                    className="min-h-[42px] w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleImplementPaper}
                  disabled={implementing}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-md bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {implementing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  Generate Implementation
                </button>
              </div>
            </div>
          )}

          {/* Synthesized Implementation Result & Preview */}
          {implResult && (
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-3.5">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    {implResult.verification.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-teal-700" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-amber-600" />
                    )}
                    <span>{implResult.projectName}</span>
                    <span className="font-mono text-xs text-slate-500">
                      ({implResult.files.length} files · {implResult.detectedFamily})
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{implResult.architectureSummary}</p>
                </div>
                <div className="font-mono text-xs text-slate-600 tabular-nums">
                  {implResult.verification.ran
                    ? `${implResult.verification.ok ? 'VERIFIED' : 'NEEDS FIX'} · ${implResult.verification.commandLabel}${
                        typeof implResult.verification.testsPassed === 'number'
                          ? ` (${implResult.verification.testsPassed}/${implResult.verification.testsTotal ?? implResult.verification.testsPassed} tests)`
                          : ''
                      }`
                    : implResult.verification.commandLabel}
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
                <div className="space-y-1 rounded border border-slate-200 p-2 bg-slate-50">
                  {implResult.files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setPreviewImplPath(f.path)}
                      className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-left font-mono text-xs ${
                        previewImplFile?.path === f.path
                          ? 'bg-blue-700 text-white font-semibold'
                          : 'text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{f.path}</span>
                    </button>
                  ))}
                </div>
                <pre className="max-h-80 overflow-auto rounded border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                  {previewImplFile?.content || ''}
                </pre>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(
                      implResult.files,
                      implResult.projectName,
                      'replace',
                      'studio'
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Code2 className="h-4 w-4" />
                  Open in Code Studio
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(
                      implResult.files,
                      implResult.projectName,
                      'merge',
                      'studio'
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Check className="h-4 w-4" />
                  Merge Into Current Workspace
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(
                      implResult.files,
                      implResult.projectName,
                      'replace',
                      'planner'
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <ListChecks className="h-4 w-4" />
                  Send to Mission Planner
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLoadFilesIntoStudio(
                      implResult.files,
                      implResult.projectName,
                      'replace',
                      'assembler'
                    )
                  }
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Layers className="h-4 w-4" />
                  Send to Mesh Assembler
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
