import type { Role } from "@/types/auth";

export const ROLE_HOME: Record<Role, string> = {
  SUPER_ADMIN: "/admin",
  TRAINER: "/trainer",
  STUDENT: "/student",
};

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  TRAINER: "Trainer",
  STUDENT: "Student",
};
