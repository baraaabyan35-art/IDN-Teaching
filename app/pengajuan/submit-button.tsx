"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { activityFileLimit } from "@/lib/activity-file-limit";

const PendingFormContext = createContext(false);

export function ServerActionObserver({ onSettled }: { onSettled: () => void }) {
  const { pending } = useFormStatus();
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending) {
      wasPending.current = true;
      return;
    }
    if (!wasPending.current) return;
    wasPending.current = false;
    const timer = window.setTimeout(onSettled, 0);
    return () => window.clearTimeout(timer);
  }, [pending, onSettled]);
  return null;
}

export function SubmitButton({
  children,
  pendingLabel,
  className = "primary",
  name,
  value,
  disabled = false,
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  const formPending = useContext(PendingFormContext);
  const isPending = pending || formPending;
  return (
    <button
      type="submit"
      className={className}
      name={name}
      value={value}
      disabled={disabled || isPending}
      aria-busy={isPending || undefined}
    >
      {isPending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

function isRetainableElement(el: unknown): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
    return false;
  }
  if (!el.name) return false;
  if (el instanceof HTMLInputElement && (el.type === "hidden" || el.type === "file" || el.type === "submit" || el.type === "button")) {
    return false;
  }
  return true;
}

export function PendingForm({
  action,
  method = "post",
  encType,
  className,
  retainKey,
  restoreOnError = false,
  requireAny,
  children,
}: {
  action: string | ((formData: FormData) => void | Promise<void>);
  method?: "post" | "get";
  encType?: "application/x-www-form-urlencoded" | "multipart/form-data" | "text/plain";
  className?: string;
  retainKey?: string;
  restoreOnError?: boolean;
  requireAny?: { names: string[]; message: string };
  children: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [clientError, setClientError] = useState("");
  const isServerAction = typeof action === "function";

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
    if (!retainKey) return;
    try {
      if (!restoreOnError) {
        window.sessionStorage.removeItem(retainKey);
        return;
      }
      const raw = window.sessionStorage.getItem(retainKey);
      const form = formRef.current;
      if (!raw || !form) return;
      const saved = JSON.parse(raw) as Record<string, unknown>;
      for (const el of Array.from(form.elements)) {
        if (!isRetainableElement(el)) continue;
        const val = saved[el.name];
        if (typeof val === "string") el.value = val;
      }
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }, [retainKey, restoreOnError]);

  const persistFields = () => {
    if (!retainKey || !formRef.current) return;
    try {
      const values: Record<string, string> = {};
      for (const el of Array.from(formRef.current.elements)) {
        if (isRetainableElement(el)) values[el.name] = el.value;
      }
      window.sessionStorage.setItem(retainKey, JSON.stringify(values));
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
    if (requireAny) {
      let firstTarget: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;
      const hasAny = requireAny.names.some((name) => {
        const el = form.elements.namedItem(name);
        if (el instanceof HTMLInputElement && el.type === "file") {
          if (!firstTarget) firstTarget = el;
          return (el.files?.length ?? 0) > 0;
        }
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
          if (!firstTarget) firstTarget = el;
          return el.value.trim().length > 0;
        }
        return false;
      });
      if (!hasAny) {
        event.preventDefault();
        setClientError(requireAny.message);
        (firstTarget as { focus?: () => void } | null)?.focus?.();
        return;
      }
    }
    persistFields();
    submittingRef.current = true;
    // Defer disabling until after browser serializes the clicked submitter's name/value.
    window.setTimeout(() => setSubmitting(true), 0);
  };

  return (
    <PendingFormContext.Provider value={submitting}>
      <form
        ref={formRef}
        action={action}
        method={isServerAction ? undefined : method}
        encType={isServerAction ? undefined : encType}
        className={className}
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
        {isServerAction && <ServerActionObserver onSettled={resetPending} />}
        {clientError && (
          <p className="schedule-alert" role="alert">
            {clientError}
          </p>
        )}
        {children}
      </form>
    </PendingFormContext.Provider>
  );
}

export function ActivityFileInput({
  id,
  name,
  label,
  accept = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png",
  hint = "PDF, JPG, atau PNG. Maksimal 1 MB.",
  required = false,
}: {
  id: string;
  name: string;
  label: string;
  accept?: string;
  hint?: string;
  required?: boolean;
}) {
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="activity-file-field">
      <label htmlFor={id}>{label}</label>
      <div className="permit-file-picker">
        <span aria-hidden="true">Pilih file</span>
        <span aria-live="polite">{filename || "Belum ada file"}</span>
        <input
          id={id}
          name={name}
          type="file"
          required={required}
          accept={accept}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            const message =
              file && file.size > activityFileLimit
                ? "Ukuran file melebihi 1 MB. Kompres file, lalu pilih lagi."
                : "";
            event.currentTarget.setCustomValidity(message);
            setFilename(file?.name ?? "");
            setError(message);
          }}
        />
      </div>
      <p id={hintId} className="field-hint">
        {hint}
      </p>
      {error && (
        <p id={errorId} className="schedule-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
