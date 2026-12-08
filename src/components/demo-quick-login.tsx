"use client";

export function DemoQuickLoginButton({ username, password }: { username: string; password: string }) {
  function fill() {
    const u = document.getElementById("username") as HTMLInputElement | null;
    const p = document.getElementById("password") as HTMLInputElement | null;
    if (u) u.value = username;
    if (p) p.value = password;
    u?.focus();
  }
  return (
    <button type="button" onClick={fill} className="btn btn-ghost px-2.5 py-1 text-xs">
      Isi
    </button>
  );
}
