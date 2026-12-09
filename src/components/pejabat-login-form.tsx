"use client";

import { useState } from "react";
import { loginAction } from "@/app/actions";

export type DemoAccountOption = {
  username: string;
  label: string;
  roleLabel: string;
  scope: string;
  group: string;
  summary: string;
};

export function AccountDropdownLogin({
  accounts,
  demoEnabled,
  demoPassword,
  sourcePath,
  nextPath,
  dropdownLabel = "Pilih Akun Demo",
  submitLabel = "Masuk",
}: {
  accounts: DemoAccountOption[];
  demoEnabled: boolean;
  demoPassword: string;
  sourcePath: string;
  nextPath?: string;
  dropdownLabel?: string;
  submitLabel?: string;
}) {
  const [selected, setSelected] = useState<string>("");
  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");

  const groups = Array.from(new Set(accounts.map((a) => a.group)));
  const active = accounts.find((a) => a.username === selected);

  function onSelectChange(val: string) {
    setSelected(val);
    if (!val) {
      setUsername("");
      setPassword("");
      return;
    }
    setUsername(val);
    setPassword(demoPassword);
  }

  return (
    <form action={loginAction} className="space-y-4">
      <input type="hidden" name="source" value={sourcePath} />
      <input type="hidden" name="next" value={nextPath ?? ""} />

      {demoEnabled && accounts.length > 0 && (
        <div className="rounded border border-[rgba(237,231,220,0.16)] bg-[#0A0C0E] p-3.5">
          <label htmlFor="demo-account-select" className="text-[#E8913C]">
            {dropdownLabel}
          </label>
          <select
            id="demo-account-select"
            value={selected}
            onChange={(e) => onSelectChange(e.target.value)}
            className="mt-1.5"
          >
            <option value="">— Pilih akun demo atau ketik manual di bawah —</option>
            {groups.map((grp) => (
              <optgroup key={grp} label={grp}>
                {accounts
                  .filter((a) => a.group === grp)
                  .map((a) => (
                    <option key={a.username} value={a.username}>
                      {a.label} · ({a.roleLabel})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {active ? (
            <p className="mt-2 text-xs leading-relaxed text-[#9EA5A8]">
              <span className="font-mono font-semibold text-[#E8913C]">{active.username}</span> · {active.scope} — {active.summary}
            </p>
          ) : (
            <p className="mt-2 text-xs text-[#6C7378]">
              Password seluruh akun demo: <code className="font-mono text-[#EDE7DC]">{demoPassword}</code>
            </p>
          )}
        </div>
      )}

      <div>
        <label htmlFor="login-username">Username</label>
        <input
          id="login-username"
          name="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          placeholder="contoh: operator_klojen"
          required
        />
      </div>

      <div>
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </div>

      <button className="btn w-full py-2.5">{submitLabel}</button>
    </form>
  );
}
