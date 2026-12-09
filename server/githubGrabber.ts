import type {
  GitHubRepoSummary,
  GitHubRepoTreeResult,
  GitHubTreeEntry,
  SolverFile,
} from '../src/types/automind.ts';
import { importPublicGitHubRepo } from './repoTranslator.ts';

const ALLOWED_GITHUB_HOSTS = new Set(['api.github.com', 'github.com', 'codeload.github.com']);
const OWNER_REPO_SEG_REGEX = /^[a-zA-Z0-9_.-]{1,100}$/;
const BRANCH_REGEX = /^[a-zA-Z0-9._/-]{1,120}$/;

function assertAllowedGitHubUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.has(parsed.hostname)) {
    throw new Error(`Blocked non-GitHub URL: ${parsed.hostname}`);
  }
  return parsed;
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'AutoMind-Studio-GitHub-Grabber',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = (process.env.GITHUB_TOKEN || '').trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function parseGitHubRepoSpec(rawInput: string): {
  owner: string;
  repo: string;
  branch?: string;
} {
  const cleaned = rawInput.trim();
  if (!cleaned) {
    throw new Error('Provide a GitHub repository URL or owner/repo slug (e.g. karpathy/micrograd).');
  }

  let owner = '';
  let repo = '';
  let branch: string | undefined;

  if (/^https?:\/\//i.test(cleaned)) {
    const parsed = assertAllowedGitHubUrl(cleaned);
    if (parsed.hostname !== 'github.com') {
      throw new Error('Repository URL must point to https://github.com/<owner>/<repo>.');
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('GitHub URL must include both owner and repository name.');
    }
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, '');
    if (parts[2] === 'tree' && parts[3]) {
      branch = parts.slice(3).join('/');
    }
  } else {
    const parts = cleaned.replace(/^github\.com\//i, '').split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('Use owner/repo format (for example, karpathy/micrograd).');
    }
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, '');
  }

  if (!OWNER_REPO_SEG_REGEX.test(owner) || !OWNER_REPO_SEG_REGEX.test(repo)) {
    throw new Error('Invalid GitHub owner or repository name.');
  }
  if (branch && !BRANCH_REGEX.test(branch)) {
    throw new Error('Invalid GitHub branch name.');
  }

  return { owner, repo, branch };
}

