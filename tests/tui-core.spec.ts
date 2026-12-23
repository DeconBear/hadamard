import { describe, expect, it } from 'vitest';

import { stringWidth, stripAnsi, truncateToWidth, wrapToWidth, A } from '../src/hadamard/tui/ansi.js';
import { InputEditor } from '../src/hadamard/tui/editor.js';
import { TuiScreen, type ScreenOutput } from '../src/hadamard/tui/screen.js';
import { ReasoningDisplayState } from '../src/hadamard/tui/reasoningDisplay.js';
import { ToolActivityDisplayState } from '../src/hadamard/tui/toolActivityDisplay.js';
import {
  StreamFlusher,
  formatToolCall,
  formatToolResult,
  summarizeToolInput,
} from '../src/hadamard/tui/transcript.js';
import { filterSlashCommands, activeAtToken, isTuiChatSession } from '../src/hadamard/tui/hadamardTui.js';
import {
  formatWelcomePage,
  formatWelcomeWordmark,
  printWelcomeSplash,
} from '../src/hadamard/tui/tuiWelcomeBanner.js';
import {
  filterTuiSelectionItems,
  moveTuiSelection,
} from '../src/hadamard/tui/selection.js';
import {
  buildTuiPermissionDialog,
  buildTuiPromptBar,
  buildTuiSelectionDialog,
  buildTuiTextInputDialog,
  tuiPromptCursorPosition,
} from '../src/hadamard/tui/tuiFramePresenter.js';

describe('ansi helpers', () => {
  it('measures display width with CJK and ANSI codes', () => {
    expect(stringWidth('abc')).toBe(3);
    expect(stringWidth('中文')).toBe(4);
    expect(stringWidth(`${A.bold}hi${A.reset}`)).toBe(2);
  });

  it('truncates to display width with an ellipsis', () => {
    expect(truncateToWidth('hello world', 7)).toBe('hello …');
    expect(truncateToWidth('中文字符串', 5)).toBe('中文…');
    expect(truncateToWidth('short', 10)).toBe('short');
  });

  it('wraps text at display width, keeping CJK pairs intact', () => {
    expect(wrapToWidth('abcdef', 3)).toEqual(['abc', 'def']);
    expect(wrapToWidth('中文字', 4)).toEqual(['中文', '字']);
    expect(wrapToWidth('a\nb', 10)).toEqual(['a', 'b']);
  });

  it('restores styling across wrapped lines', () => {
    const wrapped = wrapToWidth(`${A.dim}abcdef${A.reset}`, 3);
    expect(wrapped).toHaveLength(2);
    expect(stripAnsi(wrapped[0]!)).toBe('abc');
    expect(wrapped[1]!.startsWith(A.dim)).toBe(true);
  });
});

describe('TUI welcome banner', () => {
  it('renders a Hadamard wordmark with the package version', () => {
    const plain = formatWelcomeWordmark('0.4.16').map(stripAnsi).join('\n');
    expect(plain).toContain('Hadamard');
    expect(plain).toContain('v0.4.16');
    expect(plain).toContain('█  █');
    expect(plain).toContain('████');
  });

  it('renders the entry page with workspace, model, tools, and tips', () => {
    const plain = formatWelcomePage({
      workDir: '/repo/hadamard',
      model: 'deepseek-chat',
      toolCount: 22,
      permissionMode: 'bypassPermissions',
      version: '0.4.16',
      width: 80,
    }).map(stripAnsi).join('\n');
    expect(plain).toContain('Hadamard');
    expect(plain).toContain('/repo/hadamard');
    expect(plain).toContain('deepseek-chat');
    expect(plain).toContain('22 loaded');
    expect(plain).toContain('bypassPermissions');
    expect(plain).toContain('/help');
  });

  it('prints an immediate splash before the runtime loads', () => {
    let written = '';
    printWelcomeSplash({
      version: '0.4.16',
      stream: { write(text: string) { written += text; return true; } } as NodeJS.WriteStream,
    });
    const plain = stripAnsi(written);
    expect(plain).toContain('Hadamard');
    expect(plain).toContain('v0.4.16');
    expect(plain).toContain('starting');
  });
});

describe('TUI stored-session visibility', () => {
  it('keeps independently resumable Agent conversations out of regular session pickers', () => {
    expect(isTuiChatSession({ kind: 'main' })).toBe(true);
    expect(isTuiChatSession({ kind: 'worktree' })).toBe(true);
    expect(isTuiChatSession({ kind: 'manager' })).toBe(false);
    expect(isTuiChatSession({ kind: 'agent' })).toBe(false);
  });
});

