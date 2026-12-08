import JSZip from 'jszip';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  EngineRuntimeMode,
  SolverFile,
  TranslationScope,
} from '../src/types/automind.ts';

export interface TextSegment {
  id: number;
  start: number;
  end: number;
  kind: 'prose' | 'comment' | 'string' | 'html-text' | 'json-value';
  text: string;
}

export interface TranslateFileResult {
  path: string;
  originalContent: string;
  translatedContent: string;
  segmentsFound: number;
  segmentsTranslated: number;
  modeUsed: EngineRuntimeMode;
  targetLanguage: string;
  scope: TranslationScope;
  changed: boolean;
}

export interface GitHubImportResult {
  repoName: string;
  owner: string;
  branch: string;
  files: SolverFile[];
  skippedCount: number;
  nonEnglishFileCount: number;
}

// Matches CJK Unified Ideographs, Hiragana/Katakana, Hangul, Cyrillic, Arabic, Thai, Devanagari, etc.
const NON_LATIN_SCRIPT_REGEX =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\u0900-\u097f]/;

export function containsNonEnglishScript(text: string): boolean {
  return NON_LATIN_SCRIPT_REGEX.test(text);
}

const DOC_EXTS = new Set(['.md', '.markdown', '.txt', '.rst', '.adoc', '.org']);
const CODE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.java',
  '.go',
  '.rs',
  '.c',
  '.cc',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.swift',
  '.kt',
  '.php',
  '.rb',
  '.sh',
  '.bash',
  '.zsh',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.env',
  '.vue',
  '.svelte',
  '.css',
  '.scss',
  '.less',
  '.sql',
]);
const HTML_EXTS = new Set(['.html', '.htm', '.xml', '.svg']);
const JSON_EXTS = new Set(['.json', '.jsonc']);

function getExt(filePath: string): string {
  const lower = filePath.toLowerCase();
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx) : '';
}

function isDocFile(filePath: string): boolean {
  const ext = getExt(filePath);
  if (DOC_EXTS.has(ext)) return true;
  const base = filePath.split('/').pop()?.toLowerCase() || '';
  return base === 'readme' || base === 'license' || base === 'changelog';
}

/**
 * Extracts strictly human-language text segments from Markdown/text documents
 * while preserving fenced code blocks (```...```), inline `code`, and URLs byte-for-byte.
 */
