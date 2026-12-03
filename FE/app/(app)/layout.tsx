import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import AppSidebar from "@/components/AppSidebar";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        height: { xs: "auto", md: "100dvh" },
        backgroundColor: "var(--bg)",
        color: "var(--text)",
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
        overflow: { xs: "visible", md: "hidden" },
      }}
    >
      <AppSidebar />
      <Box
        component="section"
        sx={{
          flex: 1,
          backgroundColor: "var(--bg)",
          color: "var(--text)",
          overflowY: { xs: "visible", md: "auto" },
          minHeight: 0,
          minWidth: 0,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}
