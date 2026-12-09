"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { rupiah, tgl } from "@/lib/format";

export type PortalStats = {
  total_pengajuan: number;
  total_disalurkan: string;
  total_disetujui_terkini: string;
  jumlah_penyaluran: number;
  total_reversal_diterapkan: number;
  threshold_4eyes: number;
  audit_entries: number;
  audit_head_hash: string | null;
  audit_last_at: string | null;
  per_program: { program: string; jumlah: number; nilai_disalurkan: string; nilai_disetujui_terkini: string }[];
  per_kecamatan: { kecamatan: string; jumlah: number }[];
};

const DECK_ACTORS = [
  {
    code: "ACT-01",
    role: "MASYARAKAT · PORTAL WARGA",
    accent: "text-[#E8913C]",
    dot: "bg-[#E8913C]",
    title: "Portal Warga",
    summary: "Daftar dan masuk akun warga, ajukan bantuan mandiri, serta konfirmasi penerimaan dengan mengunggah bukti valid.",
    detail: "Login & Sign Up · Konfirmasi Bukti Penerimaan",
    href: "/warga",
    cta: "Masuk Portal Warga",
  },
  {
    code: "ACT-02",
    role: "PEJABAT WILAYAH",
    accent: "text-[#2E6B72]",
    dot: "bg-[#2E6B72]",
    title: "Operator & Kasi Kecamatan",
    summary: "Akses NIK penerima penuh, verifikasi lapangan per kelurahan, susun rekap 4-mata, dan catat temuan pengawas manual.",
    detail: "Isolasi Wilayah · Rekap 4-Eyes",
    href: "/pejabat",
    cta: "Masuk Portal Pejabat",
  },
  {
    code: "ACT-03",
    role: "PENYALUR PUSAT",
    accent: "text-[#E8913C]",
    dot: "bg-[#E8913C]",
    title: "Verifikator, Approver & Bendahara",
    summary: "Penetapan nilai, persetujuan 4-mata di atas ambang, pencairan SP2D idempotent, dan pencatatan laporan pengawas.",
    detail: "Human-in-the-Loop · SP2D Idempotent",
    href: "/pejabat",
    cta: "Masuk Portal Pejabat",
  },
  {
    code: "ACT-04",
    role: "PUSAT KENDALI",
    accent: "text-[#2E6B72]",
    dot: "bg-[#2E6B72]",
    title: "Admin God Mode",
    summary: "Kelola akun demo & warga, auto-generate atau hapus seluruh data simulasi, manipulasi berkas, serta pantau hash-chain audit.",
    detail: "Manajemen Penuh · Hash-Chain SHA-256",
    href: "/admin-login",
    cta: "Masuk Portal Admin",
  },
];