describe('InputEditor', () => {
  it('inserts, moves, and deletes around the cursor', () => {
    const editor = new InputEditor();
    editor.insert('hello');
    editor.moveLeft();
    editor.moveLeft();
    editor.insert('X');
    expect(editor.text).toBe('helXlo');
    editor.backspace();
    expect(editor.text).toBe('hello');
    editor.moveHome();
    editor.deleteForward();
    expect(editor.text).toBe('ello');
  });

  it('handles word movement and word deletion', () => {
    const editor = new InputEditor();
    editor.insert('git commit -m message');
    editor.moveWordLeft();
    expect(editor.text.slice(0, editor.cursor)).toBe('git commit -m ');
    editor.deleteWordLeft();
    expect(editor.text).toBe('git commit message');
  });

  it('turns Enter into a newline after a trailing backslash', () => {
    const editor = new InputEditor();
    editor.insert('first line\\');
    expect(editor.submit()).toBeNull();
    expect(editor.text).toBe('first line\n');
    editor.insert('second');
    expect(editor.submit()).toBe('first line\nsecond');
    expect(editor.text).toBe('');
  });

  it('navigates multi-line text vertically', () => {
    const editor = new InputEditor();
    editor.insert('alpha\nbeta\ngamma');
    editor.moveUp();
    expect(editor.onLastLine()).toBe(false);
    editor.moveUp();
    expect(editor.onFirstLine()).toBe(true);
    editor.moveDown();
    editor.moveEnd();
    expect(editor.text.slice(0, editor.cursor).endsWith('beta')).toBe(true);
  });

  it('walks history with a preserved draft', () => {
    const editor = new InputEditor();
    editor.insert('one');
    editor.submit();
    editor.insert('two');
    editor.submit();
    editor.insert('draft');
    editor.historyPrev();
    expect(editor.text).toBe('two');
    editor.historyPrev();
    expect(editor.text).toBe('one');
    editor.historyNext();
    expect(editor.text).toBe('two');
    editor.historyNext();
    expect(editor.text).toBe('draft');
  });

  it('lays out visual lines and the caret with wide characters', () => {
    const editor = new InputEditor();
    editor.insert('中文ab');
    editor.moveLeft();
    const visual = editor.visualLines(10);
    expect(visual.lines).toEqual(['中文ab']);
    expect(visual.cursorRow).toBe(0);
    expect(visual.cursorCol).toBe(5); // 中(2)+文(2)+a(1)
  });

  it('wraps long input into multiple visual rows', () => {
    const editor = new InputEditor();
    editor.insert('abcdefghij');
    const visual = editor.visualLines(4);
    expect(visual.lines).toEqual(['abcd', 'efgh', 'ij']);
    expect(visual.cursorRow).toBe(2);
    expect(visual.cursorCol).toBe(2);
  });

  it('places the cursor at an explicit offset and clamps out-of-range', () => {
    const editor = new InputEditor();
    editor.setTextWithCursor('see @src/app.ts now', 12);
    expect(editor.text).toBe('see @src/app.ts now');
    expect(editor.cursor).toBe(12);
    editor.setTextWithCursor('short', 99);
    expect(editor.cursor).toBe(5);
  });
});

class FakeOutput implements ScreenOutput {
  chunks: string[] = [];
  columns = 40;
  rows = 12;
  write(text: string): void {
    this.chunks.push(text);
  }
  on(): this {
    return this;
  }
  off(): this {
    return this;
  }
  get output(): string {
    return this.chunks.join('');
  }
}

describe('TuiScreen', () => {
  it('prints static lines and repaints the dynamic region below them', () => {
    const out = new FakeOutput();
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['[input]']);
    out.chunks = [];
    screen.appendStatic(['hello world']);
    expect(out.chunks).toHaveLength(1);
    expect(out.output).toContain('hello world\n');
    // Dynamic content painted after the static line.
    expect(out.output.lastIndexOf('[input]')).toBeGreaterThan(out.output.lastIndexOf('hello world'));
    screen.stop();
    expect(out.output).toContain('\x1b[?25h'); // cursor restored
  });

  it('moves the cursor back to the region start after painting', () => {
    const out = new FakeOutput();
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['line one', 'line two', 'line three']);
    expect(out.output).toContain('\x1b[2A'); // parked back up two lines
    screen.stop();
  });

  it('parks the real terminal cursor at the prompt caret for IME placement', () => {
    const out = new FakeOutput();
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['working', '> hello', 'hint'], { line: 1, column: 7 });

    expect(out.output).toContain('\x1b[1A');
    expect(out.output).toContain('\x1b[7C');

    out.chunks = [];
    screen.appendStatic(['result']);
    expect(out.output.startsWith('\r\x1b[1A\x1b[0J')).toBe(true);
    screen.stop();
  });

  it('wraps overlong dynamic lines to the terminal width', () => {
    const out = new FakeOutput();
    out.columns = 10;
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['abcdefghijklmnop']);
    expect(out.output).toContain('abcdefghij\nklmnop');
    screen.stop();
  });

  it('does not repaint an unchanged dynamic region', () => {
    const out = new FakeOutput();
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['status', 'prompt']);
    const chunkCount = out.chunks.length;
    screen.setDynamic(['status', 'prompt']);
    expect(out.chunks).toHaveLength(chunkCount);
    screen.stop();
  });

  it('updates changed rows without clearing the full dynamic region', () => {
    const out = new FakeOutput();
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['working 1s', 'prompt']);
    out.chunks = [];

    screen.setDynamic(['working 2s', 'prompt']);

    expect(out.output).toContain('working 2s');
    expect(out.output).not.toContain('\x1b[0J');
    expect(out.output).not.toContain('prompt');
    expect(out.output).toContain('\x1b[s');
    expect(out.output).toContain('\x1b[u');
    screen.stop();
  });

  it('clears and repaints when the dynamic region changes height', () => {
    const out = new FakeOutput();
    const screen = new TuiScreen(out);
    screen.start();
    screen.setDynamic(['status', 'prompt']);
    out.chunks = [];

    screen.setDynamic(['prompt']);

    expect(out.output).toContain('\x1b[0J');
    expect(out.output).toContain('prompt');
    screen.stop();
  });
});

