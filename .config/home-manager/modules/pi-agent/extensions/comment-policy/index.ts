import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import hashlinePro from '@pro-root@/index.ts';
import rtkOptimizer from '@rtk-root@/index.ts';
import { sanitize, tools } from './pro-adapter.ts';
import { astScanner, feedback } from './policy.ts';
import { verifyPro } from './verify-source.mjs';

export default async function commentPolicy(pi: ExtensionAPI) {
  verifyPro('@pro-root@');
  await hashlinePro(pi);
  await rtkOptimizer(pi);
  const counts = new Map<string, number>();
  const batches = new Map<number, number>();
  const clear = () => { counts.clear(); batches.clear(); };

  pi.on('message_end', async (event, ctx) => {
    if (event.message.role !== 'assistant') return;
    for (const block of event.message.content) {
      if (block.type !== 'toolCall' || block.name === 'write' || !tools.has(block.name)) continue;
      const removed = await sanitize(block.name, block.arguments, ctx.cwd, ctx, astScanner('@ast-grep@', ctx.cwd));
      counts.set(block.id, removed);
    }
  });

  pi.on('tool_call', async (event, ctx) => {
    if (!tools.has(event.toolName) || counts.has(event.toolCallId)) return;
    counts.set(event.toolCallId, await sanitize(event.toolName, event.input, ctx.cwd, ctx, astScanner('@ast-grep@', ctx.cwd)));
  });

  pi.on('tool_result', (event) => {
    const removed = counts.get(event.toolCallId) ?? 0;
    counts.delete(event.toolCallId);
    const batch = (event.details as any)?.batch;
    if (event.isError || batch?.aborted) {
      if (batch) batches.delete(batch.id);
      return;
    }
    let total = removed;
    if (batch) {
      total += batches.get(batch.id) ?? 0;
      if (!batch.last) { batches.set(batch.id, total); return; }
      batches.delete(batch.id);
    }
    if (!total) return;
    return {
      content: [...event.content, { type: 'text' as const, text: feedback(total) }],
    };
  });

  pi.on('tool_execution_end', (event) => { counts.delete(event.toolCallId); });
  pi.on('turn_end', clear);
  pi.on('agent_end', clear);
}
