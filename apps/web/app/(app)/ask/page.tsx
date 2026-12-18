"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Lock, MessageSquarePlus, Mic, Send, Square, Trash2, Volume2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  api,
  ApiError,
  ErrorBox,
  formatMoney,
  LocalBadge,
  Page,
  Skeleton,
  useApi,
} from "@/components/intel/common";
import { Markdown } from "@/components/intel/Markdown";
import { control, controlSm } from "@/lib/ui/control";
import { useVoice, VoicePanel } from "./voice";
import { cn } from "@/lib/utils";

type Session = { id: number; title: string | null; filters: { categories?: string[] }; local_only: boolean; route: string | null };
type FactsResult = {
  agg: string;
  rows: { document_id: string; title: string | null; date: string | null; value: string; currency: string | null }[];
  aggregates: { group: string | null; currency: string | null; value: string | number | null; count: number }[];
};
type ToolCall = { name: string; summary: string; result?: FactsResult };
type Message = {
  id?: number;
  role: "user" | "assistant";
  content: string;
  citations: string[];
  tool_calls: ToolCall[];
  flags: { uncited?: boolean; truncated?: boolean; local?: boolean };
  ai_run_id?: number | null;
  titles?: Record<string, string>;
  error?: { code: string; message: string };
};
type Routes = { items: { route: string; local: boolean; default: boolean }[]; local_only_forced: boolean; local_available: boolean };

const SUGGESTIONS = [
  "How much did I spend on electricity in 2025?",
  "Which contracts can I cancel in the next 3 months?",
  "Show my insurance policies and their premiums",
];
const TOOL_LABEL: Record<string, string> = {
  search_documents: "Searched documents",
  read_document: "Read a document",
  query_facts: "Queried facts",
  list_vocabulary: "Looked up categories",
};
const ERROR_COPY: Record<string, string> = {
  budget_exceeded: "This month's budget for the cloud model is used up. Switch on “Local only” to keep going.",
  no_allowed_route: "No model is allowed to read these documents. Configure a local model in Settings → AI.",
  ai_disabled: "AI is switched off on this server.",
  provider_error: "The model did not answer. Try again, or pick another model.",
};

const AGG_LABEL: Record<string, string> = { sum: "Total", avg: "Average", min: "Lowest", max: "Highest" };

function FactsTable({ result }: { result: FactsResult }) {
  // Only sum, average, lowest and highest are amounts; for count and list the aggregate is a
  // number of documents and must never be shown as money.
  const label = AGG_LABEL[result.agg];
  const totals = label ? result.aggregates.filter((a) => a.group === null && a.value !== null) : [];
  return (
    <div className="mt-3 overflow-x-auto rounded border border-border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-surface-2 text-left text-xs text-text-muted">
            <th className="px-3 py-2 font-medium">Document</th>
            <th className="px-3 py-2 font-medium">Date</th>
            <th className="px-3 py-2 text-right font-medium">Value</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.slice(0, 50).map((r) => (
            <tr key={r.document_id} className="border-b border-border">
              <td className="max-w-64 truncate px-3 py-2">
                <Link className="hover:underline" href={`/documents/${r.document_id}`}>{r.title ?? "Document"}</Link>
              </td>
              <td className="tabular px-3 py-2">{r.date ?? "–"}</td>
              <td className="tabular px-3 py-2 text-right">{formatMoney(r.value, r.currency)}</td>
            </tr>
          ))}
        </tbody>
        {totals.length > 0 && (
          <tfoot>
            {totals.map((t) => (
              <tr key={t.currency ?? "n"} className="font-medium">
                <td className="px-3 py-2" colSpan={2}>{label} ({t.count})</td>
                <td className="tabular px-3 py-2 text-right">{formatMoney(String(t.value), t.currency)}</td>
              </tr>
            ))}
          </tfoot>
        )}
      </table>
    </div>
  );
}

