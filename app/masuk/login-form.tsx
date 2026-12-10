"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PasswordField } from "../password-field";
import { minPasswordLength } from "@/lib/password-policy";

const loginUsernameKey = "idn-login-username";

export function LoginForm({ program, failed, activation, picLogin }: {
  program: string;
  failed: boolean;
  activation: boolean;
  picLogin?: string;
}) {
  const [token, setToken] = useState("");
  const [checked, setChecked] = useState(!activation);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);
  const usernameRef = useRef<HTMLInputElement>(null);

  const resetPending = useCallback(() => {
    submittingRef.current = false;
    setBusy(false);
  }, []);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) resetPending();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [resetPending]);

  useEffect(() => {
    if (!activation) {
      try {
        if (failed) {
          const saved = window.sessionStorage.getItem(loginUsernameKey);
          if (saved && usernameRef.current && !usernameRef.current.value) {
            usernameRef.current.value = saved;
          }
        } else {
          window.sessionStorage.removeItem(loginUsernameKey);
        }
      } catch {
        // Ignore storage errors in restricted browsing modes.
      }
      return;
    }
    const hash = window.location.hash;
    if (hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    const value = hash.slice(1);
    const nextToken = /^[a-f0-9]{48}$/.test(value) ? value : "";
    const timer = window.setTimeout(() => {
      if (nextToken) setToken(nextToken);
      setChecked(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activation, failed]);

  const persistUsername = () => {
    if (activation || !usernameRef.current) return;
    try {
      window.sessionStorage.setItem(loginUsernameKey, usernameRef.current.value);
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  };

  function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    if (submittingRef.current) {
      event.preventDefault();
      return;
    }
    persistUsername();
    submittingRef.current = true;
    window.setTimeout(() => setBusy(true), 0);
  }

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || !token) return;
    submittingRef.current = true;
    setError(false);
    setBusy(true);
    const body = new FormData(event.currentTarget);
    body.set("activationToken", token);
    try {
      const response = await fetch("/atur-sandi/aktivasi", { method: "POST", body, redirect: "error" });
      if (response.ok) {
        const { destination } = await response.json() as { destination: string };
        window.location.assign(destination);
        return;
      }
    } catch {
      // The form stays available so the student can retry.
    }
    submittingRef.current = false;
    setError(true);
    setBusy(false);
  }

  const resetLink = "https://wa.me/6281586735370?text=" +
    encodeURIComponent("Halo, saya ingin meminta tautan aktivasi atau reset sandi akun IDN Teaching.");

  if (activation && !checked) return <div className="submission-form"><p role="status">Menyiapkan aktivasi akun…</p></div>;
  if (activation && !token) return (
    <div className="submission-form">
      <p className="form-alert" role="alert">Tautan aktivasi tidak lengkap. Buka kembali tautan dari PIC atau minta tautan baru.</p>
      <a className="account-help-link" href={resetLink} target="_blank" rel="noreferrer">Hubungi PIC di WhatsApp 0815-8673-5370</a>
    </div>
  );

  return (
    <form
      method="post"
      action={activation ? "/atur-sandi/aktivasi" : "/masuk/aksi"}
      onSubmit={activation ? activate : handleLoginSubmit}
      className="submission-form"
    >
      <input type="hidden" name="program" value={program} />
      {!activation && failed && (
        <p className="form-alert" role="alert">
          Gagal masuk. Periksa username dan sandi, atau tunggu beberapa menit jika sudah mencoba berulang kali.
        </p>
      )}
      {error && (
        <p className="form-alert" role="alert">
          Aktivasi gagal. Periksa username dan kedua isian sandi, atau minta tautan baru jika tautan sudah dipakai atau kedaluwarsa.
        </p>
      )}
      <label>
        Username
        <input
          ref={usernameRef}
          name="username"
          autoComplete="username"
          maxLength={40}
          onInput={persistUsername}
          required
        />
      </label>
      {activation ? (
        <>
          <PasswordField label="Sandi baru" name="password" autoComplete="new-password" minLength={minPasswordLength} />
          <PasswordField label="Ulangi sandi baru" name="confirmation" autoComplete="new-password" minLength={minPasswordLength} />
        </>
      ) : <PasswordField label="Sandi" name="password" autoComplete="current-password" />}
      <button className="primary account-submit" type="submit" disabled={busy} aria-busy={busy || undefined}>
        {busy ? (activation ? "Mengaktifkan…" : "Memproses…") : (activation ? "Aktifkan dan masuk" : "Masuk")}
      </button>
      <div className="account-links">
        <a className="account-help-link" href={resetLink} target="_blank" rel="noreferrer">Minta akun atau reset sandi lewat WhatsApp 0815-8673-5370</a>
        {!activation && picLogin && <a className="account-help-link" href={picLogin} target="_top">Masuk sebagai PIC lewat ChatGPT</a>}
      </div>
    </form>
  );
}
