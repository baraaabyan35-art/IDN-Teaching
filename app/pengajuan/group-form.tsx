"use client";

import { Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { programs } from "@/lib/pilot";
import { saveDraft } from "./actions";
import { ServerActionObserver, SubmitButton } from "./submit-button";

export type RosterOption = { id: string; name: string; className: string; status?: string };

type Draft = {
  id: string;
  draftVersion: number;
  applicantName: string;
  institution: string;
  location?: string | null;
  activity: string;
  members: string[];
  memberIds: string[];
  studentNote?: string | null;
  program?: string | null;
};

type FormError = { id: string; message: string };

export function GroupForm({ draft, initialProgram, roster, legacy, restoreOnError = false }: {
  draft?: Draft;
  initialProgram: string;
  roster: RosterOption[];
  legacy: boolean;
  restoreOnError?: boolean;
}) {
  const [program, setProgram] = useState(initialProgram);
  const [members, setMembers] = useState(() => {
    if (!draft) return [];
    return draft.members.map((name, index) => roster.find((student) => student.id === draft.memberIds[index]) ??
      { id: "", name, className: "", status: "Pilih ulang dari daftar" });
  });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [className, setClassName] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const addMemberButton = useRef<HTMLButtonElement>(null);

  const resetPending = useCallback(() => {
    submittingRef.current = false;
    setSubmitting(false);
  }, []);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) resetPending();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [resetPending]);
  const baseId = useId();
  const programFieldId = `${baseId}-program`;
  const applicantFieldId = `${baseId}-applicant`;
  const institutionFieldId = `${baseId}-institution`;
  const locationFieldId = `${baseId}-location`;
  const memberHeadingId = `${baseId}-members`;
  const legacyMembersFieldId = `${baseId}-legacy-members`;
  const activityFieldId = `${baseId}-activity`;
  const noteFieldId = `${baseId}-note`;
  const retainKey = `idn-draft:${draft?.id ?? (initialProgram || "new")}`;
  const maxMembers = program === "visit" ? 2 : 5;
  const overLimit = !legacy && members.length > maxMembers;
  const classes = Array.from(new Set(roster.map((student) => student.className).filter(Boolean))).sort();
  const query = search.trim().toLocaleLowerCase("id-ID");
  const options = roster.filter((student) => (!className || student.className === className) &&
    student.name.toLocaleLowerCase("id-ID").includes(query) &&
    !members.some((member) => member.id === student.id));

  useEffect(() => {
    try {
      if (!restoreOnError) {
        window.sessionStorage.removeItem(retainKey);
        if (draft?.id && initialProgram) {
          window.sessionStorage.removeItem(`idn-draft:${initialProgram}`);
        }
        return;
      }
      const raw = window.sessionStorage.getItem(retainKey);
      const form = formRef.current;
      if (!raw || !form) return;
      const saved = JSON.parse(raw) as Record<string, unknown>;
      const setField = (name: string, val: unknown) => {
        if (typeof val !== "string") return;
        const el = form.elements.namedItem(name);
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
          el.value = val;
        }
      };
      setField("applicantName", saved.applicantName);
      setField("institution", saved.institution);
      setField("location", saved.location);
      setField("activity", saved.activity);
      setField("studentNote", saved.studentNote);
      if (legacy) setField("members", saved.membersText);
      const timer = window.setTimeout(() => {
        if (legacy && typeof saved.program === "string" && Object.hasOwn(programs, saved.program)) {
          setProgram(saved.program);
        }
        if (!legacy && Array.isArray(saved.memberIds)) {
          const byId = new Map(roster.map((student) => [student.id, student]));
          const restored = saved.memberIds
            .filter((id): id is string => typeof id === "string")
            .map((id) => byId.get(id))
            .filter((student): student is RosterOption => Boolean(student));
          if (restored.length > 0) setMembers(restored);
        }
      }, 0);
      return () => window.clearTimeout(timer);
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }, [draft?.id, initialProgram, legacy, restoreOnError, retainKey, roster]);

  const persistDraft = (nextMembers = members, nextProgram = program) => {
    const form = formRef.current;
    if (!form) return;
    const readVal = (name: string) => {
      const el = form.elements.namedItem(name);
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
        ? el.value : "";
    };
    try {
      window.sessionStorage.setItem(retainKey, JSON.stringify({
        program: nextProgram,
        applicantName: readVal("applicantName"),
        institution: readVal("institution"),
        location: readVal("location"),
        activity: readVal("activity"),
        studentNote: readVal("studentNote"),
        membersText: legacy ? readVal("members") : "",
        memberIds: nextMembers.map((student) => student.id).filter(Boolean),
      }));
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  };

  const errorFor = (id: string) => errors.find((item) => item.id === id)?.message;

  const validate = (): FormError[] => {
    const form = formRef.current;
    if (!form) return [];
    const readVal = (name: string) => {
      const el = form.elements.namedItem(name);
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
        ? el.value : "";
    };
    const nextErrors: FormError[] = [];
    if (legacy) {
      if (!program || !Object.hasOwn(programs, program)) {
        nextErrors.push({ id: programFieldId, message: "Pilih jenis kegiatan." });
      }
      const applicant = readVal("applicantName").trim();
      if (!applicant || applicant.length > 100) {
        nextErrors.push({ id: applicantFieldId, message: "Isi nama kelompok (maksimal 100 karakter)." });
      }
    }
    const institution = readVal("institution").trim();
    if (!institution || institution.length > 150) {
      nextErrors.push({
        id: institutionFieldId,
        message: program === "visit"
          ? "Isi nama instansi tujuan (maksimal 150 karakter)."
          : "Isi nama sekolah tujuan (maksimal 150 karakter).",
      });
    }
    if (!legacy) {
      const location = readVal("location").trim();
      if (!location || location.length > 160) {
        nextErrors.push({ id: locationFieldId, message: "Isi lokasi kegiatan (maksimal 160 karakter)." });
      }
      if (members.some((student) => !student.id)) {
        nextErrors.push({ id: memberHeadingId, message: "Ada anggota yang perlu dipilih ulang dari daftar siswa." });
      } else if (members.length < 1) {
        nextErrors.push({ id: memberHeadingId, message: `Pilih minimal 1 siswa (maksimal ${maxMembers} santri).` });
      } else if (members.length > maxMembers) {
        nextErrors.push({
          id: memberHeadingId,
          message: `Program ini maksimal ${maxMembers} santri. Hapus ${members.length - maxMembers} anggota sebelum menyimpan.`,
        });
      }
    } else {
      const rawMembers = readVal("members");
      const list = rawMembers.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (rawMembers.length > 508 || list.length < 1 || list.length > maxMembers || list.some((line) => line.length > 100)) {
        nextErrors.push({ id: legacyMembersFieldId, message: `Isi 1–${maxMembers} nama anggota (1 nama per baris).` });
      }
      const activity = readVal("activity").trim();
      if (!activity || activity.length > 500) {
        nextErrors.push({ id: activityFieldId, message: "Isi rencana kegiatan (maksimal 500 karakter)." });
      }
    }
    const note = readVal("studentNote");
    if (note.length > 500) {
      nextErrors.push({ id: noteFieldId, message: "Catatan untuk PIC maksimal 500 karakter." });
    }
    return nextErrors;
  };

  return (
    <form
      ref={formRef}
      action={saveDraft}
      noValidate
      className="submission-form group-form task-form"
      onInput={() => {
        if (errors.length > 0) setErrors([]);
        persistDraft();
      }}
      onChange={() => {
        if (errors.length > 0) setErrors([]);
        persistDraft();
      }}
      onSubmit={(event) => {
        if (submittingRef.current) {
          event.preventDefault();
          return;
        }
        persistDraft();
        const nextErrors = validate();
        if (nextErrors.length > 0) {
          event.preventDefault();
          setErrors(nextErrors);
          const target = document.getElementById(nextErrors[0].id);
          if (target) target.focus();
          return;
        }
        submittingRef.current = true;
        window.setTimeout(() => setSubmitting(true), 0);
      }}
    >
      <ServerActionObserver onSettled={resetPending} />
      {errors.length > 0 && (
        <div className="form-error-summary" role="alert">
          <strong>Periksa isian berikut sebelum menyimpan:</strong>
          <ul>
            {errors.map((err) => (
              <li key={err.id}>
                <button
                  type="button"
                  onClick={() => document.getElementById(err.id)?.focus()}
                >
                  {err.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft && <>
        <input type="hidden" name="draftId" value={draft.id} />
        <input type="hidden" name="draftVersion" value={draft.draftVersion} />
      </>}
      {legacy ? null : <>
        <input type="hidden" name="program" value={program} />
        <input type="hidden" name="applicantName" value={draft?.applicantName ?? `Kelompok ${members[0]?.name ?? ""}`.slice(0, 100)} />
        <input type="hidden" name="activity" value={draft?.activity ?? programs[program as keyof typeof programs] ?? ""} />
      </>}
      <div className="group-fields">
        {legacy && <><label htmlFor={programFieldId}>Jenis kegiatan
          <select id={programFieldId} name="program" required value={program}
            aria-invalid={Boolean(errorFor(programFieldId)) || undefined}
            onChange={(event) => {
              const nextProg = event.target.value;
              setProgram(nextProg);
              setErrors([]);
              persistDraft(members, nextProg);
            }}>
            <option value="" disabled>Pilih kegiatan</option>
            {Object.entries(programs).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {errorFor(programFieldId) && <span className="field-error">{errorFor(programFieldId)}</span>}
        </label>
        <label htmlFor={applicantFieldId}>Nama kelompok
          <input id={applicantFieldId} name="applicantName" required maxLength={100} defaultValue={draft?.applicantName}
            aria-invalid={Boolean(errorFor(applicantFieldId)) || undefined} />
          {errorFor(applicantFieldId) && <span className="field-error">{errorFor(applicantFieldId)}</span>}
        </label></>}
        <label htmlFor={institutionFieldId}>{program === "visit" ? "Instansi tujuan" : "Sekolah tujuan"}
          <input id={institutionFieldId} name="institution" required maxLength={150}
            placeholder={program === "visit" ? "Contoh: PT Telkom Indonesia" : "Contoh: SMAN 1 Jonggol"}
            defaultValue={draft?.institution}
            aria-invalid={Boolean(errorFor(institutionFieldId)) || undefined} />
          <small className="field-hint">Tulis nama resmi {program === "visit" ? "instansi/perusahaan" : "sekolah"} tujuan.</small>
          {errorFor(institutionFieldId) && <span className="field-error">{errorFor(institutionFieldId)}</span>}
        </label>
        <label htmlFor={locationFieldId}>Lokasi kegiatan
          <input id={locationFieldId} name="location" placeholder="Contoh: Jonggol, Bogor" required={!legacy}
            maxLength={160} defaultValue={draft?.location ?? ""}
            aria-invalid={Boolean(errorFor(locationFieldId)) || undefined} />
          <small className="field-hint">Cantumkan kecamatan dan kota/kabupaten tujuan.</small>
          {errorFor(locationFieldId) && <span className="field-error">{errorFor(locationFieldId)}</span>}
        </label>
      </div>
      {legacy ? <label htmlFor={legacyMembersFieldId}>Nama anggota
        <textarea id={legacyMembersFieldId} name="members" required maxLength={508} rows={4} defaultValue={draft?.members.join("\n")}
          aria-invalid={Boolean(errorFor(legacyMembersFieldId)) || undefined} />
        <small className="field-hint">Satu nama per baris, termasuk perwakilan. Maks. {maxMembers} santri.</small>
        {errorFor(legacyMembersFieldId) && <span className="field-error">{errorFor(legacyMembersFieldId)}</span>}
      </label> : (
        <fieldset className="group-members">
          <div className="group-members-head">
            <legend tabIndex={-1} id={memberHeadingId}>Anggota kelompok</legend>
            <span className="member-limit-badge">Maks. {maxMembers} santri</span>
          </div>
          <p className="member-count" aria-live="polite">
            {members.length} dari {maxMembers} anggota dipilih · Sertakan perwakilan kelompok.
          </p>
          <input type="hidden" name="members" value={members.map((student) => student.name).join("\n")} />
          {members.filter((student) => student.id).map((student) => (
            <input key={student.id} type="hidden" name="memberIds" value={student.id} />
          ))}
          {members.length > 0 && <ul className="member-list">
            {members.map((student, index) => <li key={student.id || `legacy-${index}`}>
              <div><strong>{student.name}</strong><MemberContext student={student} /></div>
              <button type="button" className="member-remove" aria-label={`Hapus ${student.name}`}
                onClick={() => {
                  const nextMembers = members.filter((_, position) => position !== index);
                  setMembers(nextMembers);
                  setErrors([]);
                  persistDraft(nextMembers);
                  const nextFocus = addMemberButton.current ?? document.getElementById(memberHeadingId);
                  nextFocus?.focus();
                }}>
                <X size={18} aria-hidden="true" />
              </button>
            </li>)}
          </ul>}
          {overLimit && (
            <p className="form-alert" role="alert">
              Program ini maksimal {maxMembers} santri. Hapus {members.length - maxMembers} anggota sebelum menyimpan.
            </p>
          )}
          {roster.length > 0 ? (
            <Dialog open={open} onOpenChange={(next) => {
              setOpen(next && members.length < maxMembers);
              if (!next) { setSearch(""); setClassName(""); }
            }}>
              <DialogTrigger ref={addMemberButton} className="secondary member-add" type="button" aria-disabled={members.length >= maxMembers}>
                <Plus size={17} aria-hidden="true" /> Tambah anggota
              </DialogTrigger>
              <DialogContent className="member-picker" showCloseButton={false}>
                <div className="member-picker-title">
                  <DialogTitle>Pilih siswa</DialogTitle>
                  <DialogClose type="button" aria-label="Tutup daftar siswa"><X size={20} aria-hidden="true" /></DialogClose>
                </div>
                <DialogDescription>{members.length} dari {maxMembers} anggota sudah dipilih (maks. {maxMembers} santri).</DialogDescription>
                <div className="member-picker-filters">
                  <label>
                    <span><Search size={15} aria-hidden="true" /> Cari nama siswa</span>
                    <input type="search" placeholder="Ketik nama siswa…" value={search} onChange={(event) => setSearch(event.target.value)} />
                  </label>
                  <label>Kelas
                    <select value={className} onChange={(event) => setClassName(event.target.value)}>
                      <option value="">Semua kelas</option>
                      {classes.map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                </div>
                <ul className="member-options" aria-label="Daftar siswa tersedia">
                  {options.map((student) => <li key={student.id}>
                    <button type="button" onClick={() => {
                      const nextMembers = [...members, student];
                      setMembers(nextMembers);
                      setErrors([]);
                      persistDraft(nextMembers);
                      setOpen(false);
                      setSearch("");
                      setClassName("");
                    }}>
                      <strong>{student.name}</strong>
                      <MemberContext student={student} />
                    </button>
                  </li>)}
                </ul>
                {options.length === 0 && <p role="status">Tidak ada siswa yang cocok.</p>}
              </DialogContent>
            </Dialog>
          ) : <p>Daftar siswa belum tersedia. Hubungi PIC untuk menyiapkan data siswa.</p>}
          {members.length === maxMembers && <p role="status">Batas {maxMembers} anggota tercapai.</p>}
          {errorFor(memberHeadingId) && !overLimit && <p className="field-error" role="alert">{errorFor(memberHeadingId)}</p>}
        </fieldset>
      )}
      {legacy && <label htmlFor={activityFieldId}>Rencana kegiatan
        <textarea id={activityFieldId} name="activity" required maxLength={500} rows={3} defaultValue={draft?.activity}
          aria-invalid={Boolean(errorFor(activityFieldId)) || undefined} />
        {errorFor(activityFieldId) && <span className="field-error">{errorFor(activityFieldId)}</span>}
      </label>}
      <label htmlFor={noteFieldId}>Catatan untuk PIC (opsional)
        <textarea id={noteFieldId} name="studentNote" rows={3} maxLength={500}
          placeholder="Contoh: Tanggal ujian sekolah atau kontak pendamping mitra (opsional)."
          defaultValue={draft?.studentNote ?? ""}
          aria-invalid={Boolean(errorFor(noteFieldId)) || undefined} />
        <small className="field-hint">Opsional, maksimal 500 karakter.</small>
        {errorFor(noteFieldId) && <span className="field-error">{errorFor(noteFieldId)}</span>}
      </label>
      <div className="task-actions"><SubmitButton pendingLabel="Menyimpan draf…" disabled={submitting}>Simpan dan lihat pratinjau</SubmitButton></div>
    </form>
  );
}

function MemberContext({ student }: { student: RosterOption }) {
  return <small>{[student.className, student.status].filter(Boolean).join(" · ")}</small>;
}
