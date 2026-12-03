/**
 * FinanceOS Brand Mark — React/TypeScript components
 *
 * Self-contained: no external CSS classes or Tailwind required.
 * All colors and sizes are passed as props or hardcoded as sensible defaults,
 * so each component works if you just import and drop it in.
 *
 * Usage:
 *   import { FinanceOSIcon, FinanceOSLockup, FinanceOSFavicon } from "./FinanceOSLogo";
 *   <FinanceOSIcon size={40} />
 *   <FinanceOSLockup theme="dark" />
 */

import React from "react";

// ---- Design tokens (kept local so this file has zero external dependencies) ----
const COLORS = {
  gold: "#C9A24B",
  goldDim: "#8A7239",
  inkNavy: "#0F1319",
  surfaceDark: "#171C25",
  surfaceLight: "#F4F0E6",
  tickRed: "#E2664B",
  textLight: "#EDEEF2",
} as const;

type Theme = "dark" | "light";

interface IconProps {
  /** Rendered width/height in pixels. Height always equals width (square). */
  size?: number;
  /** "dark" = gold mark on ink-navy container. "light" = ink-navy mark on cream container. */
  theme?: Theme;
  /** Extra className/style pass-through for integration with app-level styling. Optional. */
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Primary mark: rounded-square container with the ledger-stroke "F" and tick accent.
 * Use at large sizes (splash/login screens, marketing) and at 32px (sidebar nav).
 */
export function FinanceOSIcon({ size = 140, theme = "dark", className, style }: IconProps) {
  const isDark = theme === "dark";
  const bg = isDark ? COLORS.surfaceDark : COLORS.surfaceLight;
  const border = isDark ? COLORS.gold : COLORS.goldDim;
  const stroke = isDark ? COLORS.gold : COLORS.inkNavy;
  const tick = isDark ? COLORS.tickRed : COLORS.gold;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 140 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={style}
      role="img"
      aria-label="FinanceOS"
    >
      <rect x="4" y="4" width="132" height="132" rx="28" fill={bg} stroke={border} strokeWidth="1.5" />
      <rect x="44" y="38" width="10" height="64" rx="2" fill={stroke} />
      <rect x="54" y="38" width="34" height="9" rx="2" fill={stroke} />
      <rect x="54" y="65" width="26" height="9" rx="2" fill={stroke} />
      <circle cx="92" cy="69.5" r="3" fill={tick} />
    </svg>
  );
}

/**
 * Icon only, no rounded-square container.
 * Use when placing directly on a background that already provides its own container —
 * watermarks on exported PDFs, loading spinners, stamped overlays.
 */
export function FinanceOSMarkOnly({ size = 140, theme = "dark", className, style }: IconProps) {
  const isDark = theme === "dark";
  const stroke = isDark ? COLORS.gold : COLORS.inkNavy;
  const tick = isDark ? COLORS.tickRed : COLORS.gold;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 140 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={style}
      role="img"
      aria-label="FinanceOS"
    >
      <rect x="44" y="38" width="10" height="64" rx="2" fill={stroke} />
      <rect x="54" y="38" width="34" height="9" rx="2" fill={stroke} />
      <rect x="54" y="65" width="26" height="9" rx="2" fill={stroke} />
      <circle cx="92" cy="69.5" r="3" fill={tick} />
    </svg>
  );
}

/**
 * Favicon-scale mark (defaults to 16px). Thicker border, no tick dot —
 * fine detail disappears at this size, so it's deliberately simplified.
 * Export this at 16x16 / 32x32 PNG for actual favicon.ico generation.
 */
export function FinanceOSFavicon({ size = 16, className, style }: Omit<IconProps, "theme">) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 140 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={style}
      role="img"
      aria-label="FinanceOS"
    >
      <rect x="4" y="4" width="132" height="132" rx="28" fill={COLORS.surfaceDark} stroke={COLORS.gold} strokeWidth="4" />
      <rect x="44" y="38" width="10" height="64" rx="2" fill={COLORS.gold} />
      <rect x="54" y="38" width="34" height="9" rx="2" fill={COLORS.gold} />
      <rect x="54" y="65" width="26" height="9" rx="2" fill={COLORS.gold} />
    </svg>
  );
}

interface LockupProps {
  /** Height of the icon in the lockup; wordmark font-size scales proportionally. */
  iconSize?: number;
  theme?: Theme;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Full lockup: icon + "FinanceOS" wordmark side by side.
 * Use where the icon appears WITHOUT other nearby text already naming the product —
 * landing pages, email headers, resume/portfolio links, social preview images.
 * Do NOT use this in the app sidebar — there the name is already written separately.
 */
export function FinanceOSLockup({ iconSize = 44, theme = "dark", className, style }: LockupProps) {
  return (
    <div
      className={className}
      style={{ display: "flex", alignItems: "center", gap: 10, ...style }}
    >
      <FinanceOSIcon size={iconSize} theme={theme} />
      <span
        style={{
          fontFamily: "'Fraunces', serif",
          fontWeight: 500,
          letterSpacing: "-0.01em",
          fontSize: iconSize * 0.55,
          color: "var(--text)",
        }}
      >
        FinanceOS
      </span>
    </div>
  );
}

/**
 * Single-color mark (defaults to white). For merchandise printing, watermark stamps,
 * dark-mode UI chrome where the mark shouldn't compete with the gold accent,
 * or as a mask/silhouette in animations.
 */
export function FinanceOSMono({
  size = 100,
  color = COLORS.textLight,
  className,
  style,
}: {
  size?: number;
  /** Any single fill color — defaults to white. */
  color?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 140 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={style}
      role="img"
      aria-label="FinanceOS"
    >
      <rect x="44" y="38" width="10" height="64" rx="2" fill={color} />
      <rect x="54" y="38" width="34" height="9" rx="2" fill={color} />
      <rect x="54" y="65" width="26" height="9" rx="2" fill={color} />
      <circle cx="92" cy="69.5" r="3" fill={color} />
    </svg>
  );
}

// ---- Convenience re-export of the raw color tokens, in case you want them elsewhere ----
export { COLORS as FinanceOSColors };
