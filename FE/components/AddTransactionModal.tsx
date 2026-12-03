"use client";

import { useState } from "react";
import dayjs from "dayjs";
import Box from "@mui/material/Box";
import FormControl from "@mui/material/FormControl";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useCreateTransactionMutation } from "@/services/transactions";
import { useLanguage } from "@/i18n/LanguageContext";
import CommonModal from "./CommonModal";

const categories = ["Dining", "Shopping", "Bills", "Income", "Investing"] as const;

type AddTransactionModalProps = {
  open: boolean;
  onClose: () => void;
};

const fieldSx = {
  "& .MuiOutlinedInput-root": {
    color: "#EDEEF2",
    backgroundColor: "#10141D",
    borderRadius: "8px",
    "& fieldset": { borderColor: "#2A3140" },
    "&:hover fieldset": { borderColor: "#485267" },
    "&.Mui-focused fieldset": { borderColor: "#C9A24B" },
  },
  "& .MuiInputBase-input::placeholder": {
    color: "#697188",
    opacity: 1,
  },
};

export default function AddTransactionModal({ open, onClose }: AddTransactionModalProps) {
  const { t, translateCategory } = useLanguage();
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("2500");
  const [category, setCategory] = useState<(typeof categories)[number]>("Dining");
  const [date, setDate] = useState(dayjs().format("YYYY-MM-DD"));
  const [error, setError] = useState<string | null>(null);
  const { mutate: createTransactionMutation, isPending: isSubmitting } =
    useCreateTransactionMutation();

  const handleSubmit = () => {
    if (!merchant.trim()) {
      setError(t.transactionModal.errorMerchantRequired);
      return;
    }

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError(t.transactionModal.errorAmountPositive);
      return;
    }

    const isIncome = category === "Income";
    const signedAmount = isIncome ? Math.abs(numericAmount) : -Math.abs(numericAmount);

    setError(null);

    createTransactionMutation(
      {
        account_id: null,
        category_id: null,
        category_name: category,
        merchant: merchant.trim(),
        description: null,
        amount: signedAmount,
        transaction_type: isIncome ? "income" : "expense",
        transaction_date: dayjs(`${date}T12:00:00`).toISOString(),
        status: "posted",
        source: "manual",
        notes: "",
        tag_ids: [],
      },
      {
        onSuccess: () => {
          setMerchant("");
          setAmount("2500");
          setCategory("Dining");
          setDate(dayjs().format("YYYY-MM-DD"));
          onClose();
        },
        onError: (submitError) => {
          const message =
            submitError instanceof Error
              ? submitError.message
              : t.transactionModal.errorCreateFallback;
          setError(message);
        },
      }
    );
  };

  return (
    <CommonModal
      open={open}
      onClose={onClose}
      title={t.transactionModal.title}
      onConfirm={handleSubmit}
      confirmText={
        isSubmitting ? t.transactionModal.savingButton : t.transactionModal.saveButton
      }
      cancelText={t.common.cancel}
      maxWidth="sm"
      disableConfirm={isSubmitting}
    >
      <Box sx={{ display: "grid", gap: 2, pt: 1, pb: 0.5 }}>
        <Box>
          <Typography sx={{ fontSize: 13, fontWeight: 500, color: "#AAB2C4", mb: 0.75 }}>
            {t.transactionModal.merchantLabel}
          </Typography>
          <TextField
            fullWidth
            size="small"
            value={merchant}
            onChange={(event) => setMerchant(event.target.value)}
            placeholder={t.transactionModal.merchantPlaceholder}
            variant="outlined"
            sx={fieldSx}
          />
        </Box>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
            gap: 2,
          }}
        >
          <Box>
            <Typography sx={{ fontSize: 13, fontWeight: 500, color: "#AAB2C4", mb: 0.75 }}>
              {t.transactionModal.amountLabel}
            </Typography>
            <TextField
              fullWidth
              size="small"
              type="number"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              variant="outlined"
              sx={fieldSx}
            />
          </Box>

          <Box>
            <Typography sx={{ fontSize: 13, fontWeight: 500, color: "#AAB2C4", mb: 0.75 }}>
              {t.transactionModal.categoryLabel}
            </Typography>
            <FormControl fullWidth size="small">
              <Select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as (typeof categories)[number])
                }
                displayEmpty
                sx={{
                  color: "#EDEEF2",
                  backgroundColor: "#10141D",
                  borderRadius: "8px",
                  ".MuiOutlinedInput-notchedOutline": { borderColor: "#2A3140" },
                  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: "#485267" },
                  "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                    borderColor: "#C9A24B",
                  },
                  ".MuiSvgIcon-root": { color: "#8B93A5" },
                }}
              >
                {categories.map((item) => (
                  <MenuItem key={item} value={item}>
                    {translateCategory(item)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
        </Box>

        <Box>
          <Typography sx={{ fontSize: 13, fontWeight: 500, color: "#AAB2C4", mb: 0.75 }}>
            {t.transactionModal.dateLabel}
          </Typography>
          <TextField
            fullWidth
            size="small"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            variant="outlined"
            sx={fieldSx}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Box>

        {error ? (
          <Typography role="alert" sx={{ color: "#E2664B", fontSize: 13, fontWeight: 500 }}>
            {error}
          </Typography>
        ) : null}
      </Box>
    </CommonModal>
  );
}
