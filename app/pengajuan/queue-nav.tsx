export const labels = {
  draft: "Draf",
  submitted: "Menunggu review",
  revision_requested: "Perlu revisi",
  approved_pending_google: "Disetujui",
};

export type SubmissionStatus = keyof typeof labels;

export const stageLabels = {
  semua: "Semua tahap",
  submitted: "Menunggu review awal",
  revision_requested: "Perlu revisi pengajuan",
  letter_pending: "Menunggu surat pengantar",
  awaiting_reply: "Menunggu balasan mitra",
  reply_received: "Balasan diterima",
  schedule_pending: "Menunggu konfirmasi tanggal",
  visit_scheduled: "Visit terjadwal",
  permit_needed: "Perlu / perbaikan surat izin",
  permit_review: "Pemeriksaan surat izin",
  permit_approved: "Siap mengajar",
  reported: "Laporan terkirim",
} as const;

export type OperationalStage = keyof typeof stageLabels;

export function queueHref({
  status,
  q,
  tahap,
  page = 1,
}: {
  status: SubmissionStatus | null;
  q?: string;
  tahap?: OperationalStage;
  page?: number;
}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  if (tahap && tahap !== "semua") params.set("tahap", tahap);
  if (page > 1) params.set("page", String(page));
  return `/pengajuan${params.size ? "?" + params.toString() : ""}#daftar`;
}

export function QueueNav({
  isPic,
  selected,
  counts,
  total,
  page,
  pageCount,
  query = "",
  stage = "semua",
}: {
  isPic: boolean;
  selected: SubmissionStatus | null;
  counts: Map<SubmissionStatus, number>;
  total: number;
  page: number;
  pageCount: number;
  query?: string;
  stage?: OperationalStage;
}) {
  const statuses = (Object.keys(labels) as SubmissionStatus[]).filter((status) => !isPic || status !== "draft");
  const hasFilters = Boolean(query || stage !== "semua" || selected);
  return (
    <div className="queue-controls">
      {isPic && (
        <form action="/pengajuan#daftar" method="get" className="queue-filter-form" aria-label="Cari dan filter tahap pengajuan">
          <label>
            <span>Cari pengajuan</span>
            <input
              type="search"
              name="q"
              maxLength={100}
              defaultValue={query}
              placeholder="Sekolah, kelompok, atau lokasi…"
            />
          </label>
          <label>
            <span>Tahap operasional</span>
            <select name="tahap" defaultValue={stage}>
              {Object.entries(stageLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <div className="queue-filter-actions">
            <button type="submit" className="secondary">Terapkan</button>
            {hasFilters && <a href="/pengajuan#daftar" className="queue-reset">Reset</a>}
          </div>
        </form>
      )}
      <nav className="queue-tabs" aria-label="Filter pengajuan">
        <a
          href={queueHref({ status: null, q: query, page: 1 })}
          aria-current={selected === null && stage === "semua" ? "page" : undefined}
        >
          Semua
        </a>
        {statuses.map((status) => (
          <a
            href={queueHref({ status, q: query, page: 1 })}
            key={status}
            aria-current={selected === status && stage === "semua" ? "page" : undefined}
          >
            {labels[status]} <span>{counts.get(status) ?? 0}</span>
          </a>
        ))}
      </nav>
      <div className="queue-summary">
        <p>{total} pengajuan{pageCount > 1 ? ` · Halaman ${page} dari ${pageCount}` : ""}</p>
        {pageCount > 1 && <nav aria-label="Halaman daftar">
          {page > 1 && <a href={queueHref({ status: selected, q: query, tahap: stage, page: page - 1 })}>Sebelumnya</a>}
          {page < pageCount && <a href={queueHref({ status: selected, q: query, tahap: stage, page: page + 1 })}>Berikutnya</a>}
        </nav>}
      </div>
    </div>
  );
}