function AssistantMessage({ m }: { m: Message }) {
  const facts = m.tool_calls.find((t) => t.name === "query_facts" && t.result?.rows?.length)?.result;
  return (
    <div className="space-y-2">
      {m.tool_calls.length > 0 && (
        <details className="text-xs text-text-muted">
          <summary className="flex cursor-pointer items-center gap-1">
            <Wrench aria-hidden="true" className="size-3" />
            What I did: {[...new Set(m.tool_calls.map((t) => TOOL_LABEL[t.name] ?? t.name))].join(" · ")}
          </summary>
          <ul className="mt-1 list-disc pl-5">
            {m.tool_calls.map((t, i) => (
              <li key={i}>{TOOL_LABEL[t.name] ?? t.name}: {t.summary}</li>
            ))}
          </ul>
          {m.ai_run_id && (
            <Link className="mt-1 inline-block hover:underline" href={`/settings/ai/runs/${m.ai_run_id}`}>Under the hood</Link>
          )}
        </details>
      )}
      {m.content ? <Markdown text={m.content} titles={m.titles} /> : !m.error && <Skeleton rows={1} />}
      {facts && <FactsTable result={facts} />}
      {m.flags.uncited && (
        <p className="flex items-center gap-1 text-xs text-warning">
          <AlertTriangle aria-hidden="true" className="size-3" /> This answer cites no documents. Check it before relying on it.
        </p>
      )}
      {m.flags.truncated && <p className="text-xs text-text-muted">Stopped before the answer was finished.</p>}
      {m.error && (
        <p role="alert" className="flex items-center gap-1 text-sm text-danger">
          <AlertTriangle aria-hidden="true" className="size-4" /> {ERROR_COPY[m.error.code] ?? m.error.message}
        </p>
      )}
    </div>
  );
}

async function* readSse(res: Response): AsyncGenerator<{ event: string; data: Record<string, unknown> }> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      if (block.startsWith(":")) continue; // heartbeat
      const event = block.match(/^event: (.*)$/m)?.[1] ?? "message";
      const data = block.match(/^data: (.*)$/m)?.[1];
      if (data) yield { event, data: JSON.parse(data) };
    }
  }
}

