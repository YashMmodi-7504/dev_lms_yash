import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Award, Check, Copy, Download, ExternalLink, Eye, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { UseQueryResult } from "@tanstack/react-query";
import { explainCertificateError, fetchCertificatePdf } from "@/api/certification";
import { useAuth } from "@/auth/useAuth";
import type { BatchCertificate, CertificateStatus } from "@/types/certification";
import type { Enrollment } from "@/types/learning";
import { saveBlob } from "@/lib/download";
import { formatDate } from "@/lib/catalog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/states";
import { ListSkeleton, SectionError, SectionTitle } from "@/components/learning/shared";

interface PdfFile { blob: Blob; filename: string }

const STATUS: Record<CertificateStatus, { label: string; variant: "success" | "destructive" | "warning" | "muted" | "default" }> = {
  ISSUED: { label: "Issued", variant: "success" },
  ELIGIBLE: { label: "Eligible", variant: "default" },
  NOT_ELIGIBLE: { label: "Not eligible", variant: "destructive" },
  REVOKED: { label: "Revoked", variant: "muted" },
};

const issuedDate = (iso: string | null | undefined) => (iso ? formatDate(iso.slice(0, 10)) : "—");

/** True on phones (below 640px), where inline PDFs work poorly. */
function useIsPhone() {
  const query = "(max-width: 639px)";
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(query); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * ELAM-31 · T50 — certificates inside the student dashboard, batch by batch (subtasks 84, 85, 389–393).
 * The status of each batch's certificate comes from the enrollments API (`certificate`); nothing is decided here.
 * Preview shows the server's PDF; Download saves the same file (reused if Preview already fetched it).
 */
export function StudentCertificates({ enrollments }: { enrollments: UseQueryResult<Enrollment[]> }) {
  const cache = useRef(new Map<string, Promise<PdfFile>>());
  const [preview, setPreview] = useState<Enrollment | null>(null);

  /** One request per batch: calls made while it's loading share it, later calls reuse the file. A failure isn't kept. */
  const getPdf = useCallback((e: Enrollment): Promise<PdfFile> => {
    const key = String(e.batch.id);
    const hit = cache.current.get(key);
    if (hit) return hit;
    const p = fetchCertificatePdf(e.batch.id).then((file) => ({
      blob: file.blob,
      filename: file.filename ?? `Edunet-Certificate-${e.batch.batch_code}-${e.certificate?.certificateUid ?? "certificate"}.pdf`,
    }));
    cache.current.set(key, p);
    p.catch(() => { if (cache.current.get(key) === p) cache.current.delete(key); });
    return p;
  }, []);

  let body;
  if (enrollments.isLoading) body = <ListSkeleton label="Loading certificates…" />;
  else if (enrollments.isError) body = <SectionError title="Couldn't load your certificates" error={enrollments.error} onRetry={() => enrollments.refetch()} />;
  else if (!enrollments.data?.length) body = <EmptyState title="No certificates yet" description="Certificates appear here, batch by batch, once you're enrolled." />;
  else body = (
    <ul className="divide-y" aria-label="Certificates">
      {enrollments.data.map((e) => <CertificateItem key={String(e.batch.id)} e={e} getPdf={getPdf} onPreview={() => setPreview(e)} />)}
    </ul>
  );

  return (
    <section aria-labelledby="certs-heading">
      <SectionTitle><span id="certs-heading">Certificates</span></SectionTitle>
      <Card>{body}</Card>
      {preview && <PreviewDialog e={preview} getPdf={getPdf} onClose={() => setPreview(null)} />}
    </section>
  );
}

function CertificateItem({ e, getPdf, onPreview }: { e: Enrollment; getPdf: (e: Enrollment) => Promise<PdfFile>; onPreview: () => void }) {
  const { user } = useAuth();
  const c: BatchCertificate | null | undefined = e.certificate;
  const status = c?.status ?? null;
  const st = status ? STATUS[status] : null;

  return (
    <li className="space-y-3 p-4" data-testid="certificate-item" data-status={status ?? "NONE"}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Award className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-mono text-sm font-medium">{e.batch.batch_code}</p>
            <p className="break-words text-xs text-muted-foreground">{e.program.name}</p>
          </div>
        </div>
        {st ? <Badge variant={st.variant}>{st.label}</Badge> : <Badge variant="muted">Not available yet</Badge>}
      </div>

      {status === null && (
        <p className="text-sm text-muted-foreground" data-testid="certificate-message">
          {/* The server sends no certificate yet: either the batch is still running, or it has just closed and its
              eligibility check hasn't finished (the batch status says which). */}
          {e.batch.status === "CLOSED" ? "The batch is closed. Your eligibility is being checked — check back shortly." : "Available after the batch is closed."}
        </p>
      )}

      {status === "NOT_ELIGIBLE" && (
        <div className="text-sm" data-testid="certificate-message">
          <p className="text-muted-foreground">You weren't eligible for a certificate in this batch:</p>
          {c?.reasons?.length ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-5" aria-label="Reasons" data-testid="certificate-reasons">
              {c.reasons.map((r, i) => <li key={`${r.code}-${i}`} className="break-words">{r.message}</li>)}
            </ul>
          ) : null}
        </div>
      )}

      {status === "ELIGIBLE" && <p className="text-sm" data-testid="certificate-message">You're eligible — your certificate is being generated.</p>}

      {status === "REVOKED" && <p className="text-sm text-muted-foreground" data-testid="certificate-message">This certificate has been revoked.</p>}

      {status === "ISSUED" && (
        <>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2" data-testid="certificate-details">
            <Detail label="Student">{user?.full_name ?? "—"}</Detail>
            <Detail label="Program">{e.program.name}</Detail>
            <Detail label="Batch"><span className="font-mono">{e.batch.batch_code}</span></Detail>
            <Detail label="Issued on">{issuedDate(c?.issuedAt)}</Detail>
            <Detail label="Certificate ID"><CertificateId uid={c?.certificateUid ?? ""} /></Detail>
            <Detail label="Status">Issued</Detail>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onPreview} aria-label={`Preview certificate for ${e.batch.batch_code}`}><Eye aria-hidden="true" /> Preview</Button>
            <DownloadButton e={e} getPdf={getPdf} />
          </div>
        </>
      )}
    </li>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function CertificateId({ uid }: { uid: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
      toast.success("Certificate ID copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the ID and copy it yourself.");
    }
  };
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <span className="break-all font-mono text-xs" data-testid="certificate-uid">{uid}</span>
      <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 px-2" onClick={() => void copy()} aria-label="Copy certificate ID">
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </span>
  );
}

