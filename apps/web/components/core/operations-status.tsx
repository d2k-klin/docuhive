"use client";

import Link from "next/link";
import { createContext, useContext, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useApi } from "@/components/intel/common";
import { TriangleAlert } from "lucide-react";
import type { components } from "@/lib/api/schema";

type Check = components["schemas"]["SetupCheck"];
export function useSetupChecks(path: string) {
  const result = useApi<Check[]>(path);
  const { reload } = result;
  useEffect(() => {
    const timer = setInterval(reload, 60000);
    return () => clearInterval(timer);
  }, [reload]);
  return result;
}

const SystemStatus = createContext<{
  admin: boolean;
  system: ReturnType<typeof useSetupChecks>;
} | null>(null);

export function useSystemStatus() {
  const value = useContext(SystemStatus);
  if (!value) throw new Error("Missing OperationsStatus");
  return value;
}

export function OperationsStatus({
  admin,
  children,
}: {
  admin: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const system = useSetupChecks("/api/system/setup-status");
  const checks = system.data ?? [];
  const problems = checks.filter(
    (check) =>
      ["error", "warn"].includes(check.status) &&
      ["storage", "backup"].includes(check.area),
  );
  return (
    <SystemStatus.Provider value={{ admin, system }}>
      {path !== "/" && problems.length > 0 && (
        <aside
          aria-label="Archive status"
          className="border-b border-border bg-surface-2 text-sm"
        >
          <div className="mx-auto max-w-7xl space-y-2 px-4 py-3 md:px-6">
            {problems.map((check) => (
              <p key={check.id} className="flex items-start gap-2">
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-1 size-4 shrink-0"
                />
                <span className="min-w-0 break-words">
                  {check.message}{" "}
                  {check.action_href && admin && (
                    <Link
                      href={check.action_href}
                      className="text-primary underline"
                    >
                      {check.action_label}
                    </Link>
                  )}
                  {!admin && " Ask your archive administrator to check it."}
                </span>
              </p>
            ))}
          </div>
        </aside>
      )}
      {children}
    </SystemStatus.Provider>
  );
}
