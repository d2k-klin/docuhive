"use client";

import { useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/components/intel/common";
import type { components } from "@/lib/api/schema";

export type UndoIds = Record<string, number>;

export function UndoEdit({
  ids,
  onDone,
}: {
  ids: UndoIds;
  onDone: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const entries = Object.entries(ids);
  if (!entries.length) return null;

  async function undo() {
    setBusy(true);
    setError("");
    let updated = 0,
      skipped = 0;
    try {
      for (let i = 0; i < entries.length; i += 500) {
        const result = await api<components["schemas"]["BulkResult"]>(
          "/api/documents/undo",
          {
            method: "POST",
            json: { undo_ids: Object.fromEntries(entries.slice(i, i + 500)) },
          },
        );
        updated += result.updated;
        skipped += result.skipped.length;
      }
      onDone(
        skipped
          ? "Restored " +
              updated +
              ". Skipped " +
              skipped +
              " because the document changed, is locked or is no longer available."
          : updated === 1
            ? "Change undone."
            : "Restored " + updated + " documents.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={() => void undo()}
      >
        <Undo2 aria-hidden="true" />
        {busy ? "Restoring…" : "Undo"}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
