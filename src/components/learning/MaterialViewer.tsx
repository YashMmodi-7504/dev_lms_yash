import { useEffect, useState } from "react";
import { Download, ExternalLink, FileText, FileWarning, Link2, Loader2, PlayCircle } from "lucide-react";
import type { LearningModule, Material } from "@/types/learning";
import { Button } from "@/components/ui/button";

/**
 * ELAM-215 — shows a module's learning material: PDFs inline with Open/Download and a fallback,
 * YouTube and Vimeo links as embeds, any other link as an "Open resource" card. A module can have several materials.
 */

/** The module's materials: the server's list when sent, otherwise its single material_type/material_url. */
export function moduleMaterials(m: LearningModule): Material[] {
  if (m.materials?.length) return m.materials;
  return m.material_url && m.material_type ? [{ type: m.material_type, url: m.material_url, title: m.title }] : [];
}

/** An embeddable player URL for YouTube and Vimeo https links; null for anything else. */
export function embedUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const id = /^[\w-]{6,20}$/;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = u.pathname === "/watch" ? u.searchParams.get("v") : u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1];
    return v && id.test(v) ? `https://www.youtube-nocookie.com/embed/${v}` : null;
  }
  if (host === "youtu.be") {
    const v = u.pathname.slice(1);
    return id.test(v) ? `https://www.youtube-nocookie.com/embed/${v}` : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const v = u.pathname.match(/(?:^|\/)(\d{5,12})(?:\/|$)/)?.[1];
    return v ? `https://player.vimeo.com/video/${v}` : null;
  }
  return null;
}

const fileName = (url: string, title?: string) => {
  if (title) return `${title.replace(/[^\w\- ]+/g, "").trim() || "document"}.pdf`;
  try { return decodeURIComponent(new URL(url, window.location.href).pathname.split("/").pop() || "document.pdf"); } catch { return "document.pdf"; }
};

/**
 * Checks that a PDF can be reached before showing it inline, so a broken link shows the fallback
 * instead of a blank or error frame. Cross-site links can only be checked for "reachable" (opaque response).
 */
function usePdfCheck(url: string) {
  const [state, setState] = useState<"checking" | "ok" | "failed">("checking");
  useEffect(() => {
    let live = true;
    setState("checking");
    const run = async () => {
      try {
        const abs = new URL(url, window.location.href);
        const local = abs.protocol === "blob:" || abs.origin === window.location.origin;
        const res = await fetch(abs.href, { method: abs.protocol === "blob:" ? "GET" : "HEAD", mode: local ? "same-origin" : "no-cors" });
        if (res.type === "opaque") return "ok" as const;
        if (!res.ok) return "failed" as const;
        const type = res.headers.get("content-type") ?? "";
        return type && !type.includes("pdf") ? ("failed" as const) : ("ok" as const);
      } catch {
        return "failed" as const;
      }
    };
    void run().then((s) => { if (live) setState(s); });
    return () => { live = false; };
  }, [url]);
  return state;
}

function PdfMaterial({ m }: { m: Material }) {
  const state = usePdfCheck(m.url);
  const name = fileName(m.url, m.title);
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <a href={m.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /> Open in new tab</a>
      </Button>
      <Button asChild variant="outline" size="sm">
        <a href={m.url} download={name} rel="noopener noreferrer"><Download aria-hidden="true" /> Download</a>
      </Button>
    </div>
  );
  return (
    <div className="space-y-2" data-testid="material-pdf" data-state={state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium"><FileText className="size-4 text-muted-foreground" aria-hidden="true" /> {m.title ?? "PDF document"}</p>
        {actions}
      </div>
      {state === "checking" ? (
        <div role="status" className="flex h-40 items-center justify-center gap-2 rounded-md border text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading document…
        </div>
      ) : state === "failed" ? (
        <PdfFallback />
      ) : (
        <object data={m.url} type="application/pdf" aria-label={m.title ?? "PDF document"} className="h-[70vh] min-h-80 w-full rounded-md border bg-muted">
          {/* Shown by browsers that can't display PDFs inline. */}
          <PdfFallback inline />
        </object>
      )}
    </div>
  );
}

function PdfFallback({ inline }: { inline?: boolean }) {
  return (
    <div role={inline ? undefined : "alert"} className="flex flex-col items-center gap-2 rounded-md border border-dashed px-4 py-10 text-center" data-testid="pdf-fallback">
      <FileWarning className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="font-medium">{inline ? "This PDF can't be shown here" : "We couldn't load this PDF"}</p>
      <p className="max-w-sm text-sm text-muted-foreground">Try opening it in a new tab or downloading it. If it still doesn't open, tell your trainer.</p>
    </div>
  );
}

function VideoMaterial({ m, src }: { m: Material; src: string }) {
  return (
    <div className="space-y-2" data-testid="material-video">
      <p className="flex items-center gap-1.5 text-sm font-medium"><PlayCircle className="size-4 text-muted-foreground" aria-hidden="true" /> {m.title ?? "Video"}</p>
      <div className="aspect-video w-full overflow-hidden rounded-md border bg-black">
        <iframe
          src={src}
          title={m.title ?? "Video"}
          className="size-full"
          loading="lazy"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    </div>
  );
}

function LinkMaterial({ m }: { m: Material }) {
  let host = "";
  try { host = new URL(m.url).hostname; } catch { /* shown without a host */ }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4" data-testid="material-link">
      <div className="flex min-w-0 items-center gap-2">
        <Link2 className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-medium">{m.title ?? "External resource"}</p>
          {host && <p className="break-all text-xs text-muted-foreground">{host}</p>}
        </div>
      </div>
      <Button asChild size="sm" variant="outline">
        <a href={m.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /> Open resource</a>
      </Button>
    </div>
  );
}

export function MaterialViewer({ module }: { module: LearningModule }) {
  const list = moduleMaterials(module);
  if (list.length === 0) {
    return (
      <div className="rounded-md border border-dashed px-4 py-10 text-center text-sm text-muted-foreground" data-testid="no-material">
        This module has no learning material yet.
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {list.map((m, i) => {
        if (m.type === "PDF") return <PdfMaterial key={`${i}-${m.url}`} m={m} />;
        const src = embedUrl(m.url);
        return src ? <VideoMaterial key={`${i}-${m.url}`} m={m} src={src} /> : <LinkMaterial key={`${i}-${m.url}`} m={m} />;
      })}
    </div>
  );
}