export function PortalLanding({ stats, isDemo }: { stats: PortalStats; isDemo: boolean }) {
  const heroRef = useRef<HTMLElement>(null);
  const statementRef = useRef<HTMLElement>(null);
  const deckBoxRef = useRef<HTMLDivElement>(null);

  const [portalProgress, setPortalProgress] = useState(0);
  const [sealProgress, setSealProgress] = useState(0);

  // Throwable Card Deck state
  const [order, setOrder] = useState<number[]>([0, 1, 2, 3]);
  const [drag, setDrag] = useState<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });
  const [thrown, setThrown] = useState<{ dir: 1 | -1; width: number } | null>(null);
  const startRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);

  // Scroll-position driven portal & seal motion (100% reversible, zero timers)
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) {
      document.documentElement.classList.add("can-reveal");
      const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) {
              (e.target as HTMLElement).dataset.reveal = "shown";
              io.unobserve(e.target);
            }
          }
        },
        { threshold: 0.14 },
      );
      for (const el of targets) io.observe(el);

      let raf = 0;
      const update = () => {
        raf = 0;
        const hero = heroRef.current;
        if (hero) {
          const rect = hero.getBoundingClientRect();
          const span = Math.max(1, hero.offsetHeight - window.innerHeight);
          const p = Math.max(0, Math.min(1, -rect.top / span));
          setPortalProgress(p);
        }
        const st = statementRef.current;
        if (st) {
          const r = st.getBoundingClientRect();
          const sp = Math.max(0, Math.min(1, (window.innerHeight - r.top) / (window.innerHeight + r.height)));
          setSealProgress(sp);
        }
      };
      const onScroll = () => {
        if (!raf) raf = window.requestAnimationFrame(update);
      };
      raf = window.requestAnimationFrame(update);
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll, { passive: true });
      return () => {
        io.disconnect();
        document.documentElement.classList.remove("can-reveal");
        if (raf) window.cancelAnimationFrame(raf);
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onScroll);
      };
    }
    // Reduced motion: open portal smoothly via callback so content is immediately accessible
    const rafId = window.requestAnimationFrame(() => setPortalProgress(0.85));
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const cycleDeck = (dir: 1 | -1) => {
    if (thrown) return;
    const width = deckBoxRef.current?.clientWidth ?? 360;
    setThrown({ dir, width });
    window.setTimeout(() => {
      setOrder((prev) =>
        dir === 1
          ? [...prev.slice(1), prev[0]]
          : [prev[prev.length - 1], ...prev.slice(0, -1)],
      );
      setThrown(null);
      setDrag({ x: 0, y: 0, active: false });
    }, 240);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("a, button")) return;
    if (thrown) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    setDrag({ x: 0, y: 0, active: true });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current || startRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - startRef.current.x;
    const dy = (e.clientY - startRef.current.y) * 0.25;
    setDrag({ x: dx, y: dy, active: true });
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current || startRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - startRef.current.x;
    startRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const width = deckBoxRef.current?.clientWidth ?? 360;
    if (Math.abs(dx) > width * 0.1) {
      cycleDeck(dx >= 0 ? 1 : -1);
    } else {
      setDrag({ x: 0, y: 0, active: false });
    }
  };

  const onDeckKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      cycleDeck(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      cycleDeck(-1);
    }
  };

  // Scroll math for portal opening
  const p = portalProgress;
  const imgScale = 1.16 - 0.16 * p;
  const duotoneOpacity = Math.min(0.32, p * 0.36);
  const leftPanelX = -p * 106;
  const rightPanelX = p * 106;
  const titleScale = 1 + 0.24 * p;
  const titleTracking = (0.06 - 0.09 * p).toFixed(4); // tightens from +0.06em to -0.03em as it scales up
  const wordSplit = p * 44; // halves travel toward opposite edges
  const dotTravelX = p * 42;
  const dotTravelY = p * 34;

  const activeDeckIdx = order[0];

  return (
    <div className="bg-[#0A0C0E] text-[#EDE7DC]">
      {/* SECTION 1 — PORTAL HERO (250vh sticky stage) */}
      <section ref={heroRef} aria-label="Portal pembuka Jejak Bansos" className="relative h-[250vh]">
        <div className="sticky top-0 isolate h-screen w-full overflow-hidden bg-[#0A0C0E]">
          {/* Layer 1: Full-bleed photograph starting overscaled */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/hero-portal.jpg"
            alt="Arsitektur ruang arsip publik malam hari dengan cahaya amber dan kabut teal"
            className="absolute inset-0 h-full w-full object-cover will-change-transform"
            style={{ transform: `scale(${imgScale.toFixed(4)})` }}
          />

          {/* Layer 2: Duotone wash blending amber & teal at mix-blend-mode overlay */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: "linear-gradient(125deg, #E8913C 0%, #2E6B72 100%)",
              mixBlendMode: "overlay",
              opacity: duotoneOpacity,
            }}
          />

          {/* Layer 3: Radial veil darkening edges */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: "radial-gradient(circle at 50% 50%, rgba(10,12,14,0.18) 0%, rgba(10,12,14,0.82) 76%, #0A0C0E 100%)",
            }}
          />

          {/* Layer 4: Two solid panels (>50% each) meeting at center — starts CLOSED */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-[51%] bg-[#0A0C0E] will-change-transform"
            style={{
              transform: `translate3d(${leftPanelX.toFixed(2)}%, 0, 0)`,
              borderRight: "1px solid rgba(237, 231, 220, 0.13)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-[51%] bg-[#0A0C0E] will-change-transform"
            style={{
              transform: `translate3d(${rightPanelX.toFixed(2)}%, 0, 0)`,
              borderLeft: "1px solid rgba(237, 231, 220, 0.13)",
            }}
          />

          {/* Layer 5: Two small glowing accent dots travelling toward opposite corners */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E8913C] will-change-transform"
            style={{
              transform: `translate3d(calc(-50% - ${dotTravelX.toFixed(2)}vw), calc(-50% - ${dotTravelY.toFixed(2)}vh), 0)`,
              boxShadow: "0 0 12px rgba(232, 145, 60, 0.85)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2E6B72] will-change-transform"
            style={{
              transform: `translate3d(calc(-50% + ${dotTravelX.toFixed(2)}vw), calc(-50% + ${dotTravelY.toFixed(2)}vh), 0)`,
              boxShadow: "0 0 12px rgba(46, 107, 114, 0.9)",
            }}
          />

          {/* Layer 6: Split wordmark scaling UP while tightening tracking and travelling outward */}
          <div className="pointer-events-none relative z-10 flex h-full w-full items-center justify-center px-4">
            <h1
              aria-label="Jejak Bansos"
              className="font-display flex select-none items-center justify-center gap-2 whitespace-nowrap text-[clamp(21px,5.8vw,86px)] font-extrabold uppercase leading-none text-[#EDE7DC] will-change-transform sm:gap-5"
              style={{
                transform: `scale(${titleScale.toFixed(4)})`,
                letterSpacing: `${titleTracking}em`,
              }}
            >
              <span
                className="inline-block will-change-transform"
                style={{ transform: `translate3d(${-wordSplit.toFixed(2)}%, 0, 0)` }}
              >
                JEJAK
              </span>
              <span
                className="inline-block will-change-transform"
                style={{ transform: `translate3d(${wordSplit.toFixed(2)}%, 0, 0)` }}
              >
                BANSOS<span className="text-[#E8913C]">.</span>
              </span>
            </h1>
          </div>

          {/* Corner metadata pinned to top & bottom edges */}
          <div className="pointer-events-none absolute inset-x-0 top-[74px] z-20 mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6">
            <span className="eyebrow">KOTA MALANG · {stats.per_kecamatan.length} KEC / 57 KEL</span>
            <span className="eyebrow hidden sm:inline">
              {isDemo ? "LINGKUNGAN DEMO FIKTIF · V1.2" : "PORTAL AUDIT PUBLIK · V1.2"}
            </span>
          </div>

          <div className="absolute inset-x-0 bottom-20 z-20 mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4 sm:bottom-7 sm:px-6">
            <div className="space-y-1">
              <p className="eyebrow text-[#6C7378]">HEAD HASH AUDIT</p>
              <p className="num font-mono text-xs text-[#EDE7DC]">
                {stats.audit_head_hash ?? "—"}… · {stats.audit_entries} ENTRI · {rupiah(stats.total_disalurkan)}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link href="/lacak" className="btn pointer-events-auto">Lacak Pengajuan</Link>
              <span className="eyebrow hidden text-[#E8913C] sm:inline">GULIR UNTUK MEMBUKA ↓</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2 — STATEMENT FOLD (Full-height) */}
      <section
        ref={statementRef}
        className="relative flex min-h-screen items-center overflow-hidden border-t border-[rgba(237,231,220,0.13)] px-4 py-20 sm:px-6"
      >
        {/* Circular floating image drifting and rotating off right edge */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/statement-seal.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-1/2 h-[320px] w-[320px] rounded-full object-cover opacity-25 will-change-transform sm:-right-16 sm:h-[460px] sm:w-[460px] lg:h-[540px] lg:w-[540px]"
          style={{
            transform: `translate3d(0, calc(-50% + ${((sealProgress - 0.5) * -70).toFixed(1)}px), 0) rotate(${(sealProgress * 45).toFixed(2)}deg)`,
          }}
        />

        <div className="relative z-10 mx-auto grid w-full max-w-6xl gap-10 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-9" data-reveal="">
            <p className="eyebrow mb-6 text-[#2E6B72]">01 / PRINSIP AKUNTABILITAS</p>
            <h2 className="font-display max-w-[22ch] text-[clamp(24px,3.6vw,52px)] font-bold leading-[1.08] tracking-[-0.03em] text-[#EDE7DC]">
              Setiap rupiah bantuan sosial memiliki jejak audit{" "}
              <span className="text-[#E8913C]">yang tidak bisa dihapus.</span>
            </h2>
            <p className="mt-6 max-w-xl text-sm leading-relaxed text-[#9EA5A8]">
              Aturan 4-mata di atas {rupiah(stats.threshold_4eyes)}, pemisahan tugas antar-instansi, enkripsi NIK AES-256-GCM,
              dan rantai hash SHA-256 ditegakkan langsung oleh trigger basis data PostgreSQL.
            </p>
          </div>
          <div className="flex justify-end lg:col-span-3">
            <span
              aria-hidden="true"
              className="font-display select-none text-[clamp(84px,12vw,160px)] font-extrabold leading-none"
              style={{
                WebkitTextStroke: "1px rgba(237, 231, 220, 0.24)",
                color: "transparent",
              }}
            >
              01
            </span>
          </div>
        </div>
      </section>

      {/* SECTION 3 — RELEASES / THROWABLE CARD DECK */}
      <section className="border-t border-[rgba(237,231,220,0.13)] px-4 py-20 sm:px-6 lg:py-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5" data-reveal="">
            <p className="eyebrow text-[#E8913C]">02 / KATALOG RUANG KERJA AKTOR</p>
            <h2 className="font-display mt-3 text-3xl font-bold leading-[1.08] tracking-[-0.025em] sm:text-4xl">
              Empat peran terpisah dalam satu rantai kendali.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[#9EA5A8]">
              Tidak ada satu aktor pun yang dapat mengajukan, menyetujui, dan menyalurkan dana sekaligus. Geser kartu di samping atau tekan tombol panah untuk menelusuri tiap portal.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/lacak" className="btn">Lacak Pengajuan</Link>
              <Link href="/login" className="btn btn-ghost">Masuk Portal (12 Akun)</Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div
              ref={deckBoxRef}
              tabIndex={0}
              role="region"
              aria-label="Tumpukan kartu portal aktor — geser atau gunakan panah kiri dan kanan"
              onKeyDown={onDeckKeyDown}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              className="relative mx-auto aspect-square w-full max-w-[400px] cursor-grab select-none outline-none active:cursor-grabbing focus-visible:ring-1 focus-visible:ring-[#E8913C]"
              style={{ touchAction: "pan-y" }}
            >
              {order.map((actorIdx, stackPos) => {
                const card = DECK_ACTORS[actorIdx];
                const isTop = stackPos === 0;
                const restX = stackPos * 10;
                const restY = stackPos * 10;
                const restScale = 1 - stackPos * 0.045;
                const restRot = stackPos === 0 ? 0 : (stackPos % 2 === 1 ? 1 : -1) * stackPos * 2.2;

                let transform = `translate3d(${restX}px, ${restY}px, 0) scale(${restScale}) rotate(${restRot}deg)`;
                let opacity = stackPos > 3 ? 0 : 1 - stackPos * 0.14;
                let transition = "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease";

                if (isTop && thrown) {
                  const tx = thrown.dir * thrown.width * 1.15;
                  const rot = thrown.dir * 18;
                  transform = `translate3d(${tx}px, -26px, 0) scale(1.02) rotate(${rot}deg)`;
                  opacity = 0;
                  transition = "transform 240ms cubic-bezier(0.32, 0, 0.67, 0), opacity 220ms ease";
                } else if (isTop && drag.active) {
                  const rot = drag.x * 0.06;
                  transform = `translate3d(${drag.x}px, ${drag.y}px, 0) scale(1.02) rotate(${rot.toFixed(2)}deg)`;
                  transition = "none";
                }

                return (
                  <article
                    key={card.code}
                    aria-hidden={!isTop}
                    className="deck-card absolute inset-0 flex flex-col justify-between rounded-sm border border-[rgba(237,231,220,0.18)] bg-[#101317] p-6 sm:p-7"
                    style={{
                      zIndex: DECK_ACTORS.length - stackPos,
                      transform,
                      opacity,
                      transition,
                      pointerEvents: isTop ? "auto" : "none",
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between border-b border-[rgba(237,231,220,0.13)] pb-3">
                        <span className={`eyebrow flex items-center gap-2 ${card.accent}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${card.dot}`} aria-hidden="true" />
                          {card.role}
                        </span>
                        <span className="font-mono text-xs text-[#6C7378]">{card.code}</span>
                      </div>

                      <h3 className="font-display mt-5 text-2xl font-bold leading-tight text-[#EDE7DC] sm:text-[28px]">
                        {card.title}
                      </h3>
                      <p className="mt-3 text-sm leading-relaxed text-[#9EA5A8]">{card.summary}</p>
                    </div>

                    <div className="space-y-4 border-t border-[rgba(237,231,220,0.13)] pt-4">
                      <p className="eyebrow text-[#6C7378]">{card.detail}</p>
                      <div className="flex items-center justify-between gap-2">
                        <Link href={card.href} className="btn">{card.cta}</Link>
                        <button
                          type="button"
                          onClick={() => cycleDeck(1)}
                          aria-label="Kartu berikutnya"
                          className="eyebrow cursor-pointer px-2 py-1 text-[#9EA5A8] transition hover:text-[#E8913C]"
                        >
                          Berikutnya →
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Hint line & progress dots */}
            <div className="mx-auto mt-7 flex max-w-[400px] items-center justify-between">
              <p className="eyebrow text-[#6C7378]">GESER KARTU · ATAU PANAH ← / →</p>
              <div className="flex items-center gap-2" role="tablist" aria-label="Indikator kartu aktor">
                {DECK_ACTORS.map((a, idx) => (
                  <span
                    key={a.code}
                    aria-label={a.title}
                    className={`h-1.5 rounded-full transition-all ${
                      activeDeckIdx === idx ? "w-5 bg-[#E8913C]" : "w-1.5 bg-[rgba(237,231,220,0.22)]"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4 — HAIRLINE ROSTER (Real Program Bansos Catalogue) */}
      <section className="border-t border-[rgba(237,231,220,0.13)] px-4 py-20 sm:px-6" data-reveal="">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-[#2E6B72]">03 / PROGRAM BANSOS TERCATAT</p>
              <h2 className="font-display mt-2 text-2xl font-bold sm:text-3xl">Katalog Penyaluran Per Program</h2>
            </div>
            <Link href="/transparansi" className="btn btn-ghost">Buka Statistik &amp; Grafik →</Link>
          </div>

          <ul className="border-t border-[rgba(237,231,220,0.13)]">
            {stats.per_program.map((prog, idx) => {
              const isBig = prog.program.includes("ATENSI");
              return (
                <li
                  key={prog.program}
                  className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[rgba(237,231,220,0.13)] py-5"
                >
                  <div className="flex flex-wrap items-baseline gap-4">
                    <span className={`eyebrow ${isBig ? "text-[#E8913C]" : "text-[#2E6B72]"}`}>
                      PRG-0{idx + 1}
                    </span>
                    <span className="font-display text-lg font-bold text-[#EDE7DC] sm:text-2xl">{prog.program}</span>
                  </div>
                  <div className="num flex items-baseline gap-5 text-sm">
                    <span className="text-[#9EA5A8]">{prog.jumlah} berkas</span>
                    <span className="font-semibold text-[#EDE7DC]">{rupiah(prog.nilai_disalurkan)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* SECTION 5 — DATES / WILAYAH TABLE (Collapses to 2-col grid on mobile) */}
      <section className="border-t border-[rgba(237,231,220,0.13)] px-4 py-20 sm:px-6" data-reveal="">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-[#E8913C]">04 / CAKUPAN WILAYAH AKTIF</p>
              <h2 className="font-display mt-2 text-2xl font-bold sm:text-3xl">Distribusi Per Kecamatan</h2>
            </div>
            <p className="eyebrow text-[#6C7378]">TOTAL {stats.total_pengajuan} PENGAJUAN · {stats.jumlah_penyaluran} SP2D</p>
          </div>

          <table className="dates-table border-t border-[rgba(237,231,220,0.13)]">
            <thead>
              <tr className="border-b border-[rgba(237,231,220,0.13)]">
                <th className="eyebrow py-3 text-left text-[#6C7378]">Kecamatan</th>
                <th className="eyebrow py-3 text-left text-[#6C7378]">Pengajuan</th>
                <th className="eyebrow py-3 text-left text-[#6C7378]">Isolasi RLS</th>
                <th className="eyebrow py-3 text-right text-[#6C7378]">Portal</th>
              </tr>
            </thead>
            <tbody>
              {stats.per_kecamatan.map((k) => (
                <tr key={k.kecamatan} className="border-b border-[rgba(237,231,220,0.13)]">
                  <td data-primary="true" className="font-display py-4 text-lg font-bold text-[#EDE7DC]">
                    Kec. {k.kecamatan}
                  </td>
                  <td className="num py-4 text-sm text-[#9EA5A8]">
                    <span className="eyebrow block text-[#6C7378] sm:hidden">Pengajuan</span>
                    {k.jumlah} pengajuan
                  </td>
                  <td className="py-4 text-sm text-[#9EA5A8]">
                    <span className="eyebrow block text-[#6C7378] sm:hidden">Isolasi</span>
                    Aktif (Per Wilayah)
                  </td>
                  <td className="py-4 sm:text-right">
                    <Link href="/kecamatan" className="eyebrow text-[#E8913C] hover:underline">
                      Buka Dasbor →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 6 — CLOSE (Headline, buttons, hairline strip, cropped full-width wordmark) */}
      <footer className="overflow-hidden border-t border-[rgba(237,231,220,0.13)] px-4 pt-20 pb-0 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-end justify-between gap-8 pb-14">
            <div className="max-w-lg">
              <p className="eyebrow text-[#2E6B72]">05 / VERIFIKASI PUBLIK</p>
              <h2 className="font-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">
                Uji sendiri keutuhan rantai audit.
              </h2>
              <p className="mt-3 text-xs leading-relaxed text-[#6C7378]">
                {stats.audit_entries} catatan audit berantai SHA-256 · Terakhir diperbarui {tgl(stats.audit_last_at)}.
                {isDemo && " Situs demonstrasi Kota Malang (seluruh data fiktif)."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/transparansi" className="btn">Buka Transparansi</Link>
              <a href="/api/export/transparansi?format=csv" className="btn btn-ghost">Unduh Open Data CSV</a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[rgba(237,231,220,0.13)] py-5 pb-20 lg:pb-6">
            <span className="eyebrow text-[#6C7378]">JEJAK BANSOS V1.2 · KOTA MALANG</span>
            <nav aria-label="Tautan bawah" className="flex flex-wrap gap-5">
              <Link href="/lacak" className="eyebrow text-[#9EA5A8] hover:text-[#E8913C]">Lacak</Link>
              <Link href="/warga" className="eyebrow text-[#9EA5A8] hover:text-[#E8913C]">Warga</Link>
              <Link href="/pejabat" className="eyebrow text-[#9EA5A8] hover:text-[#E8913C]">Pejabat</Link>
              <Link href="/admin-login" className="eyebrow text-[#9EA5A8] hover:text-[#E8913C]">Admin</Link>
              <Link href="/privasi" className="eyebrow text-[#9EA5A8] hover:text-[#E8913C]">Privasi</Link>
              <Link href="/syarat" className="eyebrow text-[#9EA5A8] hover:text-[#E8913C]">Syarat</Link>
            </nav>
          </div>
        </div>

        {/* Full-width cropped wordmark at bottom page edge */}
        <p
          aria-hidden="true"
          className="font-display select-none whitespace-nowrap text-center text-[clamp(44px,12.8vw,184px)] font-extrabold uppercase leading-[0.82] tracking-[-0.03em] text-[#EDE7DC]"
          style={{ transform: "translateY(22%)" }}
        >
          JEJAK BANSOS<span className="text-[#E8913C]">.</span>
        </p>
      </footer>
    </div>
  );
}
