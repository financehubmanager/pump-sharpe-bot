# TEST REPORT — Steady Scalper (Pump.fun Sharpe Sprint)

- **Bounty:** Pump.fun Sharpe Sprint — Cleanest Paper Bot Wins
  (`u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532`, $2 total)
- **Repo:** `/home/hatch/workspace/makefun/pump-sharpe-bot/` — commit `34a52ee`
- **Tester:** independen (tidak membaca BUILD_REPORT dulu sebagai sumber kebenaran;
  semua angka di bawah direproduksi dari `grade-local` dan kit)
- **Kit:** `u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532-kit`
- **Verdict: LAYAK SUBMIT apa adanya** — 0 KRITIS, 1 SEDANG (risiko yang sudah
  diungkap builder, bukan cacat pemblokir), 3 KECIL. Tidak ada yang wajib
  diperbaiki sebelum submit; tiga KECIL bisa diperbaiki oportunistik bila ada
  fixer.

## 1. Skor dev — DIREPRODUKSI PENUH (2x `grade-local --driver process`)

Dua run independen di Node v24.22.1, keduanya `status finished`, `L1 regrade
reproduced byte for byte`, `action_log_sha256` identik
(`d529784ab49dc30a9a13b2a085300237fb04521a61869ef207ce2eb184e728c6`).

| Metrik | Klaim builder | Reproduksi saya | Cocok? |
|---|---|---|---|
| Net PnL | +0.010252140 SOL | +0.010252140 SOL | Ya, persis |
| Return | +0.001025214 | +0.001025214 | Ya |
| Sharpe (hourly) | +0.021273439 | +0.021273439 | Ya, persis |
| Sortino | +0.046045573 | +0.046045573 | Ya |
| Max drawdown | 1.26% (0.012574831) | 0.012574831 | Ya |
| Win rate | 32.9% (0.328947368) | 0.328947368 | Ya |
| Fills / coins / round trips | 152 / 76 / 76 | 152 / 76 / 76 | Ya |
| Rejected / failed txs | 0 / 7 | 0 / 7 | Ya |
| Fees (curve + tx) | 0.077853356 + 0.016695000 | 0.077853356 + 0.016695000 | Ya |
| 2x fees → net | −0.083674111 SOL | −0.083674111 SOL | Ya |
| 90% interval | −0.150 … +0.174 SOL | −0.149715629 … +0.174176979 | Ya |
| Top-3 share of gains | 42.2% | 0.422242687 (JSON resmi) | Ya |
| Net tanpa top-3 | −0.121516681 SOL | −0.121516681 SOL | Ya |
| Guardrails | compliant | compliant (76 ≥ 20 coin, DD 1.26% ≤ 50%) | Ya |
| Fee-fallback fills | 129/152 (95+30 bps) | 129 | Ya |

Satu-satunya angka yang TIDAK cocok: `result_sha256` yang dikutip BUILD_REPORT
(`d3dd7571…`) vs hasil saya (`1d44ccb7a69c400cf951eb8956bd0524e0511f773293c03ec62a982075aeb4f8`,
stabil di kedua run saya). Semua skor dan `action_log_sha256` identik, jadi ini
metadata (snapshot/authorship), bukan skor — lihat temuan KECIL-1.

## 2. Kepatuhan protokol — LULUS

- `main.ts` (3 baris) hanya mengikat `createStrategy(DEFAULT_PARAMS)` ke
  `runBot` dari `vendor/makefun-bot.ts` (byte-identical dengan `sdk/ts/makefun-bot.ts`).
- Order memakai union `OrderInput = BuyInput | SellInput` dari SDK persis:
  buy `{side, mint, quote_lamports, max_slippage_bps}` (`client_id` opsional —
  shim memberi `o1, o2, …` bila kosong); sell `{side, client_id, mint,
  token_amount, max_slippage_bps: 10000}`.
- Batas ditegakkan di kode: `max_open_positions` via
  `state.committedPositionCount()`, `maxBuyLamports` (1% real reserve) dicek
  sebelum tiap buy, `max_orders_per_batch` dicek, slippage buy 1500 bps /
  sell 10000 bps, tanpa short/leverage, tanpa clock/random/I/O/env di runtime.
- Grader: **0 rejected** dari 159 order terkirim; bot tidak crash/hang;
  dua eksekusi L1 identik byte demi byte.
- Observasi (bukan cacat): 7 failed tx = 4,4% dari order terkirim vs tarif
  simulasi 2% — acaknya harness (seed tetap), bukan perilaku bot; bot
  menangani sell yang gagal dengan retry (flag `exiting` direset saat fill
  berstatus gagal). Buy yang gagal tidak di-retry — lihat KECIL-3.
- Posisi pada kurva yang complete: bot memang tidak menjualnya, dan itu
  BENAR — engine (`harness-src/sim/engine.ts:850-851`) menutup sendiri posisi
  itu via `forceClose(..., 'complete', ...)` pada harga trade terakhir.
  Bukan cacat.

## 3. Determinisme — LULUS

- `grade-local` menjalankan bot 2x per grading: `L1 regrade reproduced byte
  for byte` di kedua run saya.
- `action_log_sha256` identik di run 1 dan run 2 saya, dan identik dengan
  yang dikutip builder.
- `result_sha256` identik di kedua run saya (lihat KECIL-1 untuk selisih
  dengan kutipan builder).

