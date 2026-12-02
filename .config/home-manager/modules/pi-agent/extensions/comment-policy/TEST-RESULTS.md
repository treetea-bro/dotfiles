# Verification results

## Executed

Repository: `/Users/peco/.config/home-manager`.

```sh
AST_GREP=/nix/store/65xy36zbxz9swkfry9p4ywb1ivi3l6px-ast-grep-0.51.0/bin/ast-grep \
  node modules/pi-agent/extensions/comment-policy/run-tests.mjs
AST_GREP=/nix/store/65xy36zbxz9swkfry9p4ywb1ivi3l6px-ast-grep-0.51.0/bin/ast-grep \
  node modules/pi-agent/extensions/comment-policy/run-tests.mjs --integration
node modules/pi-agent/extensions/comment-policy/demo.mjs
node modules/pi-agent/rtk-optimizer/run-tests.mjs
node modules/pi-agent/extensions/comment-policy/verify-source.mjs \
  /Users/peco/.pi/agent/npm/node_modules/pi-hashline-edit-pro
git diff --check
```

- Policy/parser/checksum tests: **23 passed, 0 failed**.
- Real SDK AgentSession integration: **28 recorded scenarios passed** (including setup reads and intentional failure/skip cases).
- Existing RTK local compatibility tests: **17 passed**.
- Existing RTK installer/version/checksum/reapply tests: **4 passed**.
- Stock Pro checksum verification: **passed**, no package patch applied.
- Home Manager isolated activation derivation: **built successfully**. The generated bootstrap step was also executed and repeated in a fresh isolated home; the user's full activation was not executed.
- Bootstrap regression tests: **5 passed**. Freshly bootstrapped Pro/RTK also passed the **23 unit / 28 SDK integration** scenarios above. See [`../../BOOTSTRAP.md`](../../BOOTSTRAP.md).

Home Manager build command, without relying on Git tracking of the new files:

```sh
nix build --impure --no-link --print-out-paths --expr '
let f = builtins.getFlake (toString ./.);
in (f.inputs.home-manager.lib.homeManagerConfiguration {
  pkgs = import f.inputs.nixpkgs { system = builtins.currentSystem; };
  modules = [ ./modules/pi-agent/pi-agent.nix {
    home.username = "peco";
    home.homeDirectory = "/Users/peco";
    home.stateVersion = "24.11";
  } ];
}).activationPackage'
```

This is a module-level activation build, not validation/activation of every unrelated home module.

## Actual example: existing file overwritten through write

Initial file:

```ts
// Existing
export const x = 1;
```

Assistant tool call:

```json
{"name":"write","arguments":{"path":"existing.ts","content":"// Existing\nexport const x = 2; // New\n"}}
```

Actual final disk content, JSON-escaped to show retained spaces:

```json
"// Existing\nexport const x = 2;       \n"
```

Actual model-visible result consists of Pro's successful write/anchored auto-read plus:

```text
[Clean Comments] Removed 1 new comments. Only essential comments are allowed.
```

The old comment remains. The newly introduced trailing comment is gone. No retry or approval call occurs.

## Actual example: path-free insert

From the recorded session (anchors change on rerun):

```json
{"name":"insert","arguments":{"anchor":"aevel","direction":"after","text":"// Inserted\nexport const y = 3;"}}
```

Stored file:

```json
"// Existing\nexport const x = 2;       \n           \nexport const y = 3;\n"
```

Model-visible result contains Pro's anchored insertion diff, then the same one-comment removal message. The comment line becomes spaces rather than disappearing, deliberately preserving line boundaries and ASI behavior.

## Actual example: Pro batch

Two complete new trailing comments were introduced in one assistant message:

```json
[
  {"name":"replace","arguments":{"remove_from":"urgul","remove_to":"urgul","text":"export const x = 10; // Batch 0"}},
  {"name":"replace","arguments":{"remove_from":"lesgt","remove_to":"lesgt","text":"export const y = 11; // Batch 1"}}
]
```

Actual first result: `In batch 1 (queued)`.

Actual final result: Pro's combined anchored diff followed by exactly one message:

```text
[Clean Comments] Removed 2 new comments. Only essential comments are allowed.
```

Final disk content:

```json
"// Existing\nexport const x = 10;           \n           \nexport const y = 11;           \n"
```

## RTK + Billion Context verification

A 92-line file was created outside the policy with one ordinary comment, one `SAFETY:` comment and 90 exports. The actual Pro read was compressed by installed RTK:

- Ordinary comment absent from model-visible read.
- `SAFETY:` comment retained.
- All 90 code rows/anchors retained.
- `rtkCompaction.techniques` contains `source:minimal`.
- Original on-disk comment remains untouched by this read.

The actual Billion Context extension was loaded, and results were captured from the next model request, including its context bookkeeping in the raw evidence. This validates the extension chain, not just isolated policy calls.

## Reviewed limits / negative cases

- Stale anchors, unserved boundaries, embedded identifier matches and overlapping/aborted batches retain Pro's errors; no false successful-removal message.
- No-comment write: only Pro's normal result, **no policy text**.
- `copy`/`move`: existing comments copied/moved unchanged, no filtering message.
- A block comment opened in one batch member and closed in another is intentionally left untouched because individual previews cannot safely parse it. The integrated batch still succeeds; no removal is reported. This is a known conservative coverage limit, not a claim that all batch comments are removed.
- Ordinary email/coverage/prettier prose is removed; actual directives are retained. This was tightened after review.
- Unsupported languages (notably Nix/shell/C/C++), invalid/ambiguous syntax and parser failures pass through unchanged.

## Evidence and unverified scope

`integration-evidence.json` is the complete machine-readable record: actual assistant inputs, model-visible tool results and final saved code. `demo.mjs` renders representative cases from it without rerunning tools. The scratch session workspace is retained but may later be cleaned by the OS; the committed evidence does not depend on that directory remaining present.

The SDK runs the real Pi session/extensions and edit tools with deterministic model transport. **No external LLM provider, interactive TUI, full Home Manager switch, or exhaustive arbitrary-language/build-consumer semantic proof was tested.** Clean Comments is neither used nor installed, so its upstream test suite is not an applicable regression target. See README for maintenance and all conservative skip conditions.

## Home Manager relative-import regression (Pi 1.7.0)

- Reproduced the reported error by passing the installed Home Manager-linked directory as `POLICY_EXTENSION_DIR` to the integration runner. Loading failed before session creation with `Cannot find module './pro-adapter.ts'` from a standalone `hm_…index.ts` store file.
- Replaced separate file-text outputs with one store directory containing five real sibling files. Home Manager links those files recursively, preserving the existing home directory layout.
- Built the isolated Home Manager activation derivation and loaded its generated `home-files/.pi/agent/extensions/comment-policy` path directly with the real Pi loader: **28 SDK scenarios passed** on Pi **1.7.0**.
- Policy unit tests: **23 passed**. Bootstrap tests: **5 passed**.
- No changes to Pro/RTK/policy runtime logic, no full home switch, and no modification of the user's preexisting `flake.lock` changes.

The ordinary temporary-directory integration tests and a successful Nix build did not expose this deployment bug. The generated-symlink test is now documented separately in README and supported by the runner's `POLICY_EXTENSION_DIR` override.
