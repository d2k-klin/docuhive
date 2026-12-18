"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  FileScan,
  Tags,
  ListChecks,
  Search,
  Mail,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { Card, useApi, ErrorBox } from "@/components/intel/common";
import type { components } from "@/lib/api/schema";

type Activity = components["schemas"]["ArchiveActivity"];
export type Backfill = {
  id: number;
  account_id: number;
  provider?: string;
  date_from: string;
  date_to: string;
  status: string;
  scanned: number;
  candidates: number;
  imported: number;
  duplicates: number;
  errors: number;
  last_error: string | null;
  work?: Record<string, number>;
};
const stages: Record<string, [string, LucideIcon]> = {
  "ingest.process": ["Reading files and OCR", FileScan],
  "ai.classify": ["Sorting documents", Tags],
  "ai.extract": ["Extracting details", ListChecks],
  "index.embed": ["Updating search", Search],
};
const fmt = (n: number) => n.toLocaleString();
const providers: Record<string, string> = {
  gmail: "Gmail",
  graph: "Outlook",
  imap: "IMAP",
};

function Meter({
  label,
  icon: Icon,
  done,
  total,
  children,
  warning = false,
}: {
  label: string;
  icon: LucideIcon;
  done: number;
  total: number;
  children: ReactNode;
  warning?: boolean;
}) {
  const complete = done === total && total > 0;
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
        <span className="flex min-w-0 items-center gap-2 font-medium">
          <Icon
            className="size-4 shrink-0 text-text-muted"
            aria-hidden="true"
          />
          {label}
        </span>
        {total > 0 && (
          <span className="tabular text-text-muted">
            {fmt(done)} / {fmt(total)}
          </span>
        )}
      </div>
      {total > 0 && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuenow={done}
          aria-valuemax={total}
          aria-valuetext={fmt(done) + " of " + fmt(total)}
          className="h-2 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className={
              "h-full rounded-full transition-[width] " +
              (warning ? "bg-warning" : complete ? "bg-success" : "bg-primary")
            }
            style={{ width: (100 * done) / total + "%" }}
          />
        </div>
      )}
      <p className="tabular text-xs text-text-muted">{children}</p>
    </div>
  );
}

export function checking(b: Backfill) {
  return Boolean(b.work?.pending || b.work?.running);
}

export function MailProgress({ b }: { b: Backfill }) {
  const { done = 0, running = 0, pending = 0, dead = 0 } = b.work || {};
  const total = b.candidates;
  const closed = b.status !== "running";
  const tracked = done + running + pending + dead;
  const label =
    (providers[b.provider || ""] || "Email") +
    " · checked" +
    (!closed ? " so far" : "");
  const phase =
    b.status === "paused"
      ? "Scan paused"
      : b.status === "cancelled"
        ? "Scan cancelled"
        : b.status === "error"
          ? "Scan failed"
          : !closed
            ? checking(b)
              ? running
                ? "Scanning in batches"
                : "Waiting for a worker"
              : "Waiting for the next batch"
            : checking(b)
              ? "Finishing checks"
              : "Scan complete";
  return (
    <Meter
      label={label}
      icon={Mail}
      done={done}
      total={tracked === total ? total : 0}
      warning={Boolean(dead || b.errors)}
    >
      {phase} · {fmt(b.scanned)} messages scanned · {fmt(b.imported)} imported
      {running > 0 && " · " + fmt(running) + " running"}
      {pending > 0 && " · " + fmt(pending) + " queued"}
      {dead > 0 && " · " + fmt(dead) + " stopped"}
      {b.errors > 0 && " · " + fmt(b.errors) + " failed"}
      {b.duplicates > 0 && " · " + fmt(b.duplicates) + " already archived"}
      {b.last_error === "budget" && " · AI budget used up this month"}
      {b.last_error === "needs_reauth" && " · Reconnect your mailbox"}
    </Meter>
  );
}

export function LiveProgress() {
  const work = useApi<Activity>("/api/documents/activity");
  const mail = useApi<{ items: Backfill[] }>("/api/sources/backfills");
  const { reload: refreshWork, loading: loadingWork } = work;
  const { reload: refreshMail, loading: loadingMail } = mail;
  const imports = (mail.data?.items || []).filter(
    (b) => ["running", "paused", "error"].includes(b.status) || checking(b),
  );
  const data = work.data;
  const rows = data?.stages?.filter((s) => stages[s.kind]) || [];
  const active =
    rows.some((s) => s.running || s.queued || s.waiting) ||
    imports.some((b) => b.status === "running" || checking(b));
  useEffect(() => {
    function refresh() {
      if (!document.hidden) {
        if (!loadingMail) refreshMail();
        if (!loadingWork) refreshWork();
      }
    }
    const id = setInterval(refresh, active ? 10000 : 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshMail, refreshWork, loadingMail, loadingWork, active]);
  const backup =
    data?.target && data.verified_at && data.covered != null && data.stored > 0;
  if (!rows.length && !imports.length && !backup && !work.error && !mail.error)
    return null;
  return (
    <Card
      title="Live progress"
      actions={
        <Link
          href="/sources"
          className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
        >
          Manage imports <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      }
    >
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
        {mail.error ? (
          <ErrorBox error={mail.error} onRetry={refreshMail} />
        ) : (
          imports.map((b) => <MailProgress key={b.id} b={b} />)
        )}
        {work.error ? (
          <ErrorBox error={work.error} onRetry={refreshWork} />
        ) : (
          <>
            {Object.entries(stages).map(([kind, [label, icon]]) => {
              const s = rows.find((item) => item.kind === kind);
              if (!s) return null;
              const stats = [
                s.running && fmt(s.running) + " running",
                s.queued && fmt(s.queued) + " queued",
                s.waiting && fmt(s.waiting) + " scheduled for later",
                s.failed && fmt(s.failed) + " failed",
              ].filter(Boolean);
              return (
                <Meter
                  key={kind}
                  label={label}
                  icon={icon}
                  done={s.finished}
                  total={
                    s.finished + s.running + s.queued + s.waiting + s.failed
                  }
                  warning={s.failed > 0}
                >
                  {stats.join(" · ") || "All tasks finished"}
                </Meter>
              );
            })}
            {backup && data && data.covered !== null && data.verified_at && (
              <Meter
                label={data.target + " · verified originals"}
                icon={ShieldCheck}
                done={data.covered}
                total={data.stored}
              >
                {fmt(data.stored - data.covered)} local only · Verified{" "}
                {new Date(data.verified_at).toLocaleString(undefined, {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </Meter>
            )}
          </>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-text-muted">
        <span>
          {imports.length > 0 && "Mail totals grow as new messages are found. "}
          Document tasks include unfinished work and the last 24 hours of
          completed tasks.
        </span>
        <Link className="text-primary hover:underline" href="/review">
          Review suggestions
        </Link>
      </div>
    </Card>
  );
}
