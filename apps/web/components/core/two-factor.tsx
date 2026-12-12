"use client";

import Image from "next/image";
import { useState } from "react";
import { ShieldCheck, Smartphone } from "lucide-react";
import {
  api,
  Card,
  Field,
  ErrorBox,
  Skeleton,
  useApi,
} from "@/components/intel/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { components } from "@/lib/api/schema";
import { checkbox } from "@/lib/ui/control";

const path = "/api/auth/2fa";
type Setup = components["schemas"]["Setup"];

export function TwoFactor() {
  const status = useApi<components["schemas"]["FactorStatus"]>(path);
  const [open, setOpen] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const enabled = status.data?.enabled;

  function reset() {
    setOpen(false);
    setSetup(null);
    setError("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = form.get("password");
    setBusy(true);
    setError("");
    try {
      if (!enabled && !setup) {
        setSetup(
          await api<Setup>(path + "/setup", {
            method: "POST",
            json: { password },
          }),
        );
      } else {
        await api(path + (enabled ? "/disable" : "/enable"), {
          method: "POST",
          json: { password, code: form.get("code") },
        });
        reset();
        status.reload();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Two-factor authentication">
      {status.error ? (
        <ErrorBox error={status.error} onRetry={status.reload} />
      ) : status.loading || !status.data ? (
        <Skeleton rows={2} />
      ) : (
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-3" role="status">
            {enabled ? (
              <ShieldCheck
                className="size-5 shrink-0 text-success"
                aria-hidden="true"
              />
            ) : (
              <Smartphone
                className="size-5 shrink-0 text-primary"
                aria-hidden="true"
              />
            )}
            <div>
              <p className="font-medium">{enabled ? "On" : "Off · Optional"}</p>
              <p className="text-text-muted">
                {enabled
                  ? "Sign in with your password and an authenticator code. Recovery codes left: " +
                    status.data.remaining +
                    "."
                  : "Add a six-digit code from an authenticator app when you sign in. You can keep using just your password."}
              </p>
            </div>
          </div>
          {!status.data.available ? (
            <p>
              Ask your administrator to configure the server secret key to make
              setup available.
            </p>
          ) : !open ? (
            <Button variant="secondary" onClick={() => setOpen(true)}>
              {enabled
                ? "Turn off two-factor authentication"
                : "Set up authenticator"}
            </Button>
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              <Field label="Confirm your password">
                <Input
                  type="password"
                  autoComplete="current-password"
                  name="password"
                  required
                  readOnly={!!setup}
                  maxLength={1024}
                />
              </Field>
              {setup && (
                <>
                  <div className="space-y-2">
                    <h3 className="font-semibold">
                      1. Scan with your authenticator app
                    </h3>
                    <p className="text-text-muted">
                      Finish within 10 minutes. Keep this QR code and key
                      private.
                    </p>
                    <Image
                      unoptimized
                      src={setup.qr}
                      width={216}
                      height={216}
                      alt="Authenticator setup QR code"
                      className="max-w-full rounded"
                    />
                    <details>
                      <summary className="cursor-pointer text-primary">
                        Enter a key instead
                      </summary>
                      <code className="mt-2 block select-all break-all rounded bg-surface-2 p-2">
                        {setup.secret}
                      </code>
                    </details>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-semibold">
                      2. Save your recovery codes
                    </h3>
                    <p className="text-text-muted">
                      Keep these somewhere safe, separate from your phone. Each
                      works once if you lose access to your app. You won’t see
                      them again.
                    </p>
                    <ul className="grid gap-1 rounded bg-surface-2 p-3 font-mono text-sm sm:grid-cols-2">
                      {setup.recovery_codes.map((code) => (
                        <li className="break-all" key={code}>
                          {code}
                        </li>
                      ))}
                    </ul>
                    <label className="flex items-center gap-2">
                      <input className={checkbox} type="checkbox" required />I
                      saved my recovery codes
                    </label>
                  </div>
                </>
              )}
              {(setup || enabled) && (
                <Field
                  label={
                    enabled
                      ? "Authenticator or recovery code"
                      : "3. Enter the six-digit code"
                  }
                >
                  <Input
                    name="code"
                    autoComplete="one-time-code"
                    inputMode={enabled ? "text" : "numeric"}
                    maxLength={enabled ? 20 : 6}
                    pattern={enabled ? undefined : "[0-9]{6}"}
                    required
                  />
                </Field>
              )}
              <p className="text-xs text-text-muted">
                Changing this setting signs out your other browsers. API tokens
                stay active.
              </p>
              {error && (
                <p role="alert" className="text-danger">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>
                  {busy
                    ? "Checking…"
                    : enabled
                      ? "Confirm turn off"
                      : setup
                        ? "Enable two-factor authentication"
                        : "Show setup code"}
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  variant="secondary"
                  onClick={reset}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}
