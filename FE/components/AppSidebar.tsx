"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import ReorderOutlinedIcon from "@mui/icons-material/ReorderOutlined";
import PieChartOutlineOutlinedIcon from "@mui/icons-material/PieChartOutlineOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import WestOutlinedIcon from "@mui/icons-material/WestOutlined";
import ReorderIcon from "@mui/icons-material/Reorder";
import CloseIcon from "@mui/icons-material/Close";
import { FinanceOSLockup } from "@/components/FinanceOSLogo";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import { logoutUser } from "@/app/action";
import { useLanguage } from "@/i18n/LanguageContext";
import { useThemeMode } from "@/theme/theme-provider";

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
};

function NavLink({
  href,
  icon,
  label,
  onNavigate,
}: NavItem & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const isActive =
    pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));

  return (
    <Box
      component={Link}
      href={href}
      onClick={onNavigate}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        borderRadius: "9px",
        px: 1.5,
        py: 1.1,
        textDecoration: "none",
        position: "relative",
        color: isActive ? "var(--gold)" : "var(--text-mute)",
        backgroundColor: isActive ? "rgba(201, 162, 75, 0.14)" : "transparent",
        border: isActive ? "1px solid rgba(201, 162, 75, 0.32)" : "1px solid transparent",
        transition: "all 150ms ease",
        "&:hover": {
          color: isActive ? "var(--gold)" : "var(--text)",
          backgroundColor: isActive
            ? "rgba(201, 162, 75, 0.18)"
            : "var(--surface-hover)",
        },
      }}
    >
      <Box
        component="span"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          color: isActive ? "#C9A24B" : "inherit",
        }}
      >
        {icon}
      </Box>
      <Typography
        component="span"
        sx={{
          fontSize: 13.5,
          fontWeight: isActive ? 600 : 500,
          letterSpacing: "0.01em",
        }}
      >
        {label}
      </Typography>
    </Box>
  );
}

