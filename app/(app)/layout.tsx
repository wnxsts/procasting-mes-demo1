import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { LocaleProvider } from "@/lib/i18n/client";
import { ToastProvider } from "@/components/ui";

export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider>
      <ToastProvider>
        <AppShell>{children}</AppShell>
      </ToastProvider>
    </LocaleProvider>
  );
}
