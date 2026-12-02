# Comment Policy: stock Hashline Pro + patched RTK

Local Home Manager extension. No Clean Comments package, patch, approval tool, system-prompt addition, or model retry. Existing RTK source-compaction patch is unchanged.

## Policy

- `write`, `insert`, `replace`, `replace_match`: compare the actual on-disk original with the proposed content at edit time; mask only newly introduced ordinary AST comments.
- `copy`, `move`, `undo_last_change`: untouched.
- An existing comment retained in the proposal is exempt. Comments intentionally omitted or changed by the agent are not restored. Comments hidden by RTK may disappear in a range replacement.
- Matching is by unchanged character spans within each edited original region, not by comment text membership. Adding a duplicate comment cannot borrow an exemption from an identical existing comment elsewhere.
- Preserve compiler/tool directives, legal headers and explicit SAFETY/SECURITY/INVARIANT documentation. Directive matching is anchored to directive syntax; an email address or a casual mention of `coverage`/`prettier` is not a directive. Rust documentation comments and triple-slash comments are conservatively retained.
- When removal succeeds, append exactly one short text block to the successful tool result:

  `[Clean Comments] Removed N new comments. Only essential comments are allowed.`

  This label is the requested wire format, not evidence that Clean Comments is installed. Batch counts are reported only on successful final commit. Failures, aborted batches and zero removals produce no policy message.

Comment bytes are replaced with spaces, preserving every newline, Unicode line terminator and every non-comment character. This avoids joining tokens or changing JavaScript automatic semicolon insertion. Blank/comment-only lines are deliberately not removed. AST parsing of both the proposed and sanitized file must succeed; snippets are parsed in their full-file context. Strings, regexes, template/raw strings and TSX text are not treated as comments. This is conservative syntax-aware filtering, not a proof of arbitrary build-system semantics.

## Why one composition entry point?

Pi 1.5.0 loads separate extensions with separate Jiti module instances. Importing Pro internals from a separately loaded hook does **not** share its module-local anchor registry. In addition, Pro records batch payloads in `message_end`, before `tool_call`.

The generated local `index.ts` therefore invokes the **unmodified** installed Pro factory, then the existing patched RTK factory, then registers policy hooks. They share one module graph. Home Manager keeps both npm packages installed but sets their automatic `extensions = []` to avoid duplicate loading. Billion Context remains a normal separately loaded extension.

The policy sanitizes anchored assistant tool-call payloads in `message_end`, before Pro materializes/executes its pending batch; Pro's recorded calls retain the same argument objects. Ordinary `write` is sanitized in `tool_call`. Pro's own target ownership, served boundary, stale-anchor, strict-input and pipeline validation still run. Preview reads use `noPersist: true`, `allocation: "shadow"`, and do not serve/mint real anchors. Internal previews do not execute edits. A cleanup of counters occurs at tool completion, turn end and agent end. These short-lived counters correlate result notifications; there is no persistent metadata, comment cache, omitted-range tracking or Edit Guard.

## Dependencies and pinning

- `pi-hashline-edit-pro@7.2.1`: stock; adapter-sensitive source files and package metadata are SHA-256 checked against `pro-source.json` before registering tools. Unexpected version/source fails startup explicitly instead of guessing at private APIs.
- `pi-rtk-optimizer@0.9.0`: existing version/checksum-verified local patch in `../../rtk-optimizer`.
- `ast-grep` from the repository's locked nixpkgs (`0.51.0` in this verification). The generated source references its absolute Nix store binary, so shell PATH is irrelevant.
- `diff` is reused from Pro's existing dependency tree. No additional npm dependency or language-server process is installed.

The private Pro adapter is the principal maintenance cost. A Pro upgrade requires auditing schemas, registry, pipeline and batch behavior, updating the source manifest, then rerunning all tests. There is no second external-package patch to rebase.

## Home Manager

`../../pi-agent.nix` declares the local extension files, version-pinned Pro/RTK package entries and a single bootstrap activation after Home Manager links are installed. Missing pinned packages are installed before source verification and RTK patching, so a fresh PC does not require launching Pi or switching twice. Source files are generated using `replaceStrings` for store paths, copied into one Nix store directory, and installed as read-only Home Manager links under `~/.pi/agent/extensions/comment-policy/` (`recursive = true`). All five real files must remain siblings: separate `home.file.*.text` store files break relative imports when Jiti resolves symlinks. Recursive linking also retains the existing per-file home layout during upgrades. The policy has no user configuration or runtime config writes.

On package reinstall there is no policy patch to reapply: the Home Manager entry point continues to import the installed package and verifies its source on startup. Run the normal Home Manager switch again to validate packages and reapply the RTK patch. Bootstrap installs only missing Pro/RTK packages; it neither updates unrelated extensions nor replaces unknown versions or locally modified source. See [`../../BOOTSTRAP.md`](../../BOOTSTRAP.md) for initial setup and tests.

