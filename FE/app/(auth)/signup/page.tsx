"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import Button from "@/components/Button";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import { FinanceOSLockup } from "@/components/FinanceOSLogo";
import { submitSignupForm, type AuthActionState } from "@/app/action";
import { useLanguage } from "@/i18n/LanguageContext";

const initialState: AuthActionState = { error: "", success: false };

const inputStyles = {
  "& .MuiOutlinedInput-root": {
    color: "var(--text)",
    backgroundColor: "var(--input-bg)",
    borderRadius: "9px",
    "& fieldset": { borderColor: "var(--border)" },
    "&:hover fieldset": { borderColor: "#8A7239" },
    "&.Mui-focused fieldset": { borderColor: "#C9A24B" },
  },
  "& .MuiInputLabel-root": {
    color: "var(--text-mute)",
    "&.Mui-focused": { color: "#C9A24B" },
  },
};

export default function Signup() {
  const router = useRouter();
  const { t } = useLanguage();
  const [state, formAction, isPending] = useActionState(submitSignupForm, initialState);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  useEffect(() => {
    if (state.success) {
      router.push("/dashboard");
    }
  }, [router, state.success]);

  const handleChange =
    (field: keyof typeof formData) => (event: React.ChangeEvent<HTMLInputElement>) => {
      setFormData((prev) => ({ ...prev, [field]: event.target.value }));
    };

  return (
    <Box
      sx={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        px: 2,
        py: 6,
        backgroundColor: "var(--bg)",
      }}
    >
      <Box sx={{ position: "absolute", top: 20, right: 24, display: "flex", gap: 1 }}>
        <ThemeSwitcher />
        <LanguageSwitcher />
      </Box>

      <Box
        sx={{
          width: "100%",
          maxWidth: 440,
          p: { xs: 3, sm: 4 },
          borderRadius: "16px",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          boxShadow: "0 20px 56px rgba(0, 0, 0, 0.22)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <FinanceOSLockup style={{ marginBottom: 24 }} />

        <Typography
          variant="h4"
          component="h1"
          sx={{
            fontFamily: "Georgia, 'Times New Roman', serif",
            fontWeight: 400,
            fontSize: { xs: 26, sm: 30 },
            color: "var(--text)",
            textAlign: "center",
          }}
        >
          {t.auth.signupTitle}
        </Typography>

        <Typography
          sx={{
            mt: 1,
            mb: 3.5,
            textAlign: "center",
            color: "var(--text-mute)",
            fontSize: 13.5,
            lineHeight: 1.5,
          }}
        >
          {t.auth.signupSubtitle}
        </Typography>

        <Box
          component="form"
          action={formAction}
          sx={{ width: "100%", display: "flex", flexDirection: "column", gap: 2 }}
        >
          <TextField
            id="name"
            name="name"
            type="text"
            label={t.auth.nameLabel}
            placeholder={t.auth.namePlaceholder}
            variant="outlined"
            fullWidth
            required
            value={formData.name}
            onChange={handleChange("name")}
            sx={inputStyles}
          />
          <TextField
            id="email"
            name="email"
            type="email"
            label={t.auth.emailLabel}
            placeholder={t.auth.emailPlaceholder}
            variant="outlined"
            fullWidth
            required
            value={formData.email}
            onChange={handleChange("email")}
            sx={inputStyles}
          />
          <TextField
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            label={t.auth.passwordLabel}
            placeholder="••••••••••"
            variant="outlined"
            fullWidth
            required
            value={formData.password}
            onChange={handleChange("password")}
            sx={inputStyles}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                      edge="end"
                      sx={{ color: "var(--text-mute)" }}
                    >
                      {showPassword ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          <TextField
            id="confirmPassword"
            name="confirmPassword"
            type={showConfirmPassword ? "text" : "password"}
            label={t.auth.confirmPasswordLabel}
            placeholder="••••••••••"
            variant="outlined"
            fullWidth
            required
            value={formData.confirmPassword}
            onChange={handleChange("confirmPassword")}
            sx={inputStyles}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={showConfirmPassword ? t.auth.hidePassword : t.auth.showPassword}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      edge="end"
                      sx={{ color: "var(--text-mute)" }}
                    >
                      {showConfirmPassword ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />

          {state.error && state.error !== "NEXT_REDIRECT" ? (
            <Typography role="alert" sx={{ color: "#E2664B", fontSize: 13.5 }}>
              {state.error}
            </Typography>
          ) : null}

          <Button type="submit" variant="primary" size="md" fullWidth isLoading={isPending}>
            {t.auth.signupButton}
          </Button>

          <Typography sx={{ textAlign: "center", fontSize: 13.5, color: "var(--text-mute)", mt: 0.5 }}>
            {t.auth.hasAccount}{" "}
            <Link
              href="/login"
              style={{ color: "#C9A24B", fontWeight: 500, textDecoration: "none" }}
            >
              {t.auth.loginLink}
            </Link>
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