export async function searchGitHubRepos(options: {
  query: string;
  language?: string;
  sort?: 'stars' | 'updated' | 'forks' | 'best-match';
  perPage?: number;
}): Promise<{ totalCount: number; items: GitHubRepoSummary[] }> {
  const baseQuery = (options.query || '').trim();
  if (!baseQuery) {
    throw new Error('Enter search keywords to search GitHub repositories.');
  }
  const lang = (options.language || '').trim().replace(/[^a-zA-Z0-9+#.-]/g, '');
  const q = lang ? `${baseQuery} language:${lang}` : baseQuery;
  const perPage = Math.min(30, Math.max(1, Number(options.perPage) || 12));

  const url = new URL('https://api.github.com/search/repositories');
  url.searchParams.set('q', q);
  url.searchParams.set('per_page', String(perPage));
  if (options.sort && options.sort !== 'best-match') {
    url.searchParams.set('sort', options.sort);
    url.searchParams.set('order', 'desc');
  }

  assertAllowedGitHubUrl(url.toString());

  const resp = await fetch(url.toString(), {
    headers: githubHeaders(),
    signal: AbortSignal.timeout(15000),
  });

  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(
      `GitHub search failed (${resp.status})${
        resp.status === 403 ? ' — GitHub rate limit reached; set GITHUB_TOKEN or try direct owner/repo grab' : ''
      }${detail ? `: ${detail.slice(0, 140)}` : ''}`
    );
  }

  const data = (await resp.json()) as {
    total_count?: number;
    items?: Array<{
      full_name?: string;
      name?: string;
      owner?: { login?: string };
      description?: string | null;
      html_url?: string;
      default_branch?: string;
      language?: string | null;
      stargazers_count?: number;
      forks_count?: number;
      updated_at?: string;
      topics?: string[];
      license?: { spdx_id?: string | null; name?: string | null } | null;
    }>;
  };

  const items: GitHubRepoSummary[] = (data.items || []).map((r) => ({
    fullName: r.full_name || `${r.owner?.login || 'unknown'}/${r.name || 'repo'}`,
    name: r.name || 'repo',
    owner: r.owner?.login || 'unknown',
    description: r.description || '',
    htmlUrl: r.html_url || `https://github.com/${r.full_name || ''}`,
    defaultBranch: r.default_branch || 'main',
    language: r.language || null,
    stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
    forks: typeof r.forks_count === 'number' ? r.forks_count : 0,
    updatedAt: r.updated_at || new Date().toISOString(),
    topics: Array.isArray(r.topics) ? r.topics.slice(0, 6) : [],
    license: r.license?.spdx_id || r.license?.name || null,
  }));

  return {
    totalCount: typeof data.total_count === 'number' ? data.total_count : items.length,
    items,
  };
}

export async function fetchGitHubRepoTree(options: {
  repoUrl: string;
  branch?: string;
}): Promise<GitHubRepoTreeResult> {
  const spec = parseGitHubRepoSpec(options.repoUrl);
  const metaUrl = `https://api.github.com/repos/${encodeURIComponent(spec.owner)}/${encodeURIComponent(spec.repo)}`;
  assertAllowedGitHubUrl(metaUrl);

  const metaResp = await fetch(metaUrl, {
    headers: githubHeaders(),
    signal: AbortSignal.timeout(15000),
  });

  let defaultBranch = options.branch?.trim() || spec.branch || 'main';
  let description = '';
  let htmlUrl = `https://github.com/${spec.owner}/${spec.repo}`;

  if (metaResp.ok) {
    const meta = (await metaResp.json()) as {
      default_branch?: string;
      description?: string | null;
      html_url?: string;
    };
    defaultBranch = options.branch?.trim() || spec.branch || meta.default_branch || 'main';
    description = meta.description || '';
    htmlUrl = meta.html_url || htmlUrl;
  } else if (metaResp.status === 404) {
    throw new Error(`GitHub repository "${spec.owner}/${spec.repo}" not found or is private.`);
  }

  if (!BRANCH_REGEX.test(defaultBranch)) {
    throw new Error('Invalid GitHub branch name.');
  }

  const treeUrl = `https://api.github.com/repos/${encodeURIComponent(spec.owner)}/${encodeURIComponent(spec.repo)}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`;
  assertAllowedGitHubUrl(treeUrl);

  const treeResp = await fetch(treeUrl, {
    headers: githubHeaders(),
    signal: AbortSignal.timeout(20000),
  });

  if (!treeResp.ok) {
    throw new Error(
      `Could not load file tree for ${spec.owner}/${spec.repo}@${defaultBranch} (${treeResp.status}).`
    );
  }

  const treeJson = (await treeResp.json()) as {
    truncated?: boolean;
    tree?: Array<{ path?: string; type?: string; size?: number }>;
  };

  const entries: GitHubTreeEntry[] = (treeJson.tree || [])
    .filter(
      (e): e is { path: string; type: 'blob' | 'tree'; size?: number } =>
        typeof e.path === 'string' && (e.type === 'blob' || e.type === 'tree')
    )
    .map((e) => ({
      path: e.path,
      type: e.type,
      size: typeof e.size === 'number' ? e.size : 0,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  return {
    owner: spec.owner,
    repo: spec.repo,
    branch: defaultBranch,
    htmlUrl,
    description,
    defaultBranch,
    entries,
    truncated: Boolean(treeJson.truncated),
  };
}

export async function grabGitHubFiles(options: {
  repoUrl: string;
  branch?: string;
  selectedPaths?: string[];
}): Promise<{
  owner: string;
  repo: string;
  branch: string;
  repoName: string;
  totalFilesInRepo: number;
  files: SolverFile[];
  skippedBinaryCount: number;
}> {
  const spec = parseGitHubRepoSpec(options.repoUrl);
  const chosenBranch = (options.branch || spec.branch || '').trim();
  const canonicalUrl = chosenBranch
    ? `https://github.com/${spec.owner}/${spec.repo}/tree/${chosenBranch}`
    : `https://github.com/${spec.owner}/${spec.repo}`;
  const imported = await importPublicGitHubRepo(canonicalUrl);

  const selected = Array.isArray(options.selectedPaths)
    ? options.selectedPaths.map((p) => p.trim().replace(/^\/+/, '')).filter(Boolean)
    : [];

  let files = imported.files;
  if (selected.length > 0) {
    const exactSet = new Set(selected);
    const folderPrefixes = selected.map((p) => (p.endsWith('/') ? p : `${p}/`));
    files = imported.files.filter(
      (f) => exactSet.has(f.path) || folderPrefixes.some((prefix) => f.path.startsWith(prefix))
    );
  }

  return {
    owner: spec.owner,
    repo: spec.repo,
    branch: imported.branch,
    repoName: `${spec.owner}/${spec.repo}`,
    totalFilesInRepo: imported.files.length,
    files,
    skippedBinaryCount: imported.skippedCount,
  };
}
