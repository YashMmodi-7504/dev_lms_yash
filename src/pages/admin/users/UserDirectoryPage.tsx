import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import type { User } from "@/types/users";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { AllUsersView, FILTER_KEYS } from "./AllUsersView";
import { BROWSE_KEYS, BrowseByProgram } from "./BrowseByProgram";
import { UserDetailsDialog } from "./UserDetailsDialog";
import { useUserActions } from "./UserActions";

type Mode = "all" | "browse";
const MODES = [
  { value: "all", label: "All Users" },
  { value: "browse", label: "Browse by Program" },
] as const;

/**
 * ELAM-139 · T17 — User directory at /admin/users, in two modes (ELAM-164):
 * All Users (the searchable, filtered, paged table; ELAM-165/166) and Browse by Program (Program › Institution ›
 * Batch › roster; ELAM-321–324). The mode and the browse position live in the URL
 * (?view=browse&program=1&institution=2&batch=5), so refresh and Back keep them. Details open from ?user=<id> in both.
 */
export function UserDirectoryPage() {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const actions = useUserActions();
  const mode: Mode = sp.get("view") === "browse" ? "browse" : "all";

  /** Switching mode keeps nothing from the other mode: its search, filters and paging apply to All Users only. */
  const setMode = (next: Mode) => {
    if (next === mode) return;
    const params = new URLSearchParams(sp);
    for (const k of [...FILTER_KEYS, "page", "limit", "user", ...BROWSE_KEYS]) params.delete(k);
    if (next === "browse") params.set("view", "browse");
    setSp(params);
  };

  // ---- details from the URL ----
  const viewId = sp.get("user") ?? undefined;
  const openDetails = (u: User) => {
    const next = new URLSearchParams(sp);
    next.set("user", String(u.id));
    setSp(next, { state: { detailsFromList: true } });
  };
  const closeDetails = () => {
    if ((location.state as { detailsFromList?: boolean } | null)?.detailsFromList) navigate(-1);
    else { const next = new URLSearchParams(sp); next.delete("user"); setSp(next, { replace: true }); }
  };

  return (
    <div>
      <PageHeader
        title="Users"
        description="Everyone who can sign in: Super Admins, trainers and students. New users get an email with a temporary password."
        actions={<Button onClick={actions.openNew}><Plus aria-hidden="true" /> New user</Button>}
      />

      <Segmented
        id="user-directory-mode"
        options={MODES}
        value={mode}
        onChange={setMode}
        ariaLabel="How to show users"
        className="mb-4 w-full sm:w-auto"
      />

      {mode === "all" ? <AllUsersView actions={actions} onView={openDetails} /> : <BrowseByProgram actions={actions} onView={openDetails} />}

      <UserDetailsDialog userId={viewId} onClose={closeDetails} onEdit={actions.openEdit} />
      {actions.dialogs}
    </div>
  );
}
