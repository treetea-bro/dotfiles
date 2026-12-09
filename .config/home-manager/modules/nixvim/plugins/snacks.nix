{ config, pkgs, ... }:

{
  programs.nixvim.plugins = {
    snacks = {
      enable = true;
      settings = {
        bufdelete.enabled = true;
      };
    };
  };
}
