"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import type { components } from "@/lib/api/schema";
import { Card, Skeleton } from "@/components/intel/common";
import { Button } from "@/components/ui/button";
import { useSetupChecks, useSystemStatus } from "./operations-status";

type Check = components["schemas"]["SetupCheck"];
const ICONS = {
  ok: { icon: CheckCircle2, cls: "text-success", label: "Done" },
  todo: { icon: CircleDashed, cls: "text-text-muted", label: "To do" },
  warn: { icon: TriangleAlert, cls: "text-warning", label: "Check" },
  error: { icon: XCircle, cls: "text-danger", label: "Problem" },
  optional: { icon: CircleDashed, cls: "text-text-muted", label: "Optional" },
};

function priority(check: Check) {
  if (check.status === "ok") return 4;
  if (check.required) return 0;
  if (check.status === "error" || check.status === "warn") return 1;
  return check.status === "todo" ? 2 : 3;
}

function CheckRow({
  check,
  admin,
  expanded,
}: {
  check: Check;
  admin: boolean;
  expanded: boolean;
}) {
  const { icon: Icon, cls, label } = ICONS[check.status];
  const restricted =
    !admin &&
    ["/settings/storage", "/settings/plugins"].includes(
      check.action_href?.split("#")[0] ?? "",
    );
  return (
    <li className="flex items-center justify-between gap-2 border-t border-border py-2">
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${cls}`} />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-sm font-medium">
            {check.title}
            <span className="text-xs font-normal text-text-muted">
              {" "}
              ({label})
            </span>
          </p>
          {(expanded ||
            check.status === "error" ||
            check.status === "warn" ||
            restricted ||
            !check.action_href) && (
            <p className="max-w-[65ch] text-xs text-text-muted">
              {check.id === "ai.enabled" && check.status === "optional"
                ? "AI is switched off."
                : check.message}
              {restricted &&
                check.status !== "ok" &&
                " Ask your archive administrator for help."}
            </p>
          )}
        </div>
      </div>
      {check.status !== "ok" && check.action_href && !restricted && (
        <Link
          href={check.action_href}
          className="inline-flex min-h-10 max-w-[40%] items-center text-right text-sm font-medium text-primary hover:underline md:min-h-control"
        >
          {check.action_label || "Open"}
        </Link>
      )}
    </li>
  );
}

export function SetupChecklist() {
  const [expanded, setExpanded] = useState(false);
  const { admin, system } = useSystemStatus();
  const results = [
    system,
    useSetupChecks("/api/ai/setup-status"),
    useSetupChecks("/api/sources/setup-status"),
    useSetupChecks("/api/notifications/setup-status"),
  ];
  const checks = results
    .flatMap((r) => r.data ?? [])
    .sort((a, b) => priority(a) - priority(b) || a.area.localeCompare(b.area));
  const failed = results.filter((r) => r.error);
  const loading = results.some((r) => r.loading && !r.data);
  const required = checks.filter((c) => c.required);
  const done = required.filter((c) => c.status === "ok").length;
  const left = required.length - done;
  const attention = checks.some((c) => priority(c) <= 1);
  const visible = expanded
    ? checks
    : checks.filter((c) => priority(c) <= 1 || (c.id === "vault" && attention));
  const unavailable = failed.length > 0 || !system.data?.length;
  return (
    <Card
      title={
        !loading && !unavailable && checks.every((c) => c.status === "ok")
          ? "All set"
          : "Set up your archive"
      }
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          aria-controls="setup-checks"
        >
          {expanded ? "Show less" : "All checks"}
          {expanded ? (
            <ChevronUp aria-hidden="true" />
          ) : (
            <ChevronDown aria-hidden="true" />
          )}
        </Button>
      }
    >
      {loading ? (
        <Skeleton rows={2} />
      ) : unavailable ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <TriangleAlert className="size-4 text-danger" aria-hidden="true" />
          Some setup checks are unavailable.
          <Button
            variant="secondary"
            onClick={() =>
              (failed.length ? failed : results).forEach((r) => r.reload())
            }
          >
            Retry
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm text-text-muted">
          {required.length > 0 && (
            <progress
              className="h-2 w-24 overflow-hidden rounded bg-surface-2 [&::-webkit-progress-bar]:bg-surface-2 [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary"
              aria-label="Required setup steps"
              value={done}
              max={required.length}
            />
          )}
          <span>
            {left
              ? `${left} required ${left === 1 ? "step" : "steps"} left.`
              : "Everything required is done."}
          </span>
        </div>
      )}
      <ul
        id="setup-checks"
        className={`mt-3 empty:mt-0 ${expanded ? "" : "grid gap-x-6 lg:grid-cols-2"}`}
      >
        {visible.map((check) => (
          <CheckRow
            key={check.id}
            check={check}
            admin={admin}
            expanded={expanded}
          />
        ))}
      </ul>
    </Card>
  );
}