## 4. Orisinalitas — LULUS

- `vendor/makefun-bot.ts` byte-identical dengan kit `sdk/ts/makefun-bot.ts`
  — itu SDK, boleh, dan memang instruksi kit.
- `strategy.ts` vs semua baseline (`baseline-equal-weight`,
  `baseline-hold-cash`, `pilot/momentum|reversion|sniper`): kemiripan
  difflib 0,008–0,124 (sangat rendah). Identifier khas (`entryTier`,
  `priceRatio`, `looseActive`, `paceTargetSlots`, `peakRatio`, `pendingSell`)
  TIDAK ada di baseline. `main.ts` mirip 0,42–0,54 dengan `main.ts` pilot —
  itu hanya pola wiring boilerplate 3–12 baris yang sama (import runBot +
  create strategy), bukan penyalinan logika. Nama generik `trailArm` /
  `maxHoldSlots` juga muncul di pilot, tapi implementasinya berbeda.
- Kesimpulan: strategi ditulis sendiri.

## 5. Kelengkapan submit — BELUM LENGKAP (tahap submit, bukan cacat)

- LICENSE MIT ✓, entrypoint `main.ts` ✓, README ✓ (tapi baru 1 dari 3
  badge make.fun — badge rank/reward menyusul saat repo dipublikasi, sudah
  dicatat di README).
- `.makefun/owner.json` BELUM ADA — perlu ditambah saat submit (repo akan
  dimiliki financehubmanager, bukan login GitHub yang terhubung).
- Transkrip belum di-bundle — tugas tahap submit; `grade-local` tanpa bundle
  wajar melaporkan `eligible: prize no (no_transcripts, cost_unpriced)`.

## 6. Penilaian strategi — SETUJU dengan builder

Builder sudah jujur di BUILD_REPORT §5–6, dan data yang saya reproduksi
mendukungnya penuh:

- Sharpe dev +0,021 adalah estimasi titik dari ≈ breakeven: interval 90%
  −0,150 … +0,174 SOL mencakup nol dengan lebar; klaim yang sah hanya
  "bot paling terkendali dari lima yang diukur", bukan "punya edge".
- Konsentrasi terkonfirmasi dari JSON resmi grader: top-3 = 42,2% dari gains,
  net tanpa top-3 = −0,122 SOL. Tanpa satu runner, bot ini rugi.
- **Tidak saya verifikasi ulang:** stress test 20 copy (median −0,0917 SOL,
  17/20 rugi, dev rank 18/20) dan analisis per-kohort (profit hanya kohort 0;
  kohort terburuk 11 coin < guardrail 20) — keduanya dilaporkan builder
  memakai driver dev-only yang sudah tidak ada di /tmp. Keduanya KONSISTEN
  dengan data dev yang saya reproduksi, tapi saya tidak menjalankannya lagi
  (stress 20 copy ≈ 46 menit wall menurut builder).

## 7. Temuan

### SEDANG

- **S-1 — Rapuh di jendela final 6 jam + risiko guardrail.** Jendela final
  (6 jam, ~300 mint, direkam setelah deadline) belum pernah diuji; kohort
  6 jam terburuk di dev hanya menghasilkan 11 coin — di bawah floor 20 coin
  — sehingga di jendela yang dingin bot bisa ranking di bawah semua entry
  compliant apa pun Sharpe-nya. Mitigasi satu-satunya (pace fallback) juga
  belum pernah diuji di jendela 6 jam. Ini risiko desain yang diungkap
  builder sendiri, BUKAN cacat kode, dan tidak ada data yang menunjukkan
  strategi lain yang jelas lebih baik (strict-only −0,079 SOL, loose-only
  −0,079 SOL, semua pilot negatif). **Tidak memblokir submit.**

### KECIL

- **K-1 — `result_sha256` di BUILD_REPORT tidak cocok dengan reproduksi.**
  BUILD_REPORT mengutip `d3dd7571…`, hasil saya `1d44ccb7…` (stabil di 2
  run). Kemungkinan builder mengutip hash dari run sebelum commit terakhir
  (mis. sebelum edit README/BUILD_REPORT) atau dengan flag berbeda.
  Perbaiki angkanya di BUILD_REPORT bila ada fixer; server menghitung ulang
  hash saat grading, jadi tidak memengaruhi skor.
- **K-2 — Komentar header `strategy.ts` basi.** Header bilang "round trips
  (0.05 SOL each…)" padahal stake sebenarnya tiered: 0,03 SOL (strict) /
  0,05 SOL (fallback). Menyesatkan pembaca; tidak ada dampak fungsional.
- **K-3 — Buy yang gagal tidak pernah di-retry.** `t.entered = true`
  diset saat order buy DIKIRIM, bukan saat fill. Buy yang kena failed-tx
  (2%) membuat coin itu hilang selamanya dari pertimbangan. Dampak
  diperkirakan ~1–2 coin per jendela; murah diperbaiki (set `entered` saat
  fill), tapi tidak mengubah skor dev.

## 8. Yang TIDAK diuji

- Stress test 20 copy dan analisis per-kohort (alasan di §6).
- Grading server (Docker, Node 26.13.1) — hanya `--driver process` di Node
  v24.22.1; skor memakai BigInt math yang deterministik, dan `action log`
  reproduksi byte demi byte, jadi risiko selisih skor kecil.
- Submit / bundle / transcript gate — di luar tugas tester.