function extractMarkdownSegments(content: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const lines = content.split('\n');
  let offset = 0;
  let inFence = false;
  let id = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = offset;
    offset += line.length + 1; // +1 for '\n'

    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!containsNonEnglishScript(line)) continue;

    // Split line by inline code `...` and raw URLs so inline code/URLs stay completely untouched
    const protectedRegex = /(`[^`]+`|https?:\/\/[^\s)>"']+)/g;
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = protectedRegex.exec(line)) !== null) {
      const part = line.slice(cursor, match.index);
      if (containsNonEnglishScript(part)) {
        segments.push({
          id: id++,
          start: lineStart + cursor,
          end: lineStart + match.index,
          kind: 'prose',
          text: part,
        });
      }
      cursor = match.index + match[0].length;
    }
    const tail = line.slice(cursor);
    if (containsNonEnglishScript(tail)) {
      segments.push({
        id: id++,
        start: lineStart + cursor,
        end: lineStart + line.length,
        kind: 'prose',
        text: tail,
      });
    }
  }

  return segments;
}

/**
 * Extracts strictly comments and (optionally) string literal interiors from source code
 * without touching any code keywords, identifiers, imports, or syntax.
 */
function extractCodeSegments(
  content: string,
  ext: string,
  includeUiStrings: boolean
): TextSegment[] {
  const segments: TextSegment[] = [];
  const isHashCommentLang = new Set([
    '.py',
    '.sh',
    '.bash',
    '.zsh',
    '.yaml',
    '.yml',
    '.toml',
    '.rb',
    '.ini',
  ]).has(ext);
  const isJsxLike = new Set(['.tsx', '.jsx', '.vue', '.svelte']).has(ext);

  let i = 0;
  const n = content.length;
  let id = 0;

  while (i < n) {
    const ch = content[i];
    const next = i + 1 < n ? content[i + 1] : '';

    // 1. C-style line comment: // ...
    if (!isHashCommentLang && ch === '/' && next === '/') {
      const start = i + 2;
      let end = content.indexOf('\n', start);
      if (end === -1) end = n;
      const body = content.slice(start, end);
      if (containsNonEnglishScript(body)) {
        segments.push({ id: id++, start, end, kind: 'comment', text: body });
      }
      i = end;
      continue;
    }

    // 2. C-style block comment: /* ... */
    if (!isHashCommentLang && ch === '/' && next === '*') {
      const start = i + 2;
      const closeIdx = content.indexOf('*/', start);
      const end = closeIdx === -1 ? n : closeIdx;
      const body = content.slice(start, end);
      if (containsNonEnglishScript(body)) {
        segments.push({ id: id++, start, end, kind: 'comment', text: body });
      }
      i = closeIdx === -1 ? n : closeIdx + 2;
      continue;
    }

    // 3. Hash line comment: # ... (Python/YAML/Shell/TOML)
    if (isHashCommentLang && ch === '#') {
      const start = i + 1;
      let end = content.indexOf('\n', start);
      if (end === -1) end = n;
      const body = content.slice(start, end);
      if (containsNonEnglishScript(body)) {
        segments.push({ id: id++, start, end, kind: 'comment', text: body });
      }
      i = end;
      continue;
    }

    // 4. Quoted strings: "...", '...', `...`
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const innerStart = i + 1;
      let j = innerStart;
      let hasTemplateExpr = false;
      while (j < n) {
        if (content[j] === '\\') {
          j += 2;
          continue;
        }
        if (quote === '`' && content[j] === '$' && content[j + 1] === '{') {
          hasTemplateExpr = true;
        }
        if (content[j] === quote) break;
        if (quote !== '`' && content[j] === '\n') break;
        j++;
      }
      const innerEnd = j < n && content[j] === quote ? j : j;
      if (includeUiStrings && innerEnd > innerStart && !hasTemplateExpr) {
        const inner = content.slice(innerStart, innerEnd);
        // Never touch import/require paths or URLs
        const prefixWindow = content.slice(Math.max(0, i - 30), i);
        const isImportPath =
          /\b(?:from|import|require)\s*\(?\s*$/.test(prefixWindow) ||
          /^(?:\.\.?\/|https?:\/\/)/.test(inner.trim());
        if (!isImportPath && containsNonEnglishScript(inner)) {
          segments.push({
            id: id++,
            start: innerStart,
            end: innerEnd,
            kind: 'string',
            text: inner,
          });
        }
      }
      i = j < n && content[j] === quote ? j + 1 : j;
      continue;
    }

    // 5. JSX / Vue / Svelte text nodes between `>` and `<`
    if (includeUiStrings && isJsxLike && ch === '>') {
      const textStart = i + 1;
      let j = textStart;
      while (j < n && content[j] !== '<' && content[j] !== '{' && content[j] !== '}') {
        j++;
      }
      if (j > textStart) {
        const between = content.slice(textStart, j);
        if (containsNonEnglishScript(between)) {
          segments.push({
            id: id++,
            start: textStart,
            end: j,
            kind: 'html-text',
            text: between,
          });
        }
      }
      i = j;
      continue;
    }

    i++;
  }

  return segments;
}

/**
 * Extracts strictly HTML text nodes and HTML comments (never touching tags, scripts, or attributes except title/alt/placeholder).
 */
