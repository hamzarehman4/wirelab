import { route } from "../../../../../lib/api";
import { exportProject } from "../../../../../lib/store";

export const dynamic = "force-dynamic";

/** GET — the project as a file to download; "Import" on the Projects page reads it back. */
export const GET = route(async (_request, db, { id }) => {
  const file = await exportProject(db, id);
  const slug = file.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  return new Response(JSON.stringify(file, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${slug}.lab.json"`, "Cache-Control": "no-store" }
  });
});
