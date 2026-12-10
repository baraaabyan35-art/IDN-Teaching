export function pilotRole(userId: string, configuredPic?: string) {
  return configuredPic && configuredPic === userId ? "pic" : "student";
}

export function readField(form: FormData, key: string, max: number) {
  const raw = form.get(key);
  if (typeof raw !== "string" || raw.length > max) return null;
  return raw.trim() || null;
}

export function readOptionalNote(form: FormData, key: string) {
  const value = form.get(key);
  if (value === null) return null;
  if (typeof value !== "string" || value.length > 500) return undefined;
  return value.trim() || null;
}

export function readSubmission(form: FormData) {
  const applicantName = readField(form, "applicantName", 100);
  const institution = readField(form, "institution", 150);
  const activity = readField(form, "activity", 500);
  return applicantName && institution && activity
    ? { applicantName, institution, activity }
    : null;
}

export function normalizePilotEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export const programs = {
  visit: "Visit industri / institusi",
  "mengajar-pertama": "IDN mengajar pertama",
  "mengajar-lanjutan": "IDN mengajar lanjutan",
};

export function readGroupDraft(form: FormData) {
  const fields = readSubmission(form);
  const program = readField(form, "program", 30);
  const members = readField(form, "members", 508)?.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  if (!fields || !program || !Object.hasOwn(programs, program) || !members ||
      members.length < 1 || members.length > 5 || members.some((name) => name.length > 100)) {
    return null;
  }
  return { ...fields, program, members };
}

export function readPortalDraft(form: FormData) {
  const institution = readField(form, "institution", 150);
  const location = readField(form, "location", 160);
  const program = readField(form, "program", 30);
  const selected = form.getAll("memberIds");
  if (!institution || !location || !program || !Object.hasOwn(programs, program) ||
      !selected.length || selected.length > (program === "visit" ? 2 : 5) ||
      new Set(selected).size !== selected.length ||
      !selected.every((id): id is string => typeof id === "string" && /^[\w-]{1,36}$/.test(id))) return null;
  return { institution, location, program, memberIds: selected };
}
