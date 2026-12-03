import type { Locale } from "@/i18n/translations";

export function formatAmount(amount: number, locale: Locale = "en"): string {
  const sign = amount >= 0 ? "+" : "-";
  const abs = Number(Math.abs(amount).toFixed(2));
  const intlLocale = locale === "fr" ? "fr-FR" : "en-US";
  return `${sign}${abs.toLocaleString(intlLocale)} FCFA`;
}

export function formatAbsAmount(amount: number, locale: Locale = "en"): string {
  const abs = Number(Math.abs(amount).toFixed(2));
  const intlLocale = locale === "fr" ? "fr-FR" : "en-US";
  return `${abs.toLocaleString(intlLocale)} FCFA`;
}
