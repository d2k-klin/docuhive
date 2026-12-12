import { Navigation, NavigationLink } from "@/components/core/navigation";
import { redirect } from "next/navigation";
import { serverClient } from "@/lib/api/server";
import { OperationsStatus } from "@/components/core/operations-status";
import { ICONS } from "@/components/plugins/icons";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const client = await serverClient();
  const response = await client.GET("/api/auth/me").catch(() => null);
  if (!response?.data) redirect("/login");
  const user = response.data;

  const [views, plugins] = await Promise.all([
    client.GET("/api/views").catch(() => null),
    client.GET("/api/plugin-pages/nav").catch(() => null),
  ]);
  const pluginNav = plugins?.data || [];
  const pinned = (views?.data || [])
    .filter((view) => view.pinned)
    .map(({ id, name }) => ({ id, name }));
  return (
    <div className="min-h-screen md:flex">
      <Navigation
        role={user.role}
        username={user.username}
        pinned={pinned}
        plugins={
          pluginNav.length > 0 && (
            <nav aria-label="Plugins" className="mt-4 space-y-1">
              <h2 className="px-3 text-xs font-semibold text-text-muted">
                Plugins
              </h2>
              {pluginNav.map((entry) => {
                const Icon = ICONS[entry.icon] ?? ICONS.puzzle;
                const label =
                  typeof entry.label === "string"
                    ? entry.label
                    : (Object.values(
                        entry.label as Record<string, string>,
                      )[0] ?? entry.page);
                const href = `/plugins/${entry.plugin}/${entry.page}`;
                return (
                  <NavigationLink key={href} href={href} label={label}>
                    <Icon
                      className="size-5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </NavigationLink>
                );
              })}
            </nav>
          )
        }
      />
      <div className="min-w-0 flex-1">
        <OperationsStatus admin={user.role === "admin"}>
          {children}
        </OperationsStatus>
      </div>
    </div>
  );
}