export default function AskPage() {
  const voice = useVoice();
  const question = React.useRef<HTMLTextAreaElement>(null);
  const [opening, setOpening] = React.useState(false);
  const sessions = useApi<{ items: Session[] }>("/api/chat/sessions");
  const routes = useApi<Routes>("/api/chat/routes");
  const tax = useApi<{ categories: { id: string; label: string }[] }>("/api/taxonomy");
  const [active, setActive] = React.useState<Session | null>(null);
  const [messages, setMessages] = React.useState<Message[]>([]);
  // Search's "Ask instead" passes its words as ?q=; they become the draft, not a sent message.
  const [input, setInput] = React.useState(useSearchParams().get("q") ?? "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);
  const abort = React.useRef<AbortController | null>(null);
  const bottom = React.useRef<HTMLDivElement>(null);
  const forced = routes.data?.local_only_forced ?? false;

  // Braces matter: newer browsers return a Promise from scrollIntoView, and React treats an
  // effect's return value as its cleanup function.
  React.useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function open(s: Session) {
    voice.cancel();
    setOpening(true);
    setActive(s);
    setError(null);
    const res = await api<{ items: Message[] }>(`/api/chat/sessions/${s.id}/messages`).catch((e) => (setError(e), null));
    setMessages(res?.items ?? []);
    setOpening(false);
  }

  const [draft, setDraft] = React.useState<Partial<Session>>({});
  async function removeChat(session: Session) {
    if (!window.confirm(`Delete “${session.title || "New chat"}” and all its messages? Your documents will stay in the archive.`)) return;
    setOpening(true);
    setError(null);
    try {
      await api(`/api/chat/sessions/${session.id}`, { method: "DELETE" });
      if (active?.id === session.id) {
        voice.cancel();
        setActive(null);
        setMessages([]);
        setDraft({});
        setInput("");
      }
      sessions.reload();
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setOpening(false);
    }
  }

  const chosen = active ?? draft;

  async function patch(update: Partial<Session>) {
    // Before the first question there is no chat yet: keep the choices for when it starts.
    if (!active) return setDraft((d) => ({ ...d, ...update }));
    const s = await api<Session>(`/api/chat/sessions/${active.id}`, { method: "PATCH", json: update }).catch((e) => (setError(e), null));
    if (s) setActive(current => current?.id === s.id ? s : current);
  }

  async function send(text: string, readReply?: (answer: string) => void) {
    if (!text.trim() || busy || opening) return;
    if (!readReply) voice.cancel();
    setBusy(true);
    setInput(text);
    const request = new AbortController();
    abort.current = request;
    setError(null);
    let session = active;
    if (!session) {
      session = await api<Session>("/api/chat/sessions", { method: "POST", json: { local_only: forced || Boolean(draft.local_only), route: draft.route ?? null, filters: draft.filters ?? {} } }).catch((e) => (setError(e), null));
      if (!session || request.signal.aborted) { abort.current = null; setBusy(false); return; }
      setActive(session);
      setDraft({});
    }
    setInput("");
    let answer = "";
    let complete = false;
    let failed = false;
    const reply: Message = { role: "assistant", content: "", citations: [], tool_calls: [], flags: {}, titles: {} };
    setMessages((m) => [...m, { role: "user", content: text, citations: [], tool_calls: [], flags: {} }, reply]);
    const update = (fn: (m: Message) => Message) =>
      setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);

    try {
      // Only the new message goes to the server; it builds the history itself.
      const res = await fetch(`/api/chat/sessions/${session.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-DocuHive-CSRF": "1" },
        body: JSON.stringify({ content: text }),
        signal: request.signal,
      });
      if (!res.ok) throw new ApiError(`http_${res.status}`, "The chat could not start. Try again.", res.status);
      for await (const { event, data } of readSse(res)) {
        if (event === "token") {
          answer += String(data.text);
          update((m) => ({ ...m, content: m.content + String(data.text) }));
        }
        else if (event === "tool_result")
          update((m) => ({ ...m, tool_calls: [...m.tool_calls, data as unknown as ToolCall] }));
        else if (event === "citation")
          update((m) => ({ ...m, titles: { ...m.titles, [String(data.document_id)]: String(data.title ?? "Document") } }));
        else if (event === "done") {
          complete = true;
          update((m) => ({ ...m, id: Number(data.message_id), ai_run_id: Number(data.ai_run_id), flags: { uncited: Boolean(data.uncited), local: Boolean(data.local) } }));
        } else if (event === "error") {
          failed = true;
          update((m) => ({ ...m, error: { code: String(data.code), message: String(data.message) } }));
        }
      }
      if (!complete && !failed) update((m) => ({ ...m, flags: { ...m.flags, truncated: true } }));
      if (complete && !failed && answer && !request.signal.aborted) readReply?.(answer);
    } catch (e) {
      if ((e as Error).name === "AbortError") update((m) => ({ ...m, flags: { ...m.flags, truncated: true } }));
      else update((m) => ({ ...m, error: { code: "provider_error", message: (e as Error).message } }));
    } finally {
      abort.current = null;
      setBusy(false);
      sessions.reload();
    }
  }

  const locked = busy || opening || voice.listening;
  const localOnly = forced || Boolean(chosen.local_only);
  return (
    <Page>
      <header className="mb-6 flex flex-wrap items-center gap-2" aria-label="Chat scope">
        <h1 className="mr-auto w-full text-xl sm:w-auto font-semibold">Ask</h1>
        <select disabled={locked} aria-label="Category" className={cn(controlSm, "min-w-0 max-sm:!h-control-lg max-sm:flex-1 sm:!w-44")}
          value={chosen.filters?.categories?.[0] ?? ""}
          onChange={(e) => patch({ filters: e.target.value ? { categories: [e.target.value] } : {} })}>
          <option value="">All categories</option>
          {tax.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select aria-label="Model" className={cn(controlSm, "min-w-0 max-sm:!h-control-lg max-sm:flex-1 sm:!w-48")} value={chosen.route ?? ""}
          onChange={(e) => patch({ route: e.target.value || null })} disabled={locked || localOnly}>
          <option value="">Default model</option>
          {routes.data?.items.map((r) => <option key={r.route} value={r.route}>{r.route}{r.local ? " (local)" : ""}</option>)}
        </select>
        <div className="flex items-center gap-2 max-sm:w-full">
          <label className="flex h-control-sm items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={localOnly} disabled={locked || forced || !routes.data?.local_available}
              onChange={(e) => patch({ local_only: e.target.checked })} />
            {forced && <Lock aria-hidden="true" className="size-3" />} Local only
          </label>
          <LocalBadge local={localOnly || Boolean(routes.data?.items.find((r) => r.default)?.local)} />
        </div>
      </header>
      <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <aside aria-label="Chats" className="min-w-0 space-y-2 lg:sticky lg:top-6 lg:self-start">
          <Button disabled={busy || opening} className="w-full" onClick={() => { voice.cancel(); setActive(null); setDraft({}); setMessages([]); }}>
            <MessageSquarePlus aria-hidden="true" /> New chat
          </Button>
          {sessions.loading && !sessions.data ? <Skeleton rows={4} /> : (
            <ul className="max-h-24 space-y-1 overflow-y-auto md:max-h-[4.75rem] lg:max-h-[calc(100dvh-10rem)]">
              {sessions.data?.items.map((s) => (
                <li key={s.id} className="flex items-center">
                  <button disabled={busy || opening} onClick={() => open(s)}
                    className={cn("flex h-control min-w-0 flex-1 items-center max-md:h-control-lg rounded px-3 text-left text-sm hover:bg-surface-2",
                      active?.id === s.id && "bg-surface-2 font-medium")}>
                    <span className="truncate">{s.title || "New chat"}</span>
                  </button>
                  <Button size="icon" variant="ghost" disabled={locked} onClick={() => removeChat(s)}
                    aria-label={`Delete chat ${s.title || "New chat"}`} className="text-text-muted hover:text-danger max-md:size-11">
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="mx-auto flex w-full min-w-0 max-w-3xl flex-col lg:min-h-[calc(100dvh-10rem)]">
          {error && <div className="mb-3"><ErrorBox error={error} /></div>}
          <div className="flex-1 space-y-6 pb-4" aria-live="polite">
            {messages.length === 0 ? (
              <div className="mx-auto max-w-xl space-y-3 lg:pt-8 text-center">
                <p className="text-text-muted">Ask about your documents. Answers cite the documents they come from, and totals are computed from your data.</p>
                <div className="flex flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    // A wrapping control, like the tag input: control height on one line, taller when the
                    // question wraps, so the full text is always visible before it is sent.
                    // `!`: cn() only joins classes, so it can't override Button's own classes.
                    <Button disabled={locked} key={s} variant="secondary" onClick={() => send(s)} data-wrap
                      className="!h-auto min-h-control !justify-start py-1.5 text-left !whitespace-normal">{s}</Button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => m.role === "user" ? (
                <div key={i} className="ml-auto max-w-[80%] break-words rounded-card bg-surface-2 px-4 py-2">{m.content}</div>
              ) : (
                <div key={i} className="max-w-full break-words">
                  <AssistantMessage m={m} />
                  {m.content && !m.error && !m.flags.truncated && !(busy && i === messages.length - 1) && (
                    <Button type="button" className="mt-1 max-md:!h-control-lg" variant="ghost" size="sm" disabled={locked} onClick={() => voice.speak(m.content)}>
                      <Volume2 aria-hidden />Read aloud
                    </Button>
                  )}
                </div>
              ))
            )}
            <div ref={bottom} />
          </div>
          <div className="sticky bottom-0 border-t border-border bg-bg py-3">
            <VoicePanel voice={voice} busy={busy || opening} hasDraft={!!input.trim()} talk={send}
              dictate={(text) => {
                setInput((value) => [value.trimEnd(), text].filter(Boolean).join(" "));
                question.current?.focus();
              }} />
            <form className="flex items-end gap-2"
              onSubmit={(e) => { e.preventDefault(); if (!locked) send(input); }}>
              <textarea ref={question} readOnly={voice.listening || (busy && !active)} aria-label="Your question" rows={1} value={input} placeholder="Ask about your documents…"
                className={cn(control, "!h-auto min-h-control min-w-0 resize-none py-2 max-md:min-h-control-lg")}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!locked) send(input); } }} />
              <Button type="button" variant="secondary" aria-label="Voice chat" aria-expanded={voice.opened}
                onClick={voice.toggle} className="max-md:!h-control-lg max-md:!w-control-lg max-md:!px-2">
                <Mic aria-hidden /><span className="max-md:hidden">Voice</span>
              </Button>
              {busy ? (
                <Button type="button" variant="secondary" aria-label="Stop" onClick={() => abort.current?.abort()}><Square aria-hidden="true" /></Button>
              ) : (
                <Button type="submit" aria-label="Send" disabled={locked || !input.trim()}><Send aria-hidden="true" /></Button>
              )}
            </form>
          </div>
        </section>
      </div>
    </Page>
  );
}
