import { strict as assert } from "node:assert";
import { test } from "node:test";
import { normalizePilotEmail, pilotRole, readGroupDraft, readSubmission } from "../lib/pilot.ts";

test("review rights require an explicitly configured matching account", () => {
  assert.equal(pilotRole("pic", "pic"), "pic");
  assert.equal(pilotRole("student", "pic"), "student");
  assert.equal(pilotRole("pic", ""), "student");
});

test("submission accepts only bounded, nonempty form fields", () => {
  const form = new FormData();
  form.set("applicantName", " Kelompok Uji ");
  form.set("institution", "Sekolah Uji");
  form.set("activity", "Kelas literasi");
  assert.deepEqual(readSubmission(form), {
    applicantName: "Kelompok Uji", institution: "Sekolah Uji", activity: "Kelas literasi"
  });
  form.set("activity", " ".repeat(10));
  assert.equal(readSubmission(form), null);
  form.set("activity", "a".repeat(501));
  assert.equal(readSubmission(form), null);
});


test("student registration uses a normalized exact email", () => {
  assert.equal(normalizePilotEmail("  Student@Example.invalid "), "student@example.invalid");
  assert.equal(normalizePilotEmail("student@example.invalid,other@example.invalid"), null);
});

test("group draft accepts a supported program and one to five member names", () => {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    applicantName: "Kelompok Uji", institution: "Sekolah Uji", activity: "Kelas literasi",
    program: "visit", members: "Satu\r\n Dua \n\nTiga\nEmpat\nLima",
  })) form.set(name, value);
  assert.deepEqual(readGroupDraft(form)?.members, ["Satu", "Dua", "Tiga", "Empat", "Lima"]);
  form.set("members", form.get("members") + "\nEnam");
  assert.equal(readGroupDraft(form), null);
  form.set("members", "Satu");
  form.set("program", "toString");
  assert.equal(readGroupDraft(form), null);
});