function extractHtmlSegments(content: string, includeUiText: boolean): TextSegment[] {
  const segments: TextSegment[] = [];
  let i = 0;
  const n = content.length;
  let id = 0;
  let inScriptOrStyle = false;

  while (i < n) {
    if (content.startsWith('<!--', i)) {
      const start = i + 4;
      const close = content.indexOf('-->', start);
      const end = close === -1 ? n : close;
      const body = content.slice(start, end);
      if (containsNonEnglishScript(body)) {
        segments.push({ id: id++, start, end, kind: 'comment', text: body });
      }
      i = close === -1 ? n : close + 3;
      continue;
    }

    if (content[i] === '<') {
      const close = content.indexOf('>', i);
      if (close === -1) break;
      const tag = content.slice(i, close + 1);
      const lowerTag = tag.toLowerCase();
      if (/^<(script|style)\b/.test(lowerTag)) inScriptOrStyle = true;
      else if (/^<\/(script|style)\b/.test(lowerTag)) inScriptOrStyle = false;

      // Optionally translate user-facing HTML attributes (title, alt, placeholder, aria-label)
      if (includeUiText && !inScriptOrStyle) {
        const attrRegex = /\b(?:title|alt|placeholder|aria-label)\s*=\s*"([^"]*)"/gi;
        let m: RegExpExecArray | null;
        while ((m = attrRegex.exec(tag)) !== null) {
          const val = m[1];
          if (containsNonEnglishScript(val)) {
            const valOffsetInTag = m.index + m[0].indexOf('"') + 1;
            segments.push({
              id: id++,
              start: i + valOffsetInTag,
              end: i + valOffsetInTag + val.length,
              kind: 'string',
              text: val,
            });
          }
        }
      }

      i = close + 1;
      continue;
    }

    const nextTag = content.indexOf('<', i);
    const end = nextTag === -1 ? n : nextTag;
    if (includeUiText && !inScriptOrStyle && end > i) {
      const text = content.slice(i, end);
      if (containsNonEnglishScript(text)) {
        segments.push({ id: id++, start: i, end, kind: 'html-text', text });
      }
    }
    i = end;
  }

  return segments;
}

/**
 * Extracts strictly JSON string VALUES (never JSON property keys!) so data schemas never break.
 */
function extractJsonValueSegments(content: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let i = 0;
  const n = content.length;
  let id = 0;

  while (i < n) {
    if (content[i] !== '"') {
      i++;
      continue;
    }
    const innerStart = i + 1;
    let j = innerStart;
    while (j < n) {
      if (content[j] === '\\') {
        j += 2;
        continue;
      }
      if (content[j] === '"') break;
      j++;
    }
    const innerEnd = j;
    // Look ahead past whitespace: if next char is ':', this string is an object KEY — skip it!
    let k = innerEnd + 1;
    while (k < n && /\s/.test(content[k])) k++;
    const isKey = content[k] === ':';

    if (!isKey && innerEnd > innerStart) {
      const val = content.slice(innerStart, innerEnd);
      if (containsNonEnglishScript(val)) {
        segments.push({ id: id++, start: innerStart, end: innerEnd, kind: 'json-value', text: val });
      }
    }
    i = innerEnd + 1;
  }

  return segments;
}

export function extractTranslatableSegments(
  filePath: string,
  content: string,
  scope: TranslationScope
): TextSegment[] {
  if (!containsNonEnglishScript(content)) return [];
  const ext = getExt(filePath);

  if (isDocFile(filePath)) {
    return extractMarkdownSegments(content);
  }

  if (scope === 'docs-only') {
    return [];
  }

  if (HTML_EXTS.has(ext)) {
    return extractHtmlSegments(content, scope === 'docs-comments-ui');
  }

  if (JSON_EXTS.has(ext)) {
    return scope === 'docs-comments-ui' ? extractJsonValueSegments(content) : [];
  }

  if (CODE_EXTS.has(ext)) {
    return extractCodeSegments(content, ext, scope === 'docs-comments-ui');
  }

  // Fallback for unknown plain text files: treat as document prose
  return extractMarkdownSegments(content);
}

/**
 * Offline zero-LLM Chinese-to-English developer & UI glossary (sorted longest-first)
 * so Headless mode genuinely translates common Chinese docs/UI words without an external model.
 */
