import type { requireWorkspaceUser } from "@/app/workspace-auth";
import { activityToday, listPortalSchedules } from "@/lib/activity-schedule";
import { needsTeachingPermit, readTeacherPlan, readTeachingPermit, readTeachingReport } from "@/lib/teaching-permit";
import { readApprovedLetter } from "../surat/approved-letter";

export async function loadPermitCase(id: string, user: Awaited<ReturnType<typeof requireWorkspaceUser>>) {
  const letter = await readApprovedLetter(id, user);
  if (!letter || !needsTeachingPermit(letter.data.program)) return;
  const [schedule] = await listPortalSchedules([id]);
  if (!schedule?.confirmedAt || !schedule.startDate || !schedule.endDate || schedule.version !== letter.version) return;
  const permit = await readTeachingPermit(id, letter.version);
  const members = letter.data.memberDetails ?? [];
  const { plan, missing } = permit ? { plan: permit.plan, missing: [] }
    : await readTeacherPlan(members.map((member) => member.className), schedule.isDemo);
  const report = permit?.status === "approved" ? await readTeachingReport(id, letter.version) : undefined;
  const canReport = permit?.status === "approved" && schedule.endDate <= activityToday();
  return { id, letter, schedule, permit, plan, missing, members, report, canReport };
}

export type PermitCase = NonNullable<Awaited<ReturnType<typeof loadPermitCase>>>;
