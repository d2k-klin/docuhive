import Form from "next/form";
import Link from "next/link";
import { Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArchiveArt } from "@/components/core/archive-art";
import { LiveProgress } from "@/components/core/live-progress";
import { ArchiveOverview } from "@/components/core/archive-overview";
import { SetupChecklist } from "@/components/core/setup-checklist";
import { IntelDashboardWidgets } from "@/components/intel/DashboardWidgets";
import { PluginDashboardCards } from "@/components/plugins/plugin-page";

export default function Home() {
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      <header className="archive-banner relative isolate overflow-hidden rounded-card border border-border p-4 sm:p-6">
        <ArchiveArt className="absolute right-0 top-0 -z-10 w-32 text-primary sm:h-full sm:w-1/3 lg:right-6" />
        <div className="max-w-xl sm:w-2/3">
          <h1 className="text-xl font-semibold">Your archive</h1>
          <div className="mt-6 flex flex-wrap items-center gap-2 sm:mt-4">
            <Form
              role="search"
              action="/search"
              className="relative flex min-w-0 flex-1"
            >
              <Input
                type="search"
                aria-label="Search your documents"
                name="q"
                maxLength={500}
                placeholder="Search documents"
                className="pr-10 placeholder:text-text-muted"
              />
              <Button
                type="submit"
                variant="ghost"
                size="icon"
                className="absolute right-0 text-text-muted"
                aria-label="Search"
              >
                <Search aria-hidden="true" />
              </Button>
            </Form>
            <Button asChild className="max-md:h-control-lg">
              <Link href="/upload">
                <Upload aria-hidden="true" />
                Upload
              </Link>
            </Button>
          </div>
        </div>
      </header>
      <SetupChecklist />
      <LiveProgress />
      <ArchiveOverview />
      <div className="grid gap-4 lg:grid-cols-3">
        <IntelDashboardWidgets />
        <PluginDashboardCards />
      </div>
    </main>
  );
}
