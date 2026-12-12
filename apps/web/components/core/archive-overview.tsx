"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Files,
  FolderOpen,
  LoaderCircle,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import type { components } from "@/lib/api/schema";
import { Card, Skeleton, useApi } from "@/components/intel/common";
import { Button } from "@/components/ui/button";

type Overview = components["schemas"]["ArchiveOverview"];

function Activity({ daily }: Pick<Overview, "daily">) {
  const peak = Math.max(...daily.map((d) => d.count), 1);
  const total = daily.reduce((sum, d) => sum + d.count, 0);
  return (
    <figure>
      <figcaption className="text-sm text-text-muted">
        <span className="tabular font-semibold text-text">
          {total.toLocaleString()}
        </span>{" "}
        added in the last 7 days
      </figcaption>
      <ol className="mt-6 grid grid-cols-7 border-b border-border pb-4 text-center text-xs text-text-muted">
        {daily.map(({ day, count }) => {
          const date = new Date(day + "T12:00:00");
          return (
            <li key={day} className="flex flex-col items-center gap-1">
              <span className="tabular font-medium text-text">
                {count.toLocaleString()}
              </span>
              <div
                className="flex h-24 w-2/3 max-w-8 items-end overflow-hidden rounded bg-surface-2"
                aria-hidden="true"
              >
                <div
                  className="w-full rounded bg-gradient-to-t from-primary to-[var(--art-sky)]"
                  style={{
                    height: count ? `max(2px, ${(100 * count) / peak}%)` : 0,
                  }}
                />
              </div>
              <time
                dateTime={day}
                aria-label={date.toLocaleDateString(undefined, {
                  dateStyle: "full",
                })}
              >
                {date.toLocaleDateString("en", { weekday: "short" })}
              </time>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

function Recent({ recent }: Pick<Overview, "recent">) {
  return (
    <Card
      title="Recently added"
      actions={
        <Link
          href="/documents"
          className="inline-flex min-h-control items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          View all <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      }
    >
      {recent.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
          <FolderOpen aria-hidden="true" className="size-5 text-primary" />
          <p>No stored documents yet.</p>
          <p className="max-w-xs text-sm text-text-muted">
            Your most recent files will appear here once they finish processing.
          </p>
          <Link
            href="/upload"
            className="font-medium text-primary hover:underline"
          >
            Choose a file
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {recent.map((doc) => (
            <li key={doc.id}>
              <Link
                href={`/documents/${doc.id}`}
                className="group -mx-2 flex items-center gap-3 rounded px-2 py-3 hover:bg-surface-2"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded bg-[var(--primary-tint)] text-primary">
                  <FileText
                    className="size-5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate font-medium group-hover:underline"
                    title={doc.title ?? undefined}
                  >
                    {doc.title || "Untitled document"}
                  </span>
                  <span className="flex gap-2 text-xs text-text-muted">
                    {doc.correspondent && (
                      <>
                        <span className="truncate">{doc.correspondent}</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <time className="tabular shrink-0" dateTime={doc.added_at}>
                      {new Date(doc.added_at).toLocaleDateString(undefined, {
                        dateStyle: "medium",
                      })}
                    </time>
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-text-muted"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ArchiveOverview() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { data, error, reload, loading } = useApi<Overview>(
    `/api/documents/overview?timezone=${encodeURIComponent(zone)}`,
  );
  useEffect(() => {
    if (loading || error) return;
    const timer = setTimeout(reload, data?.processing ? 5000 : 60000);
    return () => clearTimeout(timer);
  }, [data, error, loading, reload]);

  if (error)
    return (
      <Card>
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <TriangleAlert className="size-4 text-danger" aria-hidden="true" />
          Couldn’t load your archive overview.
          <Button variant="secondary" onClick={reload}>
            Retry
          </Button>
        </div>
      </Card>
    );
  const stats = [
    {
      label: "Stored",
      value: data?.stored,
      icon: Files,
      href: "/documents",
      color: "text-primary",
    },
    {
      label: "Processing",
      value: data?.processing,
      icon: LoaderCircle,
      href: "/documents",
      color: data?.processing ? "animate-spin text-info" : "text-text-muted",
    },
    {
      label: "Quarantine",
      value: data?.quarantined,
      icon: ShieldAlert,
      href: "/quarantine",
      color: data?.quarantined ? "text-danger" : "text-text-muted",
    },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Archive activity">
        {data ? (
          <>
            <Activity daily={data.daily} />
            <div className="mt-4 grid grid-cols-3 divide-x divide-border">
              {stats.map(({ label, value, icon: Icon, href, color }) => (
                <Link
                  href={href}
                  key={label}
                  className="flex flex-col items-center gap-1 rounded py-1 hover:bg-surface-2"
                >
                  <span
                    className={`flex items-center gap-1 text-xs ${label === "Quarantine" && value ? "font-medium text-danger" : "text-text-muted"}`}
                  >
                    <Icon className={`size-4 ${color}`} aria-hidden="true" />
                    {label}
                  </span>
                  <span className="tabular text-lg font-semibold">
                    {value?.toLocaleString()}
                  </span>
                </Link>
              ))}
            </div>
          </>
        ) : (
          <Skeleton rows={6} />
        )}
      </Card>
      {data ? (
        <Recent recent={data.recent} />
      ) : (
        <Card title="Recently added">
          <Skeleton rows={6} />
        </Card>
      )}
    </div>
  );
}