const OFFLINE_ZH_EN_GLOSSARY: Array<[string, string]> = [
  ['使用说明', 'Usage Instructions'],
  ['快速开始', 'Quick Start'],
  ['安装步骤', 'Installation Steps'],
  ['环境要求', 'Environment Requirements'],
  ['项目简介', 'Project Overview'],
  ['项目结构', 'Project Structure'],
  ['目录结构', 'Directory Structure'],
  ['功能特性', 'Features'],
  ['主要功能', 'Key Features'],
  ['更新日志', 'Changelog'],
  ['常见问题', 'FAQ'],
  ['开源协议', 'Open Source License'],
  ['许可证', 'License'],
  ['贡献指南', 'Contributing Guide'],
  ['联系方式', 'Contact'],
  ['注意事项', 'Important Notes'],
  ['配置文件', 'Configuration File'],
  ['环境变量', 'Environment Variables'],
  ['依赖安装', 'Install Dependencies'],
  ['启动项目', 'Start Project'],
  ['构建项目', 'Build Project'],
  ['运行测试', 'Run Tests'],
  ['单元测试', 'Unit Tests'],
  ['开发模式', 'Development Mode'],
  ['生产环境', 'Production Environment'],
  ['本地运行', 'Run Locally'],
  ['接口文档', 'API Documentation'],
  ['示例代码', 'Example Code'],
  ['参数说明', 'Parameters'],
  ['返回值', 'Return Value'],
  ['默认值', 'Default Value'],
  ['必填项', 'Required'],
  ['可选项', 'Optional'],
  ['初始化', 'Initialize'],
  ['加载中', 'Loading...'],
  ['请稍候', 'Please wait'],
  ['操作成功', 'Operation succeeded'],
  ['操作失败', 'Operation failed'],
  ['保存成功', 'Saved successfully'],
  ['删除成功', 'Deleted successfully'],
  ['暂无数据', 'No data available'],
  ['网络连接失败', 'Network connection failed'],
  ['未知错误', 'Unknown error'],
  ['系统设置', 'System Settings'],
  ['用户管理', 'User Management'],
  ['权限管理', 'Permissions'],
  ['数据统计', 'Analytics'],
  ['控制面板', 'Dashboard'],
  ['仪表盘', 'Dashboard'],
  ['侧边栏', 'Sidebar'],
  ['导航栏', 'Navigation Bar'],
  ['工具栏', 'Toolbar'],
  ['搜索框', 'Search Box'],
  ['输入框', 'Input Field'],
  ['下拉菜单', 'Dropdown Menu'],
  ['对话框', 'Dialog'],
  ['提示信息', 'Notice'],
  ['错误信息', 'Error Message'],
  ['确认删除', 'Confirm Delete'],
  ['退出登录', 'Sign Out'],
  ['个人中心', 'Profile'],
  ['深色模式', 'Dark Mode'],
  ['浅色模式', 'Light Mode'],
  ['多语言', 'Multi-language'],
  ['中文', 'Chinese'],
  ['英文', 'English'],
  ['简介', 'Introduction'],
  ['概述', 'Overview'],
  ['特性', 'Features'],
  ['功能', 'Features'],
  ['安装', 'Install'],
  ['配置', 'Config'],
  ['启动', 'Start'],
  ['运行', 'Run'],
  ['构建', 'Build'],
  ['打包', 'Bundle'],
  ['部署', 'Deploy'],
  ['测试', 'Test'],
  ['调试', 'Debug'],
  ['文档', 'Docs'],
  ['说明', 'Description'],
  ['示例', 'Example'],
  ['用法', 'Usage'],
  ['参数', 'Params'],
  ['选项', 'Options'],
  ['设置', 'Settings'],
  ['首页', 'Home'],
  ['主页', 'Home'],
  ['开始', 'Start'],
  ['结束', 'End'],
  ['暂停', 'Pause'],
  ['继续', 'Continue'],
  ['停止', 'Stop'],
  ['重启', 'Restart'],
  ['刷新', 'Refresh'],
  ['同步', 'Sync'],
  ['导入', 'Import'],
  ['导出', 'Export'],
  ['上传', 'Upload'],
  ['下载', 'Download'],
  ['保存', 'Save'],
  ['取消', 'Cancel'],
  ['确认', 'Confirm'],
  ['确定', 'OK'],
  ['提交', 'Submit'],
  ['重置', 'Reset'],
  ['清空', 'Clear'],
  ['删除', 'Delete'],
  ['移除', 'Remove'],
  ['添加', 'Add'],
  ['新增', 'Create'],
  ['创建', 'Create'],
  ['编辑', 'Edit'],
  ['修改', 'Modify'],
  ['更新', 'Update'],
  ['查看', 'View'],
  ['预览', 'Preview'],
  ['搜索', 'Search'],
  ['筛选', 'Filter'],
  ['排序', 'Sort'],
  ['返回', 'Back'],
  ['关闭', 'Close'],
  ['打开', 'Open'],
  ['复制', 'Copy'],
  ['粘贴', 'Paste'],
  ['登录', 'Sign In'],
  ['注册', 'Sign Up'],
  ['退出', 'Exit'],
  ['帮助', 'Help'],
  ['关于', 'About'],
  ['状态', 'Status'],
  ['日志', 'Logs'],
  ['结果', 'Result'],
  ['详情', 'Details'],
  ['列表', 'List'],
  ['标题', 'Title'],
  ['名称', 'Name'],
  ['类型', 'Type'],
  ['版本', 'Version'],
  ['路径', 'Path'],
  ['文件', 'File'],
  ['目录', 'Directory'],
  ['文件夹', 'Folder'],
  ['代码', 'Code'],
  ['模块', 'Module'],
  ['组件', 'Component'],
  ['服务', 'Service'],
  ['接口', 'API'],
  ['数据', 'Data'],
  ['模型', 'Model'],
  ['节点', 'Node'],
  ['网络', 'Network'],
  ['任务', 'Task'],
  ['进度', 'Progress'],
  ['成功', 'Success'],
  ['失败', 'Failed'],
  ['错误', 'Error'],
  ['警告', 'Warning'],
  ['提示', 'Tip'],
  ['注意', 'Note'],
  ['启用', 'Enable'],
  ['禁用', 'Disable'],
  ['开启', 'On'],
  ['是', 'Yes'],
  ['否', 'No'],
  ['无', 'None'],
  ['全部', 'All'],
];

