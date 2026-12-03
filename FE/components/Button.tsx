"use client";

import type { ReactNode } from "react";
import MuiButton from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import type { ButtonProps as MuiButtonProps } from "@mui/material/Button";

type ButtonVariant = "primary" | "secondary" | "ghost";
type ButtonSize = "sm" | "md" | "lg";

type ButtonProps = Omit<MuiButtonProps, "variant" | "size" | "color"> & {
    children: ReactNode;
    variant?: ButtonVariant;
    size?: ButtonSize;
    isLoading?: boolean;
};

const variantStyles = {
    primary: {
        backgroundColor: "#C9A24B",
        color: "#171C25",
        "&:hover": { backgroundColor: "#D5AE59" },
    },
    secondary: {
        backgroundColor: "#E6E8EE",
        color: "#171C25",
        "&:hover": { backgroundColor: "#D7DAE2" },
    },
    ghost: {
        backgroundColor: "transparent",
        color: "var(--text)",
        "&:hover": { backgroundColor: "var(--surface-hover)" },
    },
} as const;

const sizeStyles = {
    sm: { minHeight: 32, px: 1.5, fontSize: 13 },
    md: { minHeight: 40, px: 2, fontSize: 14 },
    lg: { minHeight: 48, px: 2.5, fontSize: 16 },
} as const;

export default function Button({
    children,
    variant = "primary",
    size = "md",
    fullWidth = false,
    isLoading = false,
    className,
    disabled,
    ...buttonProps
}: ButtonProps) {
    const loading = isLoading;

    return (
        <MuiButton
            {...buttonProps}
            variant={variant === "ghost" ? "text" : "contained"}
            disabled={disabled || loading}
            fullWidth={fullWidth}
            className={className}
            sx={{
                borderRadius: "8px",
                textTransform: "none",
                fontWeight: 600,
                transition: "all 180ms ease",
                ...variantStyles[variant],
                ...sizeStyles[size],
                "&.Mui-disabled": {
                    color: "var(--text-faint)",
                    backgroundColor: "var(--surface-2)",
                },
            }}
        >
            {loading ? (
                <>
                    <CircularProgress
                        size={18}
                        thickness={5}
                        sx={{
                            color: variant === "ghost" ? "#EDEEF2" : "#171C25",
                            mr: 1,
                        }}
                    />
                    {children}
                </>
            ) : (
                children
            )}
        </MuiButton>
    );
}