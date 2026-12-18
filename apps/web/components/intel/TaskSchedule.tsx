"use client";

import * as React from "react";
import { CalendarClock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { control } from "@/lib/ui/control";
import { api, ApiError, ErrorBox, Field, useApi } from "./common";

type Schedule = {
  id: number;
  analysis_id: number | null;
  label: string | null;
  frequency: string;
  next_at: string;
  zone: string;
};

const path = "/api/chat/schedules";

export function TaskSchedule({
  analysisId = null,
}: {
  analysisId?: number | null;
}) {
  const list = useApi<{ items: Schedule[] }>(path);
  const items =
    list.data?.items.filter((s) => s.analysis_id === analysisId) ?? [];
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const action = analysisId ? "Schedule report" : "Schedule reminder";

  async function change(id: number | null, form?: FormData) {
    if (
      id &&
      !window.confirm(
        "Cancel this schedule? Previous results and reminders will stay available.",
      )
    )
      return;
    setError(null);
    setBusy(true);
    try {
      if (form) {
        await api(path, {
          method: "POST",
          json: { ...Object.fromEntries(form), zone, analysis_id: analysisId },
        });
        setOpen(false);
      } else {
        await api(`${path}/${id}`, { method: "DELETE" });
      }
      list.reload();
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-4 space-y-3">
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {items.length > 0 && (
        <ul className="divide-y divide-border" aria-label="Upcoming schedules">
          {items.map((s) => (
            <li
              key={s.id}
              className="flex items-center justify-between gap-2 py-2"
            >
              <div className="min-w-0 break-words">
                <strong className="font-medium">
                  {s.label ?? "Report"} · {s.frequency}
                </strong>
                <p className="text-sm text-text-muted">
                  Next run{" "}
                  {new Date(s.next_at).toLocaleString(undefined, {
                    timeZone: s.zone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  ({s.zone})
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="max-md:size-11"
                aria-label={`Cancel schedule for ${s.label ?? "report"}`}
                disabled={busy}
                onClick={() => change(s.id)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <ErrorBox error={error} />}
      {!open ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          <CalendarClock aria-hidden="true" /> {action}
        </Button>
      ) : (
        <form
          className="space-y-3 rounded border border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void change(null, new FormData(event.currentTarget));
          }}
        >
          {!analysisId && (
            <Field label="Reminder">
              <Input
                required
                maxLength={160}
                name="label"
                placeholder="Renew insurance"
              />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First run" help={zone}>
              <Input
                name="start_local"
                type="datetime-local"
                required
                className="min-w-0"
              />
            </Field>
            <Field label="Repeat">
              <select name="frequency" className={control}>
                <option value="once">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </Field>
          </div>
          <p className="text-sm text-text-muted">
            {analysisId
              ? "Runs this saved question with its current scope and updates the result here."
              : "Appears here when due and goes to your enabled reminder channels."}{" "}
            Missed runs catch up once when DocuHive resumes.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : action}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
