import {
  BarChart3, BookOpen, Building2, ClipboardList, GraduationCap, LayoutDashboard, Layers, Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types/auth";

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; }

export const NAV: Record<Role, NavItem[]> = {
  SUPER_ADMIN: [
    { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/admin/programs", label: "Programs", icon: Layers },
    { to: "/admin/institutions", label: "Institutions", icon: Building2 },
    { to: "/admin/courses", label: "Courses", icon: BookOpen },
    { to: "/admin/batches", label: "Batches", icon: ClipboardList },
    { to: "/admin/users", label: "Users", icon: Users },
    { to: "/admin/reports", label: "Reports", icon: BarChart3 },
  ],
  TRAINER: [{ to: "/trainer", label: "My batches", icon: LayoutDashboard, end: true }],
  STUDENT: [{ to: "/student", label: "My learning", icon: GraduationCap, end: true }],
};
