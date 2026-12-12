import { Suspense } from "react";
import { ArchiveArt, HiveMark } from "@/components/core/archive-art";
import { LoginForm } from "@/components/core/login-form";

export default function Login() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-4 md:p-6">
      <section
        className="overflow-hidden rounded-card border border-border bg-surface"
        aria-label="Sign in"
      >
        <div className="archive-banner relative flex items-center gap-2 border-b border-border px-6 py-10 text-lg font-semibold">
          <HiveMark /> DocuHive
          <ArchiveArt className="absolute right-0 w-1/2 text-primary" />
        </div>
        <div className="p-6">
          <h1 className="text-xl font-semibold">Sign in to DocuHive</h1>
          <p className="mb-6 mt-1 text-sm text-text-muted">
            Your documents, on your storage.
          </p>
          <Suspense
            fallback={<p className="text-text-muted">Loading sign in…</p>}
          >
            <LoginForm />
          </Suspense>
        </div>
      </section>
      <p className="mt-4 text-center text-xs text-text-muted">
        Need access? Ask your archive administrator for an account.
      </p>
    </main>
  );
}
