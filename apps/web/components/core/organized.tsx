"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { HardDrive, ShieldCheck, RefreshCw, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Badge,
  Empty,
  ErrorBox,
  Skeleton,
  formatDate,
  useApi,
} from "@/components/intel/common";
import type { components } from "@/lib/api/schema";
import { control } from "@/lib/ui/control";

export function BackupBadge({
  covered,
  target,
}: {
  covered?: boolean | null;
  target?: string | null;
}) {
  if (!target || covered == null)
    return <span className="text-xs text-text-muted">Backup unverified</span>;
  return covered ? (
    <Badge tone="ok" icon={ShieldCheck}>
      Local + {target}
    </Badge>
  ) : (
    <Badge tone="warn" icon={HardDrive}>
      Local only
    </Badge>
  );
}

const defaults = {
  issuer: "",
  month: "",
  tag: "",
  storage: "all",
  group: "issuer",
};
const size = 50;
function monthLabel(value: string) {
  return new Date(value + "-01T12:00:00Z").toLocaleDateString("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function Organized({
  kind,
  labels,
}: {
  kind: "all" | "invoices" | "pdf";
  labels: Record<string, string>;
}) {
  const [filters, setFilters] = useState({
    ...defaults,
    group: kind === "invoices" ? "issuer" : "month",
  });
  const [offset, setOffset] = useState(0);
  const query = new URLSearchParams({
    ...filters,
    kind,
    offset: String(offset),
    limit: String(size),
  });
  const { data, loading, error, reload } = useApi<
    components["schemas"]["Collection"]
  >("/api/documents/organized?" + query);
  function select(
    key: keyof typeof filters,
    label: string,
    options: [string, string][],
  ) {
    return (
      <label className="min-w-0 space-y-1">
        <span className="text-xs font-medium text-text-muted">{label}</span>
        <select
          aria-label={label}
          className={control}
          value={filters[key]}
          onChange={(event) => {
            setFilters({ ...filters, [key]: event.target.value });
            setOffset(0);
          }}
        >
          {options.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const byIssuer = filters.group === "issuer";
  const groupOf = (item: components["schemas"]["Entry"]) =>
    byIssuer
      ? item.issuer || "Issuer unknown"
      : monthLabel(item.day.slice(0, 7));
  return (
    <section className="space-y-4" aria-label="Organized documents">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {select("group", "Group by", [
          ["issuer", "Issuer · A to Z"],
          ["month", "Month · newest first"],
        ])}
        {select("issuer", "Issuer", [
          ["", "All issuers"],
          ...(data?.issuers || []).map((s): [string, string] => [s, s]),
        ])}
        {select("month", "Month", [
          ["", "All months"],
          ...(data?.months || []).map((s): [string, string] => [
            s,
            monthLabel(s),
          ]),
        ])}
        {select("tag", "Tag", [
          ["", "All tags"],
          ...(data?.tags || []).map((s): [string, string] => [s, s]),
        ])}
        {select("storage", "Backup", [
          ["all", "All documents"],
          ...(data?.target
            ? ([
                ["local", "Local only"],
                ["backed_up", "Local + " + data.target],
              ] as [string, string][])
            : []),
        ])}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted">
        <p role="status">
          {data?.verified_at
            ? data.target +
              " originals verified " +
              new Date(data.verified_at).toLocaleString()
            : "No verified backup inventory yet."}
        </p>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setFilters({ ...defaults, group: filters.group });
              setOffset(0);
            }}
          >
            Clear filters
          </Button>
          <Button variant="secondary" onClick={reload}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>
      {error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : loading || !data ? (
        <Skeleton rows={5} />
      ) : !data.total ? (
        <Empty
          icon={FileText}
          text="No matching documents. Try another month or check pending suggestions in Review."
        />
      ) : (
        <>
          <p className="text-sm text-text-muted">
            {data.total} {data.total === 1 ? "document" : "documents"} ·{" "}
            <Link href="/review" className="text-primary underline">
              Review suggestions
            </Link>
          </p>
          {data.items.map((item, i) => {
            const heading = groupOf(item);
            return (
              <Fragment key={item.id}>
                {(!i || groupOf(data.items[i - 1]) !== heading) && (
                  <h2 className="break-words border-b border-border pb-2 pt-2 text-md font-semibold">
                    {heading}
                  </h2>
                )}
                <article className="grid min-w-0 gap-2 rounded-card border border-border bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0 space-y-1">
                    <Link
                      className="break-words font-medium text-primary hover:underline"
                      href={"/documents/" + item.id}
                    >
                      {item.title}
                    </Link>
                    <p className="break-words text-sm text-text-muted">
                      {!byIssuer && (item.issuer || "Issuer unknown") + " · "}
                      {item.document_type &&
                        (labels[item.document_type] || item.document_type) +
                          " · "}
                      {kind === "invoices" &&
                        item.document_type !== "invoice" &&
                        "Invoice heading in document · "}
                      {formatDate(item.day)}
                      {item.upload_date ? " (upload date)" : ""}
                    </p>
                    {item.excerpt && (
                      <p className="line-clamp-2 break-words text-sm">
                        {item.excerpt}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {item.tags.map((tag) => (
                        <span
                          className="max-w-full break-words rounded bg-surface-2 px-2 py-1 text-xs"
                          key={tag}
                        >
                          {tag}
                        </span>
                      ))}
                      {item.suggested.length > 0 && (
                        <span className="text-xs text-text-muted">
                          Suggested ·{" "}
                          {item.suggested
                            .map((f) =>
                              f === "correspondent"
                                ? "issuer"
                                : f.replaceAll("_", " "),
                            )
                            .join(", ")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <BackupBadge
                      covered={item.backed_up}
                      target={data.target}
                    />
                  </div>
                </article>
              </Fragment>
            );
          })}
          {data.total > size && (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="secondary"
                disabled={!offset}
                onClick={() => setOffset(offset - size)}
              >
                Previous
              </Button>
              <span>
                {offset + 1}–{offset + data.items.length} of {data.total}
              </span>
              <Button
                variant="secondary"
                disabled={offset + size >= data.total}
                onClick={() => setOffset(offset + size)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
