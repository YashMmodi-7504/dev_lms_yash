import { Outlet, useLocation } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { BackButton } from "./BackButton";

const EDUNET_WEBSITE = "https://edunetfoundation.org";

/** Back control for the public screens, per the navigation standard. */
function AuthBack({ pathname }: { pathname: string }) {
  if (pathname === "/login") return <BackButton label="Edunet website" href={EDUNET_WEBSITE} />;
  if (pathname === "/forgot-password" || pathname === "/reset-password") return <BackButton label="Back to sign in" to="/login" />;
  return <BackButton label="Back" fallback="/" />; // /verify/:certificateUid
}

/** Centered card layout for login / password screens and the public verify page. */
export function AuthLayout() {
  const { pathname } = useLocation();
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-muted/40 px-4 pb-10 pt-16">
      <div className="absolute left-4 top-4">
        <AuthBack pathname={pathname} />
      </div>
      <div className="mb-6 flex items-center gap-2 text-lg font-semibold">
        <GraduationCap className="size-6 text-primary" />
        Edunet Unified LMS
      </div>
      <div className="w-full max-w-md">
        <Outlet />
      </div>
    </div>
  );
}
