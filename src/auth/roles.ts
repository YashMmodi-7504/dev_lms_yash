import type { AuthUser, Role } from "@/types/auth";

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

/** Where a logged-in user's "dashboard" is: the forced password change comes first. */
export const dashboardPath = (user: AuthUser) => (user.is_first_login ? "/change-password" : ROLE_HOME[user.role]);
