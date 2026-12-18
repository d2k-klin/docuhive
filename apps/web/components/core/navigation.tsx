"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { Bookmark, Menu, X, type LucideIcon } from "lucide-react";
import { visibleNav, type NavItem } from "@/lib/nav";
import { Button } from "@/components/ui/button";
import { HiveMark } from "./archive-art";
import { UserActions } from "./user-actions";

type Entry = { href: string; label: string; icon: LucideIcon };

function group(item: NavItem) {
  if (item.href.startsWith("/settings/")) return "Preferences";
  if (item.section === "intel") return "Workspace";
  if (
    ["/duplicates", "/quarantine", "/trash", "/vocabulary"].includes(item.href)
  )
    return "Organize";
  return "Archive";
}

export function Navigation({
  role,
  username,
  pinned,
  plugins,
}: {
  role: Parameters<typeof visibleNav>[0];
  username: string;
  pinned: { id: number; name: string }[];
  plugins: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const items = visibleNav(role);
  const groups = ["Archive", "Workspace", "Organize", "Preferences"];

  function links(entries: Entry[]) {
    return entries.map(({ href, label, icon: Icon }) => (
      <NavigationLink key={href} href={href} label={label}>
        <Icon
          aria-hidden="true"
          className="size-5 shrink-0"
          strokeWidth={1.75}
        />
      </NavigationLink>
    ));
  }
  return (
    <aside className="border-b border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-56 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
      <nav
        aria-label="Main navigation"
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            setOpen(false);
            toggle.current?.focus();
          }
        }}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 md:px-6 lg:px-4 lg:py-5">
          <Link
            href="/"
            onNavigate={() => setOpen(false)}
            className="flex items-center gap-2 text-md font-semibold"
          >
            <HiveMark /> DocuHive
          </Link>
          <div className="flex items-center gap-1 lg:hidden">
            <UserActions />
            <Button
              ref={toggle}
              variant="ghost"
              size="icon"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-controls="app-links"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
            </Button>
          </div>
        </div>
        <div
          id="app-links"
          className={`${open ? "block" : "hidden"} space-y-4 overflow-y-auto px-3 pb-4 lg:block`}
          onClick={(event) => {
            if ((event.target as Element).closest("a")) setOpen(false);
          }}
        >
          {groups.map((name) => (
            <div key={name}>
              {name !== "Archive" && (
                <h2 className="mb-1 px-3 text-xs font-semibold text-text-muted">
                  {name}
                </h2>
              )}
              <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
                {links(items.filter((item) => group(item) === name))}
              </div>
              {name === "Archive" && pinned.length > 0 && (
                <nav aria-label="Pinned views" className="mt-4">
                  <h2 className="mb-1 px-3 text-xs font-semibold text-text-muted">
                    Pinned views
                  </h2>
                  {links(
                    pinned.map((view) => ({
                      href: `/views/${view.id}`,
                      label: view.name,
                      icon: Bookmark,
                    })),
                  )}
                </nav>
              )}
              {name === "Workspace" && plugins}
            </div>
          ))}
          <p className="break-all px-3 text-sm text-text-muted lg:hidden">
            {username}
          </p>
        </div>
      </nav>
      <div className="hidden items-center justify-between gap-1 border-t border-border p-3 lg:flex [&>div]:shrink-0">
        <Link
          href="/settings/account"
          className="min-w-0 truncate text-sm font-medium hover:underline"
          title={username}
          aria-label={`Account settings for ${username}`}
        >
          {username}
        </Link>
        <UserActions />
      </div>
    </aside>
  );
}

export function NavigationLink({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const active =
    path === href ||
    (href !== "/" && href !== "/views" && path.startsWith(href + "/"));
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-10 items-center gap-3 rounded px-3 py-1 text-sm transition-colors lg:min-h-control ${active ? "bg-[var(--primary-tint)] font-semibold text-primary-hover" : "text-text-muted hover:bg-surface-2 hover:text-text"}`}
    >
      {children}
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </Link>
  );
}
