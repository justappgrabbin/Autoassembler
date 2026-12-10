import type {
  AiWorkspaceAction,
  LayoutNavStyle,
  MeshPiece,
  SuggestedLayoutConfig,
} from '../types/automind';

export interface HeadlessChatResult {
  reply: string;
  actions: AiWorkspaceAction[];
  previewFiles?: AiWorkspaceAction[];
  runSandboxMode?: 'compile' | 'test' | 'auto';
}

function toComponentName(title: string): string {
  const base = title
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join('');
  return `${base || 'Custom'}Screen`;
}

function buildDeterministicPageCode(title: string, description: string): string {
  const compName = `Page${toComponentName(title)}`;
  const safeTitle = JSON.stringify(title);
  const safeDesc = JSON.stringify(description);

  return `import React, { useState } from 'react';

export default function ${compName}() {
  const [items, setItems] = useState<string[]>([
    ${JSON.stringify(`Primary ${title} item`)},
    'Secondary configuration entry',
  ]);
  const [draft, setDraft] = useState('');

  const addItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setItems((prev) => [...prev, trimmed]);
    setDraft('');
  };

  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-900">
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{${safeTitle}}</h1>
          <p className="text-sm text-slate-600">{${safeDesc}}</p>
        </div>

        <form onSubmit={addItem} className="flex gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add an entry..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Add
          </button>
        </form>

        <ul className="divide-y divide-slate-100 border-t border-slate-200">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-center justify-between py-2.5 text-sm">
              <span>{item}</span>
              <button
                type="button"
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                className="text-xs font-medium text-slate-500 hover:text-red-600"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
`;
}

function describeLineChanges(path: string, before: string, after: string): string {
  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  let start = 0;
  while (start < Math.min(oldLines.length, newLines.length) && oldLines[start] === newLines[start]) {
    start++;
  }
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const excerpt = (lines: string[], end: number, prefix: string) => {
    const shown = lines.slice(start, Math.min(end, start + 12));
    const result = shown.map((line) => prefix + line.slice(0, 200) + (line.length > 200 ? '…' : ''));
    if (end > start + shown.length) result.push(prefix + '…');
    return result;
  };
  return [
    `${path} (from line ${start + 1})`,
    ...excerpt(oldLines, oldEnd, '- '),
    ...excerpt(newLines, newEnd, '+ '),
  ].join('\n');
}

function interpretFileEdits(input: string, pieces: MeshPiece[], preview: boolean): HeadlessChatResult {
  const reject = (reason: string): HeadlessChatResult => ({
    reply: `No files changed. ${reason}`,
    actions: [],
  });

  let commands: unknown;
  try {
    commands = JSON.parse(input);
  } catch {
    return reject('Use a JSON array after edit files, with file, from, and to fields.');
  }
  if (!Array.isArray(commands) || commands.length === 0 || commands.length > 100) {
    return reject('Provide between 1 and 100 edits.');
  }

  const drafts = new Map<string, { piece: MeshPiece; content: string }>();
  for (const [index, command] of commands.entries()) {
    const step = `Edit ${index + 1}`;
    if (!command || typeof command !== 'object') return reject(`${step} must be an object.`);
    const { file, from, to, all = false, operation = 'replace' } = command;
    if (
      typeof file !== 'string' || !file.trim() ||
      typeof to !== 'string' || typeof all !== 'boolean' ||
      !['replace', 'prepend', 'append'].includes(operation) ||
      (operation === 'replace' && (typeof from !== 'string' || !from))
    ) {
      return reject(`${step} needs a file and to text. Replace also needs nonempty from text. Use operation append or prepend to insert text.`);
    }

    const matches = pieces.filter((piece) =>
      [piece.id, piece.normalizedPath, piece.name].includes(file.trim())
    );
    if (matches.length !== 1) {
      return reject(`${step} must identify one file. Use its full workspace path or ID.`);
    }
    const [piece] = matches;
    if (!piece.contentLoaded || piece.contentError) {
      return reject(`${step} requires loaded content for "${file}".`);
    }

    const content = drafts.get(piece.id)?.content ?? piece.content;
    if (operation === 'append' || operation === 'prepend') {
      const updated = operation === 'append' ? content + to : to + content;
      drafts.set(piece.id, { piece, content: updated });
      continue;
    }
    const sections = content.split(from);
    if (sections.length === 1) return reject(`${step} could not find the exact text in "${file}".`);
    if (!all && sections.length !== 2) {
      return reject(`${step} matched multiple locations in "${file}". Use more context or set all to true.`);
    }
    drafts.set(piece.id, { piece, content: sections.join(to) });
  }

  const actions: AiWorkspaceAction[] = [];
  for (const { piece, content } of drafts.values()) {
    if (content === piece.content) continue;
    if (!content.trim()) return reject(`The edits would leave "${piece.name}" empty.`);
    actions.push({
      type: 'update_piece',
      pieceId: piece.id,
      code: content,
      summary: `Edited "${piece.normalizedPath || piece.name}" locally`,
    });
  }
  if (preview && actions.length) {
    const changes = actions.map(({ pieceId }) => {
      const { piece, content } = drafts.get(pieceId!)!;
      return describeLineChanges(piece.normalizedPath || piece.name, piece.content, content);
    });
    return {
      reply: ['Preview only. Run edit files to apply.', ...changes].join('\n\n'),
      actions: [],
      previewFiles: actions,
    };
  }
  return {
    reply: actions.length ? 'Applied exact text edits locally.' : 'The file contents already match the requested result.',
    actions,
  };
}

