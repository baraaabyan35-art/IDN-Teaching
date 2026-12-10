import { picUser } from "@/app/workspace-auth";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { issueApprovedLetter } from "../issue-letter";

export async function POST(request: Request) {
  const pic = await picUser();
  if (!pic) return new Response(null, { status: 403 });
  const form = await readAccountForm(request);
  const id = form?.get("id");
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    return new Response(null, { status: 400 });
  }
  const status = await issueApprovedLetter(id, pic);
  if (status === "unavailable") return new Response(null, { status: 404 });
  return accountRedirect(`/pengajuan?surat=${id}&delivery=${status}#pengiriman`);
}
