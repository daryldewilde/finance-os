import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

type AppPageProps = {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
};

export default function AppPage({ title, subtitle, action, children }: AppPageProps) {
  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 1080,
        minHeight: "100%",
        mx: "auto",
        px: { xs: 2, sm: 3.5, md: 5 },
        py: { xs: 2.5, sm: 3.5, md: 4.5 },
        color: "var(--text)",
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "stretch", sm: "flex-start" },
          gap: 2,
          mb: { xs: 2.5, md: 3.5 },
          pb: 2,
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            component="h1"
            sx={{
              color: "var(--text)",
              fontFamily: "Georgia, 'Times New Roman', serif",
              fontSize: { xs: 24, sm: 28, md: 30 },
              fontWeight: 400,
              lineHeight: 1.2,
              letterSpacing: "-0.01em",
            }}
          >
            {title}
          </Typography>
          {subtitle && (
            <Typography sx={{ mt: 0.5, fontSize: { xs: 13, sm: 14 }, color: "var(--text-mute)" }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        {action && (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.25,
              flexShrink: 0,
              flexWrap: "wrap",
            }}
          >
            {action}
          </Box>
        )}
      </Box>
      {children}
    </Box>
  );
}
