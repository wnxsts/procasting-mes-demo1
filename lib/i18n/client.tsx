"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { t as translate, type Locale, type TranslationKey } from "./index";

/**
 * Client-side i18n. Holds the active locale in React state + localStorage and
 * exposes a `t()` bound to it. Use ONLY inside React components (lesson #23:
 * never call t() in module-level constants/object keys/default params).
 */

const STORAGE_KEY = "caspiy.locale";
const LOCALES: Locale[] = ["ru", "kz", "en"];

interface LocaleCtx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: TranslationKey) => string;
  locales: Locale[];
}

const Ctx = createContext<LocaleCtx | null>(null);

function readInitialLocale(): Locale {
  if (typeof window === "undefined") return "ru";
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return saved && (LOCALES as string[]).includes(saved)
    ? (saved as Locale)
    : "ru";
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  // Lazy initializer reads localStorage once — no setState-in-effect needed.
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, l);
    }
  }, []);

  const t = useCallback((key: TranslationKey) => translate(key, locale), [locale]);

  const value = useMemo<LocaleCtx>(
    () => ({ locale, setLocale, t, locales: LOCALES }),
    [locale, setLocale, t],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocale(): LocaleCtx {
  const ctx = useContext(Ctx);
  if (!ctx) {
    throw new Error("useLocale must be used within <LocaleProvider>");
  }
  return ctx;
}

/** Convenience hook returning just the bound translator. */
export function useT(): (key: TranslationKey) => string {
  return useLocale().t;
}
