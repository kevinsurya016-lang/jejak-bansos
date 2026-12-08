"use client";

export function PrintButton({ label = "Cetak Bukti" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="no-print btn btn-ghost">
      {label}
    </button>
  );
}
