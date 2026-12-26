import {
  BarChart3, BookOpen, Building2, CalendarCheck, ClipboardCheck, ClipboardList, FileQuestion, FolderKanban, GraduationCap, LayoutDashboard, Layers, ListChecks, Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types/auth";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Extra paths that also mark this item as current (e.g. the per-batch pages behind a menu shortcut). */
  activeOn?: RegExp;
}

/**
 * True when the item's extra pattern matches the current path. NavLink only marks its own `to` as current,
 * so the menus render such an item as a plain Link with aria-current="page".
 */
export const isExtraActive = (item: NavItem, pathname: string) => item.activeOn?.test(pathname) ?? false;

export const NAV: Record<Role, NavItem[]> = {
  SUPER_ADMIN: [
    { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true }, // ELAM-179
    { to: "/admin/programs", label: "Programs", icon: Layers },
    { to: "/admin/institutions", label: "Institutions", icon: Building2 },
    { to: "/admin/courses", label: "Courses", icon: BookOpen },
    { to: "/admin/batches", label: "Batches", icon: ClipboardList },
    { to: "/admin/users", label: "Users", icon: Users },
    { to: "/admin/reports", label: "Reports", icon: BarChart3 }, // ELAM-179
  ],
  TRAINER: [
    { to: "/trainer", label: "Dashboard", icon: LayoutDashboard, end: true },
    // Per-batch pages: these open the first active batch; the batch picker on each page switches batch.
    { to: "/trainer/attendance", label: "Attendance", icon: CalendarCheck, activeOn: /^\/trainer\/batches\/[^/]+\/attendance\/?$/ },
    { to: "/trainer/attendance-summary", label: "Attendance summary", icon: BarChart3, activeOn: /^\/trainer\/batches\/[^/]+\/attendance-summary\/?$/ },
    { to: "/trainer/questions", label: "Question bank", icon: FileQuestion, activeOn: /^\/trainer\/batches\/[^/]+\/questions\/?$/ },
    // Epic 3 assessments (ELAM-192, 195): the per-batch tests page and a test's results.
    { to: "/trainer/tests", label: "Tests", icon: ListChecks, activeOn: /^\/trainer\/(batches\/[^/]+\/tests|tests\/[^/]+\/results)\/?$/ },
    // Epic 4 capstone (ELAM-25, ELAM-351).
    { to: "/trainer/project", label: "Project setup", icon: FolderKanban, activeOn: /^\/trainer\/batches\/[^/]+\/project\/?$/ },
    { to: "/trainer/projects", label: "Project reviews", icon: ClipboardCheck, activeOn: /^\/trainer\/batches\/[^/]+\/projects\/?$/ },
  ],
  // Course learning, My attendance and the capstone project are opened per batch from the dashboard. My tests covers every /student/tests/… page (ELAM-194).
  STUDENT: [
    { to: "/student", label: "Dashboard", icon: GraduationCap, end: true },
    { to: "/student/tests", label: "My tests", icon: ListChecks },
  ],
};
