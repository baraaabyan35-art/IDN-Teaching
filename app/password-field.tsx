"use client";

import { useId, useState } from "react";

export function PasswordField({ label, name, autoComplete, minLength }: {
  label: string;
  name: string;
  autoComplete: "current-password" | "new-password";
  minLength?: number;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const action = visible ? "Sembunyikan" : "Lihat";

  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-control">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={128}
          spellCheck={false}
          autoCapitalize="none"
          required
        />
        <button
          type="button"
          className="secondary"
          aria-controls={id}
          aria-pressed={visible}
          aria-label={`${action} ${label.toLowerCase()}`}
          onClick={() => setVisible((value) => !value)}
        >
          {action}
        </button>
      </div>
    </div>
  );
}
