{ config, pkgs, lib, ... }:

let
  isDarwin = pkgs.stdenv.hostPlatform.isDarwin;
  notifierPath = if isDarwin then "/usr/bin/osascript" else "${pkgs.libnotify}/bin/notify-send";
  proRoot = "${config.home.homeDirectory}/.pi/agent/npm/node_modules/pi-hashline-edit-pro";
  commentPolicy = ./extensions/comment-policy;
  renderPolicy = file: lib.replaceStrings
    [ "@pro-root@" "@ast-grep@" "@rtk-root@" ]
    [ proRoot "${pkgs.ast-grep}/bin/ast-grep" "${config.home.homeDirectory}/.pi/agent/npm/node_modules/pi-rtk-optimizer" ]
    (builtins.readFile (commentPolicy + "/${file}"));
  commentPolicyBundle = pkgs.runCommand "pi-comment-policy" { } ''
    mkdir -p "$out"
    cp ${pkgs.writeText "comment-policy-index.ts" (renderPolicy "index.ts")} "$out/index.ts"
    cp ${pkgs.writeText "comment-policy-pro-adapter.ts" (renderPolicy "pro-adapter.ts")} "$out/pro-adapter.ts"
    cp ${commentPolicy + "/policy.ts"} "$out/policy.ts"
    cp ${commentPolicy + "/verify-source.mjs"} "$out/verify-source.mjs"
    cp ${commentPolicy + "/pro-source.json"} "$out/pro-source.json"
  '';
in
{
  home.packages = [ pkgs.rtk ] ++ lib.optionals pkgs.stdenv.hostPlatform.isLinux [ pkgs.libnotify ];

  home.file.".pi/agent/extensions/notify.ts".text =
    lib.replaceStrings [ "@pi-notifier@" ] [ notifierPath ]
      (builtins.readFile ./notify.ts);

  home.file.".pi/agent/extensions/comment-policy" = {
    source = commentPolicyBundle;
    recursive = true;
  };

  home.activation.bootstrapPiEditing = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    run env PATH=${lib.makeBinPath [ pkgs.nodejs ]}:"$PATH" \
      NPM_BIN=${pkgs.nodejs}/bin/npm RTK_PATCH_BIN=${pkgs.gnupatch}/bin/patch \
      ${pkgs.nodejs}/bin/node ${./bootstrap.mjs} \
      ${lib.escapeShellArg "${config.home.homeDirectory}/.pi/agent/npm"} \
      ${commentPolicyBundle}/verify-source.mjs ${./rtk-optimizer}/apply.mjs
  '';
  home.file.".pi/agent/extensions/pi-rtk-optimizer/config.json".text = builtins.toJSON {
    enabled = true;
    mode = "rewrite";

    outputCompaction = {
      enabled = true;
      stripAnsi = true;

      readCompaction.enabled = true;

      sourceCodeFilteringEnabled = true;
      sourceCodeFiltering = "minimal";

      preserveExactSkillReads = true;

      aggregateTestOutput = true;
      filterBuildOutput = true;
      compactGitOutput = true;
      aggregateLinterOutput = true;

      groupSearchOutput = false;
      trackSavings = true;

      smartTruncate.enabled = false;
      truncate.enabled = false;
    };
  };


  programs.pi-coding-agent = {
    enable = true;

    settings = {
      packages = [
        "npm:billion-context-pi"
        "npm:pi-web-access"
        "npm:@tmustier/pi-ralph-wiggum"
        { source = "npm:pi-hashline-edit-pro@7.2.1"; extensions = [ ]; }
        { source = "npm:pi-rtk-optimizer@0.9.0"; extensions = [ ]; }
      ];
    };
  };
}
