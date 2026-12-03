"use client";

import { useEffect, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AppPage from "@/components/AppPage";
import CommonModal from "@/components/CommonModal";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import { useLanguage } from "@/i18n/LanguageContext";
import { useThemeMode } from "@/theme/theme-provider";

const cardSx = {
  border: "1px solid var(--border)",
  borderRadius: "12px",
  backgroundColor: "var(--surface)",
};

type TagRecord = { id: number; name: string };
type Preferences = { email: boolean; weekly: boolean; insights: boolean };

export default function SettingsPage() {
  const { t, translateCategory, setLocale } = useLanguage();
  const { setMode } = useThemeMode();
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({
    email: true,
    weekly: true,
    insights: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [isAddTagOpen, setIsAddTagOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [isSavingTag, setIsSavingTag] = useState(false);

  const preferenceItems = [
    {
      key: "email" as const,
      label: t.settings.prefEmail,
      description: t.settings.prefEmailDesc,
    },
    {
      key: "weekly" as const,
      label: t.settings.prefWeekly,
      description: t.settings.prefWeeklyDesc,
    },
    {
      key: "insights" as const,
      label: t.settings.prefInsights,
      description: t.settings.prefInsightsDesc,
    },
  ];

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settingsResponse = await fetch("/api/finance/settings", { cache: "no-store" });
        const settingsPayload = await settingsResponse.json();
        if (!settingsResponse.ok) {
          throw new Error(settingsPayload.detail ?? "Could not load preferences.");
        }
        setPreferences({
          email: Boolean(settingsPayload.email),
          weekly: Boolean(settingsPayload.weekly),
          insights: Boolean(settingsPayload.insights),
        });
        setTags(settingsPayload.tags ?? []);
        if (settingsPayload.language === "en" || settingsPayload.language === "fr") {
          const hasLocalChoice =
            typeof window !== "undefined" &&
            window.localStorage.getItem("financeos_locale");
          if (!hasLocalChoice) {
            setLocale(settingsPayload.language);
          }
        }
        if (typeof settingsPayload.dark_mode === "boolean") {
          const hasLocalTheme =
            typeof window !== "undefined" &&
            window.localStorage.getItem("financeos_theme_mode");
          if (!hasLocalTheme) {
            setMode(settingsPayload.dark_mode ? "dark" : "light");
          }
        }
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Could not load settings.");
      } finally {
        setIsLoading(false);
      }
    };
    void loadSettings();
  }, [setLocale, setMode]);

  const handleCreateTag = async () => {
    const tag = newTagName.trim();
    if (!tag) return;
    setIsSavingTag(true);
    setError("");
    try {
      const response = await fetch("/api/finance/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: tag }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail ?? "Could not add this tag.");
      setTags((current) => [...current, payload]);
      setNewTagName("");
      setIsAddTagOpen(false);
    } catch (tagError) {
      setError(tagError instanceof Error ? tagError.message : "Could not add this tag.");
    } finally {
      setIsSavingTag(false);
    }
  };

  const removeTag = async (tag: TagRecord) => {
    setError("");
    try {
      const response = await fetch(`/api/finance/tags/${tag.id}`, { method: "DELETE" });
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.detail ?? "Could not remove this tag.");
      }
      setTags((current) => current.filter((item) => item.id !== tag.id));
    } catch (tagError) {
      setError(tagError instanceof Error ? tagError.message : "Could not remove this tag.");
    }
  };

  const updatePreference = async (key: keyof Preferences, checked: boolean) => {
    setError("");
    setPreferences((prev) => ({ ...prev, [key]: checked }));
    try {
      const response = await fetch("/api/finance/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: checked }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail ?? "Could not update preferences.");
      setPreferences({
        email: Boolean(payload.email),
        weekly: Boolean(payload.weekly),
        insights: Boolean(payload.insights),
      });
    } catch (preferenceError) {
      setError(
        preferenceError instanceof Error
          ? preferenceError.message
          : "Could not update preferences."
      );
    }
  };

  return (
    <AppPage title={t.settings.title} subtitle={t.settings.subtitle}>
      {error && (
        <Typography role="alert" sx={{ mb: 2, color: "var(--red)", fontSize: 13.5 }}>
          {error}
        </Typography>
      )}

      {/* Appearance & Theme Section */}
      <Typography
        sx={{
          color: "var(--text-mute)",
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: "0.12em",
          mb: 1.2,
        }}
      >
        {t.settings.appearanceSection}
      </Typography>
      <Box
        sx={{
          ...cardSx,
          px: 2.5,
          py: 2,
          mb: 3.5,
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "flex-start", sm: "center" },
          gap: 2,
        }}
      >
        <Box>
          <Typography sx={{ color: "var(--text)", fontSize: 14, fontWeight: 500 }}>
            {t.settings.themeLabel}
          </Typography>
          <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5, mt: 0.3 }}>
            {t.settings.themeDescription}
          </Typography>
        </Box>
        <ThemeSwitcher syncBackend />
      </Box>

      {/* Language & Region Section */}
      <Typography
        sx={{
          color: "var(--text-mute)",
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: "0.12em",
          mb: 1.2,
        }}
      >
        {t.settings.languageSection}
      </Typography>
      <Box
        sx={{
          ...cardSx,
          px: 2.5,
          py: 2,
          mb: 3.5,
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "flex-start", sm: "center" },
          gap: 2,
        }}
      >
        <Box>
          <Typography sx={{ color: "var(--text)", fontSize: 14, fontWeight: 500 }}>
            {t.settings.languageLabel}
          </Typography>
          <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5, mt: 0.3 }}>
            {t.settings.languageDescription}
          </Typography>
        </Box>
        <LanguageSwitcher syncBackend />
      </Box>

      {/* Tags Section */}
      <Typography
        sx={{
          color: "var(--text-mute)",
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: "0.12em",
          mb: 1.2,
        }}
      >
        {t.settings.tagsSection}
      </Typography>
      <Box sx={{ ...cardSx, p: 2.5, mb: 3.5 }}>
        <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5, mb: 1.75 }}>
          {t.settings.tagsDescription}
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
          {isLoading ? (
            <Typography sx={{ color: "var(--text-mute)", fontSize: 13 }}>
              {t.settings.loadingTags}
            </Typography>
          ) : (
            tags.map((tag) => (
              <Box
                key={tag.id}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 0.75,
                  border: "1px solid rgba(201, 162, 75, 0.45)",
                  backgroundColor: "rgba(201, 162, 75, 0.12)",
                  borderRadius: 99,
                  px: 1.5,
                  py: 0.55,
                  color: "var(--gold)",
                  fontSize: 13,
                  fontWeight: 500,
                }}
              >
                {translateCategory(tag.name)}
                <button
                  type="button"
                  aria-label={t.settings.removeTagAria(tag.name)}
                  onClick={() => void removeTag(tag)}
                  style={{
                    border: 0,
                    background: "transparent",
                    color: "var(--gold)",
                    cursor: "pointer",
                    padding: 0,
                    display: "inline-flex",
                  }}
                >
                  <CloseIcon sx={{ fontSize: 14 }} />
                </button>
              </Box>
            ))
          )}
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={() => setIsAddTagOpen(true)}
            sx={{
              border: "1px solid var(--border)",
              borderRadius: 99,
              px: 1.5,
              color: "var(--text)",
              textTransform: "none",
              "&:hover": { borderColor: "#C9A24B", color: "#C9A24B" },
            }}
          >
            {t.settings.newTag}
          </Button>
        </Box>
      </Box>

      {/* Preferences Section */}
      <Typography
        sx={{
          color: "var(--text-mute)",
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: "0.12em",
          mb: 1.2,
        }}
      >
        {t.settings.preferencesSection}
      </Typography>
      <Box sx={{ ...cardSx, px: 2.5, mb: 3.5 }}>
        {preferenceItems.map((item, index) => (
          <Box
            key={item.key}
            sx={{
              py: 1.75,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 2,
              borderBottom:
                index < preferenceItems.length - 1 ? "1px solid var(--border-subtle)" : "none",
            }}
          >
            <Box>
              <Typography sx={{ color: "var(--text)", fontSize: 14, fontWeight: 500 }}>
                {item.label}
              </Typography>
              <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5, mt: 0.25 }}>
                {item.description}
              </Typography>
            </Box>
            <Switch
              checked={preferences[item.key]}
              onChange={(event) => void updatePreference(item.key, event.target.checked)}
              size="small"
              aria-label={item.label}
              sx={{
                "& .MuiSwitch-switchBase.Mui-checked": { color: "#C9A24B" },
                "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": {
                  backgroundColor: "#8A7239",
                },
              }}
            />
          </Box>
        ))}
      </Box>

      {/* Account Section */}
      <Typography
        sx={{
          color: "var(--text-mute)",
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: "0.12em",
          mb: 1.2,
        }}
      >
        {t.settings.accountSection}
      </Typography>
      <Box sx={{ ...cardSx, px: 2.5 }}>
        <Box
          sx={{
            minHeight: 54,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <Typography sx={{ color: "var(--text)", fontSize: 14 }}>
            {t.settings.profileLabel}
          </Typography>
          <Typography sx={{ color: "var(--green)", fontSize: 13, fontWeight: 500 }}>
            {t.settings.profileValue}
          </Typography>
        </Box>
        <Box
          sx={{
            minHeight: 54,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Typography sx={{ color: "var(--text)", fontSize: 14 }}>
            {t.settings.accessLabel}
          </Typography>
          <Typography sx={{ color: "var(--text-mute)", fontSize: 13 }}>
            {t.settings.accessValue}
          </Typography>
        </Box>
      </Box>

      {!isLoading && (
        <Typography sx={{ mt: 1.5, color: "var(--text-faint)", fontSize: 12 }}>
          {t.settings.savedFootnote}
        </Typography>
      )}

      <CommonModal
        open={isAddTagOpen}
        onClose={() => setIsAddTagOpen(false)}
        title={t.settings.addTagModalTitle}
        onConfirm={() => void handleCreateTag()}
        confirmText={isSavingTag ? t.common.saving : t.settings.createTagButton}
        disableConfirm={!newTagName.trim() || isSavingTag}
      >
        <Box sx={{ display: "grid", gap: 1, pt: 1, pb: 0.5 }}>
          <Typography sx={{ color: "var(--text-mute)", fontSize: 13 }}>
            {t.settings.addTagLabel}
          </Typography>
          <TextField
            fullWidth
            size="small"
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder={t.settings.addTagPlaceholder}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newTagName.trim()) {
                e.preventDefault();
                void handleCreateTag();
              }
            }}
            sx={{
              "& .MuiOutlinedInput-root": {
                color: "var(--text)",
                backgroundColor: "var(--input-bg)",
                borderRadius: "8px",
                "& fieldset": { borderColor: "var(--border)" },
                "&.Mui-focused fieldset": { borderColor: "#C9A24B" },
              },
            }}
          />
        </Box>
      </CommonModal>
    </AppPage>
  );
}
