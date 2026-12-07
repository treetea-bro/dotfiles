{ pkgs, ... }:

{
  home.packages = [
    (pkgs.rust-bin.selectLatestNightlyWith (
      toolchain:
      toolchain.default.override {
        extensions = [ "rust-src" ];
        targets = [ "wasm32-unknown-unknown" ];
      }
    ))
  ];

  home.sessionPath = [
    "$HOME/.cargo/bin"
  ];
}