function translateSegmentHeadless(text: string): string {
  let out = text;
  for (const [zh, en] of OFFLINE_ZH_EN_GLOSSARY) {
    if (out.includes(zh)) {
      out = out.split(zh).join(en);
    }
  }
  // Convert Chinese full-width punctuation inside translated segments to clean ASCII equivalents
  out = out
    .replace(/：/g, ': ')
    .replace(/，/g, ', ')
    .replace(/。/g, '. ')
    .replace(/（/g, ' (')
    .replace(/）/g, ') ')
    .replace(/【/g, '[')
    .replace(/】/g, ']')
    .replace(/、/g, ', ')
    .replace(/[ \t]{2,}/g, ' ');
  return out;
}

function escapeForContext(original: string, translated: string, kind: TextSegment['kind']): string {
  // Preserve leading/trailing whitespace of the original segment so indentation/spacing never breaks
  const leadMatch = original.match(/^(\s*)/);
  const trailMatch = original.match(/(\s*)$/);
  const lead = leadMatch ? leadMatch[1] : '';
  const trail = trailMatch ? trailMatch[1] : '';
  let core = translated.trim();

  if (kind === 'comment') {
    // Keep block comments safe from accidental */ termination
    core = core.replace(/\*\//g, '* /');
  } else if (kind === 'json-value') {
    // Ensure valid JSON string escaping
    core = core
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r?\n/g, '\\n');
  } else if (kind === 'string') {
    // Avoid unescaped newlines or quotes that could break single-line JS/TS/Python literals
    core = core.replace(/\r?\n/g, ' ').replace(/(?<!\\)"/g, "'");
  }

  return `${lead}${core}${trail}`;
}

async function translateSegmentsWithLlm(
  segments: TextSegment[],
  targetLanguage: string,
  filePath: string,
  apiKey: string
): Promise<Map<number, string>> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const translatedMap = new Map<number, string>();
  const BATCH_SIZE = 45;

  for (let offset = 0; offset < segments.length; offset += BATCH_SIZE) {
    const batch = segments.slice(offset, offset + BATCH_SIZE);
    const payload = batch.map((s) => ({ id: s.id, kind: s.kind, text: s.text }));

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `File: ${filePath}\nTarget language: ${targetLanguage}\n\nTranslate ONLY the human-readable words in each segment below into natural, accurate ${targetLanguage}.\nSTRICT RULES:\n- Keep all technical identifiers, CLI commands, markdown symbols (#, *, -, |, []), placeholders (%s, {0}, \${var}), file paths, and URLs completely intact.\n- Do NOT add explanations or extra quotes.\n- Return every segment id with its translated text.\n\nSegments JSON:\n${JSON.stringify(payload)}`,
      config: {
        systemInstruction:
          'You are a precision software documentation and localization translator. Translate strictly the human-language words while leaving code symbols, markdown formatting, variables, and placeholders untouched.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            translations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.INTEGER },
                  translated: { type: Type.STRING },
                },
                required: ['id', 'translated'],
              },
            },
          },
          required: ['translations'],
        },
      },
    });

    const raw = (response.text ?? '').trim();
    if (!raw) continue;
    let parsed: { translations?: Array<{ id: number; translated: string }> };
    try {
      parsed = JSON.parse(raw);
    } catch {
      const cleaned = raw
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      parsed = JSON.parse(cleaned);
    }

    for (const item of parsed.translations ?? []) {
      if (typeof item.id === 'number' && typeof item.translated === 'string') {
        translatedMap.set(item.id, item.translated);
      }
    }
  }

  return translatedMap;
}

