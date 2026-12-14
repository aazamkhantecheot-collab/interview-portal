import { isAdmin, unauthorized } from "@/lib/auth";
import { readTable, toRows } from "@/lib/importSheet";

/** Reads an uploaded Excel/CSV list and returns the candidates found, for HR to check before sending. Saves nothing. */
export async function POST(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Please choose a file." }, { status: 400 });
  if (file.size > 5 * 1024 * 1024) return Response.json({ error: "File is larger than 5 MB." }, { status: 400 });
  try {
    const result = toRows(await readTable(file));
    if (!result.found.email) {
      return Response.json({ error: "Could not find an email column. Add a heading row like: Name, Email, Role." }, { status: 400 });
    }
    if (!result.rows.length) return Response.json({ error: "No candidates found in this file." }, { status: 400 });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not read this file." }, { status: 400 });
  }
}