function DownloadButton({ e, getPdf, variant = "outline" }: { e: Enrollment; getPdf: (e: Enrollment) => Promise<PdfFile>; variant?: "outline" | "default" }) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const run = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const pdf = await getPdf(e);
      saveBlob(pdf.blob, pdf.filename);
      toast.success("Certificate downloaded", { description: pdf.filename });
    } catch (err) {
      toast.error("Couldn't download the certificate", { description: explainCertificateError(err) });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant={variant} onClick={() => void run()} disabled={busy} aria-busy={busy} aria-label={`Download certificate for ${e.batch.batch_code}`}>
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
      {busy ? "Downloading…" : "Download"}
    </Button>
  );
}

/** Shows the server's PDF from an object URL, revoked when the dialog closes. Phones get "Open in new tab" instead. */
function PreviewDialog({ e, getPdf, onClose }: { e: Enrollment; getPdf: (e: Enrollment) => Promise<PdfFile>; onClose: () => void }) {
  const phone = useIsPhone();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setError(null);
    getPdf(e).then(
      (pdf) => { if (!live) return; made = URL.createObjectURL(pdf.blob); setUrl(made); },
      (err) => { if (live) setError(err); },
    );
    return () => { live = false; if (made) URL.revokeObjectURL(made); setUrl(null); };
  }, [e, getPdf, attempt]);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-4xl" data-testid="certificate-preview">
        <DialogHeader>
          <DialogTitle>Certificate · <span className="font-mono">{e.batch.batch_code}</span></DialogTitle>
          <DialogDescription>{e.program.name}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error ? (
            <Alert variant="destructive" data-testid="preview-error">
              <AlertDescription className="flex flex-wrap items-center gap-2">
                {explainCertificateError(error)}
                <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
              </AlertDescription>
            </Alert>
          ) : !url ? (
            <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Loading certificate…
            </div>
          ) : phone ? (
            <p className="py-4 text-sm text-muted-foreground" data-testid="preview-phone">
              Your certificate is ready. Open it in a new tab to view it, or download it.
            </p>
          ) : (
            <iframe src={url} title={`Certificate for ${e.batch.batch_code}`} className="h-[65vh] w-full rounded border" data-testid="preview-frame" />
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          {url && (
            <Button asChild variant="outline">
              <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /> Open in new tab</a>
            </Button>
          )}
          {url && <DownloadButton e={e} getPdf={getPdf} variant="default" />}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

