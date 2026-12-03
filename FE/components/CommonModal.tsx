"use client";

import type { ReactNode } from "react";
import CloseIcon from "@mui/icons-material/Close";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import type { DialogProps } from "@mui/material/Dialog";
import { useLanguage } from "@/i18n/LanguageContext";

type CommonModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  onConfirm?: () => void;
  confirmText?: string;
  cancelText?: string;
  disableConfirm?: boolean;
  maxWidth?: DialogProps["maxWidth"];
};

const actionButtonStyles = {
  minHeight: 40,
  borderRadius: "8px",
  textTransform: "none",
  fontSize: 14,
  fontWeight: 600,
  boxShadow: "none",
  px: 2,
  py: 0.75,
} as const;

export default function CommonModal({
  open,
  onClose,
  title,
  children,
  onConfirm,
  confirmText,
  cancelText,
  disableConfirm = false,
  maxWidth = "sm",
}: CommonModalProps) {
  const { t } = useLanguage();
  const resolvedConfirmText = confirmText ?? t.common.save;
  const resolvedCancelText = cancelText ?? t.common.cancel;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth={maxWidth}
      slotProps={{
        paper: {
          sx: {
            width: "calc(100% - 32px)",
            maxWidth: 480,
            m: 2,
            backgroundColor: "#151A24",
            backgroundImage: "none",
            borderRadius: "12px",
            border: "1px solid #2A3140",
            boxShadow: "0 20px 56px rgba(0, 0, 0, 0.5)",
            overflow: "hidden",
            color: "text.primary",
          },
        },
        backdrop: {
          sx: {
            backgroundColor: "rgba(5, 8, 12, 0.78)",
            backdropFilter: "blur(3px)",
          },
        },
      }}
    >
      <DialogTitle
        sx={{
          px: { xs: 2.5, sm: 3 },
          py: 2,
          color: "text.primary",
          fontSize: { xs: 19, sm: 20 },
          fontFamily: "Georgia, 'Times New Roman', serif",
          fontWeight: 400,
          letterSpacing: "-0.02em",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          borderBottom: "1px solid #202736",
        }}
      >
        {title}
        <IconButton
          aria-label={t.common.close}
          onClick={onClose}
          sx={{
            color: "text.secondary",
            backgroundColor: "transparent",
            p: 0.5,
            "&:hover": { backgroundColor: "rgba(255,255,255,0.06)" },
          }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ px: { xs: 2.5, sm: 3 }, pt: 2, pb: 0.5, color: "text.primary" }}>
        {children}
      </DialogContent>

      <DialogActions
        sx={{
          px: { xs: 2.5, sm: 3 },
          py: 2,
          pb: 2.5,
          display: "flex",
          gap: 1.5,
          justifyContent: "space-between",
        }}
      >
        <Button
          onClick={onClose}
          sx={{
            ...actionButtonStyles,
            flex: 1,
            color: "#C5CAD4",
            border: "1px solid #2A3140",
            "&:hover": { borderColor: "#485267", backgroundColor: "#1D2330" },
          }}
        >
          {resolvedCancelText}
        </Button>

        {onConfirm ? (
          <Button
            onClick={onConfirm}
            disabled={disableConfirm}
            sx={{
              ...actionButtonStyles,
              flex: 1,
              backgroundColor: "#C9A24B",
              color: "#0F1319",
              "&:hover": { backgroundColor: "#D5A947", boxShadow: "none" },
              "&.Mui-disabled": { backgroundColor: "#262E3D", color: "#697188" },
            }}
          >
            {resolvedConfirmText}
          </Button>
        ) : null}
      </DialogActions>
    </Dialog>
  );
}
