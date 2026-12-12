"use client";

import { useState } from "react";
import { StickyNote } from "lucide-react";
import {
  api,
  Card,
  ErrorBox,
  Skeleton,
  useApi,
} from "@/components/intel/common";
import { Button } from "@/components/ui/button";
import type { components } from "@/lib/api/schema";
import { control } from "@/lib/ui/control";

type Note = components["schemas"]["NoteView"];

export function DocumentNotes({
  id,
  editable,
  onChange,
}: {
  id: string;
  editable: boolean;
  onChange: () => void;
}) {
  const path = "/api/documents/" + id + "/notes";
  const notes = useApi<Note[]>(path);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(remove?: number) {
    if (remove && !window.confirm("Delete this note? This cannot be undone."))
      return;
    setBusy(true);
    setError("");
    setNotice("");
    const target = remove ?? editing;
    try {
      await api(target ? path + "/" + target : path, {
        method: remove ? "DELETE" : editing ? "PATCH" : "POST",
        json: remove ? undefined : { body: text },
      });
      setNotice(
        remove ? "Note deleted." : editing ? "Note updated." : "Note added.",
      );
      if (!remove) {
        setText("");
        setEditing(null);
      }
      notes.reload();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Notes">
      <div id="notes" className="scroll-mt-16 space-y-3">
        {editable && (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className="block text-sm font-medium" htmlFor="note-body">
              {editing ? "Edit note" : "New note"}
            </label>
            <textarea
              className={control + " min-h-24 py-2"}
              id="note-body"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              required
              disabled={busy}
              aria-describedby="note-sharing"
            />
            <p className="text-xs text-text-muted" id="note-sharing">
              Anyone who can open this document in the archive can read and
              search its notes.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || !text.trim()}>
                <StickyNote aria-hidden="true" />
                {editing ? "Save note" : "Add note"}
              </Button>
              {editing && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setEditing(null);
                    setText("");
                    setError("");
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-success">
            {notice}
          </p>
        )}
        {notes.error ? (
          <ErrorBox error={notes.error} onRetry={notes.reload} />
        ) : notes.loading ? (
          <Skeleton rows={2} />
        ) : !notes.data?.length ? (
          <p className="text-sm text-text-muted">No notes yet.</p>
        ) : (
          <ol className="divide-y divide-border">
            {notes.data.map((note) => (
              <li key={note.id} className="space-y-2 py-3 text-sm">
                <time
                  className="text-xs text-text-muted"
                  dateTime={note.created_at}
                >
                  {new Date(note.created_at).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {note.body}
                </p>
                {editable && !editing && (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !!text}
                      onClick={() => {
                        setText(note.body);
                        setEditing(note.id);
                        setNotice("");
                        document.getElementById("note-body")?.focus();
                      }}
                    >
                      Edit note
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void save(note.id)}
                    >
                      Delete note
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}