/**
 * Translates strictly the extracted human-language segments of a file and splices them
 * back into exact character positions, leaving all code syntax untouched.
 */
export async function translateSingleFile(options: {
  path: string;
  content: string;
  targetLanguage: string;
  scope: TranslationScope;
  runtimeMode: EngineRuntimeMode;
  apiKey?: string;
}): Promise<TranslateFileResult> {
  const { path: filePath, content, targetLanguage, scope, runtimeMode, apiKey } = options;
  const segments = extractTranslatableSegments(filePath, content, scope);

  if (segments.length === 0) {
    return {
      path: filePath,
      originalContent: content,
      translatedContent: content,
      segmentsFound: 0,
      segmentsTranslated: 0,
      modeUsed: runtimeMode,
      targetLanguage,
      scope,
      changed: false,
    };
  }

  let translatedMap: Map<number, string>;
  if (runtimeMode === 'llm') {
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new Error(
        'GEMINI_API_KEY is not configured on the server. Switch to Headless (Offline Glossary) mode or add your Gemini API key in Settings > Secrets.'
      );
    }
    translatedMap = await translateSegmentsWithLlm(segments, targetLanguage, filePath, apiKey);
  } else {
    translatedMap = new Map<number, string>();
    for (const seg of segments) {
      translatedMap.set(seg.id, translateSegmentHeadless(seg.text));
    }
  }

  // Splice replacements from end-to-start so earlier character offsets never shift!
  let result = content;
  let translatedCount = 0;
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    const nextRaw = translatedMap.get(seg.id);
    if (typeof nextRaw !== 'string' || !nextRaw.trim()) continue;
    const safeText = escapeForContext(seg.text, nextRaw, seg.kind);
    if (safeText !== seg.text) {
      result = result.slice(0, seg.start) + safeText + result.slice(seg.end);
      translatedCount++;
    }
  }

  return {
    path: filePath,
    originalContent: content,
    translatedContent: result,
    segmentsFound: segments.length,
    segmentsTranslated: translatedCount,
    modeUsed: runtimeMode,
    targetLanguage,
    scope,
    changed: result !== content,
  };
}

// Strict GitHub repository parser (prevents SSRF by extracting ONLY validated owner/repo/branch)
const OWNER_REPO_REGEX = /^[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_REGEX = /^[A-Za-z0-9_./-]{1,100}$/;

const READABLE_IMPORT_EXTS = new Set([
  '.md',
  '.markdown',
  '.txt',
  '.rst',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cc',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.sh',
  '.vue',
  '.svelte',
  '.xml',
  '.sql',
]);

export function parseGitHubRepoSpec(rawInput: string): {
  owner: string;
  repo: string;
  branch?: string;
} {
  const trimmed = rawInput.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Enter a public GitHub repository URL (e.g. https://github.com/owner/repo).');
  }

  let owner = '';
  let repo = '';
  let branch: string | undefined;

  if (/^https?:\/\//i.test(trimmed)) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      throw new Error('Invalid GitHub URL format.');
    }
    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname.toLowerCase() !== 'github.com') {
      throw new Error('Only public https://github.com/<owner>/<repo> URLs are supported.');
    }
    const parts = parsedUrl.pathname.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error('URL must include both owner and repository name (github.com/owner/repo).');
    }
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, '');
    if (parts[2] === 'tree' && parts[3]) {
      branch = parts.slice(3).join('/');
    }
  } else {
    // Allow shorthand "owner/repo"
    const parts = trimmed.split('/').filter(Boolean);
    if (parts.length !== 2) {
      throw new Error('Enter a GitHub URL like https://github.com/owner/repo or owner/repo.');
    }
    owner = parts[0];
    repo = parts[1];
  }

  if (!OWNER_REPO_REGEX.test(owner) || !OWNER_REPO_REGEX.test(repo) || owner === '..' || repo === '..') {
    throw new Error('Invalid GitHub owner or repository name.');
  }
  if (branch && (!BRANCH_REGEX.test(branch) || branch.includes('..'))) {
    throw new Error('Invalid GitHub branch name.');
  }

  return { owner, repo, branch };
}

