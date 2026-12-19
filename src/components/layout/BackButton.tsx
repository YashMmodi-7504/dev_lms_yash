import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * True when there is an earlier screen of this app in the browser history.
 * React Router stores its own position in window.history.state.idx (0 = first entry of this app).
 */
export function hasInAppHistory(): boolean {
  try {
    const idx = (window.history.state as { idx?: unknown } | null)?.idx;
    return typeof idx === "number" && idx > 0;
  } catch {
    return false;
  }
}

/**
 * The one Back control used on every screen (navigation standard).
 * - href: external link (e.g. the Edunet website)
 * - to: always go to this route
 * - otherwise: go back one in-app screen, or to `fallback` when opened from an email / deep link
 */
export function BackButton({
  label = "Back",
  to,
  href,
  fallback = "/",
  disabled = false,
  className,
}: {
  label?: string;
  to?: string;
  href?: string;
  fallback?: string;
  disabled?: boolean;
  className?: string;
}) {
  const navigate = useNavigate();
  const content = <><ArrowLeft aria-hidden="true" /> {label}</>;

  if (disabled) {
    return <Button variant="outline" size="sm" className={className} disabled>{content}</Button>;
  }
  if (href) {
    return <Button asChild variant="outline" size="sm" className={className}><a href={href}>{content}</a></Button>;
  }
  if (to) {
    return <Button asChild variant="outline" size="sm" className={className}><Link to={to}>{content}</Link></Button>;
  }

  const goBack = () => {
    if (hasInAppHistory()) navigate(-1);
    else navigate(fallback, { replace: true });
  };
  return <Button variant="outline" size="sm" className={className} onClick={goBack}>{content}</Button>;
}
