/**
 * Minimal Markdown frontmatter parser shared by disk skills and agent definitions.
 * Supports single-line `key: value` scalars (including quoted values) and YAML
 * block scalars (`|` literal / `>` folded) with optional chomping indicators.
 */
export function parseMarkdownFrontmatter(content: string): {
  frontmatter: Record<string, string>;
  body: string;
} {
  const lines = content.split(/\r?\n/u);
  if (lines[0]?.trim() !== '---') {
    return { frontmatter: {}, body: content };
  }

  const frontmatter: Record<string, string> = {};
  let index = 1;
  for (; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.trim() === '---') {
      index += 1;
      break;
    }
    const separator = line.indexOf(':');
    if (separator <= 0) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!key) {
      continue;
    }
    const blockStyle = parseBlockScalarStyle(value);
    if (!blockStyle) {
      frontmatter[key] = unquoteScalar(value);
      continue;
    }

    const collected: string[] = [];
    let blockIndent: number | null = null;
    let cursor = index + 1;
    for (; cursor < lines.length; cursor += 1) {
      const candidate = lines[cursor]!;
      if (candidate.trim() === '') {
        collected.push('');
        continue;
      }
      const indent = candidate.length - candidate.trimStart().length;
      if (indent === 0) {
        break;
      }
      if (blockIndent === null) {
        blockIndent = indent;
      }
      if (indent < blockIndent) {
        break;
      }
      collected.push(candidate.slice(blockIndent));
    }
    while (collected.length > 0 && collected[collected.length - 1] === '') {
      collected.pop();
    }
    frontmatter[key] = blockStyle === '>' ? foldBlockLines(collected) : collected.join('\n');
    index = cursor - 1;
  }

  return { frontmatter, body: lines.slice(index).join('\n').trim() };
}

function parseBlockScalarStyle(value: string): '|' | '>' | null {
  if (!/^[>|](?:[+-]?\d*|\d*[+-])$/u.test(value)) {
    return null;
  }
  return value[0] === '|' ? '|' : '>';
}

function unquoteScalar(value: string): string {
  if (value.length >= 2) {
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(value);
        return typeof parsed === 'string' ? parsed : value.slice(1, -1);
      } catch {
        return value.slice(1, -1);
      }
    }
    if (value.startsWith("'") && value.endsWith("'")) {
      return value.slice(1, -1).replace(/''/gu, "'");
    }
  }
  return value;
}

function foldBlockLines(lines: string[]): string {
  const paragraphs: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line === '') {
      if (current.length > 0) {
        paragraphs.push(current.join(' '));
        current = [];
      }
      paragraphs.push('');
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) {
    paragraphs.push(current.join(' '));
  }
  return paragraphs.join('\n').replace(/\n+/gu, '\n').trim();
}
