{ config, pkgs, lib, ... }:

{
  programs.wezterm = {
    enable = true;
    extraConfig = # lua
      ''
      local wezterm = require("wezterm")
      local config = wezterm.config_builder()
      local is_windows = wezterm.target_triple:find("windows") ~= nil
      local home = os.getenv(is_windows and "USERPROFILE" or "HOME")
      local wezterm_dir = home .. "/.config/wezterm"
      -- config.enable_kitty_keyboard = true

      if is_windows then
        -- Windows: WSL 도메인을 기본으로 사용 (네이티브 mux/nix 경로 사용 안 함)
        local wsl_domains = wezterm.default_wsl_domains()
        for _, dom in ipairs(wsl_domains) do
          dom.default_prog = {
            "sh", "-lc",
            "command -v fish >/dev/null 2>&1 && exec fish --login; [ -x \"$HOME/.nix-profile/bin/fish\" ] && exec \"$HOME/.nix-profile/bin/fish\" --login; exec bash --login",
          }
        end
        config.wsl_domains = wsl_domains
        config.default_domain = "WSL:Ubuntu-24.04"
      else
        config.unix_domains = {
          {
            name = "workspace",
          },
        }
        config.default_gui_startup_args = { "connect", "workspace" }
        config.default_prog = { "${pkgs.fish}/bin/fish", "--login" }
      end

      config.leader = { key = 'l', mods = 'SUPER', timeout_milliseconds = 2000 }

      config.keys = {
        {
          key = "Enter",
          mods = "ALT",
          action = wezterm.action.DisableDefaultAssignment,
        },
        {
          key = "l",
          mods = "SUPER",
          action = wezterm.action.Nop,
        },
        {
          key = "d",
          mods = "LEADER",
          action = wezterm.action.DetachDomain("CurrentPaneDomain"),
        },
        {
          key = "w",
          mods = "LEADER",
          action = wezterm.action.ShowLauncherArgs { flags = 'FUZZY|WORKSPACES' },
        },
        {
          key = "n",
          mods = "LEADER",
          action = wezterm.action.PromptInputLine {
            description = "Enter workspace name:",
            action = wezterm.action_callback(function(window, pane, line)
              if line then
                window:perform_action(
                  wezterm.action.SwitchToWorkspace { name = line },
                  pane
                )
              end
            end),
          },
        },
        {
          key = "r",
          mods = "LEADER",
          action = wezterm.action.PromptInputLine {
            description = "Rename workspace to:",
            action = wezterm.action_callback(function(window, pane, line)
              if line then
                wezterm.mux.rename_workspace(wezterm.mux.get_active_workspace(), line)
              end
            end),
          },
        },

        {
          key = "s",
          mods = "LEADER",
          action = wezterm.action.SplitVertical({ domain = "CurrentPaneDomain" }),
        },
        {
          key = "v",
          mods = "LEADER",
          action = wezterm.action.SplitHorizontal({ domain = "CurrentPaneDomain" }),
        },
        {
          key = "q",
          mods = "LEADER",
          action = wezterm.action.CloseCurrentPane({ confirm = false }),
        },

        {
          key = "h",
          mods = "LEADER",
          action = wezterm.action.ActivatePaneDirection("Left"),
        },
        {
          key = "j",
          mods = "LEADER",
          action = wezterm.action.ActivatePaneDirection("Down"),
        },
        {
          key = "k",
          mods = "LEADER",
          action = wezterm.action.ActivatePaneDirection("Up"),
        },
        {
          key = "l",
          mods = "LEADER",
          action = wezterm.action.ActivatePaneDirection("Right"),
        },

        {
          key = 'LeftArrow',
          mods = 'CTRL|SHIFT',
          action = wezterm.action.MoveTabRelative(-1)
        },
        {
          key = 'RightArrow',
          mods = 'CTRL|SHIFT',
          action = wezterm.action.MoveTabRelative(1)
        },
      }

      wezterm.on("update-right-status", function(window, pane)
        local status_items = {}
        local workspace = window:active_workspace()
        local domain = pane:get_domain_name()

        -- 리더 키 활성화 여부 확인
        if window:leader_is_active() then
          table.insert(status_items, { Foreground = { Color = "#1b1b1b" } })
          table.insert(status_items, { Background = { Color = "#fabd2f" } })
          table.insert(status_items, { Text = "  🚀 LEADER  " })
        end

        -- 도메인 및 워크스페이스 정보
        local domain_color = (domain == "workspace") and "#a3be8c" or "#ebcb8b"
        table.insert(status_items, { Foreground = { Color = domain_color } })
        table.insert(status_items, { Background = { Color = "#2e3440" } })
        table.insert(status_items, { Text = string.format(" [%s] %s ", domain, workspace) })

        window:set_right_status(wezterm.format(status_items))
      end)

      -- 윈도우 종료 확인 설정 (mux 세션 보호)
      config.window_close_confirmation = "NeverPrompt"
      config.skip_close_confirmation_for_processes_named = {
        "bash", "sh", "zsh", "fish", "tmux", "nu", "cmd", "pwsh", "powershell"
      }


      config.window_padding = { left = 0, right = 0, top = 0, bottom = 0 }
      config.cursor_thickness = "0.1cell"
      config.inactive_pane_hsb = {
        saturation = 0.8,
        brightness = 0.7,
      }

      local colors = {
        bg = "#0E1419",
        black = "#000000",
        dark_lilac = "#6D5978",
        lilac = "#BAA0E8",
      }

      config.window_frame = {
        font = wezterm.font("FiraCode Nerd Font", { weight = "DemiBold" }),
        active_titlebar_bg = colors.black,
        inactive_titlebar_bg = colors.black,
      }

      config.hyperlink_rules = wezterm.default_hyperlink_rules()
      table.insert(config.hyperlink_rules, {
        regex = [[(^|(?<=[\[(\s'"]))([0-9A-Za-z][-0-9A-Za-z]{0,38})/([A-Za-z0-9_.-]{1,100})((?=[])\s'".!?])|$)]],
        format = "https://www.github.com/$2/$3/",
      })

      -- 폰트 설정
      local ligature_features = {
        "calt", "clig", "liga", "dlig", "ss01", "ss02", "ss03", "ss04", "ss05", "ss06", "ss07", "ss08", "ssty", "zero",
      }

      config.font = wezterm.font_with_fallback({
        {
          family = "FiraCode Nerd Font",
          weight = "Regular",
          stretch = "Normal",
          style = "Normal",
          harfbuzz_features = ligature_features,
        },
        { family = "NanumGothicCoding" },
        { family = "Pretendard" },
        { family = "Noto Sans CJK KR" },
      })
      config.font_size = 16.00
      config.line_height = 1.16
      config.warn_about_missing_glyphs = false
      config.freetype_load_target = "HorizontalLcd"

      config.underline_position = -6
      config.underline_thickness = "250%"

      local brightness = 0.35
      config.text_background_opacity = 0.6
      if is_windows then
        brightness = 0.5
        config.text_background_opacity = 0.7
      end
      local backgrounds_path = wezterm_dir .. "/backgrounds/stars.jpg"
      config.color_scheme_dirs = { wezterm_dir .. "/colors" }

      config.color_scheme = "PecoArcade"
      config.background = {
        {
          source = {
            File = {
              path = backgrounds_path,
            },
          },
          opacity = 1,
          width = "100%",
          hsb = { brightness = brightness },
        },
      }

      return config
    '';
  };

  xdg.configFile = {
    "wezterm/backgrounds/stars.jpg".source = ./backgrounds/stars.jpg;
    "wezterm/colors/PecoArcade.toml".source = ./colors/PecoArcade.toml;
  };
}
