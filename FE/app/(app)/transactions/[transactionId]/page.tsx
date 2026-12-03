"use client";

import { useParams, useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import WestOutlinedIcon from "@mui/icons-material/WestOutlined";
import AppPage from "@/components/AppPage";
import { useTransactionQuery } from "@/services/transactions";
import { formatAmount } from "@/utils/formatAmount";
import { useLanguage } from "@/i18n/LanguageContext";

export default function TransactionDetailPage() {
  const params = useParams<{ transactionId: string }>();
  const router = useRouter();
  const { locale, t, translateCategory, translateStatus, formatDate } = useLanguage();
  const transactionId = Number(params.transactionId);
  const { data: transaction, isLoading, error } = useTransactionQuery(transactionId);

  const backButton = (
    <Button
      startIcon={<WestOutlinedIcon sx={{ fontSize: 16 }} />}
      onClick={() => router.push("/transactions")}
      sx={{
        border: "1px solid var(--border)",
        borderRadius: "8px",
        color: "var(--text)",
        backgroundColor: "var(--surface)",
        px: 1.75,
        textTransform: "none",
        "&:hover": { borderColor: "#8A7239", backgroundColor: "var(--surface-hover)" },
      }}
    >
      {t.transactions.detailBack}
    </Button>
  );

  if (!Number.isInteger(transactionId) || transactionId < 1) {
    return (
      <AppPage title={t.transactions.detailNotFound} action={backButton}>
        <Typography role="alert" sx={{ color: "var(--red)" }}>
          {t.transactions.detailInvalidId}
        </Typography>
      </AppPage>
    );
  }

  if (isLoading) {
    return (
      <AppPage title={t.transactions.detailTitle} action={backButton}>
        <CircularProgress
          size={22}
          sx={{ color: "#C9A24B" }}
          aria-label={t.transactions.loading}
        />
      </AppPage>
    );
  }

  if (error && !transaction) {
    const isNotFound = error.message.toLowerCase().includes("not found");
    return (
      <AppPage
        title={isNotFound ? t.transactions.detailNotFound : t.transactions.detailTitle}
        action={backButton}
      >
        <Typography
          role={isNotFound ? undefined : "alert"}
          sx={{ color: isNotFound ? "var(--text-mute)" : "var(--red)" }}
        >
          {isNotFound ? t.transactions.detailUnavailable : error.message}
        </Typography>
      </AppPage>
    );
  }

  if (!transaction) {
    return (
      <AppPage title={t.transactions.detailNotFound} action={backButton}>
        <Typography sx={{ color: "var(--text-mute)" }}>
          {t.transactions.detailUnavailable}
        </Typography>
      </AppPage>
    );
  }

  const details = [
    [t.transactions.fieldType, translateStatus(transaction.transaction_type)],
    ...(transaction.category_name
      ? [[t.transactions.fieldCategory, translateCategory(transaction.category_name)]]
      : []),
    [
      t.transactions.fieldDate,
      formatDate(transaction.transaction_date, {
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    ],
    [t.transactions.fieldStatus, translateStatus(transaction.status)],
    [t.transactions.fieldSource, translateStatus(transaction.source)],
    ...(transaction.description
      ? [[t.transactions.fieldDescription, transaction.description]]
      : []),
    ...(transaction.notes ? [[t.transactions.fieldNotes, transaction.notes]] : []),
  ];

  return (
    <AppPage
      title={transaction.merchant}
      subtitle={t.transactions.detailSubtitle(transaction.id)}
      action={backButton}
    >
      <Box
        sx={{
          maxWidth: 640,
          p: { xs: 2.5, sm: 3.5 },
          border: "1px solid var(--border)",
          borderRadius: "14px",
          backgroundColor: "var(--surface)",
        }}
      >
        <Typography
          component="p"
          sx={{
            mb: 3,
            color: transaction.amount < 0 ? "var(--red)" : "var(--green)",
            fontFamily: "var(--font-geist-mono), monospace",
            fontWeight: 600,
            fontSize: { xs: 28, sm: 34 },
          }}
        >
          {formatAmount(Number(transaction.amount), locale)}
        </Typography>

        {details.map(([label, value]) => (
          <Box
            key={label}
            sx={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 2,
              py: 1.5,
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <Typography sx={{ color: "var(--text-mute)", fontSize: 13.5 }}>{label}</Typography>
            <Typography
              sx={{ color: "var(--text)", fontSize: 13.5, fontWeight: 500, textAlign: "right" }}
            >
              {value}
            </Typography>
          </Box>
        ))}
      </Box>
    </AppPage>
  );
}
