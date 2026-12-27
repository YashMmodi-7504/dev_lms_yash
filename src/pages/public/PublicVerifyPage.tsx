import { useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, BadgeCheck, CircleHelp, Loader2, RotateCw, SearchX, ShieldQuestion } from "lucide-react";
import { CERT_UID_RE, useVerifyCertificate } from "@/api/certification";
import { formatDate } from "@/lib/catalog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * ELAM-402 · T52 — public certificate verification at /verify/:certificateUid (and /verify with an ID box).
 * No sign-in and no token: it uses the separate public client, so it can never trigger the sign-in redirect.
 * The ID is checked for shape first (1–128 letters, digits, "-" or "_"); a bad link makes no request.
 * Details are shown only for a VALID answer; anything else the server sends is never shown as valid.
 */
export function PublicVerifyPage() {
  const { certificateUid } = useParams();
  const uid = (certificateUid ?? "").trim();
  const hasUid = certificateUid !== undefined;
  const valid = hasUid && CERT_UID_RE.test(uid);
  const q = useVerifyCertificate(uid, valid);

  let content: ReactNode;
  if (!hasUid) {
    content = (
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div>
            <h1 className="text-xl font-semibold">Verify a certificate</h1>
            <p className="mt-1 text-sm text-muted-foreground">Enter the certificate ID printed on the certificate, or scan its QR code.</p>
          </div>
          <IdForm />
        </CardContent>
      </Card>
    );
  } else if (!valid) {
    content = (
      <Result tone="warning" icon={<AlertTriangle />} title="Invalid certificate link" testId="verify-invalid">
        <p>This link doesn't contain a valid certificate ID. Check the link, or enter the ID below.</p>
        <IdForm />
      </Result>
    );
  } else if (q.isLoading) {
    content = (
      <Card>
        <CardContent role="status" className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Checking certificate…
        </CardContent>
      </Card>
    );
  } else if (q.isError) {
    content = (
      <Result tone="neutral" icon={<CircleHelp />} title="We couldn't check this right now" testId="verify-error">
        <p>Something went wrong on our side or with the connection. This doesn't mean the certificate is invalid.</p>
        <Button variant="outline" onClick={() => q.refetch()} disabled={q.isFetching}>
          {q.isFetching ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCw aria-hidden="true" />} Retry
        </Button>
      </Result>
    );
  } else if (q.data?.status === "VALID" && q.data.certificate) {
    const c = q.data.certificate;
    content = (
      <Result tone="success" icon={<BadgeCheck />} title="Verified certificate" testId="verify-valid">
        <p>This certificate was issued by Edunet Foundation.</p>
        <dl className="grid gap-3 rounded-md border bg-background p-4 text-left text-sm text-foreground">
          <Row label="Student">{c.studentName}</Row>
          <Row label="Program">{c.programName}</Row>
          <Row label="Issued on">{c.issuedAt ? formatDate(c.issuedAt.slice(0, 10)) : "—"}</Row>
          <Row label="Certificate ID"><span className="break-all font-mono text-xs">{uid}</span></Row>
        </dl>
      </Result>
    );
  } else if (q.data?.status === "NOT_FOUND") {
    content = (
      <Result tone="neutral" icon={<SearchX />} title="No certificate found for this ID" testId="verify-not-found">
        <p>Check that the ID matches the one on the certificate.</p>
        <p className="break-all font-mono text-xs">{uid}</p>
        <IdForm />
      </Result>
    );
  } else {
    content = (
      <Result tone="neutral" icon={<ShieldQuestion />} title="This certificate cannot be verified" testId="verify-unverifiable">
        <p>Contact Edunet Foundation if you need to confirm this certificate.</p>
        <p className="break-all font-mono text-xs">{uid}</p>
      </Result>
    );
  }

  return (
    <div data-testid="verify-page">
      <title>Verify certificate · Edunet Unified LMS</title>
      <meta name="robots" content="noindex" />
      {content}
      <p className="mt-6 text-center text-xs text-muted-foreground">Edunet Foundation · Certificate verification for Edunet Unified LMS</p>
    </div>
  );
}

function Result({ tone, icon, title, testId, children }: { tone: "success" | "warning" | "neutral"; icon: ReactNode; title: string; testId: string; children: ReactNode }) {
  return (
    <Card
      data-testid={testId}
      className={cn(
        tone === "success" && "border-success/40 bg-success/5",
        tone === "warning" && "border-warning/50 bg-warning/10",
      )}
    >
      <CardContent className="space-y-3 pt-6 text-center text-sm text-muted-foreground">
        <div
          className={cn(
            "mx-auto flex size-12 items-center justify-center rounded-full [&_svg]:size-6",
            tone === "success" ? "bg-success/15 text-[oklch(0.42_0.12_150)]" : tone === "warning" ? "bg-warning/20 text-[oklch(0.45_0.1_70)]" : "bg-muted text-muted-foreground",
          )}
          aria-hidden="true"
        >
          {icon}
        </div>
        <h1 className="text-xl font-semibold text-foreground">{title}</h1>
        {children}
      </CardContent>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words font-medium">{children}</dd>
    </div>
  );
}

function IdForm() {
  const navigate = useNavigate();
  const [id, setId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = id.trim();
    if (!CERT_UID_RE.test(v)) { setError("Enter the ID exactly as printed: letters, numbers, - or _."); return; }
    setError(null);
    navigate(`/verify/${encodeURIComponent(v)}`);
  };
  return (
    <form onSubmit={submit} className="space-y-2 text-left" noValidate>
      <Label htmlFor="verify-id">Certificate ID</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="verify-id"
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="Enter certificate ID"
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={error ? "verify-id-error" : undefined}
          maxLength={128}
        />
        <Button type="submit">Verify</Button>
      </div>
      {error && <p id="verify-id-error" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
