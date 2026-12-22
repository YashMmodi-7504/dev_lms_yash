import { Lock } from "lucide-react";
import { ROLE_LABEL } from "@/auth/roles";
import type { Role } from "@/types/auth";
import type { EmailStatus, Gender, User } from "@/types/users";
import { Badge } from "@/components/ui/badge";

export const GENDERS: { value: Gender; label: string }[] = [
  { value: "FEMALE", label: "Female" },
  { value: "MALE", label: "Male" },
  { value: "OTHER", label: "Other" },
];
export const genderLabel = (g: Gender | null | undefined) => GENDERS.find((x) => x.value === g)?.label ?? "—";

export const ROLES: { value: Role; label: string }[] = (["SUPER_ADMIN", "TRAINER", "STUDENT"] as const).map((r) => ({ value: r, label: ROLE_LABEL[r] }));

export const RoleBadge = ({ role }: { role: Role }) => <Badge variant={role === "SUPER_ADMIN" ? "default" : "muted"}>{ROLE_LABEL[role]}</Badge>;

export const INVITE_LABEL: Record<EmailStatus | "NONE", string> = { PENDING: "Pending", SENT: "Sent", FAILED: "Failed", NONE: "Not sent yet" };

/** ELAM-171 — invite status straight from the server's `email_status`. */
export function InviteBadge({ status }: { status: EmailStatus | null }) {
  if (status === "SENT") return <Badge variant="success">{INVITE_LABEL.SENT}</Badge>;
  if (status === "FAILED") return <Badge variant="destructive">{INVITE_LABEL.FAILED}</Badge>;
  if (status === "PENDING") return <Badge variant="muted">{INVITE_LABEL.PENDING}</Badge>;
  return <Badge variant="muted" className="bg-background">{INVITE_LABEL.NONE}</Badge>;
}

/** Active/Inactive, plus Locked and First login pending when they apply. */
export function UserStatusBadges({ user }: { user: User }) {
  return (
    <div className="flex flex-wrap gap-1">
      {user.is_active ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Inactive</Badge>}
      {user.is_locked && <Badge variant="destructive"><Lock aria-hidden="true" /> Locked</Badge>}
      {user.is_first_login && <Badge variant="warning">First login pending</Badge>}
    </div>
  );
}
