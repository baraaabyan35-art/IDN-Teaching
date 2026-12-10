import { ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, Clock3 } from "lucide-react";
import { activityToday, getStudentActivityStatuses, listActivityRestrictions, listPortalBlocks, listPortalSchedules, type PortalSchedule } from "@/lib/activity-schedule";
import { listStudents } from "@/lib/portal-data";
import { StudentImportForm } from "./student-import-form";
import { ActivityFileInput, PendingForm, SubmitButton } from "./submit-button";

type DateRange = { startDate: string | null; endDate: string | null };

const monthName = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" });
const weekdays = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const scheduleRoute = "/pengajuan/jadwal/aksi";

export function dateRange({ startDate, endDate }: DateRange) {
  if (!startDate) return "Tanggal belum dipilih";
  const first = dayName.format(new Date(`${startDate}T00:00:00Z`));
  if (!endDate || endDate === startDate) return first;
  return `${first} – ${dayName.format(new Date(`${endDate}T00:00:00Z`))}`;
}

export async function StudentData({ query }: { query?: string }) {
  const [students, statuses] = await Promise.all([listStudents(), getStudentActivityStatuses()]);
  const search = typeof query === "string" ? query.slice(0, 120).trim() : "";
  const needle = search.toLocaleLowerCase("id-ID");
  const matches = students.filter((student) =>
    [student.name, student.className, student.nis, student.nisn].some((value) => String(value ?? "").toLocaleLowerCase("id-ID").includes(needle)));

  return <>
    <section className="list">
      <div className="sectionhead"><h2>Daftar siswa</h2><p>{students.length} siswa terdaftar.</p></div>
      <form className="submission-form directory-search" action="/pengajuan" method="get">
        <input type="hidden" name="view" value="siswa" />
        <label>Cari nama, kelas, NIS, atau NISN<input type="search" name="q" maxLength={120} defaultValue={search} /></label>
        <button type="submit" className="secondary">Cari siswa</button>
      </form>
      {matches.length > 0 ? <>
        <p className="table-scroll-hint">Geser tabel ke samping jika perlu.</p>
        <div className="queue-table-wrap" role="region" aria-label="Daftar siswa" tabIndex={0}>
          <table className="queue-table">
            <thead><tr><th scope="col">Nama</th><th scope="col">Kelas</th><th scope="col">NIS</th>
              <th scope="col">NISN</th><th scope="col">Akun</th><th scope="col">Status</th></tr></thead>
            <tbody>{matches.map((student) => <tr key={student.id}>
              <th scope="row">{student.name}</th><td>{student.className}</td><td>{student.nis}</td><td>{student.nisn}</td>
              <td>{student.accountId ? "Terhubung" : "Belum terhubung"}</td>
              <td>{statuses.get(student.id) ?? (student.status === "demo" ? "Demo" : "Tersedia")}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </> : <p className="empty">{search ? "Siswa yang dicari belum ditemukan." : "Belum ada data siswa. Impor spreadsheet untuk mengisi daftar."}</p>}
    </section>
    <section className="list">
      <div className="sectionhead"><h2>Impor data siswa</h2><p>Periksa pratinjau sebelum menyimpan perubahan.</p></div>
      <StudentImportForm />
    </section>
  </>;
}

function DateFields({ start, end, singleDayAllowed = false }: { start?: string | null; end?: string | null; singleDayAllowed?: boolean }) {
  const min = activityToday();
  return <div className="group-fields">
    <label>Tanggal mulai<input name="startDate" type="date" min={min} required defaultValue={start ?? undefined} /></label>
    <label>{singleDayAllowed ? "Tanggal selesai (opsional)" : "Tanggal selesai"}
      <input name="endDate" type="date" min={min} required={!singleDayAllowed} defaultValue={end ?? undefined} />
    </label>
  </div>;
}

export async function StudentSchedule({ id, schedule, feedback, error, attemptedStart, attemptedEnd }: {
  id: string; schedule?: PortalSchedule; feedback?: string | null; error: boolean;
  attemptedStart: string | null; attemptedEnd: string | null;
}) {
  const restrictions = schedule && !schedule.confirmedAt
    ? await listActivityRestrictions(id, schedule.version) : [];
  const proposed = Boolean(schedule?.startDate);
  const savedEnd = schedule?.endDate === schedule?.startDate ? null : schedule?.endDate;
  const scheduleAction = `${scheduleRoute}?id=${id}&flow=jadwal`;
  const dateForm = schedule && !schedule.confirmedAt && <PendingForm
    action={scheduleAction}
    className="submission-form"
    retainKey={`idn-jadwal:${id}:propose`}
    restoreOnError={error}
  >
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="action" value="propose" />
    {restrictions.length > 0 && <details className="schedule-restrictions" open={error || undefined}>
      <summary>Tanggal yang tidak tersedia</summary>
      <ul>{restrictions.map((range) => <li key={`${range.kind}-${range.startDate}-${range.endDate}`}>
        <strong>{dateRange(range)}</strong>
        <span>{range.kind === "blocked" ? "Ditutup PIC" : "Anggota punya jadwal lain"}</span>
      </li>)}</ul>
    </details>}
    <DateFields start={attemptedStart ?? schedule.startDate}
      end={attemptedStart ? attemptedEnd : savedEnd}
      singleDayAllowed />
    <p className="schedule-hint">Untuk kegiatan sehari, cukup isi tanggal mulai.</p>
    <label>Catatan jadwal untuk PIC (opsional)<textarea name="note" rows={2} maxLength={500} defaultValue={schedule.studentNote ?? ""} /></label>
    <SubmitButton pendingLabel="Mengirim usulan…">{proposed ? "Kirim perubahan" : "Kirim usulan tanggal"}</SubmitButton>
  </PendingForm>;
  return <section className="schedule-panel" id="jadwal-kegiatan" aria-label="Balasan mitra dan jadwal">
    {feedback && !schedule?.confirmedAt && <p className={error ? "schedule-alert" : "schedule-feedback"} role={error ? "alert" : "status"}>{feedback}</p>}
    <h2><CalendarDays size={18} aria-hidden="true" /> {schedule ? "Tanggal kegiatan" : "Balasan mitra"}</h2>
    {schedule ? <>
      {proposed && <div className="schedule-state" data-confirmed={Boolean(schedule.confirmedAt)}>
        {schedule.confirmedAt ? <CheckCircle2 size={20} aria-hidden="true" /> : <Clock3 size={20} aria-hidden="true" />}
        <div><strong>{schedule.confirmedAt ? "Jadwal dikonfirmasi PIC" : "Menunggu konfirmasi PIC"}</strong>
          <p>{dateRange(schedule)}</p></div>
      </div>}
      {!proposed && <p>Pilih tanggal yang sudah disepakati dengan mitra.</p>}
      {!proposed ? dateForm : !schedule.confirmedAt && <details className="schedule-edit" open={error || undefined}>
        <summary>Ubah usulan tanggal</summary>
        {dateForm}
      </details>}
      <div className="schedule-evidence"><ReplyDetails schedule={schedule} /></div>
    </> : (
        <PendingForm
          action={scheduleAction}
          encType="multipart/form-data"
          className="submission-form"
          retainKey={`idn-jadwal:${id}:reply`}
          restoreOnError={error}
          requireAny={{
            names: ["schoolReply", "attachment"],
            message: "Catat balasan mitra atau unggah lampiran PDF, JPG, atau PNG maksimal 1 MB.",
          }}
        >
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="reply" />
          <label>Balasan mitra
            <textarea name="schoolReply" rows={3} maxLength={500} placeholder="Tulis ringkasan atau tautan balasan dari mitra." />
            <small className="field-hint">Tulis ringkasan persetujuan dari mitra, atau unggah berkas balasan di bawah.</small>
          </label>
          <ActivityFileInput
            id={`schedule-reply-file-${id}`}
            name="attachment"
            label="Lampiran balasan (opsional jika menulis balasan)"
            hint="Unggah PDF, JPG, atau PNG maksimal 1 MB."
          />
          <SubmitButton pendingLabel="Menyimpan balasan…">Simpan balasan</SubmitButton>
        </PendingForm>
    )}
  </section>;
}

function ReplyDetails({ schedule }: { schedule: PortalSchedule }) {
  return <div className="schedule-reply">
    {schedule.schoolReply && <p><strong>Balasan mitra</strong> {schedule.schoolReply}</p>}
    {schedule.studentNote && <p><strong>Catatan untuk PIC</strong> · {schedule.studentNote}</p>}
    {schedule.picNote && <p><strong>Catatan konfirmasi dari PIC</strong> · {schedule.picNote}</p>}
    {Boolean(schedule.hasAttachment) && <a href={`${scheduleRoute}?id=${schedule.id}`}>Unduh lampiran balasan</a>}
  </div>;
}

export function PicSchedule({ schedule, feedback, error }: { schedule?: PortalSchedule; feedback?: string | null; error: boolean }) {
  return <section className="schedule-panel" id="jadwal-kegiatan" aria-label="Konfirmasi jadwal">
    <h3><CalendarDays size={18} aria-hidden="true" /> Konfirmasi jadwal</h3>
    {feedback && <p className={error ? "schedule-alert" : "schedule-feedback"} role={error ? "alert" : "status"}>{feedback}</p>}
    {schedule && <ReplyDetails schedule={schedule} />}
    {!schedule?.startDate ? <p>Belum ada usulan tanggal dari siswa.</p>
      : schedule.confirmedAt ? <p>Jadwal dikonfirmasi untuk {dateRange(schedule)}.</p>
        : <PendingForm action={`${scheduleRoute}?id=${schedule.id}&flow=confirm`} className="submission-form">
          <input type="hidden" name="id" value={schedule.id} />
          <input type="hidden" name="action" value="confirm" />
          <input type="hidden" name="startDate" value={schedule.startDate} />
          <input type="hidden" name="endDate" value={schedule.endDate ?? schedule.startDate} />
          <p>Usulan kelompok untuk {dateRange(schedule)}.</p>
          <label>Catatan untuk siswa (opsional)<textarea name="note" rows={2} maxLength={500} /></label>
          <SubmitButton className="primary" pendingLabel="Mengonfirmasi…">Konfirmasi tanggal</SubmitButton>
        </PendingForm>}
  </section>;
}

export async function CalendarView({ month, feedback }: { month?: string; feedback?: string | null }) {
  const [schedules, blocks] = await Promise.all([listPortalSchedules(), listPortalBlocks()]);
  const now = activityToday();
  const current = typeof month === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(month) ? month : now.slice(0, 7);
  const first = new Date(`${current}-01T00:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const firstDay = `${current}-01`;
  const lastDay = `${current}-${days}`;
  const monthLink = (step: number) =>
    `/pengajuan?view=kalender&month=${new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + step, 1)).toISOString().slice(0, 7)}#kalender`;
  const inMonth = ({ startDate, endDate }: DateRange) => Boolean(startDate && startDate <= lastDay && (endDate ?? startDate) >= firstDay);
  const monthSchedules = schedules.filter(inMonth);
  const monthBlocks = blocks.filter(inMonth);

  return <>
    {feedback && <p className="feedback" role="status">{feedback}</p>}
    <section className="list" id="kalender">
      <div className="sectionhead calendar-heading">
        <h2>{monthName.format(first)}</h2>
        <nav aria-label="Pilih bulan kalender">
          <a className="secondary" href={monthLink(-1)} aria-label="Bulan sebelumnya"><ArrowLeft size={18} aria-hidden="true" /></a>
          <a className="secondary" href={monthLink(1)} aria-label="Bulan berikutnya"><ArrowRight size={18} aria-hidden="true" /></a>
        </nav>
      </div>
      <table className="calendar-grid" aria-label={`Kalender ${monthName.format(first)}`}>
        <thead><tr>{weekdays.map((day) => <th scope="col" key={day}>{day}</th>)}</tr></thead>
        <tbody>{Array.from({ length: Math.ceil((days + offset) / 7) }, (_, week) => (
          <tr key={week}>{Array.from({ length: 7 }, (_, column) => {
            const day = week * 7 + column - offset + 1;
            if (day < 1 || day > days) return <td key={column} />;
            const date = `${current}-${String(day).padStart(2, "0")}`;
            const includes = ({ startDate, endDate }: DateRange) => Boolean(startDate && startDate <= date && (endDate ?? startDate) >= date);
            const unavailable = monthBlocks.some(includes);
            const events = monthSchedules.filter(includes);
            return <td key={column} data-blocked={unavailable || undefined}>
              <time dateTime={date} aria-current={date === now ? "date" : undefined}>{day}</time>
              {unavailable && <small>Ditutup</small>}
              {events.length > 0 && <small>{events.length} <span>kegiatan</span></small>}
            </td>;
          })}</tr>
        ))}</tbody>
      </table>
      <div className="calendar-agenda">
        <h3>Jadwal kegiatan</h3>
        {monthSchedules.length ? <ul>{monthSchedules.map((schedule) => <li key={schedule.id}>
          <a href={`/pengajuan?review=${schedule.id}#jadwal-kegiatan`}>{schedule.school}</a>
          <span>{dateRange(schedule)} · {schedule.confirmedAt ? "Dikonfirmasi" : "Menunggu konfirmasi"}{schedule.isDemo ? " · Demo" : ""}</span>
        </li>)}</ul> : <p>Belum ada kegiatan pada bulan ini.</p>}
        <h3>Tanggal ditutup</h3>
        {monthBlocks.length ? <ul>{monthBlocks.map((block) => <li key={block.id}>
          <strong>{block.reason}</strong><span>{dateRange(block)}</span>
          {block.endDate >= now && <PendingForm action={scheduleRoute}>
            <input type="hidden" name="id" value={block.id} />
            <SubmitButton className="secondary" name="action" value="unblock" pendingLabel="Membuka…">
              Buka kembali <span className="sr-only">tanggal {dateRange(block)}</span>
            </SubmitButton>
          </PendingForm>}
        </li>)}</ul> : <p>Belum ada tanggal ditutup pada bulan ini.</p>}
      </div>
    </section>
    <section className="list" id="blokir-tanggal">
      <div className="sectionhead"><h2>Tutup tanggal</h2><p>Siswa tidak bisa mengajukan kegiatan pada rentang ini.</p></div>
      <PendingForm action={scheduleRoute} className="submission-form">
        <input type="hidden" name="action" value="block" />
        <DateFields />
        <label>Alasan<input name="reason" maxLength={160} required /></label>
        <SubmitButton className="primary" pendingLabel="Menyimpan…">Tutup tanggal</SubmitButton>
      </PendingForm>
    </section>
  </>;
}
