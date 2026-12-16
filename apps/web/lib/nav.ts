import {
  Presentation,
  Smartphone,
  FolderSync,
  FileText,
  House,
  Search,
  Upload,
  Camera,
  Settings,
  ShieldAlert,
  Tags,
  BookOpen,
  IdCard,
  Users,
  KeyRound,
  Bookmark,
  Copy,
  HardDrive,
  ListPlus,
  Trash2,
  Puzzle,
} from "lucide-react";
import {
  BarChart3,
  Bell,
  CalendarClock,
  Inbox,
  Mail,
  MessageSquare,
  Sparkles,
} from "lucide-react"; // CL
import type { LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  section: "core" | "intel";
  adminOnly?: boolean;
};
export const nav: NavItem[] = [
  { href: "/", label: "Dashboard", icon: House, section: "core" },
  { href: "/documents", label: "Documents", icon: FileText, section: "core" },
  { href: "/search", label: "Search", icon: Search, section: "core" },
  { href: "/upload", label: "Upload", icon: Upload, section: "core" },
  { href: "/capture", label: "Capture", icon: Camera, section: "core" },
  {
    href: "/knowledge",
    label: "Knowledge bases",
    icon: BookOpen,
    section: "core",
  },
  { href: "/views", label: "Saved views", icon: Bookmark, section: "core" },
  {
    href: "/duplicates",
    label: "Duplicates",
    icon: Copy,
    section: "core",
  },
  {
    href: "/settings/fields",
    label: "Custom fields",
    icon: ListPlus,
    section: "core",
  },
  {
    href: "/settings/storage",
    label: "Storage health",
    icon: HardDrive,
    section: "core",
    adminOnly: true,
  },
  {
    href: "/settings/phone",
    label: "On your phone",
    icon: Smartphone,
    section: "core",
  },
  {
    href: "/settings/folders",
    label: "Linked folders",
    icon: FolderSync,
    section: "core",
    adminOnly: true,
  },
  {
    href: "/settings/plugins",
    label: "Plugins",
    icon: Puzzle,
    section: "core",
    adminOnly: true,
  },
  {
    href: "/settings/users",
    label: "Users",
    icon: Users,
    section: "core",
    adminOnly: true,
  },
  {
    href: "/settings/identities",
    label: "Identities",
    icon: IdCard,
    section: "core",
  },
  {
    href: "/settings/tokens",
    label: "API tokens",
    icon: KeyRound,
    section: "core",
  },
  {
    href: "/quarantine",
    label: "Quarantine",
    icon: ShieldAlert,
    section: "core",
  },
  { href: "/trash", label: "Trash", icon: Trash2, section: "core" },
  { href: "/vocabulary", label: "Vocabulary", icon: Tags, section: "core" },
  {
    href: "/settings/account",
    label: "Settings",
    icon: Settings,
    section: "core",
  },
  // CL appends Review, Ask, Analyses, Sources, Reminders, AI and Notifications as pages ship.
  { href: "/review", label: "Review", icon: Inbox, section: "intel" },
  { href: "/ask", label: "Ask", icon: MessageSquare, section: "intel" },
  { href: "/analyses", label: "Analyses", icon: BarChart3, section: "intel" },
  {
    href: "/reminders",
    label: "Reminders",
    icon: CalendarClock,
    section: "intel",
  },
  { href: "/sources", label: "Sources", icon: Mail, section: "intel" },
  { href: "/settings/ai", label: "AI", icon: Sparkles, section: "intel" },
  {
    href: "/settings/notifications",
    label: "Notifications",
    icon: Bell,
    section: "intel",
  },
  {
    href: "/year-in-review",
    label: "Year in review",
    icon: Presentation,
    section: "intel",
  },
];

export function visibleNav(role: "admin" | "member" | "bookkeeper"): NavItem[] {
  return nav.filter((item) => !item.adminOnly || role === "admin");
}
