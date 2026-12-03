"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  CATEGORY_TRANSLATIONS,
  STATUS_TRANSLATIONS,
  translations,
  type Locale,
  type TranslationDictionary,
} from "./translations";

const STORAGE_KEY = "financeos_locale";
const LOCALE_EVENT = "financeos-locale-change";

interface LanguageContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: TranslationDictionary;
  translateCategory: (categoryName: string) => string;
  translateStatus: (status: string) => string;
  formatDate: (
    value: string | Date,
    options?: Intl.DateTimeFormatOptions
  ) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readClientLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "fr") return stored;
    const cookieMatch = document.cookie.match(/(?:^|;\s*)NEXT_LOCALE=(en|fr)/);
    if (cookieMatch?.[1] === "en" || cookieMatch?.[1] === "fr") {
      return cookieMatch[1];
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return "en";
}

function subscribeLocale(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onStoreChange();
  window.addEventListener("storage", handler);
  window.addEventListener(LOCALE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(LOCALE_EVENT, handler);
  };
}

function getServerLocale(): Locale {
  return "en";
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const locale = useSyncExternalStore(
    subscribeLocale,
    readClientLocale,
    getServerLocale
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
        document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=31536000; SameSite=Lax`;
        document.documentElement.lang = next;
        window.dispatchEvent(new Event(LOCALE_EVENT));
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const translateCategory = useCallback(
    (categoryName: string) => {
      const trimmed = categoryName.trim();
      const dict = CATEGORY_TRANSLATIONS[locale];
      if (dict[trimmed]) return dict[trimmed];
      const matchKey = Object.keys(dict).find(
        (key) => key.toLowerCase() === trimmed.toLowerCase()
      );
      return matchKey ? dict[matchKey] : trimmed;
    },
    [locale]
  );

  const translateStatus = useCallback(
    (status: string) => {
      const normalized = status.trim().toLowerCase();
      return STATUS_TRANSLATIONS[locale][normalized] ?? status;
    },
    [locale]
  );

  const formatDate = useCallback(
    (value: string | Date, options?: Intl.DateTimeFormatOptions) => {
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      const intlLocale = locale === "fr" ? "fr-FR" : "en-US";
      return date.toLocaleDateString(
        intlLocale,
        options ?? { month: "short", day: "numeric", year: "numeric" }
      );
    },
    [locale]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      setLocale,
      t: translations[locale],
      translateCategory,
      translateStatus,
      formatDate,
    }),
    [locale, setLocale, translateCategory, translateStatus, formatDate]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return ctx;
}
