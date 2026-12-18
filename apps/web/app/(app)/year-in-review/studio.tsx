"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Presentation,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react";
import mascotArt from "../../../public/mr-d-art-7@2x.webp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { control, checkbox } from "@/lib/ui/control";
import { Page, PageHeader, useApi } from "@/components/intel/common";
import {
  events,
  saveDeck,
  slides,
  styles,
  type Kind,
  type Moment,
  type Review,
} from "./slides";

const card =
  "min-w-0 space-y-4 rounded-card border border-border bg-surface p-4";
const hint = "text-sm text-text-muted";

export function Studio() {
  const current = new Date().getFullYear();
  const [year, setYear] = useState(current);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { loading, error, data, reload } = useApi<Review>(
    `/api/documents/year-in-review?year=${year}&timezone=${encodeURIComponent(zone)}`,
  );
  return (
    <Page>
      <PageHeader
        title="Year in review"
        description="Look back at your year through the documents you kept."
        actions={
          <label className="flex items-center gap-2 text-sm font-medium">
            Year
            <select
              className={control}
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {Array.from({ length: current - 1899 }, (_, i) => (
                <option key={i}>{current - i}</option>
              ))}
            </select>
          </label>
        }
      />
      {data?.year === year && (!error || error.status >= 500) ? (
        <Editor
          key={year}
          data={data}
          refreshing={loading}
          refreshError={!!error}
          refresh={reload}
        />
      ) : loading ? (
        <div
          role="status"
          className="aspect-video max-w-3xl rounded-card bg-surface p-4"
        >
          Gathering your documents…
        </div>
      ) : (
        <div className={card}>
          <p role="alert" className="flex items-center gap-2">
            <TriangleAlert aria-hidden className="size-5" />
            {error?.status === 401
              ? "Sign in again to see your year."
              : "We couldn’t load your year. Check your connection and try again."}
          </p>
          {error?.status === 401 ? (
            <Button asChild>
              <Link href="/login">Sign in</Link>
            </Button>
          ) : (
            <Button onClick={reload}>Retry</Button>
          )}
        </div>
      )}
    </Page>
  );
}