/**
 * Fetches a public GitHub repository archive strictly from allowlisted api.github.com / codeload.github.com
 * and extracts readable source & documentation files safely.
 */
export async function importPublicGitHubRepo(rawRepoUrl: string): Promise<GitHubImportResult> {
  const { owner, repo, branch: requestedBranch } = parseGitHubRepoSpec(rawRepoUrl);

  let branch = requestedBranch;
  if (!branch) {
    const metaRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'AutoMind-Studio-Importer',
        },
      }
    );
    if (metaRes.status === 404) {
      throw new Error(
        `Repository "${owner}/${repo}" was not found or is private. For private repos, download the ZIP and upload it directly.`
      );
    }
    if (!metaRes.ok) {
      throw new Error(`GitHub returned HTTP ${metaRes.status} while reading repository metadata.`);
    }
    const meta = (await metaRes.json()) as { default_branch?: string };
    branch = meta.default_branch || 'main';
  }

  if (!BRANCH_REGEX.test(branch) || branch.includes('..')) {
    throw new Error('Repository default branch name is invalid.');
  }

  const encodedBranch = branch
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const zipUrl = `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zip/refs/heads/${encodedBranch}`;

  const zipRes = await fetch(zipUrl, {
    headers: { 'User-Agent': 'AutoMind-Studio-Importer' },
  });
  if (!zipRes.ok) {
    throw new Error(
      `Could not download branch "${branch}" from GitHub (HTTP ${zipRes.status}).`
    );
  }

  const maxZipBytes = 35 * 1024 * 1024; // 35 MB archive safety cap
  const contentLength = Number(zipRes.headers.get('content-length') || '0');
  if (contentLength > maxZipBytes) {
    throw new Error(
      'This GitHub archive is larger than 35 MB. Download the ZIP locally and upload the folders you want to translate.'
    );
  }

  const arrayBuf = await zipRes.arrayBuffer();
  if (arrayBuf.byteLength > maxZipBytes) {
    throw new Error('This GitHub archive exceeds the 35 MB direct import cap.');
  }

  const zip = await JSZip.loadAsync(arrayBuf);
  const files: SolverFile[] = [];
  let skippedCount = 0;
  let nonEnglishFileCount = 0;

  const entries = Object.values(zip.files);
  for (const entry of entries) {
    if (entry.dir) continue;
    // Strip the GitHub root folder prefix "<repo>-<branch>/"
    const rawName = entry.name.replace(/\\/g, '/');
    const firstSlash = rawName.indexOf('/');
    const relPath = firstSlash >= 0 ? rawName.slice(firstSlash + 1) : rawName;
    if (!relPath || relPath.includes('..')) {
      skippedCount++;
      continue;
    }

    // Skip dependency/build/git directories
    if (/(?:^|\/)(?:node_modules|\.git|dist|build|vendor|__pycache__|\.next)\//.test(relPath)) {
      skippedCount++;
      continue;
    }

    const ext = getExt(relPath);
    const baseName = relPath.split('/').pop()?.toLowerCase() || '';
    const isReadable =
      READABLE_IMPORT_EXTS.has(ext) ||
      baseName === 'readme' ||
      baseName === 'license' ||
      baseName === 'dockerfile' ||
      baseName === 'makefile';

    if (!isReadable) {
      skippedCount++;
      continue;
    }

    // Cap file count so browser stays responsive
    if (files.length >= 400) {
      skippedCount++;
      continue;
    }

    const text = await entry.async('string');
    // Skip huge minified bundles (> 400 KB) or binary files containing null bytes
    if (text.length > 400_000 || text.includes('\0')) {
      skippedCount++;
      continue;
    }

    if (containsNonEnglishScript(text)) {
      nonEnglishFileCount++;
    }
    files.push({ path: relPath, content: text });
  }

  return {
    repoName: repo,
    owner,
    branch,
    files,
    skippedCount,
    nonEnglishFileCount,
  };
}
