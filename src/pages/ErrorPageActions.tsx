import { Link } from "react-router-dom";
import { useAuth } from "@/auth/useAuth";
import { dashboardPath } from "@/auth/roles";
import { BackButton } from "@/components/layout/BackButton";
import { Button } from "@/components/ui/button";

/** Where "home" is for the 403 / 404 pages: the user's own dashboard, or the public home page. */
function useHomeTarget() {
  const { user } = useAuth();
  return user ? { to: dashboardPath(user), label: "Go to my dashboard" } : { to: "/", label: "Go to the home page" };
}

/** Back control (top-left) for the error pages; falls back to the user's home. */
export function ErrorPageBack() {
  const { to } = useHomeTarget();
  return (
    <div className="absolute left-4 top-4">
      <BackButton label="Back" fallback={to} />
    </div>
  );
}

/** The error pages' main button. */
export function ErrorPageHomeButton() {
  const { to, label } = useHomeTarget();
  return <Button asChild><Link to={to}>{label}</Link></Button>;
}
