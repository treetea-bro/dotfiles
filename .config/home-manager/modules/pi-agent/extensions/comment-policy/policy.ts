import { execFile } from 'node:child_process';
import path from 'node:path';

export type Span = { start: number; end: number; text: string };
export type Region = { start: number; end: number; text: string };
export type Diff = (before: string, after: string, options: object) => Array<{ value: string; added?: boolean; removed?: boolean }> | undefined;
export type Scan = (content: string, language: string) => Promise<Span[] | undefined>;

const languages: Record<string, string> = {
  js: 'JavaScript', jsx: 'Tsx', mjs: 'JavaScript', cjs: 'JavaScript',
  ts: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', tsx: 'Tsx',
  py: 'Python', rs: 'Rust', go: 'Go',
};

export function languageFor(file: string): string | undefined {
  return languages[path.extname(file).slice(1).toLowerCase()];
}

export function essential(comment: string, language: string): boolean {
  if (/^#!|^\/\*!/.test(comment)) return true;
  if (language === 'Rust' && /^\/\/[!/]|^\/\*[*!]/.test(comment)) return true;
  if (/^\/\/\//.test(comment)) return true;
  if (/\b(?:SPDX-License-Identifier|copyright|licen[cs]e|Apache-2\.0|GPL|LGPL|AGPL|CC0)\b/i.test(comment)) return true;
  const lines = comment.replace(/^(?:\/\/+|\/\*+|#)/, '').replace(/\*\/$/, '').split(/\r?\n/)
    .map((line) => line.trim().replace(/^\*\s?/, ''));
  return lines.some((line) => /^(?:@[a-z][\w-]*(?:\s|$)|eslint(?:-disable(?:-next-line|-line)?|-enable)?(?:\s|$)|prettier-ignore(?:-start|-end)?(?:\s|$)|biome-ignore\s|deno-lint-ignore\s|ruff\s*:|pylint\s*:|mypy\s*:|pyright\s*:|noqa\b|nosec\b|nolint\b|noinspection\b|(?:istanbul|c8|v8)\s+ignore\b|pragma:\s*no\s*(?:cover|branch)\b|type\s*:|(?:SAFETY|SECURITY|INVARIANT)\s*:|go:|line\s|\+build\b|webpack(?:ChunkName|Mode|Prefetch|Preload|Ignore|Exports|Include|Exclude|FetchPriority)\s*:|[#@]?__PURE__\b|[#@]?__NO_SIDE_EFFECTS__\b|[#@]?\s*source(?:Mapping)?URL\s*=)/i.test(line)
    || /^(?:-\*-\s*)?(?:coding|encoding)\s*[:=]/i.test(line));
}

export function astScanner(binary: string, cwd: string): Scan {
  return async (content, language) => {
    const rule = `id: comments\nlanguage: ${language}\nrule:\n${language === 'Rust' ? '  any:\n    - kind: line_comment\n    - kind: block_comment' : '  kind: comment'}\n---\nid: errors\nlanguage: ${language}\nrule:\n  kind: ERROR`;
    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = execFile(binary, ['scan', '--inline-rules', rule, '--stdin', '--json=compact', '--color=never'],
          { cwd, timeout: 3000, maxBuffer: 8 * 1024 * 1024 }, (error, out) => {
            if (error && (error as NodeJS.ErrnoException & { code: unknown }).code !== 1) reject(error);
            else resolve(out);
          });
        child.stdin?.on('error', () => {});
        child.stdin?.end(content);
      });
      const matches = JSON.parse(stdout);
      if (!Array.isArray(matches) || matches.some((m) => m.ruleId === 'errors')) return undefined;
      const bytes = Buffer.from(content);
      return matches.filter((m) => m.ruleId === 'comments').map((m) => {
        const start = bytes.subarray(0, m.range.byteOffset.start).toString().length;
        const end = bytes.subarray(0, m.range.byteOffset.end).toString().length;
        if (content.slice(start, end) !== m.text) throw new Error('Invalid AST range');
        return { start, end, text: m.text };
      }).sort((a, b) => a.start - b.start);
    } catch {
      return undefined;
    }
  };
}

function mappedComments(before: string, after: string, oldComments: Span[], diff: Diff): Set<string> | undefined {
  const chunks = diff(before, after, { timeout: 100, maxEditLength: 20000 });
  if (!chunks) return undefined;
  const retained = new Set<string>();
  let oldOffset = 0;
  let newOffset = 0;
  let commentIndex = 0;
  for (const chunk of chunks) {
    if (!chunk.added && !chunk.removed) {
      while (commentIndex < oldComments.length && oldComments[commentIndex].start < oldOffset + chunk.value.length) {
        const comment = oldComments[commentIndex++];
        if (comment.start >= oldOffset && comment.end <= oldOffset + chunk.value.length) {
          retained.add(`${newOffset + comment.start - oldOffset}:${newOffset + comment.end - oldOffset}`);
        }
      }
    }
    if (!chunk.added) oldOffset += chunk.value.length;
    if (!chunk.removed) newOffset += chunk.value.length;
  }
  return retained;
}

export async function cleanRegions(file: string, before: string, regions: Region[], scan: Scan, diff: Diff): Promise<{ texts: string[]; removed: number } | undefined> {
  const language = languageFor(file);
  if (!language || before.length > 1024 * 1024 || regions.some((r) => r.text.length > 1024 * 1024)) return undefined;
  if (language === 'Go' && /import\s*(?:\(\s*)?"C"/.test(before + regions.map((r) => r.text).join(''))) return undefined;
  const sorted = [...regions].sort((a, b) => a.start - b.start);
  if (sorted.some((r, i) => r.start < 0 || r.end < r.start || r.end > before.length || (i > 0 && r.start < sorted[i - 1].end))) return undefined;
  let cursor = 0;
  let candidate = '';
  const positions = new Map<Region, { start: number; end: number }>();
  for (const region of sorted) {
    candidate += before.slice(cursor, region.start);
    const start = candidate.length;
    candidate += region.text;
    positions.set(region, { start, end: candidate.length });
    cursor = region.end;
  }
  candidate += before.slice(cursor);
  if (candidate.length > 1024 * 1024) return undefined;
  const comments = await scan(candidate, language);
  if (!comments) return undefined;
  const oldComments = before.length ? await scan(before, language) : [];
  if (!oldComments) return undefined;
  const retained = new Set<string>();
  for (const region of regions) {
    const pos = positions.get(region)!;
    const old = oldComments.filter((c) => c.start >= region.start && c.end <= region.end)
      .map((c) => ({ ...c, start: c.start - region.start, end: c.end - region.start }));
    const mapped = mappedComments(before.slice(region.start, region.end), region.text, old, diff);
    if (!mapped) return undefined;
    for (const entry of mapped) {
      const [start, end] = entry.split(':').map(Number);
      retained.add(`${pos.start + start}:${pos.start + end}`);
    }
  }
  const texts = regions.map((r) => r.text);
  let removed = 0;
  for (const comment of comments) {
    if (essential(comment.text, language) || retained.has(`${comment.start}:${comment.end}`)) continue;
    const index = regions.findIndex((r) => {
      const pos = positions.get(r)!;
      return comment.start >= pos.start && comment.end <= pos.end;
    });
    if (index < 0) continue;
    const pos = positions.get(regions[index])!;
    const start = comment.start - pos.start;
    const end = comment.end - pos.start;
    texts[index] = texts[index].slice(0, start) + texts[index].slice(start, end).replace(/[^\r\n\u2028\u2029]/g, ' ') + texts[index].slice(end);
    removed++;
  }
  if (removed === 0) return { texts, removed };
  let sanitized = '';
  cursor = 0;
  for (const r of sorted) {
    sanitized += before.slice(cursor, r.start) + texts[regions.indexOf(r)];
    cursor = r.end;
  }
  sanitized += before.slice(cursor);
  if (!(await scan(sanitized, language))) return undefined;
  return { texts, removed };
}

export function feedback(count: number): string {
  return `[Clean Comments] Removed ${count} new comments. Only essential comments are allowed.`;
}
