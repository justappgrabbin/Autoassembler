import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Code2,
  Compass,
  Cpu,
  GitBranch,
  HardDrive,
  Languages,
  Layers,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  Play,
  Redo2,
  Settings,
  ShieldCheck,
  Terminal,
  Undo2,
  X,
} from 'lucide-react';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  DriveAuthError,
  fetchDriveFileArrayBuffer,
  fetchDriveFileContent,
  listDriveFiles,
  listSavedArtifacts,
  locateAutomatonAndAutoMindFiles,
  uploadArtifactToDrive,
} from './services/googleDrive';
import { extractPiecesFromZipBuffer, isZipFileItem } from './utils/zipExtractor';
import { applyUniformFunction } from './utils/uniformizer';
import {
  buildSuggestedAppHtml,
  generateSuggestedLayout,
  reconcileSuggestedLayout,
} from './utils/autoAssembler';
import {
  clearWorkspaceSnapshot,
  deleteGalleryApp,
  deleteGalleryAppsBatch,
  deleteLearnedSolution,
  listGalleryApps,
  listLearnedSolutions,
  loadWorkspaceSnapshot,
  recordLearnedSolutionReuse,
  saveGalleryApp,
  saveLearnedSolution,
  saveWorkspaceSnapshot,
} from './utils/workspacePersistence';
import type {
  AiWorkspaceAction,
  AppRuntimeSettings,
  ChangeRequestThread,
  DriveFileItem,
  EngineRuntimeMode,
  LayoutNavItem,
  LearnedSolution,
  MeshEdge,
  MeshLayer,
  MeshPiece,
  PendingDriveWrite,
  PersistedWorkspaceSnapshot,
  PieceRole,
  QuantizationOptions,
  SavedGalleryApp,
  SkippedArchiveEntry,
  SolverFile,
  SuggestedLayoutConfig,
  UniformizationReport,
} from './types/automind';
import {
  assembleCoherentAutoMindApp,
  buildReferenceTemplatePieces,
  countNumericArrays,
  createMeshPiece,
  extractSymbols,
  layoutPiecesOnCanvas,
  PROJECT_PROFILES,
} from './utils/meshAssembler';
import { DriveConfirmModal } from './components/DriveConfirmModal';
import { DriveLocatorView } from './components/DriveLocatorView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { MeshAssemblerView } from './components/MeshAssemblerView';
import { ExecutableTestView } from './components/ExecutableTestView';
import { AppQuantizerView } from './components/AppQuantizerView';
import { SavedArtifactsView } from './components/SavedArtifactsView';
import { SaveClearModal } from './components/SaveClearModal';
import { ChangeRequestsView } from './components/ChangeRequestsView';
import { AssignmentEngineView } from './components/AssignmentEngineView';
import { SwarmWorkerPanel } from './components/SwarmWorkerPanel';
import { SettingsMcpView } from './components/SettingsMcpView';
import { RepoTranslatorView } from './components/RepoTranslatorView';
import { PlannerView } from './components/PlannerView';
import { ResearchGrabberView } from './components/ResearchGrabberView';
import { CodeStudioView } from './components/CodeStudioView';
import { CapabilitiesView } from './components/CapabilitiesView';
import { MorphologicalRegistrationView } from './components/MorphologicalRegistrationView';
import { GenerativeSystemsView } from './components/GenerativeSystemsView';

type ActiveSection =
  | 'locator'
  | 'research'
  | 'planner'
  | 'studio'
  | 'assembler'
  | 'solver'
  | 'capabilities'
  | 'morphology'
  | 'generative'
  | 'test'
  | 'requests'
  | 'quantizer'
  | 'artifacts'
  | 'translator'
  | 'settings';

interface FolderCrumb {
  id: string;
  name: string;
}

interface WorkspaceHistoryEntry {
  label: string;
  appName: string;
  pieces: MeshPiece[];
  customEdges: MeshEdge[];
  customSuggestedLayout: SuggestedLayoutConfig | null;
}

const SECTION_LABELS: Record<ActiveSection, string> = {
  locator: 'Drive Locator',
  research: 'GitHub & arXiv',
  planner: 'Mission Planner',
  studio: 'Code Studio',
  assembler: 'Mesh Assembler',
  solver: 'Assignment Engine',
  capabilities: 'Core Capabilities',
  morphology: 'Subject Mesh',
  generative: 'Generative Systems',
  test: 'Test Runner',
  requests: 'Change Requests',
  quantizer: 'App Quantizer',
  artifacts: 'Gallery & Saved',
  translator: 'Repo Translator',
  settings: 'Settings & MCP',
};

const STANDALONE_ANDROID = import.meta.env.VITE_STANDALONE_ANDROID === 'true';

const DEFAULT_RUNTIME_SETTINGS: AppRuntimeSettings = {
  runtimeMode: STANDALONE_ANDROID ? 'headless' : 'llm',
  autoSyncMcpWorkspace: !STANDALONE_ANDROID,
  defaultMaxCycles: 4,
  defaultVerifyMode: 'auto',
};

const RUNTIME_SETTINGS_STORAGE_KEY = 'automind_runtime_settings_v1';

function loadInitialRuntimeSettings(): AppRuntimeSettings {
  try {
    const raw = window.localStorage.getItem(RUNTIME_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_RUNTIME_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppRuntimeSettings>;
    return {
      runtimeMode: parsed.runtimeMode === 'headless' ? 'headless' : 'llm',
      autoSyncMcpWorkspace:
        typeof parsed.autoSyncMcpWorkspace === 'boolean' ? parsed.autoSyncMcpWorkspace : true,
      defaultMaxCycles:
        typeof parsed.defaultMaxCycles === 'number' &&
        parsed.defaultMaxCycles >= 1 &&
        parsed.defaultMaxCycles <= 6
          ? parsed.defaultMaxCycles
          : 4,
      defaultVerifyMode:
        parsed.defaultVerifyMode === 'compile' ||
        parsed.defaultVerifyMode === 'test' ||
        parsed.defaultVerifyMode === 'run'
          ? parsed.defaultVerifyMode
          : 'auto',
    };
  } catch {
    return DEFAULT_RUNTIME_SETTINGS;
  }
}

const VALID_LAYERS = new Set<MeshLayer>([
  'config-weights',
  'mesh-core',
  'automind-engine',
  'state-memory',
  'interface-ui',
]);

const VALID_ROLES = new Set<PieceRole>(['screen', 'core', 'metadata']);

function sanitizePieces(rawPieces: unknown): MeshPiece[] {
  if (!Array.isArray(rawPieces)) return [];
  const clean: MeshPiece[] = [];
  rawPieces.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const p = item as Partial<MeshPiece>;
    const content = typeof p.content === 'string' ? p.content : '';
    const layer: MeshLayer =
      p.layer && VALID_LAYERS.has(p.layer) ? p.layer : 'automind-engine';
    const role: PieceRole = p.role && VALID_ROLES.has(p.role) ? p.role : 'core';
    clean.push({
      id: typeof p.id === 'string' && p.id ? p.id : `piece_${idx}`,
      name: typeof p.name === 'string' && p.name ? p.name : `module-${idx}.txt`,
      mimeType: typeof p.mimeType === 'string' ? p.mimeType : 'text/plain',
      size: typeof p.size === 'number' ? p.size : content.length,
      modifiedTime: p.modifiedTime,
      webViewLink: p.webViewLink,
      source: p.source === 'drive' ? 'drive' : 'local',
      matchReason: p.matchReason,
      archiveOrigin: p.archiveOrigin,
      layer,
      role,
      metadataReason: p.metadataReason,
      normalizedPath: p.normalizedPath,
      isDuplicateOf: p.isDuplicateOf,
      content,
      contentLoaded: p.contentLoaded !== false,
      contentError: p.contentError,
      included: typeof p.included === 'boolean' ? p.included : role !== 'metadata',
      order: typeof p.order === 'number' ? p.order : idx,
      extractedSymbols: Array.isArray(p.extractedSymbols) ? p.extractedSymbols : [],
      detectedLinks: Array.isArray(p.detectedLinks) ? p.detectedLinks : [],
      numericArraysCount: typeof p.numericArraysCount === 'number' ? p.numericArraysCount : 0,
      floatCount: typeof p.floatCount === 'number' ? p.floatCount : 0,
      byteSize: typeof p.byteSize === 'number' ? p.byteSize : content.length,
      x: typeof p.x === 'number' && Number.isFinite(p.x) ? p.x : 300,
      y: typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : 90 + idx * 90,
    });
  });
  return layoutPiecesOnCanvas(clean);
}

function sanitizeChangeRequests(raw: unknown): ChangeRequestThread[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is ChangeRequestThread => Boolean(item && typeof item === 'object'))
    .map((t, idx) => ({
      id: typeof t.id === 'string' && t.id ? t.id : `req_${idx}`,
      title: typeof t.title === 'string' && t.title ? t.title : 'Change Request',
      status: t.status === 'in-progress' || t.status === 'done' ? t.status : 'open',
      priority: t.priority === 'high' ? 'high' : 'normal',
      targetPieceId: typeof t.targetPieceId === 'string' ? t.targetPieceId : undefined,
      targetPieceName: typeof t.targetPieceName === 'string' ? t.targetPieceName : undefined,
      createdBy: typeof t.createdBy === 'string' && t.createdBy ? t.createdBy : 'You',
      createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
      updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : new Date().toISOString(),
      messages: Array.isArray(t.messages)
        ? t.messages
            .filter((m) => Boolean(m && typeof m === 'object' && typeof m.body === 'string'))
            .map((m, mIdx) => ({
              id: typeof m.id === 'string' && m.id ? m.id : `msg_${idx}_${mIdx}`,
              author: typeof m.author === 'string' && m.author ? m.author : 'You',
              role:
                m.role === 'assistant' || m.role === 'builder' || m.role === 'note'
                  ? m.role
                  : 'requester',
              body: m.body,
              createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
              referencedPieceName:
                typeof m.referencedPieceName === 'string' ? m.referencedPieceName : undefined,
              appliedChanges: Array.isArray(m.appliedChanges)
                ? m.appliedChanges.filter((c): c is string => typeof c === 'string')
                : undefined,
            }))
        : [],
    }));
}

function isValidSection(val: unknown): val is ActiveSection {
  return (
    val === 'locator' ||
    val === 'research' ||
    val === 'planner' ||
    val === 'studio' ||
    val === 'assembler' ||
    val === 'solver' ||
    val === 'capabilities' ||
    val === 'morphology' ||
    val === 'generative' ||
    val === 'test' ||
    val === 'requests' ||
    val === 'quantizer' ||
    val === 'artifacts' ||
    val === 'translator' ||
    val === 'settings'
  );
}

