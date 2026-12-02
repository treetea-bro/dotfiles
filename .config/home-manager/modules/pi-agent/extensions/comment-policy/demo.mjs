import { readFileSync } from 'node:fs';

const report = JSON.parse(readFileSync(new URL('./integration-evidence.json', import.meta.url), 'utf8'));
console.log(report.mode);
const selected = new Set(['Existing full write', 'Path-free insert', 'Path-free replace_match', 'Two-member Pro batch', 'Comment-free write is silent']);
for (const scenario of report.scenarios.filter((s) => selected.has(s.label))) {
  console.log(`\n=== ${scenario.label} ===\nINPUT\n${JSON.stringify(scenario.input, null, 2)}`);
  console.log(`STORED (JSON preserves whitespace)\n${JSON.stringify(scenario.stored)}`);
  console.log('MODEL-VISIBLE TOOL RESULT (ACP bookkeeping markup omitted)');
  for (const result of scenario.toolResults) {
    console.log(result.content.filter((c) => c.type === 'text').map((c) => c.text.replace(/\n\n<acp\b[^>]*>[^<]*<\/acp>\n?/g, '')).join('\n'));
  }
}
