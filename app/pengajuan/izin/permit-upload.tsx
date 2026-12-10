"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { activityFileLimit, permitFilesTotalLimit } from "@/lib/activity-file-limit";

const allowedGeneralTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
const allowedGeneralExt = /\.(pdf|jpe?g|png)$/i;

function validatePermitFile(file: File | undefined, kind: "reply" | "signed" | "printed" | "material"): string {
  if (!file) return "";
  if (kind === "material") {
    const validType = file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name));
    if (!validType) return "Pilih materi berformat PDF.";
  } else {
    const validType = allowedGeneralTypes.has(file.type) || (!file.type && allowedGeneralExt.test(file.name));
    if (!validType) return "Pilih file berformat PDF, JPG, atau PNG.";
  }
  if (file.size > activityFileLimit) {
    return "Ukuran file melebihi 1 MB. Kompres file, lalu pilih lagi.";
  }
  return "";
}

function isHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function PermitUpload({
  kind,
  onFileChange,
  externalError = "",
  required,
}: {
  kind: "reply" | "signed" | "printed" | "material";
  onFileChange?: (file: File | null, input: HTMLInputElement) => void;
  externalError?: string;
  required?: boolean;
}) {
  const [error, setError] = useState("");
  const [filename, setFilename] = useState("");
  const inputId = "permit-file-" + kind;
  const hintId = inputId + "-hint";
  const errorId = inputId + "-error";
  const displayedError = error || externalError;
  const isRequired = required ?? kind !== "material";
  return (
    <>
      <label htmlFor={inputId}>
        {{
          reply: "Surat balasan dari sekolah mitra",
          signed: "Foto atau scan surat izin bertanda tangan basah",
          printed: "Foto surat balasan sekolah yang sudah dicetak",
          material: "Lampiran materi PDF",
        }[kind]}
      </label>
      <div className="permit-file-picker">
        <span aria-hidden="true">Pilih file</span>
        <span aria-live="polite">{filename || "Belum ada file"}</span>
        <input
          id={inputId}
          name={kind === "printed" ? "replyPhoto" : kind === "material" ? "materialPdf" : "attachment"}
          type="file"
          required={isRequired}
          accept={kind === "material" ? ".pdf,application/pdf" : ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"}
          aria-describedby={displayedError ? `${hintId} ${errorId}` : hintId}
          onChange={(event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            const message = validatePermitFile(file, kind);
            input.setCustomValidity(message);
            setFilename(file?.name ?? "");
            setError(message);
            onFileChange?.(file ?? null, input);
          }}
        />
      </div>
      <p id={hintId} className="permit-file-hint">
        {kind === "material" ? "PDF, maksimal 1 MB." : "PDF, JPG, atau PNG. Maksimal 1 MB per berkas."}
      </p>
      {displayedError && (
        <p id={errorId} className="permit-feedback" data-error="" role="alert">
          {displayedError}
        </p>
      )}
      {kind === "printed" && (
        <p className="permit-file-hint">
          Maksimal {(permitFilesTotalLimit / 1_000_000).toLocaleString("id-ID")} MB untuk kedua berkas. Gabungkan beberapa halaman dalam satu PDF.
        </p>
      )}
    </>
  );
}

export function PermitDualUpload() {
  const signedRef = useRef<{ file: File | null; input: HTMLInputElement | null }>({ file: null, input: null });
  const printedRef = useRef<{ file: File | null; input: HTMLInputElement | null }>({ file: null, input: null });
  const [totalError, setTotalError] = useState("");
  const [totalBytes, setTotalBytes] = useState(0);

  const syncTotal = () => {
    const signedSize = signedRef.current.file?.size ?? 0;
    const printedSize = printedRef.current.file?.size ?? 0;
    const combined = signedSize + printedSize;
    setTotalBytes(combined);
    const exceedsTotal = combined > permitFilesTotalLimit;
    const msg = exceedsTotal
      ? "Total ukuran kedua berkas melebihi 1,4 MB. Kompres berkas sebelum mengirim."
      : "";
    setTotalError(msg);
    const applyTotalValidity = (entry: { file: File | null; input: HTMLInputElement | null }, kind: "signed" | "printed") => {
      if (!entry.input) return;
      const fileErr = validatePermitFile(entry.file ?? undefined, kind);
      entry.input.setCustomValidity(fileErr || msg);
    };
    applyTotalValidity(signedRef.current, "signed");
    applyTotalValidity(printedRef.current, "printed");
  };

  return (
    <>
      <PermitUpload
        kind="signed"
        onFileChange={(file, input) => {
          signedRef.current = { file, input };
          syncTotal();
        }}
      />
      <PermitUpload
        kind="printed"
        externalError={totalError}
        onFileChange={(file, input) => {
          printedRef.current = { file, input };
          syncTotal();
        }}
      />
      {totalBytes > 0 && !totalError && (
        <p className="permit-file-hint" aria-live="polite">
          Total ukuran terpilih: {(totalBytes / 1_000_000).toFixed(2).replace(".", ",")} MB / 1,4 MB.
        </p>
      )}
    </>
  );
}

export function PermitReportForm({
  id,
  route,
  restoreOnError,
}: {
  id: string;
  route: string;
  restoreOnError: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const materialUrlRef = useRef<HTMLInputElement>(null);
  const docUrlRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [clientError, setClientError] = useState("");
  const retainKey = `idn-izin:${id}:report`;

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

  useEffect(() => {
    try {
      if (!restoreOnError) {
        window.sessionStorage.removeItem(retainKey);
        return;
      }
      const raw = window.sessionStorage.getItem(retainKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as Record<string, unknown>;
      if (typeof saved.materialUrl === "string" && materialUrlRef.current) {
        materialUrlRef.current.value = saved.materialUrl;
      }
      if (typeof saved.documentationUrl === "string" && docUrlRef.current) {
        docUrlRef.current.value = saved.documentationUrl;
      }
      if (typeof saved.note === "string" && noteRef.current) {
        noteRef.current.value = saved.note;
      }
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }, [restoreOnError, retainKey]);

  const persistFields = () => {
    try {
      window.sessionStorage.setItem(
        retainKey,
        JSON.stringify({
          materialUrl: materialUrlRef.current?.value ?? "",
          documentationUrl: docUrlRef.current?.value ?? "",
          note: noteRef.current?.value ?? "",
        }),
      );
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (submittingRef.current) {
      event.preventDefault();
      return;
    }
    const form = event.currentTarget;
    const fileInput = form.elements.namedItem("materialPdf");
    const pdfFile = fileInput instanceof HTMLInputElement ? fileInput.files?.[0] : undefined;
    const materialUrl = (materialUrlRef.current?.value ?? "").trim();
    const documentationUrl = (docUrlRef.current?.value ?? "").trim();

    if (pdfFile) {
      const fileError = validatePermitFile(pdfFile, "material");
      if (fileError) {
        event.preventDefault();
        setClientError(fileError);
        if (fileInput instanceof HTMLInputElement) fileInput.focus();
        return;
      }
    }
    if (!pdfFile && !materialUrl) {
      event.preventDefault();
      setClientError("Lampirkan materi PDF atau isi link materi yang diawali https://.");
      materialUrlRef.current?.focus();
      return;
    }
    if (materialUrl && !isHttpsUrl(materialUrl)) {
      event.preventDefault();
      setClientError("Link materi harus diawali https://.");
      materialUrlRef.current?.focus();
      return;
    }
    if (!documentationUrl || !isHttpsUrl(documentationUrl)) {
      event.preventDefault();
      setClientError("Isi link dokumentasi yang diawali https://.");
      docUrlRef.current?.focus();
      return;
    }

    persistFields();
    submittingRef.current = true;
    window.setTimeout(() => setSubmitting(true), 0);
  };

  return (
    <form
      ref={formRef}
      className="permit-upload"
      action={`${route}?id=${id}&flow=report`}
      method="post"
      encType="multipart/form-data"
      noValidate
      onInput={() => {
        if (clientError) setClientError("");
        persistFields();
      }}
      onChange={() => {
        if (clientError) setClientError("");
        persistFields();
      }}
      onSubmit={handleSubmit}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value="report" />
      <p>Kirim setelah selesai mengajar. Lampirkan materi PDF (maks. 1 MB) atau isi link materi, lalu tambahkan link dokumentasi yang bisa dibuka PIC.</p>
      {clientError && (
        <p className="permit-feedback" data-error="" role="alert">
          {clientError}
        </p>
      )}
      <PermitUpload kind="material" />
      <label>
        Link materi (opsional jika unggah PDF)
        <input ref={materialUrlRef} name="materialUrl" type="url" maxLength={2000} placeholder="https://" />
      </label>
      <label>
        Link dokumentasi
        <input ref={docUrlRef} name="documentationUrl" type="url" required maxLength={2000} placeholder="https://" />
      </label>
      <label>
        Catatan untuk PIC (opsional)
        <textarea ref={noteRef} name="note" rows={2} maxLength={500} />
      </label>
      <button type="submit" className="primary" disabled={submitting} aria-busy={submitting || undefined}>
        {submitting ? "Mengirim laporan…" : "Kirim materi dan dokumentasi"}
      </button>
    </form>
  );
}
