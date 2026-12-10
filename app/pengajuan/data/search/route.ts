import { requireWorkspaceUser } from "../../../workspace-auth";
import { getPickerRoster } from "@/lib/portal-data";

export async function GET(request: Request) {
  const user = await requireWorkspaceUser();
  if (user.role !== "student" && user.role !== "pic") return new Response(null, { status: 403 });
  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100).toLowerCase() ?? "";
  const rows = await getPickerRoster(user.userId);
  return Response.json({ students: rows.filter((row) => [row.name, row.className, row.id]
    .some((value) => value.toLowerCase().includes(query))).slice(0, 50) }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