function Editor({
  data,
  refreshing,
  refreshError,
  refresh,
}: {
  data: Review;
  refreshing: boolean;
  refreshError: boolean;
  refresh: () => void;
}) {
  const [approved, setApproved] = useState<Partial<Record<Kind, boolean>>>({});
  const [wording, setWording] = useState<Partial<Record<Kind, string>>>({});
  const [notes, setNotes] = useState("");
  const [mascot, setMascot] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const total = data.monthly.reduce((n, count) => n + count, 0);
  const kinds = (Object.keys(events) as Kind[]).filter(
    (kind) => data.suggestions[kind]?.length,
  );
  const highlights = notes
    .split("\n")
    .map((line) => line.trim().replace(/^[-*•]\s*/, ""))
    .filter(Boolean);
  const invalid =
    highlights.length > 5 || highlights.some((line) => line.length > 80);
  const moments: Moment[] = kinds
    .filter((k) => approved[k])
    .map((kind) => ({
      kind,
      text: wording[kind]?.trim() || events[kind].text,
    }));
  if (!invalid) moments.push(...highlights.map((text) => ({ text })));
  const pages = slides(data, moments, mascot);
  const disabled =
    invalid || refreshing || loading || (!total && !moments.length);
  const active = Math.min(index, pages.length - 1);

  async function toggleMascot() {
    setIndex(0);
    setFailed(false);
    if (mascot) {
      setMascot(undefined);
      return;
    }
    setLoading(true);
    try {
      const result = await fetch(mascotArt.src);
      if (!result.ok) throw new Error();
      const reader = new FileReader();
      const blob = await result.blob();
      const url = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      const image = new Image();
      image.src = url;
      await image.decode();
      setMascot(url);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  const navigation = (
    <div className="flex items-center justify-center gap-3">
      <Button
        size="icon"
        variant="secondary"
        aria-label="Previous slide"
        disabled={!active}
        onClick={() => setIndex(active - 1)}
      >
        <ChevronLeft aria-hidden />
      </Button>
      <span aria-live="polite" className="tabular text-sm">
        Slide {active + 1} of {pages.length}
      </span>
      <Button
        size="icon"
        variant="secondary"
        aria-label="Next slide"
        disabled={active === pages.length - 1}
        onClick={() => setIndex(active + 1)}
      >
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.7fr_1fr]">
      <style>{styles}</style>
      <div className={card + " lg:sticky lg:top-4"}>
        <div className="overflow-hidden rounded" ref={deck}>
          {pages.map((page, i) => (
            <div key={i} hidden={i !== active}>
              {page}
            </div>
          ))}
        </div>
        {navigation}
        <div className="flex flex-wrap gap-2">
          <Button
            className="max-md:h-control-lg"
            disabled={disabled}
            onClick={() => {
              setIndex(0);
              dialog.current?.showModal();
            }}
          >
            <Presentation aria-hidden />
            Present
          </Button>
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => saveDeck(deck.current!, data.year)}
          >
            <Download aria-hidden />
            Download slides
          </Button>
          <Button variant="secondary" disabled={refreshing} onClick={refresh}>
            <RefreshCw
              aria-hidden
              className={refreshing ? "motion-safe:animate-spin" : ""}
            />
            {refreshing ? "Refreshing…" : "Refresh review"}
          </Button>
        </div>
        {refreshError && !refreshing && (
          <p role="alert" className="text-sm text-danger">
            Couldn’t update your review. You’re seeing the last successful
            version. Try Refresh review again.
          </p>
        )}
        <p className={hint}>
          Open the downloaded file in a browser to present offline or print to
          PDF. Only the slides are included.
        </p>
        <div className="border-t border-border pt-4">
          <h2 className="text-md font-semibold">
            Your archive through {data.through}
          </h2>
          {total ? (
            <>
              <p className="mt-2">
                {total} {total === 1 ? "document" : "documents"} · {data.pages}{" "}
                known pages · {data.categories}{" "}
                {data.categories === 1 ? "category" : "categories"}
              </p>
              <p className={hint}>
                Includes shared documents you can see. We use document dates
                {data.undated
                  ? ` and filing dates for ${data.undated} without a date`
                  : ""}
                .{" "}
                {data.counted < total &&
                  `Page counts are available for ${data.counted} of ${total}.`}
              </p>
              {data.undated > 0 && (
                <Link
                  href="/documents?missing=date"
                  target="_blank"
                  rel="noopener"
                  className="mt-2 inline-flex items-center text-sm text-primary-hover underline"
                >
                  Review missing dates across all years
                </Link>
              )}
            </>
          ) : (
            <div className="mt-2 space-y-2">
              <p>
                No stored documents for this year. Pick another year or add your
                own highlights.
              </p>
              <Button variant="secondary" asChild>
                <Link href="/upload">Upload documents</Link>
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className={card}>
        <section className="space-y-2">
          <h2 className="text-md font-semibold">Possible milestones</h2>
          <p className={hint}>
            {kinds.length
              ? "Check the source first. Select only what happened to you, then adjust the words for your slides."
              : "No clear matches in dated documents. Add your own moments below."}
          </p>
          {kinds.map((kind) => (
            <div key={kind} className="min-w-0 border-t border-border py-2">
              <label className="flex min-h-10 items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  className={checkbox}
                  checked={!!approved[kind]}
                  onChange={(e) => {
                    setApproved({ ...approved, [kind]: e.target.checked });
                    setIndex(0);
                  }}
                />
                {events[kind].text}
              </label>
              {approved[kind] && (
                <Input
                  aria-label={`Slide wording for ${events[kind].text}`}
                  maxLength={80}
                  value={wording[kind] ?? events[kind].text}
                  placeholder={events[kind].text}
                  onChange={(e) =>
                    setWording({ ...wording, [kind]: e.target.value })
                  }
                />
              )}
              {data.suggestions[kind].map((source) => (
                <Link
                  key={source.id}
                  href={`/documents/${encodeURIComponent(source.id)}`}
                  target="_blank"
                  rel="noopener"
                  className="flex min-h-10 items-center gap-2 py-1 text-sm text-primary-hover underline"
                >
                  <FileText className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {source.title || "Untitled document"} · {source.day}
                  </span>
                </Link>
              ))}
            </div>
          ))}
        </section>
        <label className="grid gap-1.5 text-sm font-medium">
          Your highlights
          <textarea
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              setIndex(0);
            }}
            placeholder="What else made your year special?"
            aria-invalid={invalid}
            className={control.replace("h-control", "min-h-24 py-2")}
          />
          <span
            className={invalid ? "text-danger" : hint}
            role={invalid ? "alert" : undefined}
          >
            Add up to five lines, each 80 characters or fewer.
          </span>
        </label>
        <label className="flex min-h-10 items-center gap-2">
          <input
            type="checkbox"
            className={checkbox}
            checked={!!mascot}
            disabled={loading}
            onChange={toggleMascot}
          />
          {loading ? "Loading Mr.D…" : "Include Mr.D"}
        </label>
        {failed && (
          <p role="alert">
            Mr.D couldn’t load. Check your connection and try again.
          </p>
        )}
        <p className={hint + " flex items-start gap-2"}>
          <ShieldCheck className="size-5 shrink-0" aria-hidden />
          Local analysis. Edits stay in this tab until you change years or
          leave.
        </p>
      </div>
      <dialog
        ref={dialog}
        aria-label="Year in review presentation"
        className="m-auto w-full max-w-[min(100vw,155vh)] space-y-3 rounded-card bg-surface p-3 text-text backdrop:bg-bg"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setIndex(Math.max(0, active - 1));
          if (e.key === "ArrowRight")
            setIndex(Math.min(pages.length - 1, active + 1));
        }}
      >
        {pages[active]}
        <div className="flex items-center justify-between gap-2">
          {navigation}
          <Button
            variant="secondary"
            size="icon"
            aria-label="End presentation"
            onClick={() => dialog.current?.close()}
          >
            <X aria-hidden />
          </Button>
        </div>
      </dialog>
    </div>
  );
}
