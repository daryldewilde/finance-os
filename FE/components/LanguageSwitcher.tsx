"use client";

import Box from "@mui/material/Box";
import LanguageOutlinedIcon from "@mui/icons-material/LanguageOutlined";
import { useLanguage } from "@/i18n/LanguageContext";
import type { Locale } from "@/i18n/translations";

type LanguageSwitcherProps = {
  compact?: boolean;
  syncBackend?: boolean;
};

export default function LanguageSwitcher({
  compact = false,
  syncBackend = false,
}: LanguageSwitcherProps) {
  const { locale, setLocale } = useLanguage();

  const handleSelect = (next: Locale) => {
    if (next === locale) return;
    setLocale(next);
    if (syncBackend) {
      void fetch("/api/finance/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: next }),
      }).catch(() => {
        // Non-blocking sync when user is authenticated
      });
    }
  };

  return (
    <Box
      role="group"
      aria-label="Language selector"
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
      {!compact && (
        <LanguageOutlinedIcon
          sx={{ fontSize: 15, color: "var(--text-mute)", ml: 0.6, mr: 0.2 }}
        />
      )}
      {(["en", "fr"] as const).map((lang) => {
        const active = locale === lang;
        return (
          <Box
            key={lang}
            component="button"
            type="button"
            aria-pressed={active}
            onClick={() => handleSelect(lang)}
            sx={{
              px: compact ? 1 : 1.15,
              py: 0.35,
              borderRadius: "6px",
              border: "none",
              cursor: "pointer",
              fontSize: 11.5,
              fontWeight: active ? 600 : 500,
              letterSpacing: "0.03em",
              textTransform: "uppercase",
              backgroundColor: active ? "#C9A24B" : "transparent",
              color: active ? "#0F1319" : "var(--text-mute)",
              transition: "all 150ms ease",
              "&:hover": {
                color: active ? "#0F1319" : "var(--text)",
                backgroundColor: active ? "#D5A947" : "var(--surface-2)",
              },
            }}
          >
            {lang.toUpperCase()}
          </Box>
        );
      })}
    </Box>
  );
}
