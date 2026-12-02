import { constants } from 'node:fs';
import { isUtf8 } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { withAnchorSession, servedForPath } from '@pro-root@/src/anchor-registry.ts';
import { readNormFile } from '@pro-root@/src/file-reader.ts';
import { resolveEditTargetWithRequirement } from '@pro-root@/src/edit-common.ts';
import { execPipeline } from '@pro-root@/src/replace.ts';
import { buildInsertEdit, parseInsertAnchor } from '@pro-root@/src/insert.ts';
import { buildReplaceMatchEdit, parseMatchAnchors } from '@pro-root@/src/replace-match.ts';
import { MAX_HASH_LINES, parsePayloadText, resEdit } from '@pro-root@/src/hashline/index.ts';
import { normReq, assertReq, assertInsertReq, assertReplaceMatchReq, singleLineMatch, replacementFragment } from '@pro-root@/src/payload-contract.ts';
import { cleanRegions, type Scan, type Region } from './policy.ts';

const { diffChars } = createRequire('@pro-root@/package.json')('diff');
export const tools = new Set(['write', 'insert', 'replace', 'replace_match']);

export async function sanitize(tool: string, input: Record<string, unknown>, cwd: string, ctx: object, scan: Scan): Promise<number> {
  if (!tools.has(tool)) return 0;
  try {
    if (tool === 'write') {
      if (typeof input.path !== 'string' || typeof input.content !== 'string') return 0;
      if (input.path.startsWith('@') || /[^\S ]/u.test(input.path) || input.path === '~') return 0;
      const { resolve } = await import('node:path');
      const file = resolve(cwd, input.path.startsWith('~/') ? `${process.env.HOME}/${input.path.slice(2)}` : input.path);
      let before: string;
      try {
        const bytes = await readFile(file);
        if (!isUtf8(bytes)) return 0;
        before = bytes.toString('utf8');
      }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return 0;
        before = '';
      }
      const cleaned = await cleanRegions(file, before, [{ start: 0, end: before.length, text: input.content }], scan, diffChars);
      if (!cleaned?.removed) return 0;
      input.content = cleaned.texts[0];
      return cleaned.removed;
    }
    return await withAnchorSession(ctx, async () => {
      const req = normReq(input);
      if (tool === 'replace') assertReq(req);
      else if (tool === 'insert') assertInsertReq(req);
      else assertReplaceMatchReq(req);
      const file = await resolveEditTargetWithRequirement({
        ...(tool === 'insert' ? { anchor: req.anchor } : {
          removeFrom: tool === 'replace' ? req.remove_from : req.replace_from,
          removeTo: tool === 'replace' ? req.remove_to : req.replace_to,
        }), providedPath: req.path, cwd,
      });
      const preload = await readNormFile(file, cwd, { accessMode: constants.R_OK, maxLines: MAX_HASH_LINES, noPersist: true, allocation: 'shadow' });
      if (preload.hadUtf8DecodeErrors) return 0;
      const before = preload.normalized;
      const regions: Region[] = [];
      let field: 'text' | 'replacement' = 'text';
      let raw = '';
      let edit;
      let endings;
      let served;
      const offsets = [0];
      for (let i = 0; i < before.length; i++) if (before[i] === '\n') offsets.push(i + 1);
      const row = (anchor: string) => {
        const n = preload.fileHashes.indexOf(anchor);
        if (n < 0) throw new Error('Unresolved anchor');
        return n;
      };
      if (tool === 'replace_match') {
        const parsed = parseMatchAnchors(req);
        served = servedForPath(file);
        const built = buildReplaceMatchEdit(req, parsed.refs, preload, file, served);
        edit = built.editParams;
        endings = built.contentSeparators;
        served = built.servedOverride ?? served;
        field = 'replacement';
        raw = replacementFragment(req.replacement);
        const match = singleLineMatch(req.match);
        const lo = Math.min(row(parsed.refs.from.hash), row(parsed.refs.to.hash));
        const hi = Math.max(row(parsed.refs.from.hash), row(parsed.refs.to.hash));
        for (let line = lo; line <= hi; line++) {
          const start = offsets[line];
          const end = (offsets[line + 1] ?? before.length);
          let at = start;
          while ((at = before.indexOf(match, at)) >= 0 && at + match.length <= end) {
            regions.push({ start: at, end: at + match.length, text: raw });
            at += match.length;
          }
        }
      } else if (tool === 'insert') {
        const parsed = parseInsertAnchor(req.anchor);
        const built = buildInsertEdit(req, preload, parsed.ref, file);
        edit = built.editParams;
        endings = built.contentSeparators;
        const at = before.length === 0 ? 0 : req.direction === 'before' ? offsets[row(parsed.ref.hash)] : (offsets[row(parsed.ref.hash) + 1] ?? before.length);
        raw = req.text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
        regions.push({ start: at, end: at, text: raw });
      } else {
        edit = req;
        const h = resEdit(req);
        const a = row(h.hash_bounds[0].hash);
        const b = row(h.hash_bounds[1].hash);
        const start = offsets[Math.min(a, b)];
        const end = offsets[Math.max(a, b) + 1] ?? before.length;
        const parsed = parsePayloadText(req.text);
        raw = req.text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
        if (parsed.lines.join('\n') !== raw || h.content_lines.join('\n') !== raw) return 0;
        regions.push({ start, end, text: raw });
      }
      const pipe = await execPipeline(file, edit, cwd, {
        accessMode: constants.R_OK, noPersist: true, preloadedNorm: preload,
        ...(endings ? { endingOverrides: endings } : {}), ...(served ? { served } : {}),
      });
      if (tool !== 'replace_match') {
        const region = regions[0];
        const prefix = before.slice(0, region.start);
        const suffix = before.slice(region.end);
        if (!pipe.result.startsWith(prefix) || !pipe.result.endsWith(suffix)) return 0;
        const inserted = pipe.result.slice(prefix.length, pipe.result.length - suffix.length);
        if (!inserted.startsWith(raw) || !/^\n?$/.test(inserted.slice(raw.length))) return 0;
        region.text = inserted;
      }
      let planned = before;
      for (const r of [...regions].reverse()) planned = planned.slice(0, r.start) + r.text + planned.slice(r.end);
      if (planned !== pipe.result) return 0;
      const cleaned = await cleanRegions(file, before, regions, scan, diffChars);
      if (!cleaned?.removed) return 0;
      const newRaw = cleaned.texts[0].slice(0, raw.length);
      if (tool === 'replace_match' && cleaned.texts.some((text) => text !== newRaw)) return 0;
      const source = String(input[field]);
      if (typeof input[field] !== 'string' || source.replace(/\r\n?/g, '\n').replace(/\n$/, '') !== raw) return 0;
      const trailing = /(?:\r\n|\r|\n)$/.exec(source)?.[0] ?? '';
      const eol = source.includes('\r\n') ? '\r\n' : source.includes('\r') ? '\r' : '\n';
      input[field] = newRaw.replace(/\n/g, eol) + trailing;
      return cleaned.removed;
    });
  } catch {
    return 0;
  }
}