export default function App() {
  const [section, setSection] = useState<ActiveSection>('locator');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Auth state (token strictly cached in memory inside googleAuth.ts + React state)
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Drive Locator state
  const [locatorMode, setLocatorMode] = useState<'auto' | 'browse'>('auto');
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [mimeFilter, setMimeFilter] = useState<'all' | 'folders' | 'archives' | 'code' | 'docs'>('all');
  const [folderPath, setFolderPath] = useState<FolderCrumb[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [importedArchiveIds, setImportedArchiveIds] = useState<Set<string>>(new Set());

  // Generalized Project Profile state (defaults to AutoMind & Automaton Mesh)
  const [activeProfileId, setActiveProfileId] = useState<string>(PROJECT_PROFILES[0].id);
  const [customKeywordsText, setCustomKeywordsText] = useState<string>(
    PROJECT_PROFILES[0].keywords.join(', ')
  );

  // Mesh Assembler & Auto-Assembler state
  const [appName, setAppName] = useState('AutoMind');
  const [pieces, setPieces] = useState<MeshPiece[]>([]);
  const [skippedArchiveEntries, setSkippedArchiveEntries] = useState<SkippedArchiveEntry[]>([]);
  const [customEdges, setCustomEdges] = useState<MeshEdge[]>([]);
  const [customSuggestedLayout, setCustomSuggestedLayout] =
    useState<SuggestedLayoutConfig | null>(null);
  const [uniformReport, setUniformReport] = useState<UniformizationReport | null>(null);
  const [preUniformSnapshot, setPreUniformSnapshot] = useState<MeshPiece[] | null>(null);

  // Change Requests Studio & AI undo state
  const [changeRequests, setChangeRequests] = useState<ChangeRequestThread[]>([]);
  const [lastAiUndoSnapshot, setLastAiUndoSnapshot] = useState<{
    appName: string;
    pieces: MeshPiece[];
    customSuggestedLayout: SuggestedLayoutConfig | null;
    customEdges: MeshEdge[];
  } | null>(null);

  // Global Workspace Undo / Redo history stack
  const [workspaceUndoStack, setWorkspaceUndoStack] = useState<WorkspaceHistoryEntry[]>([]);
  const [workspaceRedoStack, setWorkspaceRedoStack] = useState<WorkspaceHistoryEntry[]>([]);

  // Assignment Engine Learned Memory, Runtime Settings & undo state
  const [learnedSolutions, setLearnedSolutions] = useState<LearnedSolution[]>([]);
  const [lastSolverUndoPieces, setLastSolverUndoPieces] = useState<MeshPiece[] | null>(null);
  const [runtimeSettings, setRuntimeSettings] = useState<AppRuntimeSettings>(
    loadInitialRuntimeSettings
  );
  // Multi-agent MCP Studio admin Bearer token (strictly in memory, never localStorage)
  const [studioAdminToken, setStudioAdminToken] = useState<string>('');
  const [requiresManualAdminToken, setRequiresManualAdminToken] = useState<boolean>(false);
  const [activeMcpWorkspaceId, setActiveMcpWorkspaceId] = useState<string>('ws_studio');

  // Local browser persistence & Gallery state (IndexedDB)
  const [workspaceHydrated, setWorkspaceHydrated] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [galleryApps, setGalleryApps] = useState<SavedGalleryApp[]>([]);
  const [activeGalleryId, setActiveGalleryId] = useState<string | null>(null);
  const [saveClearModalMode, setSaveClearModalMode] = useState<'save' | 'clear' | null>(null);
  const [restoringDriveFileId, setRestoringDriveFileId] = useState<string | null>(null);

  const activeProfile = useMemo(
    () => PROJECT_PROFILES.find((p) => p.id === activeProfileId) ?? PROJECT_PROFILES[0],
    [activeProfileId]
  );

  const activeKeywords = useMemo(
    () =>
      customKeywordsText
        .split(',')
        .map((k) => k.trim())
        .filter((k) => k.length > 0),
    [customKeywordsText]
  );

  // App Quantizer state
  const [quantOptions, setQuantOptions] = useState<QuantizationOptions>({
    bitWidth: 'int8',
    symmetric: false,
    stripComments: true,
    minifyWhitespace: true,
    internJsonKeys: true,
    pruneEmptyMetadata: true,
    embedDequantizerShim: true,
  });

  // Saved Drive Artifacts & Confirmation Modal state
  const [savedArtifacts, setSavedArtifacts] = useState<DriveFileItem[]>([]);
  const [artifactsLoading, setArtifactsLoading] = useState(false);
  const [artifactsError, setArtifactsError] = useState<string | null>(null);
  const [pendingWrite, setPendingWrite] = useState<PendingDriveWrite | null>(null);
  const [isWritingDrive, setIsWritingDrive] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const isAuthenticated = Boolean(user && accessToken);

  const showNotice = useCallback((message: string) => {
    setStatusNotice(message);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === message ? null : curr));
    }, 5000);
  }, []);

  const pushWorkspaceHistory = useCallback(
    (label: string) => {
      const snapshot: WorkspaceHistoryEntry = {
        label,
        appName,
        pieces: pieces.map((p) => ({ ...p })),
        customEdges: customEdges.map((e) => ({ ...e })),
        customSuggestedLayout,
      };
      setWorkspaceUndoStack((prev) => [...prev.slice(-29), snapshot]);
      setWorkspaceRedoStack([]);
    },
    [appName, customEdges, customSuggestedLayout, pieces]
  );

  const handleWorkspaceUndo = useCallback(() => {
    if (workspaceUndoStack.length === 0) return;
    const prevEntry = workspaceUndoStack[workspaceUndoStack.length - 1];
    const currentEntry: WorkspaceHistoryEntry = {
      label: prevEntry.label,
      appName,
      pieces: pieces.map((p) => ({ ...p })),
      customEdges: customEdges.map((e) => ({ ...e })),
      customSuggestedLayout,
    };
    setWorkspaceUndoStack((stack) => stack.slice(0, -1));
    setWorkspaceRedoStack((stack) => [currentEntry, ...stack.slice(0, 29)]);
    setAppName(prevEntry.appName);
    setPieces(prevEntry.pieces);
    setCustomEdges(prevEntry.customEdges);
    setCustomSuggestedLayout(prevEntry.customSuggestedLayout);
    showNotice(`Undid: ${prevEntry.label}`);
  }, [appName, customEdges, customSuggestedLayout, pieces, showNotice, workspaceUndoStack]);

  const handleWorkspaceRedo = useCallback(() => {
    if (workspaceRedoStack.length === 0) return;
    const nextEntry = workspaceRedoStack[0];
    const currentEntry: WorkspaceHistoryEntry = {
      label: nextEntry.label,
      appName,
      pieces: pieces.map((p) => ({ ...p })),
      customEdges: customEdges.map((e) => ({ ...e })),
      customSuggestedLayout,
    };
    setWorkspaceRedoStack((stack) => stack.slice(1));
    setWorkspaceUndoStack((stack) => [...stack.slice(-29), currentEntry]);
    setAppName(nextEntry.appName);
    setPieces(nextEntry.pieces);
    setCustomEdges(nextEntry.customEdges);
    setCustomSuggestedLayout(nextEntry.customSuggestedLayout);
    showNotice(`Redid: ${nextEntry.label}`);
  }, [appName, customEdges, customSuggestedLayout, pieces, showNotice, workspaceRedoStack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (workspaceUndoStack.length > 0) {
          e.preventDefault();
          handleWorkspaceUndo();
        }
      } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
        if (workspaceRedoStack.length > 0) {
          e.preventDefault();
          handleWorkspaceRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleWorkspaceRedo, handleWorkspaceUndo, workspaceRedoStack.length, workspaceUndoStack.length]);

  const handleAuthExpiry = useCallback(() => {
    setAccessToken(null);
    setAuthError('Your Google Drive session expired. Sign in again to continue.');
  }, []);

  // Initialize Firebase auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser, token) => {
        setUser(authedUser);
        setAccessToken(token);
        setAuthError(null);
      },
      (existingUser) => {
        setUser(existingUser);
        setAccessToken(null);
      }
    );
    return unsubscribe;
  }, []);

  const loadDriveView = useCallback(
    async (
      token: string,
      mode: 'auto' | 'browse',
      opts?: {
        search?: string;
        folderId?: string;
        filter?: 'all' | 'folders' | 'archives' | 'code' | 'docs';
        keywordsOverride?: string[];
      }
    ) => {
      setDriveLoading(true);
      setDriveError(null);
      try {
        if (mode === 'auto') {
          const located = await locateAutomatonAndAutoMindFiles(
            token,
            opts?.keywordsOverride ?? activeKeywords
          );
          setDriveFiles(located);
        } else {
          const { files } = await listDriveFiles(token, {
            searchText: opts?.search,
            folderId: opts?.folderId,
            mimeFilter: opts?.filter,
          });
          setDriveFiles(files);
        }
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleAuthExpiry();
        } else {
          setDriveError(err instanceof Error ? err.message : 'Unable to load Google Drive files.');
        }
      } finally {
        setDriveLoading(false);
      }
    },
    [handleAuthExpiry, activeKeywords]
  );

  const loadSavedDriveArtifacts = useCallback(
    async (token: string) => {
      setArtifactsLoading(true);
      setArtifactsError(null);
      try {
        const items = await listSavedArtifacts(token);
        setSavedArtifacts(items);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleAuthExpiry();
        } else {
          setArtifactsError(
            err instanceof Error ? err.message : 'Could not fetch saved Drive artifacts.'
          );
        }
      } finally {
        setArtifactsLoading(false);
      }
    },
    [handleAuthExpiry]
  );

  // Trigger Drive load when auth or browse parameters change
  useEffect(() => {
    if (!accessToken) return;
    const currentFolderId = folderPath.length > 0 ? folderPath[folderPath.length - 1].id : undefined;
    loadDriveView(accessToken, locatorMode, {
      search: searchText,
      folderId: currentFolderId,
      filter: mimeFilter,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, locatorMode, folderPath, mimeFilter]);

  useEffect(() => {
    if (!accessToken || section !== 'artifacts') return;
    loadSavedDriveArtifacts(accessToken);
  }, [accessToken, section, loadSavedDriveArtifacts]);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      showNotice('Connected to Google Drive. Scanning for Automaton Mesh and AutoMind files.');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setAccessToken(null);
    setDriveFiles([]);
    setSavedArtifacts([]);
    setFolderPath([]);
    showNotice('Signed out of Google Drive.');
  };

  const importedIds = useMemo(() => new Set(pieces.map((p) => p.id)), [pieces]);

  const assembledApp = useMemo(
    () => assembleCoherentAutoMindApp(appName, pieces, customEdges),
    [appName, pieces, customEdges]
  );

  const suggestedLayout = useMemo(
    () => reconcileSuggestedLayout(customSuggestedLayout, pieces, assembledApp.edges),
    [customSuggestedLayout, pieces, assembledApp.edges]
  );

  // Restore saved workspace, Gallery apps & Learned Solutions from IndexedDB on initial mount
  useEffect(() => {
    let active = true;
    Promise.all([loadWorkspaceSnapshot(), listGalleryApps(), listLearnedSolutions()])
      .then(([snapshot, savedGallery, savedLearned]) => {
        if (!active) return;
        setGalleryApps(savedGallery);
        setLearnedSolutions(savedLearned);
        if (snapshot) {
          const safePieces = sanitizePieces(snapshot.pieces);
          setAppName(snapshot.appName || 'AutoMind');
          if (snapshot.activeProfileId) setActiveProfileId(snapshot.activeProfileId);
          if (snapshot.customKeywordsText) setCustomKeywordsText(snapshot.customKeywordsText);
          if (snapshot.activeGalleryId) setActiveGalleryId(snapshot.activeGalleryId);
          setPieces(safePieces);
          setSkippedArchiveEntries(
            Array.isArray(snapshot.skippedArchiveEntries) ? snapshot.skippedArchiveEntries : []
          );
          setCustomEdges(Array.isArray(snapshot.customEdges) ? snapshot.customEdges : []);
          setCustomSuggestedLayout(snapshot.suggestedLayout ?? null);
          setUniformReport(snapshot.uniformReport ?? null);
          setChangeRequests(sanitizeChangeRequests(snapshot.changeRequests));
          if (snapshot.quantOptions) setQuantOptions(snapshot.quantOptions);
          if (snapshot.runtimeSettings) {
            setRuntimeSettings((prev) => ({
              ...prev,
              ...snapshot.runtimeSettings,
              runtimeMode:
                snapshot.runtimeSettings?.runtimeMode === 'headless' ? 'headless' : 'llm',
            }));
          }
          if (snapshot.savedAt) setLastSavedAt(snapshot.savedAt);
          if (safePieces.length > 0) {
            const nextSec = isValidSection(snapshot.lastSection)
              ? snapshot.lastSection === 'locator'
                ? 'assembler'
                : snapshot.lastSection
              : 'assembler';
            setSection(nextSec);
            showNotice(
              `Restored your saved workspace (${safePieces.length} piece${
                safePieces.length === 1 ? '' : 's'
              }).`
            );
          } else if (
            snapshot.lastSection === 'requests' ||
            snapshot.lastSection === 'settings' ||
            snapshot.lastSection === 'solver' ||
            snapshot.lastSection === 'capabilities' ||
            snapshot.lastSection === 'morphology' ||
            snapshot.lastSection === 'generative' ||
            snapshot.lastSection === 'translator'
          ) {
            setSection(snapshot.lastSection);
          }
        }
      })
      .catch(() => {
        // Ignore corrupt local snapshot on boot
      })
      .finally(() => {
        if (active) setWorkspaceHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [showNotice]);

  // Debounced auto-save to IndexedDB whenever workspace state changes
  useEffect(() => {
    if (!workspaceHydrated) return;
    const timer = window.setTimeout(() => {
      const savedAt = new Date().toISOString();
      const snapshot: PersistedWorkspaceSnapshot = {
        version: 1,
        savedAt,
        activeGalleryId,
        appName,
        activeProfileId,
        customKeywordsText,
        lastSection: section,
        pieces,
        skippedArchiveEntries,
        customEdges,
        suggestedLayout: customSuggestedLayout,
        uniformReport,
        quantOptions,
        changeRequests,
        runtimeSettings,
      };
      saveWorkspaceSnapshot(snapshot)
        .then(() => setLastSavedAt(savedAt))
        .catch(() => {
          // Ignore storage quota issues silently so editing is never interrupted
        });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [
    workspaceHydrated,
    activeGalleryId,
    appName,
    activeProfileId,
    customKeywordsText,
    section,
    pieces,
    skippedArchiveEntries,
    customEdges,
    customSuggestedLayout,
    uniformReport,
    quantOptions,
    changeRequests,
    runtimeSettings,
  ]);

  // Persist runtime settings quickly to localStorage so Headless/LLM preference survives immediately
  useEffect(() => {
    try {
      window.localStorage.setItem(RUNTIME_SETTINGS_STORAGE_KEY, JSON.stringify(runtimeSettings));
    } catch {
      // Ignore storage quota errors
    }
  }, [runtimeSettings]);

  // Bootstrap in-memory Studio Admin Bearer token for protected workspace & MCP routes
  useEffect(() => {
    let active = true;
    fetch('/api/auth/studio-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AutoMind-Studio': '1',
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            token?: string;
            requiresManualToken?: boolean;
            defaultWorkspaceId?: string;
          } | null
        ) => {
          if (!active || !data) return;
          if (data.requiresManualToken) {
            setRequiresManualAdminToken(true);
            return;
          }
          if (typeof data.token === 'string' && data.token) {
            setStudioAdminToken(data.token);
            setRequiresManualAdminToken(false);
          }
          if (typeof data.defaultWorkspaceId === 'string' && data.defaultWorkspaceId) {
            setActiveMcpWorkspaceId((curr) => curr || data.defaultWorkspaceId!);
          }
        }
      )
      .catch(() => {
        // Ignore offline/network errors on boot
      });
    return () => {
      active = false;
    };
  }, []);

  // Automatically keep the selected persistent MCP workspace synced when enabled in settings
  useEffect(() => {
    if (!workspaceHydrated || !runtimeSettings.autoSyncMcpWorkspace || !studioAdminToken) return;
    const timer = window.setTimeout(() => {
      const seen = new Set<string>();
      const files: SolverFile[] = [];
      for (const p of pieces) {
        if (!p.included && p.role === 'metadata') continue;
        let relPath = (p.normalizedPath || p.name || 'file.txt')
          .replace(/\\/g, '/')
          .replace(/^\/+/, '');
        if (!relPath || relPath.includes('..')) {
          relPath = p.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `piece_${files.length}.txt`;
        }
        if (seen.has(relPath)) relPath = `${files.length}_${relPath}`;
        seen.add(relPath);
        files.push({ path: relPath, content: p.content || '', pieceId: p.id });
      }
      fetch(`/api/workspaces/${encodeURIComponent(activeMcpWorkspaceId)}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studioAdminToken}`,
        },
        body: JSON.stringify({ appName, files }),
      }).catch(() => {
        // Silent background sync
      });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    workspaceHydrated,
    runtimeSettings.autoSyncMcpWorkspace,
    studioAdminToken,
    activeMcpWorkspaceId,
    appName,
    pieces,
  ]);

  const handleChangeRuntimeMode = useCallback((mode: EngineRuntimeMode) => {
    setRuntimeSettings((prev) => ({ ...prev, runtimeMode: mode }));
  }, []);

  const handleImportDriveFiles = async (items: DriveFileItem[]) => {
    const token = accessToken ?? getAccessToken();
    if (!token) {
      handleAuthExpiry();
      return;
    }

    const toFetch = items.filter(
      (item) => !importedIds.has(item.id) && !importedArchiveIds.has(item.id)
    );
    if (toFetch.length === 0) {
      setSection('assembler');
      return;
    }

    setIsImporting(true);
    setImportProgress(
      `Fetching ${toFetch.length} item${toFetch.length === 1 ? '' : 's'} from Google Drive...`
    );

    const newlyLoaded: MeshPiece[] = [];
    const newSkippedEntries: SkippedArchiveEntry[] = [];
    const extractedArchives: string[] = [];
    let totalSkipped = 0;

    try {
      for (let i = 0; i < toFetch.length; i++) {
        const file = toFetch[i];
        const isZip = isZipFileItem(file);
        setImportProgress(
          isZip
            ? `Downloading and extracting ${file.name} (${i + 1} of ${toFetch.length})...`
            : `Reading ${file.name} (${i + 1} of ${toFetch.length})...`
        );
        try {
          if (isZip) {
            const buffer = await fetchDriveFileArrayBuffer(token, file.id);
            const result = await extractPiecesFromZipBuffer(
              buffer,
              file.name,
              'drive',
              file.id,
              pieces.length + newlyLoaded.length
            );
            newlyLoaded.push(...result.pieces);
            newSkippedEntries.push(...result.skippedEntries);
            totalSkipped += result.skippedCount;
            extractedArchives.push(file.id);
          } else {
            const content = await fetchDriveFileContent(token, file);
            newlyLoaded.push(createMeshPiece(file, content, pieces.length + newlyLoaded.length));
          }
        } catch (err) {
          if (err instanceof DriveAuthError) {
            handleAuthExpiry();
            break;
          }
          const msg = err instanceof Error ? err.message : 'Read error';
          newlyLoaded.push(
            createMeshPiece(
              file,
              `// Failed to fetch or extract ${file.name}: ${msg}`,
              pieces.length + newlyLoaded.length,
              msg
            )
          );
        }
      }

      if (extractedArchives.length > 0) {
        setImportedArchiveIds((prev) => {
          const next = new Set(prev);
          for (const id of extractedArchives) next.add(id);
          return next;
        });
      }

      if (newSkippedEntries.length > 0) {
        setSkippedArchiveEntries((prev) => [...prev, ...newSkippedEntries]);
      }

      if (newlyLoaded.length > 0) {
        const metaCount = newlyLoaded.filter((p) => p.role === 'metadata').length;
        setPieces((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const uniqueNew = newlyLoaded.filter((p) => !existingIds.has(p.id));
          return layoutPiecesOnCanvas([...prev, ...uniqueNew]);
        });
        const metaNote =
          metaCount > 0 ? ` (${metaCount} assumed metadata separated)` : '';
        const skipNote =
          totalSkipped > 0 ? ` · ${totalSkipped} archive entries logged` : '';
        showNotice(
          `Imported ${newlyLoaded.length} piece${newlyLoaded.length === 1 ? '' : 's'}${metaNote}${skipNote}.`
        );
      } else if (extractedArchives.length > 0) {
        showNotice('The ZIP archive contained no readable text or code files.');
      }
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const handleImportFolderContents = async (folder: DriveFileItem) => {
    const token = accessToken ?? getAccessToken();
    if (!token) {
      handleAuthExpiry();
      return;
    }

    setIsImporting(true);
    setImportProgress(`Listing files inside "${folder.name}"...`);
    try {
      const { files } = await listDriveFiles(token, { folderId: folder.id });
      const readableFiles = files.filter(
        (f) => f.mimeType !== 'application/vnd.google-apps.folder'
      );
      if (readableFiles.length === 0) {
        showNotice(`No files found directly inside "${folder.name}". Open it to check subfolders.`);
        setIsImporting(false);
        setImportProgress(null);
        return;
      }
      await handleImportDriveFiles(readableFiles);
    } catch (err) {
      setIsImporting(false);
      setImportProgress(null);
      if (err instanceof DriveAuthError) {
        handleAuthExpiry();
      } else {
        setDriveError(err instanceof Error ? err.message : 'Unable to import folder.');
      }
    }
  };

  const handleUploadLocalFiles = async (fileList: FileList, stayOnCurrentPage = false) => {
    const loaded: MeshPiece[] = [];
    const newSkippedEntries: SkippedArchiveEntry[] = [];
    let totalSkipped = 0;
    const arr = Array.from(fileList);

    setIsImporting(true);
    try {
      for (let i = 0; i < arr.length; i++) {
        const file = arr[i];
        if (isZipFileItem({ name: file.name, mimeType: file.type })) {
          setImportProgress(`Extracting ${file.name}...`);
          try {
            const buffer = await file.arrayBuffer();
            const result = await extractPiecesFromZipBuffer(
              buffer,
              file.name,
              'local',
              `${Date.now()}_${i}`,
              pieces.length + loaded.length
            );
            loaded.push(...result.pieces);
            newSkippedEntries.push(...result.skippedEntries);
            totalSkipped += result.skippedCount;
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Invalid ZIP archive';
            setAuthError(`Could not extract ${file.name}: ${msg}`);
          }
        } else {
          setImportProgress(`Reading ${file.name}...`);
          const text = await file.text();
          const item: DriveFileItem = {
            id: `local_${Date.now()}_${i}_${file.name}`,
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            modifiedTime: new Date(file.lastModified).toISOString(),
            source: 'local',
            matchReason: 'Local upload',
          };
          loaded.push(createMeshPiece(item, text, pieces.length + loaded.length));
        }
      }

      if (newSkippedEntries.length > 0) {
        setSkippedArchiveEntries((prev) => [...prev, ...newSkippedEntries]);
      }

      if (loaded.length > 0) {
        const metaCount = loaded.filter((p) => p.role === 'metadata').length;
        setPieces((prev) => layoutPiecesOnCanvas([...prev, ...loaded]));
        if (!stayOnCurrentPage) {
          setSection('assembler');
        }
        const metaNote =
          metaCount > 0 ? ` (${metaCount} assumed metadata separated)` : '';
        const skipNote =
          totalSkipped > 0 ? ` · ${totalSkipped} archive entries logged` : '';
        showNotice(
          `Loaded ${loaded.length} piece${loaded.length === 1 ? '' : 's'}${metaNote}${skipNote}.`
        );
      } else if (arr.some((f) => isZipFileItem({ name: f.name, mimeType: f.type }))) {
        showNotice('No readable text, code, or JSON pieces were found inside the ZIP archive.');
      }
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const handleLoadReferenceTemplate = () => {
    const templates = buildReferenceTemplatePieces();
    const newPieces = templates.map((tpl, idx) =>
      createMeshPiece(
        {
          id: `template_${idx}_${tpl.name}`,
          name: tpl.name,
          mimeType: tpl.mimeType,
          size: new TextEncoder().encode(tpl.content).length,
          modifiedTime: new Date().toISOString(),
          source: 'local',
          matchReason: 'Reference template',
        },
        tpl.content,
        idx
      )
    );
    setPieces(layoutPiecesOnCanvas(newPieces));
    setCustomEdges([]);
    setSection('assembler');
    showNotice('Loaded Reference Automaton Mesh + AutoMind template.');
  };

  const handleInjectWeightTensor = () => {
    const weightJson = JSON.stringify(
      {
        name: 'automind-routing-weights',
        precision: 'fp32',
        routerMatrix: [
          0.7421, -0.3189, 0.5512, 0.1284, -0.8842, 0.4193, 0.2764, -0.6129,
          -0.1945, 0.8312, -0.4671, 0.6924, 0.3518, -0.7281, 0.9045, -0.1422,
          0.5823, 0.2194, -0.8123, 0.4481, -0.3092, 0.7745, -0.5218, 0.1639,
        ],
        biasVector: [0.0812, -0.1455, 0.2391, -0.0418, 0.3124, -0.1982, 0.1277, -0.2641],
      },
      null,
      2
    );
    const piece = createMeshPiece(
      {
        id: `weights_${Date.now()}`,
        name: 'automind-weights.json',
        mimeType: 'application/json',
        size: new TextEncoder().encode(weightJson).length,
        source: 'local',
      },
      weightJson,
      pieces.length
    );
    piece.layer = 'config-weights';
    setPieces((prev) => layoutPiecesOnCanvas([...prev, piece]));
    showNotice('Added sample FP32 routing weight matrix for quantization benchmarking.');
  };

  // Assembler mutation handlers
  const handleTogglePiece = (id: string) => {
    setPieces((prev) => prev.map((p) => (p.id === id ? { ...p, included: !p.included } : p)));
  };

  const handleChangePieceLayer = (id: string, layer: MeshLayer) => {
    setPieces((prev) => layoutPiecesOnCanvas(prev.map((p) => (p.id === id ? { ...p, layer } : p))));
  };

  const handleChangePieceRole = (id: string, role: PieceRole) => {
    setPieces((prev) =>
      layoutPiecesOnCanvas(
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                role,
                included: role !== 'metadata',
                metadataReason: role === 'metadata' ? p.metadataReason ?? 'Manually separated' : undefined,
              }
            : p
        )
      )
    );
  };

  const handleSetAllMetadataIncluded = (included: boolean) => {
    setPieces((prev) =>
      prev.map((p) => (p.role === 'metadata' ? { ...p, included } : p))
    );
  };

  const handleRunUniformFunction = () => {
    setPreUniformSnapshot(pieces);
    const { pieces: normalized, report } = applyUniformFunction(pieces, appName);
    setPieces(normalized);
    setUniformReport(report);
    showNotice(
      `Uniform function applied: ${report.normalizedCount} normalized, ${report.duplicatesMuted} duplicate${
        report.duplicatesMuted === 1 ? '' : 's'
      } muted, ${report.metadataSeparatedCount} metadata separated.`
    );
  };

  const handleUndoUniformFunction = () => {
    if (!preUniformSnapshot) return;
    setPieces(preUniformSnapshot);
    setPreUniformSnapshot(null);
    setUniformReport(null);
    showNotice('Reverted Uniform Function changes.');
  };

  const handleSelectProfile = (profileId: string) => {
    const found = PROJECT_PROFILES.find((p) => p.id === profileId);
    if (!found) return;
    setActiveProfileId(found.id);
    setCustomKeywordsText(found.keywords.join(', '));
    if (found.id === 'automind') {
      setAppName('AutoMind');
    } else if (appName === 'AutoMind') {
      setAppName(found.name.split(' ')[0] + 'App');
    }
    if (accessToken && locatorMode === 'auto') {
      loadDriveView(accessToken, 'auto', { keywordsOverride: found.keywords });
    }
  };

  const handleUpdatePieceContent = (id: string, content: string) => {
    const target = pieces.find((p) => p.id === id);
    pushWorkspaceHistory(`Edit ${target?.normalizedPath || target?.name || 'file'}`);
    setPieces((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const { arrays, floats } = countNumericArrays(content);
        return {
          ...p,
          content,
          extractedSymbols: extractSymbols(p.name, content),
          numericArraysCount: arrays,
          floatCount: floats,
          byteSize: new TextEncoder().encode(content).length,
        };
      })
    );
  };

  const handleRemovePiece = (id: string) => {
    const target = pieces.find((p) => p.id === id);
    pushWorkspaceHistory(`Delete ${target?.normalizedPath || target?.name || 'file'}`);
    setPieces((prev) => layoutPiecesOnCanvas(prev.filter((p) => p.id !== id)));
    setCustomEdges((prev) => prev.filter((e) => e.fromId !== id && e.toId !== id));
  };

  const handleRemovePiecesBatch = (ids: string[]) => {
    if (ids.length === 0) return;
    pushWorkspaceHistory(`Remove ${ids.length} files`);
    const idSet = new Set(ids);
    setPieces((prev) => layoutPiecesOnCanvas(prev.filter((p) => !idSet.has(p.id))));
    setCustomEdges((prev) => prev.filter((e) => !idSet.has(e.fromId) && !idSet.has(e.toId)));
    showNotice(
      `Removed ${ids.length} ${ids.length === 1 ? 'piece' : 'pieces'} from the workspace.`
    );
  };

  const handleAddCustomPiece = (name: string, layer: MeshLayer) => {
    pushWorkspaceHistory(`Add ${name}`);
    const starter = name.endsWith('.json')
      ? JSON.stringify({ module: name, layer, enabled: true }, null, 2)
      : `// ${name}\nexport function initModule(context) {\n  return { ready: true, context };\n}\n`;
    const piece = createMeshPiece(
      {
        id: `custom_${Date.now()}`,
        name,
        mimeType: name.endsWith('.json') ? 'application/json' : 'text/javascript',
        size: new TextEncoder().encode(starter).length,
        source: 'local',
      },
      starter,
      pieces.length
    );
    piece.layer = layer;
    setPieces((prev) => layoutPiecesOnCanvas([...prev, piece]));
  };

  const handleCreateStudioFile = (filePath: string, content: string) => {
    pushWorkspaceHistory(`Create ${filePath}`);
    const baseName = filePath.split('/').pop() || filePath;
    const mimeType = baseName.endsWith('.json')
      ? 'application/json'
      : baseName.endsWith('.html')
      ? 'text/html'
      : baseName.endsWith('.ts') || baseName.endsWith('.tsx')
      ? 'text/typescript'
      : 'text/plain';
    const piece = createMeshPiece(
      {
        id: `studio_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: baseName,
        mimeType,
        size: new TextEncoder().encode(content).length,
        modifiedTime: new Date().toISOString(),
        source: 'local',
        matchReason: 'Created in Code Studio',
      },
      content,
      pieces.length
    );
    piece.normalizedPath = filePath;
    piece.included = true;
    setPieces((prev) => layoutPiecesOnCanvas([...prev, piece]));
  };

  const handleAddCustomEdge = (fromId: string, toId: string) => {
    setCustomEdges((prev) => {
      if (prev.some((e) => e.fromId === fromId && e.toId === toId)) return prev;
      return [
        ...prev,
        {
          id: `custom_edge_${Date.now()}`,
          fromId,
          toId,
          label: 'custom link',
          inferred: false,
        },
      ];
    });
    showNotice('Added custom Automaton Mesh link.');
  };

  const handleResetSuggestedLayout = () => {
    const fresh = generateSuggestedLayout(pieces, assembledApp.edges);
    setCustomSuggestedLayout(fresh);
    showNotice('Generated a fresh Auto-Assembled layout and front-end links.');
  };

  const handleCreateBlankScreen = (screenTitle: string) => {
    const cleanTitle = screenTitle.trim();
    if (!cleanTitle) return;
    const componentName =
      cleanTitle
        .replace(/[^a-zA-Z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join('') + 'Screen';
    const fileName = `${componentName}.tsx`;
    const starterCode = `import React, { useState } from 'react';

export default function ${componentName}() {
  const [note, setNote] = useState('Edit this screen in the Source tab or add front-end links to it.');

  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-900">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h1 className="text-xl font-semibold tracking-tight">${cleanTitle.replace(/</g, '&lt;')}</h1>
        <p className="text-sm text-slate-600">{note}</p>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </div>
    </div>
  );
}
`;
    const piece = createMeshPiece(
      {
        id: `screen_${Date.now()}`,
        name: fileName,
        mimeType: 'text/typescript',
        size: new TextEncoder().encode(starterCode).length,
        modifiedTime: new Date().toISOString(),
        source: 'local',
        matchReason: 'Created in Layout Editor',
      },
      starterCode,
      pieces.length
    );
    piece.layer = 'interface-ui';
    piece.role = 'screen';

    setPieces((prev) => layoutPiecesOnCanvas([...prev, piece]));
    setCustomSuggestedLayout({
      ...suggestedLayout,
      isCustomized: true,
      navItems: [
        ...suggestedLayout.navItems,
        {
          id: `nav_${piece.id}`,
          pieceId: piece.id,
          label: cleanTitle,
          visibleInNav: true,
          isHome: suggestedLayout.navItems.length === 0,
          autoAddedLink: false,
          description: 'Created in Layout Editor',
        },
      ],
    });
    showNotice(`Created "${cleanTitle}" and linked it into front navigation.`);
  };

  // Apply structured AI actions returned from POST /api/requests/chat live onto the workspace
  const handleApplyAiActions = (actions: AiWorkspaceAction[]): string[] => {
    if (!Array.isArray(actions) || actions.length === 0) return [];

    let nextAppName = appName;
    let nextPieces = pieces.map((p) => ({ ...p }));
    let nextEdges = customEdges.map((e) => ({ ...e }));
    let nextLayout: SuggestedLayoutConfig = {
      ...suggestedLayout,
      isCustomized: true,
      navItems: suggestedLayout.navItems.map((n) => ({ ...n })),
      screenLinks: suggestedLayout.screenLinks.map((l) => ({ ...l })),
    };

    const appliedSummaries: string[] = [];
    const removedFiles: string[] = [];

    const norm = (val?: string) => (val ?? '').trim().toLowerCase();

    const findPieceByQuery = (pieceId?: string, pieceName?: string): MeshPiece | undefined => {
      if (pieceId) {
        const exact = nextPieces.find((p) => p.id === pieceId);
        if (exact) return exact;
      }
      const q = norm(pieceName || pieceId);
      if (!q) return undefined;
      const byExactName = nextPieces.find((p) => norm(p.name) === q);
      if (byExactName) return byExactName;
      const byNav = nextLayout.navItems.find((n) => norm(n.label) === q || norm(n.id) === q);
      if (byNav?.pieceId) {
        const linked = nextPieces.find((p) => p.id === byNav.pieceId);
        if (linked) return linked;
      }
      return nextPieces.find(
        (p) => norm(p.name).includes(q) || norm(p.name.replace(/\.[^.]+$/, '')) === q
      );
    };

    const findNavIndexByQuery = (query?: string): number => {
      const q = norm(query);
      if (!q) return -1;
      let idx = nextLayout.navItems.findIndex(
        (n) => norm(n.id) === q || norm(n.pieceId) === q || norm(n.label) === q
      );
      if (idx !== -1) return idx;
      const piece = findPieceByQuery(query, query);
      if (piece) {
        idx = nextLayout.navItems.findIndex((n) => n.pieceId === piece.id);
        if (idx !== -1) return idx;
      }
      return nextLayout.navItems.findIndex(
        (n) => norm(n.label).includes(q) || q.includes(norm(n.label))
      );
    };

    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      if (!action || typeof action.type !== 'string') continue;

      switch (action.type) {
        case 'rename_app': {
          const clean = (action.appName || '').trim();
          if (clean) {
            nextAppName = clean;
            appliedSummaries.push(action.summary || `Renamed app to "${clean}"`);
          }
          break;
        }

        case 'create_page': {
          const cleanTitle = (action.title || 'New Page').trim();
          const safeBase =
            cleanTitle
              .replace(/[^a-zA-Z0-9]+/g, ' ')
              .trim()
              .split(/\s+/)
              .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
              .join('') || 'CustomPage';
          const rawFileName = (action.fileName || `${safeBase}Screen.tsx`).trim();
          const fileName = /\.(tsx|jsx|html|ts|js)$/i.test(rawFileName)
            ? rawFileName
            : `${rawFileName}.tsx`;
          const code =
            typeof action.code === 'string' && action.code.trim().length > 20
              ? action.code
              : `import React from 'react';\n\nexport default function ${safeBase}Screen() {\n  return (\n    <div className="min-h-screen bg-slate-50 p-6 text-slate-900">\n      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-2">\n        <h1 className="text-xl font-semibold">${cleanTitle.replace(/</g, '&lt;')}</h1>\n        <p className="text-sm text-slate-600">${(action.description || 'Created from your change request.').replace(/</g, '&lt;')}</p>\n      </div>\n    </div>\n  );\n}\n`;

          const newPiece = createMeshPiece(
            {
              id: `req_screen_${Date.now()}_${i}`,
              name: fileName,
              mimeType: fileName.endsWith('.html') ? 'text/html' : 'text/typescript',
              size: new TextEncoder().encode(code).length,
              modifiedTime: new Date().toISOString(),
              source: 'local',
              matchReason: 'Created from Change Request',
            },
            code,
            nextPieces.length
          );
          newPiece.layer = 'interface-ui';
          newPiece.role = 'screen';
          newPiece.included = true;
          nextPieces.push(newPiece);

          const shouldAddToNav = action.addToNav !== false;
          const makeHome = Boolean(action.makeHome) || nextLayout.navItems.length === 0;
          if (makeHome) {
            nextLayout.navItems = nextLayout.navItems.map((n) => ({ ...n, isHome: false }));
          }
          nextLayout.navItems.push({
            id: `nav_${newPiece.id}`,
            pieceId: newPiece.id,
            label: cleanTitle,
            visibleInNav: shouldAddToNav,
            isHome: makeHome,
            autoAddedLink: false,
            description: action.description || 'Added via Change Request',
          });
          appliedSummaries.push(
            action.summary || `Created page "${cleanTitle}" (${fileName})`
          );
          break;
        }

        case 'update_piece': {
          const targetPiece = findPieceByQuery(action.pieceId, action.pieceName);
          if (targetPiece && typeof action.code === 'string' && action.code.trim().length > 0) {
            const { arrays, floats } = countNumericArrays(action.code);
            targetPiece.content = action.code;
            targetPiece.extractedSymbols = extractSymbols(targetPiece.name, action.code);
            targetPiece.numericArraysCount = arrays;
            targetPiece.floatCount = floats;
            targetPiece.byteSize = new TextEncoder().encode(action.code).length;
            targetPiece.included = true;
            appliedSummaries.push(
              action.summary || `Updated "${targetPiece.name}"`
            );
          }
          break;
        }

        case 'remove_piece': {
          const targetPiece = findPieceByQuery(action.pieceId, action.pieceName || action.target);
          if (targetPiece) {
            removedFiles.push(targetPiece.normalizedPath || targetPiece.name);
            nextPieces = nextPieces.filter((p) => p.id !== targetPiece.id);
            nextEdges = nextEdges.filter(
              (e) => e.fromId !== targetPiece.id && e.toId !== targetPiece.id
            );
            nextLayout.navItems = nextLayout.navItems.filter((n) => n.pieceId !== targetPiece.id);
            nextLayout.screenLinks = nextLayout.screenLinks.filter(
              (l) => l.fromPieceId !== targetPiece.id && l.targetPieceId !== targetPiece.id
            );
            if (nextLayout.navItems.length > 0 && !nextLayout.navItems.some((n) => n.isHome)) {
              nextLayout.navItems[0].isHome = true;
            }
            appliedSummaries.push(
              action.summary || `Removed "${targetPiece.name}"`
            );
          }
          break;
        }

        case 'set_nav_style': {
          if (
            action.navStyle === 'top-bar' ||
            action.navStyle === 'side-menu' ||
            action.navStyle === 'bottom-tabs'
          ) {
            nextLayout.navStyle = action.navStyle;
            if (typeof action.showBrandHeader === 'boolean') {
              nextLayout.showBrandHeader = action.showBrandHeader;
            }
            appliedSummaries.push(
              action.summary || `Switched navigation layout to ${action.navStyle}`
            );
          }
          break;
        }

        case 'reorder_nav': {
          if (Array.isArray(action.orderedTargets) && action.orderedTargets.length > 0) {
            const usedIds = new Set<string>();
            const reordered: LayoutNavItem[] = [];
            for (const q of action.orderedTargets) {
              const idx = findNavIndexByQuery(q);
              if (idx !== -1) {
                const found = nextLayout.navItems[idx];
                if (!usedIds.has(found.id)) {
                  reordered.push(found);
                  usedIds.add(found.id);
                }
              }
            }
            for (const item of nextLayout.navItems) {
              if (!usedIds.has(item.id)) {
                reordered.push(item);
              }
            }
            nextLayout.navItems = reordered;
            appliedSummaries.push(
              action.summary ||
                `Reordered navigation: ${reordered.map((n) => n.label).join(' → ')}`
            );
          }
          break;
        }

        case 'rename_nav_item': {
          const idx = findNavIndexByQuery(action.target);
          const cleanLabel = (action.newLabel || '').trim();
          if (idx !== -1 && cleanLabel) {
            const oldLabel = nextLayout.navItems[idx].label;
            nextLayout.navItems[idx] = { ...nextLayout.navItems[idx], label: cleanLabel };
            appliedSummaries.push(
              action.summary || `Renamed "${oldLabel}" to "${cleanLabel}"`
            );
          }
          break;
        }

        case 'toggle_nav_visibility': {
          const idx = findNavIndexByQuery(action.target);
          if (idx !== -1 && typeof action.visible === 'boolean') {
            nextLayout.navItems[idx] = {
              ...nextLayout.navItems[idx],
              visibleInNav: action.visible,
            };
            appliedSummaries.push(
              action.summary ||
                `${action.visible ? 'Shown' : 'Hidden'} "${nextLayout.navItems[idx].label}" in navigation`
            );
          }
          break;
        }

        case 'set_home': {
          const idx = findNavIndexByQuery(action.target);
          if (idx !== -1) {
            nextLayout.navItems = nextLayout.navItems.map((n, itemIdx) => ({
              ...n,
              isHome: itemIdx === idx,
            }));
            appliedSummaries.push(
              action.summary || `Set "${nextLayout.navItems[idx].label}" as the starting home screen`
            );
          }
          break;
        }

        case 'add_screen_link': {
          const fromPiece = findPieceByQuery(action.fromTarget, action.fromTarget);
          const toPiece = findPieceByQuery(action.toTarget, action.toTarget);
          if (fromPiece && toPiece && fromPiece.id !== toPiece.id) {
            const linkLabel = (action.label || `Open ${toPiece.name.replace(/\.[^.]+$/, '')}`).trim();
            nextLayout.screenLinks.push({
              id: `link_${Date.now()}_${i}`,
              fromPieceId: fromPiece.id,
              targetPieceId: toPiece.id,
              label: linkLabel,
              autoGenerated: false,
            });
            appliedSummaries.push(
              action.summary || `Linked "${fromPiece.name}" → "${toPiece.name}" (${linkLabel})`
            );
          }
          break;
        }

        case 'add_external_link': {
          const url = (action.externalUrl || '').trim();
          const linkLabel = (action.label || 'External Link').trim();
          if (url && /^https?:\/\//i.test(url)) {
            const fromPiece = action.fromTarget
              ? findPieceByQuery(action.fromTarget, action.fromTarget)
              : undefined;
            if (fromPiece) {
              nextLayout.screenLinks.push({
                id: `ext_link_${Date.now()}_${i}`,
                fromPieceId: fromPiece.id,
                externalUrl: url,
                label: linkLabel,
                autoGenerated: false,
              });
              appliedSummaries.push(
                action.summary || `Added link "${linkLabel}" on "${fromPiece.name}"`
              );
            } else {
              nextLayout.navItems.push({
                id: `nav_ext_${Date.now()}_${i}`,
                label: linkLabel,
                externalUrl: url,
                visibleInNav: true,
                isHome: false,
                autoAddedLink: false,
                description: url,
              });
              appliedSummaries.push(
                action.summary || `Added external nav link "${linkLabel}"`
              );
            }
          }
          break;
        }
      }
    }

    if (removedFiles.length && !window.confirm(
      ['Remove these files from the workspace and apply the requested changes?', ...removedFiles].join('\n')
    )) {
      throw new Error('Change canceled. No workspace changes were applied.');
    }

    if (appliedSummaries.length > 0) {
      setLastAiUndoSnapshot({ appName, pieces, customSuggestedLayout, customEdges });
      setAppName(nextAppName);
      setPieces(layoutPiecesOnCanvas(nextPieces));
      setCustomEdges(nextEdges);
      setCustomSuggestedLayout(nextLayout);
      showNotice(
        `Applied ${appliedSummaries.length} change${appliedSummaries.length === 1 ? '' : 's'} to ${nextAppName}.`
      );
    }

    return appliedSummaries;
  };

  const handleUndoLastAiChange = () => {
    if (!lastAiUndoSnapshot) return;
    setAppName(lastAiUndoSnapshot.appName);
    setPieces(lastAiUndoSnapshot.pieces);
    setCustomSuggestedLayout(lastAiUndoSnapshot.customSuggestedLayout);
    setCustomEdges(lastAiUndoSnapshot.customEdges);
    setLastAiUndoSnapshot(null);
    showNotice('Reverted the last requested change.');
  };

  const activeGalleryApp = useMemo(
    () => galleryApps.find((g) => g.id === activeGalleryId) ?? null,
    [galleryApps, activeGalleryId]
  );

  const buildCurrentSnapshot = (overrideName?: string, galleryIdOverride?: string | null): PersistedWorkspaceSnapshot => ({
    version: 1,
    savedAt: new Date().toISOString(),
    activeGalleryId: galleryIdOverride ?? activeGalleryId,
    appName: overrideName || appName,
    activeProfileId,
    customKeywordsText,
    lastSection: section,
    pieces,
    skippedArchiveEntries,
    customEdges,
    suggestedLayout,
    uniformReport,
    quantOptions,
    changeRequests,
  });

  const handleSaveToGallery = async (params: {
    name: string;
    notes: string;
    asNewCopy: boolean;
  }) => {
    const now = new Date().toISOString();
    const targetId =
      !params.asNewCopy && activeGalleryId
        ? activeGalleryId
        : `gallery_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const existing = galleryApps.find((g) => g.id === targetId);
    const cleanName = params.name.trim() || appName || 'Untitled App';
    const screenCount = pieces.filter((p) => p.role === 'screen').length;
    const previewHtml =
      suggestedLayout.navItems.some((n) => n.pieceId)
        ? buildSuggestedAppHtml(cleanName, suggestedLayout, pieces)
        : assembledApp.standaloneHtml;

    const entry: SavedGalleryApp = {
      id: targetId,
      name: cleanName,
      notes: params.notes || existing?.notes || '',
      savedAt: existing?.savedAt ?? now,
      updatedAt: now,
      pieceCount: pieces.length,
      screenCount,
      totalBytes: assembledApp.totalBytes,
      navStyle: suggestedLayout.navStyle,
      previewHtml,
      snapshot: buildCurrentSnapshot(cleanName, targetId),
    };

    try {
      await saveGalleryApp(entry);
      setAppName(cleanName);
      setActiveGalleryId(targetId);
      setGalleryApps((prev) => [entry, ...prev.filter((item) => item.id !== targetId)]);
      showNotice(`Saved "${cleanName}" to your App Gallery.`);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `Could not save to Gallery: ${err.message}`
          : 'Could not save to Gallery (browser storage may be full).'
      );
    }
  };

  const handleClearWorkspace = async () => {
    if (pieces.length > 0) {
      pushWorkspaceHistory(`Clear workspace (${pieces.length} files)`);
    }
    setAppName('AutoMind');
    setPieces([]);
    setSkippedArchiveEntries([]);
    setCustomEdges([]);
    setCustomSuggestedLayout(null);
    setUniformReport(null);
    setPreUniformSnapshot(null);
    setChangeRequests([]);
    setLastAiUndoSnapshot(null);
    setImportedArchiveIds(new Set());
    setActiveGalleryId(null);
    setLastSavedAt(null);
    await clearWorkspaceSnapshot();
    showNotice('Cleared active workspace. Click Undo in the top bar anytime to restore.');
  };

  const handleSaveAndClear = async (params: { name: string; notes: string }) => {
    await handleSaveToGallery({
      name: params.name,
      notes: params.notes,
      asNewCopy: !activeGalleryId,
    });
    await handleClearWorkspace();
  };

  const handleLoadGalleryApp = (app: SavedGalleryApp, goToSection: 'assembler' | 'test') => {
    const snap = app.snapshot;
    setAppName(app.name || snap?.appName || 'AutoMind');
    if (snap?.activeProfileId) setActiveProfileId(snap.activeProfileId);
    if (snap?.customKeywordsText) setCustomKeywordsText(snap.customKeywordsText);
    setPieces(sanitizePieces(snap?.pieces ?? []));
    setSkippedArchiveEntries(snap?.skippedArchiveEntries ?? []);
    setCustomEdges(snap?.customEdges ?? []);
    setCustomSuggestedLayout(snap?.suggestedLayout ?? null);
    setUniformReport(snap?.uniformReport ?? null);
    setChangeRequests(sanitizeChangeRequests(snap?.changeRequests));
    setLastAiUndoSnapshot(null);
    if (snap?.quantOptions) setQuantOptions(snap.quantOptions);
    setActiveGalleryId(app.id);
    setSection(goToSection);
    showNotice(
      goToSection === 'test'
        ? `Launched "${app.name}" in the Live Test Runner.`
        : `Opened "${app.name}" in Mesh Assembler.`
    );
  };

  const handleDuplicateGalleryApp = async (app: SavedGalleryApp) => {
    const now = new Date().toISOString();
    const copyId = `gallery_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const copyName = `${app.name} (Copy)`;
    const copyEntry: SavedGalleryApp = {
      ...app,
      id: copyId,
      name: copyName,
      savedAt: now,
      updatedAt: now,
      snapshot: {
        ...app.snapshot,
        appName: copyName,
        activeGalleryId: copyId,
      },
    };
    try {
      await saveGalleryApp(copyEntry);
      setGalleryApps((prev) => [copyEntry, ...prev]);
      showNotice(`Created duplicate "${copyName}" in Gallery.`);
    } catch (err) {
      setAuthError(
        err instanceof Error ? `Could not duplicate app: ${err.message}` : 'Could not duplicate app.'
      );
    }
  };

  const handleDeleteGalleryApp = async (id: string) => {
    const found = galleryApps.find((g) => g.id === id);
    try {
      await deleteGalleryApp(id);
      setGalleryApps((prev) => prev.filter((g) => g.id !== id));
      if (activeGalleryId === id) {
        setActiveGalleryId(null);
      }
      if (found) {
        showNotice(`Deleted "${found.name}" from Gallery.`);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? `Could not delete app: ${err.message}` : 'Could not delete app.'
      );
    }
  };

  const handleDeleteGalleryAppsBatch = async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    try {
      await deleteGalleryAppsBatch(ids);
      setGalleryApps((prev) => prev.filter((g) => !idSet.has(g.id)));
      if (activeGalleryId && idSet.has(activeGalleryId)) {
        setActiveGalleryId(null);
      }
      showNotice(
        `Deleted ${ids.length} saved ${ids.length === 1 ? 'app' : 'apps'} from Gallery.`
      );
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `Could not delete selected apps: ${err.message}`
          : 'Could not delete selected apps.'
      );
    }
  };

  const handleImportWorkspaceJson = async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as PersistedWorkspaceSnapshot;
      if (!parsed || !Array.isArray(parsed.pieces)) {
        throw new Error('This file is not a valid AutoMind Studio workspace JSON.');
      }
      const safePieces = sanitizePieces(parsed.pieces);
      const importedName = parsed.appName || file.name.replace(/\.workspace\.json$/i, '') || 'Imported App';
      const now = new Date().toISOString();
      const newId = `gallery_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const assembledImported = assembleCoherentAutoMindApp(
        importedName,
        safePieces,
        parsed.customEdges ?? []
      );
      const layoutImported = reconcileSuggestedLayout(
        parsed.suggestedLayout ?? null,
        safePieces,
        assembledImported.edges
      );
      const previewHtml = layoutImported.navItems.some((n) => n.pieceId)
        ? buildSuggestedAppHtml(importedName, layoutImported, safePieces)
        : assembledImported.standaloneHtml;

      const entry: SavedGalleryApp = {
        id: newId,
        name: importedName,
        notes: `Imported from ${file.name}`,
        savedAt: now,
        updatedAt: now,
        pieceCount: safePieces.length,
        screenCount: safePieces.filter((p) => p.role === 'screen').length,
        totalBytes: assembledImported.totalBytes,
        navStyle: layoutImported.navStyle,
        previewHtml,
        snapshot: {
          ...parsed,
          pieces: safePieces,
          appName: importedName,
          activeGalleryId: newId,
        },
      };

      await saveGalleryApp(entry);
      setGalleryApps((prev) => [entry, ...prev]);
      handleLoadGalleryApp(entry, 'assembler');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Could not import workspace JSON file.'
      );
    }
  };

  const handleRestoreWorkspaceFromDrive = async (file: DriveFileItem) => {
    const token = accessToken ?? getAccessToken();
    if (!token) {
      handleAuthExpiry();
      return;
    }
    setRestoringDriveFileId(file.id);
    try {
      const raw = await fetchDriveFileContent(token, file);
      const parsed = JSON.parse(raw) as PersistedWorkspaceSnapshot;
      if (!parsed || !Array.isArray(parsed.pieces)) {
        throw new Error('This file is not a valid AutoMind Studio workspace snapshot.');
      }
      const safePieces = sanitizePieces(parsed.pieces);
      setAppName(parsed.appName || 'AutoMind');
      if (parsed.activeProfileId) setActiveProfileId(parsed.activeProfileId);
      if (parsed.customKeywordsText) setCustomKeywordsText(parsed.customKeywordsText);
      setPieces(safePieces);
      setSkippedArchiveEntries(parsed.skippedArchiveEntries ?? []);
      setCustomEdges(parsed.customEdges ?? []);
      setCustomSuggestedLayout(parsed.suggestedLayout ?? null);
      setUniformReport(parsed.uniformReport ?? null);
      setChangeRequests(sanitizeChangeRequests(parsed.changeRequests));
      setLastAiUndoSnapshot(null);
      if (parsed.quantOptions) setQuantOptions(parsed.quantOptions);
      setSection('assembler');
      showNotice(`Restored "${file.name}" (${safePieces.length} pieces) from Google Drive.`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpiry();
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Failed to restore workspace from Google Drive.'
        );
      }
    } finally {
      setRestoringDriveFileId(null);
    }
  };

  // Prepare explicit Google Drive upload confirmation modal
  const requestSaveAssembledToDrive = (
    artifactType: 'assembled-html' | 'assembled-manifest' | 'workspace-snapshot',
    overrideHtml?: string
  ) => {
    const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'automind-app';
    if (artifactType === 'workspace-snapshot') {
      const snapshot: PersistedWorkspaceSnapshot = {
        version: 1,
        savedAt: new Date().toISOString(),
        appName,
        activeProfileId,
        customKeywordsText,
        lastSection: section,
        pieces,
        skippedArchiveEntries,
        customEdges,
        suggestedLayout,
        uniformReport,
        quantOptions,
        changeRequests,
      };
      const content = JSON.stringify(snapshot, null, 2);
      setPendingWrite({
        title: 'Back Up Workspace Snapshot to Google Drive?',
        description: `Save your full editable workspace (${pieces.length} pieces, custom layout, and front-end links) to Google Drive so you can restore it on any device.`,
        fileName: `${slug}.workspace.json`,
        mimeType: 'application/json',
        content,
        byteSize: new TextEncoder().encode(content).length,
        artifactType,
      });
      return;
    }

    if (artifactType === 'assembled-html') {
      const content = overrideHtml ?? assembledApp.standaloneHtml;
      setPendingWrite({
        title: 'Save Assembled AutoMind App to Google Drive?',
        description: `Save the assembled standalone application (${assembledApp.pieces.length} pieces) as a new HTML file in your Google Drive.`,
        fileName: `${slug}-assembled.html`,
        mimeType: 'text/html',
        content,
        byteSize: new TextEncoder().encode(content).length,
        artifactType,
      });
    } else {
      const content = assembledApp.manifestJson;
      setPendingWrite({
        title: 'Save AutoMind Manifest to Google Drive?',
        description:
          'Save the unified Automaton Mesh & AutoMind architecture manifest as a JSON file in your Google Drive.',
        fileName: `${slug}.manifest.json`,
        mimeType: 'application/json',
        content,
        byteSize: new TextEncoder().encode(content).length,
        artifactType,
      });
    }
  };

  const requestSaveQuantizedToDrive = (
    artifactType: 'quantized-package' | 'quantized-html',
    content: string,
    fileName: string
  ) => {
    setPendingWrite({
      title: 'Save Quantized App Package to Google Drive?',
      description: `Save the quantized ${quantOptions.bitWidth.toUpperCase()} AutoMind artifact to your Google Drive.`,
      fileName,
      mimeType: artifactType === 'quantized-html' ? 'text/html' : 'application/json',
      content,
      byteSize: new TextEncoder().encode(content).length,
      artifactType,
    });
  };

  const confirmDriveWrite = async () => {
    if (!pendingWrite) return;
    const token = accessToken ?? getAccessToken();
    if (!token) {
      setPendingWrite(null);
      handleAuthExpiry();
      return;
    }

    setIsWritingDrive(true);
    try {
      const saved = await uploadArtifactToDrive(token, {
        fileName: pendingWrite.fileName,
        mimeType: pendingWrite.mimeType,
        content: pendingWrite.content,
        description: pendingWrite.description,
        artifactType: pendingWrite.artifactType,
      });
      setSavedArtifacts((prev) => [saved, ...prev]);
      setPendingWrite(null);
      showNotice(`Saved "${saved.name}" to your Google Drive.`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setPendingWrite(null);
        handleAuthExpiry();
      } else {
        setAuthError(err instanceof Error ? err.message : 'Failed to save file to Google Drive.');
        setPendingWrite(null);
      }
    } finally {
      setIsWritingDrive(false);
    }
  };

  // Learned Solutions & Verified Repair Delivery handlers
  const handleSaveLearnedSolution = async (solution: LearnedSolution) => {
    try {
      await saveLearnedSolution(solution);
      setLearnedSolutions((prev) => [solution, ...prev.filter((s) => s.id !== solution.id)]);
    } catch {
      // Non-fatal persistence failure
    }
  };

  const handleRecordLearnedReuse = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      await recordLearnedSolutionReuse(ids);
      const now = new Date().toISOString();
      const idSet = new Set(ids);
      setLearnedSolutions((prev) =>
        prev.map((s) =>
          idSet.has(s.id)
            ? { ...s, timesReused: (s.timesReused || 0) + 1, lastUsedAt: now }
            : s
        )
      );
    } catch {
      // Non-fatal persistence failure
    }
  };

  const handleDeleteLearnedSolution = async (id: string) => {
    try {
      await deleteLearnedSolution(id);
      setLearnedSolutions((prev) => prev.filter((s) => s.id !== id));
      showNotice('Removed learned solution from memory.');
    } catch {
      // Non-fatal
    }
  };

  const handleLoadGrabbedFilesIntoStudio = (
    incomingFiles: SolverFile[],
    projectName: string,
    mode: 'replace' | 'merge',
    destination: 'studio' | 'planner' | 'translator' | 'assembler'
  ) => {
    pushWorkspaceHistory(`${mode === 'replace' ? 'Load' : 'Merge'} ${projectName}`);
    const buildPiece = (f: SolverFile, idx: number): MeshPiece => {
      const baseName = f.path.split('/').pop() || f.path;
      const mimeType = baseName.endsWith('.json')
        ? 'application/json'
        : baseName.endsWith('.html')
        ? 'text/html'
        : baseName.endsWith('.ts') || baseName.endsWith('.tsx')
        ? 'text/typescript'
        : baseName.endsWith('.py')
        ? 'text/x-python'
        : 'text/plain';
      const created = createMeshPiece(
        {
          id: `grab_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          name: baseName,
          mimeType,
          size: new TextEncoder().encode(f.content).length,
          modifiedTime: new Date().toISOString(),
          source: 'local',
          matchReason: `Loaded from ${projectName}`,
        },
        f.content,
        idx
      );
      created.normalizedPath = f.path;
      created.included = true;
      return created;
    };

    if (mode === 'replace') {
      setAppName(projectName);
      setPieces(layoutPiecesOnCanvas(incomingFiles.map((f, idx) => buildPiece(f, idx))));
    } else {
      setPieces((prev) => {
        const updated = [...prev];
        incomingFiles.forEach((f, idx) => {
          const matchIdx = updated.findIndex(
            (p) => (p.normalizedPath || p.name) === f.path
          );
          if (matchIdx !== -1) {
            const existing = updated[matchIdx];
            const { arrays, floats } = countNumericArrays(f.content);
            updated[matchIdx] = {
              ...existing,
              content: f.content,
              extractedSymbols: extractSymbols(existing.name, f.content),
              numericArraysCount: arrays,
              floatCount: floats,
              byteSize: new TextEncoder().encode(f.content).length,
            };
          } else {
            updated.push(buildPiece(f, updated.length + idx));
          }
        });
        return layoutPiecesOnCanvas(updated);
      });
    }
    setSection(destination);
    showNotice(
      `${mode === 'replace' ? 'Loaded' : 'Merged'} ${incomingFiles.length} file(s) from ${projectName}.`
    );
  };

  const handleApplyVerifiedFilesToWorkspace = (verifiedFiles: SolverFile[], summary: string) => {
    pushWorkspaceHistory(summary || 'Apply workspace update');
    setLastSolverUndoPieces(pieces);
    setPieces((prev) => {
      const updated = prev.map((p) => ({ ...p }));
      for (const vf of verifiedFiles) {
        const matchIdx = updated.findIndex(
          (p) =>
            (vf.pieceId && p.id === vf.pieceId) ||
            p.normalizedPath === vf.path ||
            p.name === vf.path
        );
        if (matchIdx !== -1) {
          const existing = updated[matchIdx];
          const { arrays, floats } = countNumericArrays(vf.content);
          updated[matchIdx] = {
            ...existing,
            content: vf.content,
            extractedSymbols: extractSymbols(existing.name, vf.content),
            numericArraysCount: arrays,
            floatCount: floats,
            byteSize: new TextEncoder().encode(vf.content).length,
            included: true,
          };
        } else {
          const baseName = vf.path.split('/').pop() || vf.path;
          const mimeType = baseName.endsWith('.json')
            ? 'application/json'
            : baseName.endsWith('.html')
            ? 'text/html'
            : baseName.endsWith('.ts') || baseName.endsWith('.tsx')
            ? 'text/typescript'
            : 'text/javascript';
          const created = createMeshPiece(
            {
              id: `verified_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: baseName,
              mimeType,
              size: new TextEncoder().encode(vf.content).length,
              modifiedTime: new Date().toISOString(),
              source: 'local',
              matchReason: 'Delivered by Assignment Engine',
            },
            vf.content,
            updated.length
          );
          created.normalizedPath = vf.path;
          created.included = true;
          updated.push(created);
        }
      }
      return layoutPiecesOnCanvas(updated);
    });
    showNotice(`Delivered verified files into workspace: ${summary}`);
  };

  const handleUndoSolverApply = () => {
    if (!lastSolverUndoPieces) return;
    setPieces(lastSolverUndoPieces);
    setLastSolverUndoPieces(null);
    showNotice('Reverted delivered files back to previous workspace state.');
  };

  const openRequestCount = useMemo(
    () => changeRequests.filter((t) => t.status !== 'done').length,
    [changeRequests]
  );

  const navItems: Array<{
    id: ActiveSection;
    label: string;
    shortLabel: string;
    icon: typeof HardDrive;
    count?: number;
  }> = [
    { id: 'locator', label: 'Drive Locator', shortLabel: 'Drive', icon: HardDrive },
    { id: 'research', label: 'GitHub & arXiv', shortLabel: 'Grab', icon: GitBranch },
    { id: 'planner', label: 'Mission Planner', shortLabel: 'Plan', icon: ListChecks },
    {
      id: 'studio',
      label: 'Code Studio',
      shortLabel: 'Studio',
      icon: Code2,
      count: pieces.length || undefined,
    },
    {
      id: 'assembler',
      label: 'Mesh Assembler',
      shortLabel: 'Mesh',
      icon: Layers,
      count: pieces.length || undefined,
    },
    {
      id: 'solver',
      label: 'Assignment Engine',
      shortLabel: 'Solve',
      icon: Terminal,
      count: learnedSolutions.length || undefined,
    },
    { id: 'capabilities', label: 'Core Capabilities', shortLabel: 'Core', icon: ShieldCheck },
    { id: 'morphology', label: 'Subject Mesh', shortLabel: 'Mesh 5D', icon: Compass },
    { id: 'generative', label: 'Generative Systems', shortLabel: 'Systems', icon: Network },
    { id: 'test', label: 'Test Runner', shortLabel: 'Test', icon: Play },
    {
      id: 'requests',
      label: 'Change Requests',
      shortLabel: 'Chat',
      icon: MessageSquare,
      count: openRequestCount || undefined,
    },
    { id: 'quantizer', label: 'App Quantizer', shortLabel: 'Quant', icon: Cpu },
    {
      id: 'artifacts',
      label: 'Gallery & Saved',
      shortLabel: 'Saved',
      icon: LayoutGrid,
      count: galleryApps.length || undefined,
    },
    { id: 'translator', label: 'Repo Translator', shortLabel: 'Translate', icon: Languages },
    { id: 'settings', label: 'Settings & MCP', shortLabel: 'Settings', icon: Settings },
  ];

  // Mobile bottom navigation intentionally stays spacious with 4 primary actions;
  // all 8 sections remain accessible in the slide-out side menu.
  const mobileBottomNavItems = navItems.filter(
    (item) =>
      item.id === 'locator' ||
      item.id === 'test' ||
      item.id === 'requests' ||
      item.id === 'artifacts'
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[248px] lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white lg:shrink-0">
        <div className="flex h-16 items-center border-b border-slate-200 px-5">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            AutoMind Studio
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {item.count !== undefined && (
                  <span className="font-mono text-xs tabular-nums text-slate-500">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500 space-y-2">
          {isAuthenticated && user ? (
            <div className="space-y-2">
              <div className="truncate font-medium text-slate-800">
                {user.displayName || user.email}
              </div>
              <div className="truncate text-slate-500">{user.email}</div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <p className="leading-relaxed">
              Google Drive access uses read-only search to locate pieces and asks confirmation
              before saving outputs.
            </p>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display text-base font-bold text-slate-900">
                AutoMind Studio
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex min-h-[46px] w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-blue-50 text-blue-800' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {item.count !== undefined && (
                      <span className="font-mono text-xs tabular-nums">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar (Contextual Breadcrumb + Single Primary Action) */}
        <header className="flex h-14 lg:h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden -ml-2"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-medium text-slate-500 whitespace-nowrap hidden sm:inline">
                AutoMind Studio
              </span>
              <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {SECTION_LABELS[section]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global Workspace Undo / Redo Buttons */}
            <div className="inline-flex items-center gap-1" role="group" aria-label="Workspace undo and redo">
              <button
                type="button"
                onClick={handleWorkspaceUndo}
                disabled={workspaceUndoStack.length === 0}
                title={
                  workspaceUndoStack.length > 0
                    ? `Undo: ${workspaceUndoStack[workspaceUndoStack.length - 1].label} (${workspaceUndoStack.length} step${workspaceUndoStack.length === 1 ? '' : 's'})`
                    : 'Nothing to undo'
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Undo</span>
                {workspaceUndoStack.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {workspaceUndoStack.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={handleWorkspaceRedo}
                disabled={workspaceRedoStack.length === 0}
                title={
                  workspaceRedoStack.length > 0
                    ? `Redo: ${workspaceRedoStack[0].label}`
                    : 'Nothing to redo'
                }
                aria-label="Redo last undone workspace change"
                className="inline-flex min-h-[38px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Redo</span>
              </button>
            </div>

            {!isAuthenticated ? (
              <GoogleSignInButton
                onClick={handleSignIn}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Signing in...' : 'Sign in'}
              />
            ) : (
              <div className="flex items-center gap-3">
                <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
                  Drive connected · {user?.email}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 lg:hidden"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Global Error or Success Toast Strip */}
        {authError && (
          <div className="flex items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:px-6">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="min-h-[36px] text-xs font-semibold text-red-800 underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {statusNotice && (
          <div className="flex items-center justify-between gap-4 border-b border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-800 sm:px-6">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
              {statusNotice}
            </span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="min-h-[36px] text-teal-900 underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Workspace Viewport (extra bottom padding on mobile for bottom tab bar + safe area) */}
        <main className="mx-auto w-full max-w-[1280px] min-w-0 flex-1 px-3.5 pt-4 pb-24 sm:px-6 lg:px-8 lg:py-6">
          {section === 'locator' && (
            <DriveLocatorView
              profiles={PROJECT_PROFILES}
              activeProfile={activeProfile}
              onSelectProfile={handleSelectProfile}
              customKeywordsText={customKeywordsText}
              onCustomKeywordsTextChange={setCustomKeywordsText}
              onApplyCustomKeywords={() => {
                setLocatorMode('auto');
                setFolderPath([]);
                if (accessToken) {
                  loadDriveView(accessToken, 'auto');
                }
              }}
              isAuthenticated={isAuthenticated}
              isLoggingIn={isLoggingIn}
              onSignIn={handleSignIn}
              locatorMode={locatorMode}
              onModeChange={(mode) => {
                setLocatorMode(mode);
                if (mode === 'auto') setFolderPath([]);
              }}
              files={driveFiles}
              loading={driveLoading}
              error={driveError}
              searchText={searchText}
              onSearchTextChange={setSearchText}
              onExecuteSearch={() => {
                if (!accessToken) return;
                const currentFolderId =
                  folderPath.length > 0 ? folderPath[folderPath.length - 1].id : undefined;
                loadDriveView(accessToken, 'browse', {
                  search: searchText,
                  folderId: currentFolderId,
                  filter: mimeFilter,
                });
              }}
              mimeFilter={mimeFilter}
              onMimeFilterChange={setMimeFilter}
              folderPath={folderPath}
              onOpenFolder={(folder) => {
                setLocatorMode('browse');
                setSearchText('');
                setFolderPath((prev) => [...prev, folder]);
              }}
              onNavigateBreadcrumb={(idx) => {
                if (idx < 0) setFolderPath([]);
                else setFolderPath((prev) => prev.slice(0, idx + 1));
              }}
              onRefresh={() => {
                if (!accessToken) return;
                const currentFolderId =
                  folderPath.length > 0 ? folderPath[folderPath.length - 1].id : undefined;
                loadDriveView(accessToken, locatorMode, {
                  search: searchText,
                  folderId: currentFolderId,
                  filter: mimeFilter,
                });
              }}
              importedIds={importedIds}
              importedArchiveIds={importedArchiveIds}
              isImporting={isImporting}
              importProgress={importProgress}
              onImportFiles={handleImportDriveFiles}
              onImportFolderContents={handleImportFolderContents}
              onUploadLocalFiles={handleUploadLocalFiles}
              onLoadReferenceTemplate={handleLoadReferenceTemplate}
              onGoToAssembler={() => setSection('assembler')}
              onOpenClearModal={() => setSaveClearModalMode('clear')}
              assembledCount={pieces.length}
            />
          )}

          {section === 'research' && (
            <ResearchGrabberView
              runtimeMode={runtimeSettings.runtimeMode}
              onChangeRuntimeMode={handleChangeRuntimeMode}
              onLoadFilesIntoStudio={handleLoadGrabbedFilesIntoStudio}
            />
          )}

          {section === 'planner' && (
            <PlannerView
              appName={appName}
              pieces={pieces}
              runtimeMode={runtimeSettings.runtimeMode}
              adminToken={studioAdminToken}
              activeWorkspaceId={activeMcpWorkspaceId}
              onChangeRuntimeMode={handleChangeRuntimeMode}
              onApplyUpdatedFiles={handleApplyVerifiedFilesToWorkspace}
              onGoToAssembler={() => setSection('assembler')}
              onGoToSettings={() => setSection('settings')}
              onGoToLocator={() => setSection('locator')}
            />
          )}

          {section === 'studio' && (
            <CodeStudioView
              appName={appName}
              pieces={pieces}
              runtimeMode={runtimeSettings.runtimeMode}
              onChangeRuntimeMode={handleChangeRuntimeMode}
              onUpdatePieceContent={handleUpdatePieceContent}
              onCreateFile={handleCreateStudioFile}
              onDeletePiece={handleRemovePiece}
              onUploadLocalFiles={handleUploadLocalFiles}
              onApplyCorrectedFiles={handleApplyVerifiedFilesToWorkspace}
              canUndoWorkspace={workspaceUndoStack.length > 0}
              canRedoWorkspace={workspaceRedoStack.length > 0}
              onUndoWorkspace={handleWorkspaceUndo}
              onRedoWorkspace={handleWorkspaceRedo}
            />
          )}

          {section === 'assembler' && (
            <MeshAssemblerView
              appName={appName}
              onAppNameChange={setAppName}
              activeProfile={activeProfile}
              pieces={pieces}
              skippedArchiveEntries={skippedArchiveEntries}
              assembled={assembledApp}
              suggestedLayout={suggestedLayout}
              uniformReport={uniformReport}
              canUndoUniform={Boolean(preUniformSnapshot)}
              lastSavedAt={lastSavedAt}
              activeGalleryName={activeGalleryApp?.name ?? null}
              isAuthenticated={isAuthenticated}
              onTogglePiece={handleTogglePiece}
              onChangePieceLayer={handleChangePieceLayer}
              onChangePieceRole={handleChangePieceRole}
              onSetAllMetadataIncluded={handleSetAllMetadataIncluded}
              onUpdatePieceContent={handleUpdatePieceContent}
              onRemovePiece={handleRemovePiece}
              onRemovePiecesBatch={handleRemovePiecesBatch}
              onAddCustomPiece={handleAddCustomPiece}
              onAddCustomEdge={handleAddCustomEdge}
              onAutoLayout={() => setPieces((prev) => layoutPiecesOnCanvas(prev))}
              onChangeSuggestedLayout={setCustomSuggestedLayout}
              onResetSuggestedLayout={handleResetSuggestedLayout}
              onCreateBlankScreen={handleCreateBlankScreen}
              onRunUniformFunction={handleRunUniformFunction}
              onUndoUniformFunction={handleUndoUniformFunction}
              onOpenSaveModal={() => setSaveClearModalMode('save')}
              onOpenClearModal={() => setSaveClearModalMode('clear')}
              onRequestSaveToDrive={requestSaveAssembledToDrive}
              onUploadLocalFiles={handleUploadLocalFiles}
              onGoToLocator={() => setSection('locator')}
              onGoToTestRunner={() => setSection('test')}
              onGoToQuantizer={() => setSection('quantizer')}
              onLoadReferenceTemplate={handleLoadReferenceTemplate}
            />
          )}

          {section === 'solver' && (
            <AssignmentEngineView
              appName={appName}
              pieces={pieces}
              learnedSolutions={learnedSolutions}
              runtimeMode={runtimeSettings.runtimeMode}
              defaultVerifyMode={runtimeSettings.defaultVerifyMode}
              defaultMaxCycles={runtimeSettings.defaultMaxCycles}
              isImporting={isImporting}
              canUndoSolverApply={Boolean(lastSolverUndoPieces)}
              onChangeRuntimeMode={handleChangeRuntimeMode}
              onSaveLearnedSolution={handleSaveLearnedSolution}
              onRecordLearnedReuse={handleRecordLearnedReuse}
              onDeleteLearnedSolution={handleDeleteLearnedSolution}
              onApplyVerifiedFilesToWorkspace={handleApplyVerifiedFilesToWorkspace}
              onUndoSolverApply={handleUndoSolverApply}
              onUploadLocalFiles={handleUploadLocalFiles}
              onGoToAssembler={() => setSection('assembler')}
              onGoToTestRunner={() => setSection('test')}
            />
          )}

          {section === 'capabilities' && (
            <CapabilitiesView
              activeWorkspaceId={activeMcpWorkspaceId}
              adminToken={studioAdminToken}
              pieces={pieces}
              onGoToSettings={() => setSection('settings')}
            />
          )}

          {section === 'morphology' && (
            <MorphologicalRegistrationView
              activeWorkspaceId={activeMcpWorkspaceId}
              adminToken={studioAdminToken}
              pieces={pieces}
              onApplyConstitutedFiles={handleApplyVerifiedFilesToWorkspace}
              onGoToAssembler={() => setSection('assembler')}
              onGoToSettings={() => setSection('settings')}
            />
          )}

          {section === 'generative' && (
            <GenerativeSystemsView
              adminToken={studioAdminToken}
              onApplyGeneratedFiles={handleApplyVerifiedFilesToWorkspace}
              onGoToMorphology={() => setSection('morphology')}
              onGoToSettings={() => setSection('settings')}
            />
          )}

          {section === 'test' && (
            <ExecutableTestView
              appName={appName}
              pieces={pieces}
              assembled={assembledApp}
              suggestedLayout={suggestedLayout}
              activeGalleryName={activeGalleryApp?.name ?? null}
              onOpenSaveModal={() => setSaveClearModalMode('save')}
              onOpenClearModal={() => setSaveClearModalMode('clear')}
              onGoToAssembler={() => setSection('assembler')}
              onGoToGallery={() => setSection('artifacts')}
              onLoadReferenceTemplate={handleLoadReferenceTemplate}
            />
          )}

          {section === 'requests' && (
            <ChangeRequestsView
              appName={appName}
              userDisplayName={user?.displayName || user?.email || 'You'}
              runtimeMode={runtimeSettings.runtimeMode}
              pieces={pieces}
              assembled={assembledApp}
              suggestedLayout={suggestedLayout}
              threads={changeRequests}
              isImporting={isImporting}
              importProgress={importProgress}
              canUndoAiChange={Boolean(lastAiUndoSnapshot)}
              onChangeRuntimeMode={handleChangeRuntimeMode}
              onChangeThreads={setChangeRequests}
              onApplyAiActions={handleApplyAiActions}
              onUndoLastAiChange={handleUndoLastAiChange}
              onUploadLocalFiles={handleUploadLocalFiles}
              onGoToAssembler={() => setSection('assembler')}
              onGoToTestRunner={() => setSection('test')}
            />
          )}

          {section === 'quantizer' && (
            <AppQuantizerView
              assembled={assembledApp}
              options={quantOptions}
              onOptionsChange={setQuantOptions}
              isAuthenticated={isAuthenticated}
              onRequestSaveToDrive={requestSaveQuantizedToDrive}
              onInjectWeightTensor={handleInjectWeightTensor}
              onGoToLocator={() => setSection('locator')}
              onLoadReferenceTemplate={handleLoadReferenceTemplate}
            />
          )}

          {section === 'artifacts' && (
            <SavedArtifactsView
              galleryApps={galleryApps}
              activeGalleryId={activeGalleryId}
              hasWorkspacePieces={pieces.length > 0}
              onOpenSaveModal={() => setSaveClearModalMode('save')}
              onOpenClearModal={() => setSaveClearModalMode('clear')}
              onLoadGalleryApp={handleLoadGalleryApp}
              onDuplicateGalleryApp={handleDuplicateGalleryApp}
              onDeleteGalleryApp={handleDeleteGalleryApp}
              onDeleteGalleryAppsBatch={handleDeleteGalleryAppsBatch}
              onImportWorkspaceJson={handleImportWorkspaceJson}
              onLoadReferenceTemplate={handleLoadReferenceTemplate}
              isAuthenticated={isAuthenticated}
              isLoggingIn={isLoggingIn}
              onSignIn={handleSignIn}
              artifacts={savedArtifacts}
              loading={artifactsLoading}
              error={artifactsError}
              onRefresh={() => {
                if (accessToken) loadSavedDriveArtifacts(accessToken);
              }}
              onRequestSaveWorkspaceToDrive={() =>
                requestSaveAssembledToDrive('workspace-snapshot')
              }
              onRestoreWorkspaceFromDrive={handleRestoreWorkspaceFromDrive}
              restoringFileId={restoringDriveFileId}
            />
          )}

          {section === 'translator' && (
            <RepoTranslatorView
              appName={appName}
              pieces={pieces}
              runtimeMode={runtimeSettings.runtimeMode}
              isImporting={isImporting}
              canUndoApply={Boolean(lastSolverUndoPieces)}
              onChangeRuntimeMode={handleChangeRuntimeMode}
              onApplyTranslatedFilesToWorkspace={handleApplyVerifiedFilesToWorkspace}
              onUndoApply={handleUndoSolverApply}
              onUploadLocalFiles={handleUploadLocalFiles}
              onGoToAssembler={() => setSection('assembler')}
              onGoToTestRunner={() => setSection('test')}
            />
          )}

          {section === 'settings' && (
            <>
            <SwarmWorkerPanel adminToken={studioAdminToken || ''}/>
            <SettingsMcpView
              appName={appName}
              pieces={pieces}
              settings={runtimeSettings}
              adminToken={studioAdminToken}
              requiresManualAdminToken={requiresManualAdminToken}
              activeWorkspaceId={activeMcpWorkspaceId}
              onChangeAdminToken={setStudioAdminToken}
              onChangeActiveWorkspaceId={setActiveMcpWorkspaceId}
              onChangeSettings={setRuntimeSettings}
              onPullFilesFromMcp={(mcpFiles) =>
                handleApplyVerifiedFilesToWorkspace(
                  mcpFiles,
                  `Pulled latest files from workspace ${activeMcpWorkspaceId}`
                )
              }
              onGoToSolver={() => setSection('solver')}
              onGoToRequests={() => setSection('requests')}
            />
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (4 clean primary tabs; remaining tools live in the side menu) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-15 grid-cols-4">
          {mobileBottomNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="h-5 w-5" />
                  {item.count !== undefined && (
                    <span className="ml-1 font-mono text-[10px] tabular-nums">{item.count}</span>
                  )}
                </span>
                <span className="leading-none">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Save to Gallery & Clear Workspace Dialog */}
      <SaveClearModal
        mode={saveClearModalMode}
        appName={appName}
        activeGalleryName={activeGalleryApp?.name ?? null}
        pieceCount={pieces.length}
        screenCount={pieces.filter((p) => p.role === 'screen').length}
        totalBytes={assembledApp.totalBytes}
        isAuthenticated={isAuthenticated}
        onClose={() => setSaveClearModalMode(null)}
        onSaveToGallery={handleSaveToGallery}
        onSaveAndClear={handleSaveAndClear}
        onClearWithoutSaving={handleClearWorkspace}
        onBackupToDrive={() => requestSaveAssembledToDrive('workspace-snapshot')}
      />

      {/* Mandatory User Confirmation Dialog before writing any file to Google Drive */}
      <DriveConfirmModal
        pending={pendingWrite}
        isSubmitting={isWritingDrive}
        onConfirm={confirmDriveWrite}
        onCancel={() => setPendingWrite(null)}
      />
    </div>
  );
}
