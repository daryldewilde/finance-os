"use client";

import Box from "@mui/material/Box";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import { useThemeMode, type ThemeMode } from "@/theme/theme-provider";
import { useLanguage } from "@/i18n/LanguageContext";

type ThemeSwitcherProps = {
  compact?: boolean;
  syncBackend?: boolean;
};

export default function ThemeSwitcher({
  compact = false,
  syncBackend = false,
}: ThemeSwitcherProps) {
  const { mode, setMode } = useThemeMode();
  const { t } = useLanguage();

  const handleSelect = (next: ThemeMode) => {
    if (next === mode) return;
    setMode(next);
    if (syncBackend) {
      void fetch("/api/finance/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dark_mode: next === "dark" }),
      }).catch(() => {
        // Non-blocking backend sync
      });
    }
  };

  const options: Array<{ value: ThemeMode; label: string; icon: React.ReactNode }> = [
    {
      value: "dark",
      label: t.common.darkMode,
      icon: <DarkModeOutlinedIcon sx={{ fontSize: 15 }} />,
    },
    {
      value: "light",
      label: t.common.lightMode,
      icon: <LightModeOutlinedIcon sx={{ fontSize: 15 }} />,
    },
  ];

  return (
    <Box
      role="group"
      aria-label={t.settings.themeLabel}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.5,
        p: 0.4,
        borderRadius: "8px",
        backgroundColor: "var(--surface)",
        border: "1px solid var(--border)",
      }}
    >
      {options.map((option) => {
        const active = mode === option.value;
        return (
          <Box
            key={option.value}
            component="button"
            type="button"
            aria-pressed={active}
            onClick={() => handleSelect(option.value)}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: 0.6,
              px: compact ? 1 : 1.35,
              py: 0.45,
              borderRadius: "6px",
              border: "none",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: active ? 600 : 500,
              backgroundColor: active ? "#C9A24B" : "transparent",
              color: active ? "#0F1319" : "var(--text-mute)",
              transition: "all 150ms ease",
              "&:hover": {
                color: active ? "#0F1319" : "var(--text)",
                backgroundColor: active ? "#D5A947" : "var(--surface-2)",
              },
            }}
          >
            {option.icon}
            {!compact && <span>{option.label}</span>}
          </Box>
        );
      })}
    </Box>
  );
}