Perform the normal Home Manager switch, including these newly added repository files in the source, then restart Pi or `/reload`. Do not separately enable Pro/RTK auto-discovery in settings while the composition entry point is enabled. Clean Comments must not also be installed/enabled for this policy.

This change has been built and tested using an isolated Home Manager activation derivation; a full switch of the user's entire home environment was **not** executed. The current interactive session is not automatically hot-patched by editing these files.

## Verification

From the repository root:

```sh
node modules/pi-agent/extensions/comment-policy/run-tests.mjs
node modules/pi-agent/extensions/comment-policy/run-tests.mjs --integration
node modules/pi-agent/extensions/comment-policy/demo.mjs
node modules/pi-agent/rtk-optimizer/run-tests.mjs
```

The runner resolves Pi's Jiti and the locked-flake ast-grep; `PI_PACKAGE_DIR`, `PI_JITI_PATH`, `PRO_ROOT` and `AST_GREP` can override test paths. For this machine the exact parser override was:

```sh
AST_GREP=/nix/store/65xy36zbxz9swkfry9p4ywb1ivi3l6px-ast-grep-0.51.0/bin/ast-grep \
  node modules/pi-agent/extensions/comment-policy/run-tests.mjs --integration
```

The integration harness creates a **real Pi SDK AgentSession** with the installed Hashline Pro, RTK Optimizer and Billion Context. A deterministic model transport supplies explicit assistant tool calls and captures the next model request. No fake edit tools or fake extension APIs are used. An external LLM/provider and terminal TUI are **not** exercised.

`integration-evidence.json` contains actual inputs, final disk content, tool results as observed by the model, extension paths and session workspace. It is regenerated by the integration test. The workspace is retained for inspection until the OS cleans its temp directory. `demo.mjs` shows representative input/output (omitting only Billion Context bookkeeping markup); the JSON evidence retains the full results.

Verified scenarios include new/full-file writes, retained existing comments, identical duplicates, important directives, comment-only insertion, path-free Pro operations, multi-edit batching and aborts, stale anchors, unserved boundaries, embedded-match validation, copy/move, silence on no-comment edits, and a >80-line anchored read proving RTK `source:minimal` actively ran. RTK intentionally leaves reads of at most 80 lines exact; merely seeing a loaded RTK extension is not proof of compression. New-only parser regressions cover TS/JS/TSX, Python raw/triple strings, Rust raw/nested comments, Unicode, token separation, ASI/runtime equivalence, failure paths and source-checksum rejection.

Clean Comments is not used, so its upstream regression suite is not applicable. Its gate behavior was inspected, but its heuristic scanner was not reused because it cannot safely meet these semantics.

## Deliberate limits

- Supported parsing: JS/JSX/MJS/CJS, TS/TSX/MTS/CTS, Python, Rust, Go. Other languages (including Nix, shell and C/C++) are left unchanged, rather than passed through a heuristic comment remover. Go cgo is conservatively skipped.
- Unsupported/invalid syntax, parser failures, ambiguous/multi-line embedded matches, comments crossing payload boundaries, large files/proposals (>1 Mi UTF-16 units), diff timeout/edit-budget exhaustion, and unusual built-in write paths (`@` prefixes, non-space whitespace, bare `~`) pass through unchanged. Ordinary absolute, relative and `~/` write paths are covered.
- A block comment opened by one member of a Pro batch and closed by another is not filtered: independently invalid previews fail open. This is explicitly tested; ordinary complete comments in multi-edit batches are removed. Composed cross-member AST reconstruction is intentionally not added for this low-frequency case.
- Edited existing comments no longer equal to retained original spans count as newly written comments. Existing comments are exempt from this filter, not forcibly protected from the agent's own deletions or external processes.
- Newly invented/unrecognized build directives may be removed if they look ordinary. The exception list is conservative but cannot understand every downstream consumer. Known directive/legal/safety fixtures are tested; unknown semantics are not claimed to be universally proven safe.
- Other future extensions that mutate assistant messages/inputs after this hook require renewed ordering tests. Additional policy instructions are never injected into the system prompt.

## Home Manager symlink regression

The ordinary integration runner renders a temporary source directory; that alone does not validate deployment. After building the isolated activation package with the command in `TEST-RESULTS.md`, load its actual linked files:

```sh
POLICY_EXTENSION_DIR="/nix/store/<generation>-home-manager-generation/home-files/.pi/agent/extensions/comment-policy" \
  node modules/pi-agent/extensions/comment-policy/run-tests.mjs --integration
```

Replace the generation path with the build output. This uses the real Pi loader, not a mock. The test must pass all 28 scenarios through Home Manager's generated symlinks. The previous individual-text deployment reproduces `Cannot find module './pro-adapter.ts'`; the shared-directory deployment passes on Pi 1.7.0. No full Home Manager activation is needed for this test.