export default function AppSidebar() {
  const { t } = useLanguage();
  const { mode } = useThemeMode();
  const [mobileOpen, setMobileOpen] = useState(false);

  const topNav: NavItem[] = [
    { href: "/dashboard", label: t.nav.dashboard, icon: <DashboardOutlinedIcon sx={{ fontSize: 18 }} /> },
    { href: "/transactions", label: t.nav.transactions, icon: <ReorderOutlinedIcon sx={{ fontSize: 18 }} /> },
    { href: "/budgets", label: t.nav.budgets, icon: <PieChartOutlineOutlinedIcon sx={{ fontSize: 18 }} /> },
    { href: "/reports", label: t.nav.reports, icon: <DescriptionOutlinedIcon sx={{ fontSize: 18 }} /> },
  ];

  const aiNav: NavItem[] = [
    { href: "/assistant", label: t.nav.assistant, icon: <AutoAwesomeOutlinedIcon sx={{ fontSize: 18 }} /> },
    { href: "/statements", label: t.nav.statements, icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} /> },
  ];

  const systemNav: NavItem[] = [
    { href: "/settings", label: t.nav.settings, icon: <SettingsOutlinedIcon sx={{ fontSize: 18 }} /> },
  ];

  const renderSidebarContent = (onNavigate?: () => void) => (
    <Box
      sx={{
        px: 2,
        py: 3,
        display: "flex",
        flexDirection: "column",
        height: "100%",
        backgroundColor: "var(--sidebar-bg)",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mb: 3,
          px: 0.75,
        }}
      >
        <FinanceOSLockup iconSize={28} theme={mode} />
        {onNavigate && (
          <IconButton
            onClick={onNavigate}
            aria-label={t.nav.closeMenu}
            size="small"
            sx={{ color: "var(--text-mute)" }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        )}
      </Box>

      <Box
        component="nav"
        aria-label="Primary navigation"
        sx={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          gap: 0.5,
          overflowY: "auto",
        }}
      >
        <Typography
          sx={{
            px: 1.25,
            pb: 0.5,
            color: "var(--text-faint)",
            fontSize: 10,
            letterSpacing: "0.14em",
            fontWeight: 600,
          }}
        >
          {t.nav.overview}
        </Typography>
        {topNav.map((item) => (
          <NavLink key={item.href} {...item} onNavigate={onNavigate} />
        ))}

        <Typography
          sx={{
            px: 1.25,
            pt: 2,
            pb: 0.5,
            color: "var(--text-faint)",
            fontSize: 10,
            letterSpacing: "0.14em",
            fontWeight: 600,
          }}
        >
          {t.nav.aiSection}
        </Typography>
        {aiNav.map((item) => (
          <NavLink key={item.href} {...item} onNavigate={onNavigate} />
        ))}

        <Typography
          sx={{
            px: 1.25,
            pt: 2,
            pb: 0.5,
            color: "var(--text-faint)",
            fontSize: 10,
            letterSpacing: "0.14em",
            fontWeight: 600,
          }}
        >
          {t.nav.systemSection}
        </Typography>
        {systemNav.map((item) => (
          <NavLink key={item.href} {...item} onNavigate={onNavigate} />
        ))}
      </Box>

      <Box
        sx={{
          mt: 2,
          pt: 2,
          borderTop: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          gap: 1.1,
        }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            px: 1,
          }}
        >
          <Typography sx={{ fontSize: 12, color: "var(--text-mute)", fontWeight: 500 }}>
            {t.common.theme}
          </Typography>
          <ThemeSwitcher compact syncBackend />
        </Box>

        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            px: 1,
          }}
        >
          <Typography sx={{ fontSize: 12, color: "var(--text-mute)", fontWeight: 500 }}>
            {t.common.language}
          </Typography>
          <LanguageSwitcher compact syncBackend />
        </Box>

        <Box
          component="button"
          type="button"
          onClick={() => void logoutUser()}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            borderRadius: "9px",
            px: 1.5,
            py: 1.1,
            color: "var(--text-mute)",
            border: "1px solid transparent",
            backgroundColor: "transparent",
            cursor: "pointer",
            width: "100%",
            textAlign: "left",
            fontFamily: "inherit",
            transition: "all 150ms ease",
            "&:hover": {
              color: "var(--red)",
              backgroundColor: "rgba(226, 102, 75, 0.08)",
              borderColor: "rgba(226, 102, 75, 0.25)",
            },
          }}
        >
          <WestOutlinedIcon sx={{ fontSize: 18 }} />
          <Typography sx={{ fontSize: 13.5, fontWeight: 500 }}>
            {t.nav.logout}
          </Typography>
        </Box>
      </Box>
    </Box>
  );

  return (
    <>
      {/* Mobile / Tablet Sticky Top Bar */}
      <Box
        component="header"
        className="mobile-topbar"
        sx={{
          display: { xs: "flex", md: "none" },
          alignItems: "center",
          justifyContent: "space-between",
          px: 2,
          py: 1.5,
          backgroundColor: "var(--sidebar-bg)",
          borderBottom: "1px solid var(--border)",
          position: "sticky",
          top: 0,
          zIndex: 1100,
        }}
      >
        <FinanceOSLockup iconSize={26} theme={mode} />
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <ThemeSwitcher compact syncBackend />
          <LanguageSwitcher compact syncBackend />
          <IconButton
            aria-label={t.nav.openMenu}
            onClick={() => setMobileOpen(true)}
            sx={{
              color: "var(--text)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              p: 0.75,
            }}
          >
            <ReorderIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>

      {/* Mobile Navigation Drawer */}
      <Drawer
        anchor="left"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        sx={{
          display: { xs: "block", md: "none" },
          "& .MuiDrawer-paper": {
            width: 268,
            backgroundColor: "var(--sidebar-bg)",
            borderRight: "1px solid var(--border)",
          },
        }}
      >
        {renderSidebarContent(() => setMobileOpen(false))}
      </Drawer>

      {/* Desktop Sticky Sidebar */}
      <Box
        component="aside"
        sx={{
          display: { xs: "none", md: "block" },
          width: 244,
          minWidth: 244,
          backgroundColor: "var(--sidebar-bg)",
          borderRight: "1px solid var(--border)",
          height: "100dvh",
          position: "sticky",
          top: 0,
          flexShrink: 0,
        }}
      >
        {renderSidebarContent()}
      </Box>
    </>
  );
}
