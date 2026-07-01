"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiPost, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface LoginResult {
  accessToken: string;
  user: { id: string; fullName: string; role: string };
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    apiPost<LoginResult>("/auth/login", { email: email.trim(), password })
      .then(() => {
        const next = params.get("next");
        router.replace(next && next.startsWith("/") ? next : "/dashboard");
      })
      .catch((err: unknown) => {
        setSubmitting(false);
        setError(
          err instanceof ApiError ? err.message : "Не удалось выполнить вход",
        );
      });
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface-muted p-4 sm:p-8">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-navy text-lg font-bold text-white">
            P
          </span>
          <h1 className="mt-4 text-xl font-semibold text-brand-navy">Вход в систему</h1>
          <p className="mt-1 text-sm text-brand-slate">
            Демонстрационная MES-система PROCASTING
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <Input
            label="Email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="director@procasting.kz"
          />
          <Input
            label="Пароль"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            error={error ?? undefined}
          />
          <Button type="submit" loading={submitting} className="w-full">
            {submitting ? "Вход…" : "Войти"}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-400">
          Демо-доступ: director@procasting.kz / <span className="font-medium">procasting123</span>
        </p>
      </div>
    </main>
  );
}
