// Tests only: production uses the real Pi SDK. No compaction logic is mocked.
exports.getAgentDir = () => require('node:path').join(require('node:os').homedir(), '.pi/agent');