/**
 * Deterministic, zero-LLM command & plain-language interpreter for Headless Mode.
 * Translates everyday workspace instructions directly into real AiWorkspaceAction operations.
 */
export function interpretHeadlessChatRequest(
  rawMessage: string,
  appName: string,
  pieces: MeshPiece[],
  layout: SuggestedLayoutConfig
): HeadlessChatResult {
  const msg = rawMessage.trim();
  const fileEdits = /^(preview\s+)?edit files\b/i.exec(msg);
  if (fileEdits) return interpretFileEdits(msg.slice(fileEdits[0].length), pieces, Boolean(fileEdits[1]));

  const lower = msg.toLowerCase();
  const actions: AiWorkspaceAction[] = [];
  const notes: string[] = [];

  // 1. Help / Status query
  if (/^(help|\?|commands|what can you do)/i.test(lower)) {
    return {
      reply:
        'Headless mode runs locally without any LLM. You can say things like:\n' +
        '• "add a Settings page about dark mode and notifications"\n' +
        '• "rename app to SwarmHub"\n' +
        '• "switch to bottom tabs" (or "side menu" / "top bar")\n' +
        '• "move Settings first" or "set Dashboard as home"\n' +
        '• "rename Home to Overview" or "hide Debug"\n' +
        '• "link Home to Settings"\n' +
        '• "remove OldFile.tsx"\n' +
        '• edit files [{"file":"src/Home.tsx","from":"Welcome","to":"Hello"}]\n' +
        '• prefix edit files with preview to see changes before applying. Use operation append or prepend to insert text.\n' +
        '• "run tests" or "compile check"',
      actions: [],
    };
  }

  if (/^(status|list|files|pages|summary)$/i.test(lower)) {
    const navList = layout.navItems.map((n) => `${n.label}${n.isHome ? ' (home)' : ''}`).join(', ');
    return {
      reply: `Workspace "${appName}" has ${pieces.length} loaded ${pieces.length === 1 ? 'file' : 'files'} (${layout.navStyle} navigation). Pages: ${navList || 'none yet'}.`,
      actions: [],
    };
  }

  // 2. Compile / Test commands right from headless chat
  if (/\b(run tests?|verify|check tests?)\b/i.test(lower)) {
    return {
      reply: 'Running real sandboxed compile & test verification in Headless mode...',
      actions: [],
      runSandboxMode: 'auto',
    };
  }
  if (/\b(compile|typecheck|syntax check)\b/i.test(lower)) {
    return {
      reply: 'Running real TypeScript / JavaScript compiler check in Headless mode...',
      actions: [],
      runSandboxMode: 'compile',
    };
  }

  // 3. Rename app
  const renameAppMatch = msg.match(
    /(?:rename|name|call)\s+(?:the\s+)?app\s+(?:to\s+)?["']?([A-Za-z0-9 _.-]{2,48})["']?/i
  );
  if (renameAppMatch?.[1]) {
    const nextName = renameAppMatch[1].trim().replace(/[.,!?]+$/, '');
    actions.push({
      type: 'rename_app',
      appName: nextName,
      summary: `Renamed app to "${nextName}"`,
    });
    notes.push(`renamed the app to "${nextName}"`);
  }

  // 4. Switch navigation layout style
  let navStyle: LayoutNavStyle | null = null;
  if (/\b(bottom[\s-]?tabs?|bottom[\s-]?bar|bottom[\s-]?nav)\b/i.test(lower)) {
    navStyle = 'bottom-tabs';
  } else if (/\b(side[\s-]?menu|side[\s-]?bar|left[\s-]?nav)\b/i.test(lower)) {
    navStyle = 'side-menu';
  } else if (/\b(top[\s-]?bar|top[\s-]?nav|header[\s-]?nav)\b/i.test(lower)) {
    navStyle = 'top-bar';
  }
  if (navStyle) {
    actions.push({
      type: 'set_nav_style',
      navStyle,
      summary: `Switched navigation layout to ${navStyle}`,
    });
    notes.push(`switched navigation to ${navStyle}`);
  }

  // 5. Add / Create a new page
  const addPageMatch = msg.match(
    /(?:add|create|make|new)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:page|screen|view|tab)\s*(?:called|named|for|titled)?\s*["']?([A-Za-z0-9 _-]{2,40})["']?(?:\s+(?:with|for|about|that|showing)\s+(.+))?/i
  );
  const addNamedBeforePageMatch = !addPageMatch
    ? msg.match(
        /(?:add|create|make)\s+(?:a\s+|an\s+)?(?:new\s+)?["']?([A-Za-z0-9][A-Za-z0-9 _-]{1,34})["']?\s+(?:page|screen|view|tab)(?:\s+(?:with|for|about|that|showing)\s+(.+))?/i
      )
    : null;

  const pageMatch = addPageMatch ?? addNamedBeforePageMatch;
  if (pageMatch?.[1]) {
    const rawTitle = pageMatch[1]
      .replace(/\b(and|with|for|about|that|to)\s*$/i, '')
      .trim();
    const title = rawTitle
      .split(/\s+/)
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ');
    const description =
      pageMatch[2]?.trim() ||
      `Interactive ${title} screen created in Headless mode.`;
    const compName = `Page${toComponentName(title)}`;
    actions.push({
      type: 'create_page',
      title,
      fileName: `${compName}.tsx`,
      description,
      code: buildDeterministicPageCode(title, description),
      addToNav: true,
      makeHome: /\b(as home|home page|start screen)\b/i.test(lower),
      summary: `Created page "${title}" (${compName}.tsx)`,
    });
    notes.push(`created a new "${title}" page and added it to navigation`);
  }

  // 6. Link screen A to screen B
  const linkMatch = msg.match(
    /(?:link|connect)\s+["']?([A-Za-z0-9 _.-]{2,36})["']?\s+(?:to|with)\s+["']?([A-Za-z0-9 _.-]{2,36})["']?/i
  );
  if (linkMatch?.[1] && linkMatch?.[2]) {
    const fromTarget = linkMatch[1].trim();
    const toTarget = linkMatch[2].trim().replace(/[.,!?]+$/, '');
    actions.push({
      type: 'add_screen_link',
      fromTarget,
      toTarget,
      label: `Open ${toTarget}`,
      summary: `Linked "${fromTarget}" → "${toTarget}"`,
    });
    notes.push(`added a front-end link from "${fromTarget}" to "${toTarget}"`);
  }

  // 7. Add external link
  const extUrlMatch = msg.match(/(https?:\/\/[^\s"'<>]+)/i);
  if (extUrlMatch?.[1]) {
    const url = extUrlMatch[1].replace(/[.,!?)]+$/, '');
    const labelMatch = msg.match(/(?:called|named|label(?:ed)?)\s+["']?([A-Za-z0-9 _-]{2,30})["']?/i);
    const label = labelMatch?.[1]?.trim() || new URL(url).hostname.replace(/^www\./, '');
    actions.push({
      type: 'add_external_link',
      label,
      externalUrl: url,
      summary: `Added external link "${label}" (${url})`,
    });
    notes.push(`added external link "${label}"`);
  }

  // 8. Move screen first or last
  const moveFirstMatch = msg.match(
    /(?:move|put)\s+["']?([A-Za-z0-9 _.-]{2,36})["']?\s+(?:first|to the front|to the top|at the start)/i
  );
  if (moveFirstMatch?.[1]) {
    const target = moveFirstMatch[1].trim();
    const rest = layout.navItems
      .map((n) => n.label)
      .filter((lbl) => lbl.toLowerCase() !== target.toLowerCase());
    actions.push({
      type: 'reorder_nav',
      orderedTargets: [target, ...rest],
      summary: `Moved "${target}" first in navigation`,
    });
    notes.push(`moved "${target}" to the first position`);
  }

  const moveLastMatch = msg.match(
    /(?:move|put)\s+["']?([A-Za-z0-9 _.-]{2,36})["']?\s+(?:last|to the end|at the end)/i
  );
  if (moveLastMatch?.[1]) {
    const target = moveLastMatch[1].trim();
    const rest = layout.navItems
      .map((n) => n.label)
      .filter((lbl) => lbl.toLowerCase() !== target.toLowerCase());
    actions.push({
      type: 'reorder_nav',
      orderedTargets: [...rest, target],
      summary: `Moved "${target}" to the end of navigation`,
    });
    notes.push(`moved "${target}" to the end`);
  }

  // 9. Set home screen
  const setHomeMatch = msg.match(
    /(?:set|make)\s+["']?([A-Za-z0-9 _.-]{2,36})["']?\s+(?:as\s+)?(?:the\s+)?(?:home|default|start(?:ing)?)(?:\s+screen|\s+page)?/i
  );
  if (setHomeMatch?.[1] && !pageMatch) {
    const target = setHomeMatch[1].trim();
    actions.push({
      type: 'set_home',
      target,
      summary: `Set "${target}" as home screen`,
    });
    notes.push(`set "${target}" as the starting home screen`);
  }

  // 10. Rename nav item
  const renameNavMatch = !renameAppMatch
    ? msg.match(
        /rename\s+["']?([A-Za-z0-9 _.-]{2,36})["']?\s+to\s+["']?([A-Za-z0-9 _.-]{2,36})["']?/i
      )
    : null;
  if (renameNavMatch?.[1] && renameNavMatch?.[2]) {
    const target = renameNavMatch[1].trim();
    const newLabel = renameNavMatch[2].trim().replace(/[.,!?]+$/, '');
    actions.push({
      type: 'rename_nav_item',
      target,
      newLabel,
      summary: `Renamed "${target}" to "${newLabel}"`,
    });
    notes.push(`renamed "${target}" to "${newLabel}"`);
  }

  // 11. Hide / show nav item
  const hideMatch = msg.match(/\b(hide|show)\s+["']?([A-Za-z0-9 _.-]{2,36})["']?(?:\s+(?:from|in)\s+nav)?/i);
  if (hideMatch?.[1] && hideMatch?.[2]) {
    const visible = hideMatch[1].toLowerCase() === 'show';
    const target = hideMatch[2].trim().replace(/[.,!?]+$/, '');
    actions.push({
      type: 'toggle_nav_visibility',
      target,
      visible,
      summary: `${visible ? 'Shown' : 'Hidden'} "${target}" in navigation`,
    });
    notes.push(`${visible ? 'shown' : 'hidden'} "${target}" in navigation`);
  }

  // 12. Remove / delete piece
  const removeMatch = msg.match(
    /\b(?:remove|delete)\s+(?:file\s+|piece\s+|page\s+|screen\s+)?["']?([A-Za-z0-9 _.-]{2,48})["']?/i
  );
  if (removeMatch?.[1]) {
    const target = removeMatch[1].trim().replace(/[.,!?]+$/, '');
    actions.push({
      type: 'remove_piece',
      pieceName: target,
      target,
      summary: `Removed "${target}"`,
    });
    notes.push(`removed "${target}"`);
  }

  if (actions.length > 0) {
    return {
      reply: `Done (Headless mode, no LLM used): ${notes.join(', ')}.`,
      actions,
    };
  }

  return {
    reply:
      'Running in Headless mode (no LLM). I did not match a direct local command from that message—type "help" to see local commands (add page, move first, switch to bottom tabs, link pages, rename, compile, run tests), or switch to "With LLM" for open conversation and custom code generation.',
    actions: [],
  };
}
