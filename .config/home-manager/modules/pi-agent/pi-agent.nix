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
in
{
  home.packages = lib.optionals pkgs.stdenv.hostPlatform.isLinux [ pkgs.libnotify ];

  home.file.".pi/agent/extensions/notify.ts".text =
    lib.replaceStrings [ "@pi-notifier@" ] [ notifierPath ]
      (builtins.readFile ./notify.ts);

  home.file.".pi/agent/extensions/comment-policy/index.ts".text = renderPolicy "index.ts";
  home.file.".pi/agent/extensions/comment-policy/pro-adapter.ts".text = renderPolicy "pro-adapter.ts";
  home.file.".pi/agent/extensions/comment-policy/policy.ts".source = commentPolicy + "/policy.ts";
  home.file.".pi/agent/extensions/comment-policy/verify-source.mjs".source = commentPolicy + "/verify-source.mjs";
  home.file.".pi/agent/extensions/comment-policy/pro-source.json".source = commentPolicy + "/pro-source.json";

  home.activation.bootstrapPiEditing = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    run env PATH=${lib.makeBinPath [ pkgs.nodejs ]}:"$PATH" \
      NPM_BIN=${pkgs.nodejs}/bin/npm RTK_PATCH_BIN=${pkgs.gnupatch}/bin/patch \
      ${pkgs.nodejs}/bin/node ${./bootstrap.mjs} \
      ${lib.escapeShellArg "${config.home.homeDirectory}/.pi/agent/npm"} \
      ${commentPolicy}/verify-source.mjs ${./rtk-optimizer}/apply.mjs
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