describe('transcript formatting', () => {
  it('summarizes tool input by its most meaningful field', () => {
    expect(summarizeToolInput('Bash', { command: 'ls -la' })).toBe('ls -la');
    expect(summarizeToolInput('Read', { file_path: '/tmp/a.txt' })).toBe('/tmp/a.txt');
    expect(summarizeToolInput('TodoWrite', { todos: [1, 2, 3] })).toBe('3 items');
    expect(summarizeToolInput('X', {})).toBe('');
  });

  it('renders tool call and result lines', () => {
    const call = formatToolCall('Bash', { command: 'echo hi' }, 80);
    expect(stripAnsi(call[0]!)).toContain('⏺ Bash(echo hi)');
    const ok = formatToolResult({ isError: false, durationMs: 1500, outputText: 'done' }, 80);
    expect(stripAnsi(ok[0]!)).toContain('✓');
    expect(stripAnsi(ok[0]!)).toContain('1.5s');
    const err = formatToolResult({ isError: true, outputText: 'boom' }, 80);
    expect(stripAnsi(err[0]!)).toContain('✗');
  });
});

describe('TUI frame presenter', () => {
  it('preserves the empty prompt placeholder and caret position', () => {
    const editor = new InputEditor();
    const lines = buildTuiPromptBar(editor, 40).map(stripAnsi);

    expect(lines).toEqual([
      '─'.repeat(40),
      '❯   Try "write a test for <filepath…',
      '─'.repeat(40),
    ]);
    expect(tuiPromptCursorPosition(editor, 40, 3)).toEqual({ line: 4, column: 2 });
  });

  it('preserves permission choices and selection highlighting', () => {
    const lines = buildTuiPermissionDialog({
      toolName: 'Bash',
      summary: 'npm test',
      selected: 1,
      resolve: () => undefined,
    }, 48);

    expect(lines.map(stripAnsi).some(line => line.includes('Always Bash (project)'))).toBe(true);
    expect(lines[4]).toContain(A.inverse);
  });

  it('clamps filtered selections and keeps secret input hidden', () => {
    const selection = buildTuiSelectionDialog({
      title: 'Model',
      items: [{ id: 'a', label: 'alpha' }, { id: 'b', label: 'beta' }],
      selected: 4,
      query: 'be',
      searchable: true,
      resolve: () => undefined,
    }, 40, 24);
    expect(selection.selected).toBe(0);
    expect(selection.lines.map(stripAnsi).join('\n')).toContain('beta');
    expect(selection.lines.map(stripAnsi).join('\n')).not.toContain('alpha');

    const editor = new InputEditor();
    editor.insert('secret-value');
    const text = buildTuiTextInputDialog({
      title: 'API key',
      label: 'Key',
      editor,
      secret: true,
      resolve: () => undefined,
    }, 40).join('\n');
    expect(text).not.toContain('secret-value');
    expect(stripAnsi(text)).toContain('••••••••••••');
  });
});

describe('reasoning display state', () => {
  it('aggregates tiny deltas and collapses the completed segment', () => {
    const state = new ReasoningDisplayState();
    for (const delta of ['先', '分析', '问题', '，再', '验证']) state.append(delta);

    const live = state.liveLines(20).map(stripAnsi);
    const reasoningText = live.map(line => line.replace(/^(?:∴ |  )/u, '')).join('');
    expect(reasoningText).toContain('先分析问题，再验证');
    expect(live.length).toBeLessThan(5);

    const completed = state.complete().map(stripAnsi);
    expect(completed).toEqual([expect.stringContaining('Thinking')]);
    expect(completed[0]).toContain('collapsed');
    expect(state.hasActive).toBe(false);
  });

  it('suppresses a repeated completed segment while preserving distinct reasoning', () => {
    const state = new ReasoningDisplayState();
    state.append('inspect the tool output');
    expect(state.complete()).toHaveLength(1);

    state.setCompleteContent('inspect   the tool output');
    expect(state.hasActive).toBe(false);
    expect(state.complete()).toEqual([]);

    state.setCompleteContent('verify a different result');
    expect(state.complete()).toHaveLength(1);

    state.reset();
    state.setCompleteContent('inspect the tool output');
    expect(state.complete()).toHaveLength(1);
  });
});

