import { Link } from "react-router-dom";
import { Award, BookOpen, CalendarCheck, ClipboardCheck, ExternalLink, GraduationCap, type LucideIcon } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { dashboardPath } from "@/auth/roles";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const EDUNET_WEBSITE = "https://edunetfoundation.org";

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: BookOpen, title: "Learn at your pace", text: "Open your course modules — PDFs and videos — in the order your trainer set." },
  { icon: CalendarCheck, title: "Live classes and attendance", text: "Join scheduled sessions and see your attendance as it's marked." },
  { icon: ClipboardCheck, title: "Tests and projects", text: "Take timed tests, team up for your capstone project and see your results." },
  { icon: Award, title: "Certificates", text: "Earn a certificate when you finish. Anyone can check it with its QR code." },
];

const AUDIENCES: { who: string; what: string }[] = [
  { who: "Students", what: "Follow your course, attend classes, take tests and download your certificate." },
  { who: "Trainers", what: "Run your batches: mark attendance, set tests and review projects." },
  { who: "Program teams", what: "Set up programs, institutions, courses and batches, and track progress." },
];

/**
 * ELAM-104 — Public home page at "/".
 * Logged-out visitors get Login buttons; a logged-in user gets "Go to my dashboard"
 * (their role's home, or /change-password on first login).
 */
export function HomePage() {
  const { user } = useAuth();
  const target = user ? dashboardPath(user) : "/login";
  const label = user ? "Go to my dashboard" : "Login";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-2 font-semibold">
            <GraduationCap className="size-6 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">Edunet Unified LMS</span>
          </Link>
          <Button asChild size="sm" className="shrink-0"><Link to={target}>{label}</Link></Button>
        </div>
      </header>

      <main className="flex-1">
        <section className="bg-muted/40">
          <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
            <h1 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Learn, teach and run skills programs in one place</h1>
            <p className="mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">
              The Edunet Unified LMS brings together courses, live classes, attendance, tests, projects and certificates for every Edunet Foundation program.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg"><Link to={target}>{label}</Link></Button>
              <Button asChild size="lg" variant="outline">
                <a href={EDUNET_WEBSITE} target="_blank" rel="noopener noreferrer">
                  About Edunet Foundation <ExternalLink aria-hidden="true" />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </Button>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6" aria-labelledby="features-title">
          <h2 id="features-title" className="text-2xl font-semibold tracking-tight">What you can do here</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <Card key={title}>
                <CardHeader className="pb-2">
                  <Icon className="size-6 text-primary" aria-hidden="true" />
                  <CardTitle className="pt-2 text-base">{title}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">{text}</CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="border-t bg-muted/40" aria-labelledby="audience-title">
          <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
            <h2 id="audience-title" className="text-2xl font-semibold tracking-tight">Who it's for</h2>
            <ul className="mt-6 grid gap-6 sm:grid-cols-3">
              {AUDIENCES.map(({ who, what }) => (
                <li key={who}>
                  <h3 className="font-medium">{who}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{what}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} Edunet Foundation</p>
          <a href={EDUNET_WEBSITE} target="_blank" rel="noopener noreferrer" className="hover:text-foreground hover:underline">
            edunetfoundation.org<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
