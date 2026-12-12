"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { safeNext } from "@/lib/auth";
import { errorMessage } from "@/lib/i18n/errors";
import { en } from "@/lib/i18n/en";

export function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const [challenge, setChallenge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "X-DocuHive-CSRF": "1" },
        body: JSON.stringify({
          username: form.get("username"),
          password: form.get("password"),
          code: form.get("code"),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (
          body.error?.code === "factor_required" ||
          body.error?.code === "factor_invalid"
        ) {
          setChallenge(true);
          setError(
            body.error.code === "factor_required"
              ? ""
              : "That code is invalid or already used. Try a fresh code.",
          );
          return;
        }
        setError(
          response.status === 503 && body.error?.message
            ? body.error.message
            : response.status === 401
              ? "Username or password is incorrect."
              : errorMessage(body.error?.code),
        );
        return;
      }
      router.replace(safeNext(search.get("next")));
      router.refresh();
    } catch {
      setError(errorMessage("api_unavailable"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {search.get("changed") && (
        <p role="status" className="text-sm text-success">
          Password changed. Sign in with the new password; your API tokens were
          revoked, so create new ones under Settings.
        </p>
      )}
      <div>
        <label htmlFor="username" className="mb-1.5 block text-sm font-medium">
          {en.username}
        </label>
        <Input
          id="username"
          name="username"
          onChange={() => setChallenge(false)}
          autoComplete="username"
          required
          maxLength={100}
        />
      </div>
      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-medium">
          {en.password}
        </label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={1024}
        />
      </div>
      {challenge && (
        <div>
          <label htmlFor="code" className="mb-1.5 block text-sm font-medium">
            Authenticator or recovery code
          </label>
          <Input
            autoFocus
            id="code"
            name="code"
            autoComplete="one-time-code"
            required
            maxLength={64}
            aria-describedby="code-help"
          />
          <p id="code-help" className="mt-1 text-sm text-text-muted">
            Enter the current six-digit code from your app or one of your saved
            recovery codes.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Signing in…" : en.signIn}
      </Button>
    </form>
  );
}
