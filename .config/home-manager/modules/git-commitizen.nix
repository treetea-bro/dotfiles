{ config, pkgs, ... }:

{

  # Workaround: nixpkgs commitizen 4.19.4 pins deprecated<2 but nixpkgs ships 3.x,
  # failing pythonRuntimeDepsCheck. Relax the constraint until fixed upstream.
  home.packages = [
    (pkgs.commitizen.overridePythonAttrs (old: {
      pythonRelaxDeps = (old.pythonRelaxDeps or [ ]) ++ [ "deprecated" ];
      doCheck = false; # upstream test suite currently broken (file_regression failures)
    }))
  ];
}
