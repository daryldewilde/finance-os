"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CloudUploadOutlinedIcon from "@mui/icons-material/CloudUploadOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import AppPage from "@/components/AppPage";
import { useLanguage } from "@/i18n/LanguageContext";

type StatementResponse = {
  id: number;
  filename: string;
  uploaded_at: string;
  size_bytes: number;
  status: string;
  progress?: number;
  chunks_indexed?: number;
  error?: string | null;
  imported_transactions: number;
};

export default function StatementsPage() {
  const queryClient = useQueryClient();
  const { t, translateStatus, formatDate } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");

  const {
    data: statements = [],
    isLoading,
    error: loadError,
    refetch,
  } = useQuery({
    queryKey: ["statements"],
    refetchInterval: (query) =>
      (query.state.data ?? []).some(
        (statement) =>
          statement.status === "queued" || statement.status === "processing"
      )
        ? 2000
        : false,
    queryFn: async () => {
      const response = await fetch("/api/finance/statements", { cache: "no-store" });
      const result: StatementResponse[] | { detail?: string } = await response.json();
      if (!response.ok) {
        throw new Error(
          "detail" in result
            ? result.detail ?? t.statements.errorLoad
            : t.statements.errorLoad
        );
      }
      if (!Array.isArray(result)) throw new Error(t.statements.errorLoad);
      return result.map((statement) => ({
        id: statement.id,
        filename: statement.filename,
        uploadedAt: statement.uploaded_at,
        sizeBytes: statement.size_bytes,
        status: statement.status,
        progress: statement.progress ?? 0,
        chunksIndexed: statement.chunks_indexed ?? 0,
        error: statement.error ?? null,
        importedTransactions: statement.imported_transactions,
      }));
    },
  });

  const uploadFile = async (file?: File) => {
    if (!file) return;
    if (!/\.(pdf|csv|txt)$/i.test(file.name)) {
      setError(t.statements.errorFormat);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError(t.statements.errorSize);
      return;
    }

    setError("");
    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const response = await fetch("/api/upload", { method: "POST", body: formData });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? t.statements.errorUpload);
      }
      await refetch();
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["budgets"] });
      if (result.skipped_rows) {
        setError(
          t.statements.partialImportNotice(
            result.imported_transactions ?? 0,
            result.skipped_rows
          )
        );
      }
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : t.statements.errorUpload
      );
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <AppPage title={t.statements.title} subtitle={t.statements.subtitle}>
      <Box
        component="button"
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void uploadFile(event.dataTransfer.files[0]);
        }}
        sx={{
          width: "100%",
          minHeight: 148,
          p: 3,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 1.25,
          border: "1px dashed var(--border)",
          borderRadius: "14px",
          backgroundColor: "var(--surface)",
          color: "var(--text-mute)",
          cursor: "pointer",
          font: "inherit",
          transition: "all 160ms ease",
          "&:hover": {
            borderColor: "#C9A24B",
            backgroundColor: "var(--surface-hover)",
          },
        }}
      >
        {isUploading ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <CircularProgress size={20} sx={{ color: "#C9A24B" }} />
            <Typography sx={{ color: "var(--text)", fontSize: 14, fontWeight: 500 }}>
              {t.statements.uploading}
            </Typography>
          </Box>
        ) : (
          <>
            <Box
              sx={{
                width: 44,
                height: 44,
                borderRadius: "10px",
                backgroundColor: "rgba(201, 162, 75, 0.12)",
                border: "1px solid rgba(201, 162, 75, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#C9A24B",
              }}
            >
              <CloudUploadOutlinedIcon sx={{ fontSize: 22 }} />
            </Box>
            <Typography sx={{ color: "var(--text)", fontSize: 14.5, fontWeight: 500 }}>
              {t.statements.dropzoneTitle}
            </Typography>
            <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5 }}>
              {t.statements.dropzoneFormats}
            </Typography>
          </>
        )}
      </Box>

      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.csv,.txt"
        hidden
        onChange={(event) => void uploadFile(event.target.files?.[0])}
      />

      {(error || loadError) && (
        <Typography role="alert" sx={{ mt: 1.5, color: "#E2664B", fontSize: 13.5 }}>
          {error ||
            (loadError instanceof Error ? loadError.message : t.statements.errorLoad)}
        </Typography>
      )}

      <Box sx={{ mt: 3, display: "grid", gap: 1.5 }}>
        {isLoading ? (
          <Typography sx={{ mt: 2, color: "var(--text-mute)", fontSize: 13.5 }}>
            {t.statements.loading}
          </Typography>
        ) : statements.length > 0 ? (
          statements.map((statement) => (
            <Box
              key={statement.id}
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 2,
                p: 2.25,
                borderRadius: "12px",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.75, minWidth: 0 }}>
                <Box
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: "9px",
                    backgroundColor: "var(--surface-2)",
                    border: "1px solid var(--border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#C9A24B",
                    flexShrink: 0,
                  }}
                >
                  <DescriptionOutlinedIcon sx={{ fontSize: 20 }} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    sx={{
                      color: "var(--text)",
                      fontSize: 14,
                      fontWeight: 600,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {statement.filename}
                  </Typography>
                  <Typography sx={{ color: "var(--text-mute)", fontSize: 12, mt: 0.3 }}>
                    {t.statements.uploadedOn}{" "}
                    {formatDate(statement.uploadedAt, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}{" "}
                    · {(statement.sizeBytes / 1024).toFixed(1)} KB
                  </Typography>
                  <Typography
                    sx={{
                      color: statement.status === "failed" ? "#E2664B" : "#C9A24B",
                      fontSize: 12,
                      mt: 0.2,
                    }}
                  >
                    {statement.status === "failed" && statement.error
                      ? statement.error
                      : statement.importedTransactions
                        ? t.statements.importedCount(statement.importedTransactions)
                        : statement.status === "uploaded"
                          ? t.statements.savedForAi
                          : translateStatus(statement.status)}
                  </Typography>
                </Box>
              </Box>

              <Box
                sx={{
                  px: 1.25,
                  py: 0.45,
                  borderRadius: 99,
                  backgroundColor:
                    statement.status === "failed"
                      ? "rgba(226, 102, 75, 0.14)"
                      : statement.status === "queued" ||
                          statement.status === "processing"
                        ? "rgba(201, 162, 75, 0.14)"
                        : "rgba(111, 191, 139, 0.12)",
                  border:
                    statement.status === "failed"
                      ? "1px solid rgba(226, 102, 75, 0.35)"
                      : statement.status === "queued" ||
                          statement.status === "processing"
                        ? "1px solid rgba(201, 162, 75, 0.35)"
                        : "1px solid rgba(111, 191, 139, 0.3)",
                  color:
                    statement.status === "failed"
                      ? "#E2664B"
                      : statement.status === "queued" ||
                          statement.status === "processing"
                        ? "#C9A24B"
                        : "#6FBF8B",
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                {statement.status === "queued" ||
                statement.status === "processing"
                  ? `${translateStatus(statement.status)} (${statement.progress}%)`
                  : translateStatus(statement.status)}
              </Box>
            </Box>
          ))
        ) : (
          <Box
            sx={{
              p: 4,
              textAlign: "center",
              borderRadius: "12px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <Typography sx={{ color: "var(--text)", fontFamily: "Georgia, serif", fontSize: 17 }}>
              {t.statements.emptyTitle}
            </Typography>
            <Typography sx={{ mt: 0.5, color: "var(--text-mute)", fontSize: 13.5 }}>
              {t.statements.emptySubtitle}
            </Typography>
          </Box>
        )}
      </Box>
    </AppPage>
  );
}