describe('tool activity display state', () => {
  it('renders each identified tool lifecycle phase once', () => {
    const state = new ToolActivityDisplayState();

    expect(state.markStarted('call-1')).toBe(true);
    expect(state.markStarted('call-1')).toBe(false);
    expect(state.markTerminal('call-1')).toBe(true);
    expect(state.markTerminal('call-1')).toBe(false);
    expect(state.markStarted('call-2')).toBe(true);
    expect(state.markTerminal('call-2')).toBe(true);
    expect(state.markStarted('call-2')).toBe(false);

    state.reset();
    expect(state.markStarted('call-1')).toBe(true);
    expect(state.markTerminal('call-1')).toBe(true);
  });

  it('does not merge anonymous tool events without a stable call id', () => {
    const state = new ToolActivityDisplayState();
    expect(state.markStarted('')).toBe(true);
    expect(state.markStarted('')).toBe(true);
    expect(state.markTerminal('')).toBe(true);
    expect(state.markTerminal('')).toBe(true);
  });
});

describe('StreamFlusher', () => {
  it('flushes complete lines and keeps the partial tail live', () => {
    const flusher = new StreamFlusher(() => 80);
    expect(flusher.push('Hello wo')).toEqual([]);
    expect(flusher.tail()).toBe('Hello wo');
    expect(flusher.push('rld\nNext li')).toEqual(['Hello world']);
    expect(flusher.tail()).toBe('Next li');
    expect(flusher.drain()).toEqual(['Next li']);
    expect(flusher.tail()).toBe('');
  });

  it('force-flushes an overlong unbroken tail', () => {
    const flusher = new StreamFlusher(() => 10);
    const flushed = flusher.push('x'.repeat(45));
    expect(flushed.length).toBeGreaterThan(0);
    expect(flusher.tail().length).toBeLessThanOrEqual(30);
  });
});

describe('slash command filtering', () => {
  it('matches prefixes and full names', () => {
    expect(filterSlashCommands('/')).toContain('help');
    // /co matches compact, context, cost (all start with "co").
    expect(filterSlashCommands('/co')).toEqual(expect.arrayContaining(['compact', 'context', 'cost']));
    expect(filterSlashCommands('/co').length).toBe(3);
    expect(filterSlashCommands('/help')).toEqual(['help']);
    expect(filterSlashCommands('plain text')).toEqual([]);
    expect(filterSlashCommands('/unknown')).toEqual([]);
  });
});

describe('@-mention detection', () => {
  it('detects the partial token after @ at the cursor', () => {
    expect(activeAtToken('@src', 4)).toEqual({ token: 'src', start: 0 });
    expect(activeAtToken('fix @src/app', 12)).toEqual({ token: 'src/app', start: 4 });
    expect(activeAtToken('@', 1)).toEqual({ token: '', start: 0 });
  });

  it('reports the token relative to the cursor, not the end of the buffer', () => {
    // cursor sits right after "@sr" while "c" trails — only the typed prefix counts
    expect(activeAtToken('@src', 3)).toEqual({ token: 'sr', start: 0 });
  });

  it('returns null when not inside a mention', () => {
    expect(activeAtToken('plain text', 5)).toBeNull();
    expect(activeAtToken('user@host', 9)).toBeNull(); // @ not preceded by whitespace
    expect(activeAtToken('@src file', 9)).toBeNull(); // whitespace ended the token
  });
});

describe('TUI selection helpers', () => {
  const items = [
    { id: 'one', label: 'First session', description: 'medium model' },
    { id: 'two', label: 'Release work', detail: 'fix packaging' },
  ];

  it('filters across labels, descriptions, details, and ids', () => {
    expect(filterTuiSelectionItems(items, 'release').map(item => item.id)).toEqual(['two']);
    expect(filterTuiSelectionItems(items, 'medium').map(item => item.id)).toEqual(['one']);
    expect(filterTuiSelectionItems(items, '')).toEqual(items);
  });

  it('wraps keyboard selection and handles an empty list', () => {
    expect(moveTuiSelection(0, 2, -1)).toBe(1);
    expect(moveTuiSelection(1, 2, 1)).toBe(0);
    expect(moveTuiSelection(0, 0, 1)).toBe(0);
  });
});
