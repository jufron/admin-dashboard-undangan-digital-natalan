import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { NormalizedGuestRow, SeatRecord } from '../types/guest';
import {
  CreateGuestInput,
  normalizeCanonicalPhone,
  TARGET_PROJECT_ID,
} from '../lib/firebase';
import { extractGuestSeatIds } from '../lib/guest-details';
import {
  buildVenueSlotKey,
  formatVenueSlotLabel,
  getBlockSeatTier,
  getColsForBlockRow,
  resolveVenueSeat,
  VENUE_BLOCKS,
  VenueBlockNumber,
} from '../lib/seat-layout';

interface AddGuestModalProps {
  open: boolean;
  allRows: NormalizedGuestRow[];
  occupiedSeats: SeatRecord[];
  databaseId: string;
  collectionPath: string;
  onClose: () => void;
  onSubmit: (input: CreateGuestInput) => Promise<void>;
}

const SUMBER_OPTIONS = ['Teman', 'Keluarga', 'Gereja', 'Sosmed'] as const;

export const AddGuestModal: React.FC<AddGuestModalProps> = ({
  open,
  allRows,
  occupiedSeats,
  databaseId,
  collectionPath,
  onClose,
  onSubmit,
}) => {
  const [namaLengkap, setNamaLengkap] = useState('');
  const [kategoriTamu, setKategoriTamu] = useState<'reguler' | 'vip' | 'panitia'>('reguler');
  const [sumberUndangan, setSumberUndangan] = useState<string>('Teman');
  const [nomorHp, setNomorHp] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [alamat, setAlamat] = useState('');
  const [companionInput, setCompanionInput] = useState('');
  const [namaPendamping, setNamaPendamping] = useState<string[]>([]);
  const [showSeatPicker, setShowSeatPicker] = useState(false);
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [writeDuplicateLocks, setWriteDuplicateLocks] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedRule, setCopiedRule] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNamaLengkap('');
    setKategoriTamu('reguler');
    setSumberUndangan('Teman');
    setNomorHp('');
    setGoogleEmail('');
    setAlamat('');
    setCompanionInput('');
    setNamaPendamping([]);
    setShowSeatPicker(false);
    setSelectedSeatIds([]);
    setWriteDuplicateLocks(true);
    setErrorMsg(null);
    setCopiedRule(false);
  }, [open]);

  // Build read-only map of seats already used by existing real guests
  const occupiedSeatOwnerMap = useMemo(() => {
    const map = new Map<string, string>();
    const ownerByUid = new Map<string, string>();
    for (const r of allRows) {
      const uid =
        typeof r.raw.uid === 'string' && r.raw.uid.trim()
          ? r.raw.uid.trim()
          : r.id;
      if (!ownerByUid.has(uid)) {
        ownerByUid.set(uid, r.displayName);
      }
      ownerByUid.set(r.id, r.displayName);
      for (const sId of extractGuestSeatIds(r)) {
        const resolved = resolveVenueSeat(sId);
        if (resolved && !map.has(resolved.canonicalKey)) {
          map.set(resolved.canonicalKey, r.displayName);
        }
        if (!map.has(sId)) {
          map.set(sId, r.displayName);
        }
      }
    }

    for (const s of occupiedSeats) {
      const owner = (s.uid && ownerByUid.get(s.uid)) || s.guestName || 'Tamu terdaftar';
      const resolved = resolveVenueSeat(s.id, s);
      if (resolved && !map.has(resolved.canonicalKey)) {
        map.set(resolved.canonicalKey, owner);
      }
      if (!map.has(s.id)) {
        map.set(s.id, owner);
      }
    }
    return map;
  }, [allRows, occupiedSeats]);

  // Read-only duplicate warning based on existing guests in memory
  const duplicateHints = useMemo(() => {
    const hints: string[] = [];
    const nameClean = namaLengkap.trim().toLowerCase().replace(/\s+/g, ' ');
    if (nameClean.length >= 2) {
      const foundName = allRows.find(
        (r) =>
          r.displayName.trim().toLowerCase().replace(/\s+/g, ' ') === nameClean
      );
      if (foundName) {
        hints.push(`Nama "${foundName.displayName}" sudah ada di daftar tamu.`);
      }
    }
    const phoneCanonical = normalizeCanonicalPhone(nomorHp);
    if (phoneCanonical.length >= 8) {
      const foundPhone = allRows.find((r) => {
        const rawPhone =
          typeof r.raw.nomorHpKanonik === 'string' && r.raw.nomorHpKanonik
            ? r.raw.nomorHpKanonik
            : typeof r.raw.nomorHp === 'string'
            ? r.raw.nomorHp
            : '';
        return normalizeCanonicalPhone(rawPhone) === phoneCanonical;
      });
      if (foundPhone) {
        hints.push(
          `Nomor HP ini sudah tercatat atas nama "${foundPhone.displayName}".`
        );
      }
    }
    return hints;
  }, [namaLengkap, nomorHp, allRows]);

  if (!open) return null;

  const totalPax = 1 + namaPendamping.length;

  const handleAddCompanion = () => {
    const clean = companionInput.trim();
    if (!clean) return;
    setErrorMsg(null);
    setNamaPendamping((prev) => [...prev, clean]);
    setCompanionInput('');
  };

  const handleRemoveCompanion = (idx: number) => {
    setErrorMsg(null);
    setNamaPendamping((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleSeat = (block: VenueBlockNumber, row: number, col: number) => {
    const key = buildVenueSlotKey(block, row, col);
    if (occupiedSeatOwnerMap.has(key)) return;
    if (selectedSeatIds.includes(key)) {
      setErrorMsg(null);
      setSelectedSeatIds((prev) => prev.filter((id) => id !== key));
      return;
    }
    if (selectedSeatIds.length >= totalPax) {
      setErrorMsg(
        `Maksimal ${totalPax} kursi sesuai jumlah peserta (${totalPax} orang). Tambah pengikut terlebih dahulu jika perlu kursi lebih.`
      );
      return;
    }
    setErrorMsg(null);
    setSelectedSeatIds((prev) => [...prev, key]);
  };

  const labelForSeatKey = (id: string): string => {
    const resolved = resolveVenueSeat(id);
    if (resolved) {
      return formatVenueSlotLabel(resolved.block, resolved.row, resolved.col);
    }
    return id;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!namaLengkap.trim()) {
      setErrorMsg('Nama lengkap tamu wajib diisi.');
      return;
    }
    if (selectedSeatIds.length > totalPax) {
      setErrorMsg(
        `Jumlah kursi dipilih (${selectedSeatIds.length}) melebihi kapasitas peserta (${totalPax} orang). Lepas kursi berlebih atau tambah pengikut terlebih dahulu.`
      );
      return;
    }

    const sortedSeatIds = [...selectedSeatIds].sort((a, b) =>
      a.localeCompare(b, 'id', { numeric: true })
    );
    const seatLabels = sortedSeatIds.map(labelForSeatKey);

    setSaving(true);
    setErrorMsg(null);
    try {
      await onSubmit({
        namaLengkap: namaLengkap.trim(),
        kategoriTamu,
        sumberUndangan,
        nomorHp: nomorHp.trim(),
        googleEmail: googleEmail.trim(),
        alamat: alamat.trim(),
        namaPendamping,
        seatIds: sortedSeatIds,
        seatLabels,
        writeDuplicateLocks,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan data tamu baru ke Firestore.'
      );
    } finally {
      setSaving(false);
    }
  };

  const isPermissionDenied =
    errorMsg?.toLowerCase().includes('permission') ||
    errorMsg?.toLowerCase().includes('insufficient');

  const cleanSegments = collectionPath.split('/').filter(Boolean);
  const collectionMatchPattern =
    cleanSegments.length > 1
      ? cleanSegments
          .map((seg, i) => (i % 2 === 0 ? seg : `{doc${i}}`))
          .join('/') + '/{docId}'
      : `${cleanSegments[0] || 'rsvps'}/{docId}`;

  const rulesSnippet = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /${collectionMatchPattern} {
      allow read, write: if true;
    }
    match /seats/{seatId} {
      allow read, write: if true;
    }
    match /rsvp_phones/{hash} {
      allow read, write: if true;
    }
    match /rsvp_names/{hash} {
      allow read, write: if true;
    }
    match /rsvp_addresses/{hash} {
      allow read, write: if true;
    }
  }
}`;

  const rulesConsoleUrl = `https://console.firebase.google.com/project/${TARGET_PROJECT_ID}/firestore/databases/${encodeURIComponent(
    databaseId
  )}/rules`;

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(rulesSnippet);
      setCopiedRule(true);
      setTimeout(() => setCopiedRule(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-[92vh] flex flex-col transition-all ${
          showSeatPicker ? 'max-w-5xl' : 'max-w-2xl'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <UserPlus className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">
                Tambah Data Tamu Baru
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Target koleksi:{' '}
                <span className="font-mono text-slate-700">{collectionPath}</span>{' '}
                · Jumlah peserta:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {totalPax} orang
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Tutup form tambah data"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 overflow-hidden"
        >
          <div className="p-5 overflow-y-auto space-y-4">
            {/* Safety Notice */}
            <div className="px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-2 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                Mode aman aktif: formulir ini hanya menambah 1 dokumen baru dengan ID unik. Data tamu, kursi, dan kunci yang sudah ada di database real tidak akan diubah atau ditimpa.
              </span>
            </div>

            {duplicateHints.length > 0 && (
              <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg space-y-1 text-xs text-amber-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>Terdeteksi kemiripan dengan data yang sudah ada</span>
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-amber-800">
                  {duplicateHints.map((hint, idx) => (
                    <li key={idx}>{hint}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Primary Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="add-guest-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Nama Lengkap <span className="text-red-600">*</span>
                </label>
                <input
                  id="add-guest-name"
                  type="text"
                  required
                  value={namaLengkap}
                  onChange={(e) => setNamaLengkap(e.target.value)}
                  placeholder="Masukkan nama lengkap tamu"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-medium text-slate-700">
                  Kategori Tamu
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'reguler', label: 'Reguler' },
                      { id: 'vip', label: 'VIP' },
                      { id: 'panitia', label: 'Panitia' },
                    ] as const
                  ).map((opt) => {
                    const active = kategoriTamu === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setKategoriTamu(opt.id)}
                        className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="add-guest-source"
                  className="block text-xs font-medium text-slate-700"
                >
                  Mengetahui undangan dari mana
                </label>
                <select
                  id="add-guest-source"
                  value={sumberUndangan}
                  onChange={(e) => setSumberUndangan(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                >
                  {SUMBER_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="add-guest-phone"
                  className="block text-xs font-medium text-slate-700"
                >
                  Nomor HP / WA
                </label>
                <input
                  id="add-guest-phone"
                  type="tel"
                  value={nomorHp}
                  onChange={(e) => setNomorHp(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 font-mono placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="add-guest-email"
                  className="block text-xs font-medium text-slate-700"
                >
                  Email (tidak wajib)
                </label>
                <input
                  id="add-guest-email"
                  type="email"
                  value={googleEmail}
                  onChange={(e) => setGoogleEmail(e.target.value)}
                  placeholder="nama@email.com (boleh dikosongkan)"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="add-guest-address"
                  className="block text-xs font-medium text-slate-700"
                >
                  Alamat (opsional)
                </label>
                <input
                  id="add-guest-address"
                  type="text"
                  value={alamat}
                  onChange={(e) => setAlamat(e.target.value)}
                  placeholder="Alamat atau asal domisili"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                />
              </div>
            </div>

            {/* Companions */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="add-guest-companion"
                  className="text-xs font-medium text-slate-700"
                >
                  Pengikut / Yang Bersama (opsional)
                </label>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Total: {totalPax} pax (tanpa batas)
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  id="add-guest-companion"
                  type="text"
                  value={companionInput}
                  onChange={(e) => setCompanionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCompanion();
                    }
                  }}
                  placeholder="Ketik nama pendamping lalu klik Tambah"
                  className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                />
                <button
                  type="button"
                  onClick={handleAddCompanion}
                  disabled={!companionInput.trim()}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
              {namaPendamping.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {namaPendamping.map((name, idx) => (
                    <div
                      key={`${name}-${idx}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-800">
                        <span className="font-mono text-slate-400 mr-2 tabular-nums">
                          {idx + 1}.
                        </span>
                        {name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCompanion(idx)}
                        className="text-slate-400 hover:text-red-700 p-0.5"
                        aria-label={`Hapus ${name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Optional Seat Picker */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-slate-700">
                    Pilih Kursi (opsional · maks. {totalPax} kursi sesuai peserta)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {kategoriTamu === 'reguler'
                      ? `Terpilih ${selectedSeatIds.length}/${totalPax} kursi · Kursi yang sudah terisi otomatis terkunci.`
                      : `Terpilih ${selectedSeatIds.length}/${totalPax} kursi · Untuk ${kategoriTamu.toUpperCase()}, nomor kursi boleh dikosongkan dan tetap muncul di Tracking Kursi.`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSeatPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Armchair className="w-3.5 h-3.5" />
                  <span>
                    {showSeatPicker
                      ? 'Sembunyikan Peta'
                      : selectedSeatIds.length > 0
                      ? `Ubah Kursi (${selectedSeatIds.length}/${totalPax})`
                      : 'Pilih dari Peta'}
                  </span>
                </button>
              </div>

              {selectedSeatIds.length > 0 && (
                <div className="text-xs text-slate-700 space-y-1">
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSeatIds.map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setSelectedSeatIds((prev) =>
                            prev.filter((item) => item !== id)
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-900 hover:border-red-300 hover:text-red-700"
                      >
                        <span>{labelForSeatKey(id)}</span>
                        <X className="w-3 h-3 text-slate-400" />
                      </button>
                    ))}
                  </div>
                  {selectedSeatIds.length > totalPax ? (
                    <div className="text-[11px] font-medium text-red-700">
                      Melebihi kapasitas: dipilih {selectedSeatIds.length} kursi untuk {totalPax} orang. Lepas {selectedSeatIds.length - totalPax} kursi atau tambah pengikut.
                    </div>
                  ) : (
                    selectedSeatIds.length < totalPax && (
                      <div className="text-[11px] text-amber-700">
                        Catatan: dipilih {selectedSeatIds.length} dari maksimal {totalPax} kursi (sesuai {totalPax} peserta).
                      </div>
                    )
                  )}
                </div>
              )}

              {showSeatPicker && (
                <div className="space-y-3 pt-1">
                  {/* Legend & Scroll hint */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-white inline-block" />
                        Tersedia
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 rounded bg-emerald-700 inline-block" />
                        Dipilih
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 rounded bg-slate-200 border border-slate-300 inline-block" />
                        Terisi
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 rounded bg-amber-50 border border-amber-300 inline-block" />
                        VIP
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 rounded bg-teal-50 border border-teal-300 inline-block" />
                        Panitia (P)
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Geser ke samping untuk melihat Blok 1–4
                    </span>
                  </div>

                  {/* Horizontally Scrollable 4-Block Floorplan */}
                  <div className="border border-slate-200 rounded-xl bg-white p-3.5 overflow-x-auto">
                    <div className="min-w-[1000px] space-y-3.5">
                      <div className="max-w-md mx-auto text-center space-y-1.5">
                        <div className="h-1.5 bg-slate-900 rounded-full w-full" />
                        <div className="text-[11px] font-semibold tracking-[0.22em] text-slate-800">
                          PANGGUNG
                        </div>
                        <div className="h-px bg-amber-500/40 w-3/4 mx-auto" />
                      </div>

                      <div className="grid grid-cols-[minmax(235px,7fr)_minmax(225px,7fr)_minmax(195px,6fr)_minmax(225px,7fr)] gap-3.5 items-start">
                        {VENUE_BLOCKS.map((blk) => {
                          let availableCount = 0;
                          for (let r = 1; r <= blk.rows; r += 1) {
                            const cc = getColsForBlockRow(blk, r);
                            for (let c = 1; c <= cc; c += 1) {
                              const k = buildVenueSlotKey(blk.block, r, c);
                              if (!occupiedSeatOwnerMap.has(k)) {
                                availableCount += 1;
                              }
                            }
                          }

                          return (
                            <div key={blk.block} className="space-y-1.5">
                              <div className="text-center space-y-0.5">
                                <div className="text-xs font-semibold text-slate-900">
                                  {blk.name}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {blk.subtitle} · {blk.cols} kol ·{' '}
                                  <span className="text-slate-900 font-semibold">
                                    {availableCount} sisa
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-1 bg-slate-50/70 border border-slate-200 rounded-lg p-2">
                                {Array.from({ length: blk.rows }, (_, rIdx) => {
                                  const rowNum = rIdx + 1;
                                  const colsCount = getColsForBlockRow(blk, rowNum);
                                  const tier = getBlockSeatTier(blk.block, rowNum);

                                  return (
                                    <div
                                      key={rowNum}
                                      className="flex items-center gap-1"
                                    >
                                      {blk.block === 1 && (
                                        <span className="w-4 text-right text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                                          {rowNum}
                                        </span>
                                      )}
                                      <div
                                        className="grid gap-1 flex-1"
                                        style={{
                                          gridTemplateColumns: `repeat(${blk.cols}, minmax(0, 1fr))`,
                                        }}
                                      >
                                        {Array.from(
                                          { length: colsCount },
                                          (_, cIdx) => {
                                            const colNum = cIdx + 1;
                                            const key = buildVenueSlotKey(
                                              blk.block,
                                              rowNum,
                                              colNum
                                            );
                                            const isSelected =
                                              selectedSeatIds.includes(key);
                                            const owner =
                                              occupiedSeatOwnerMap.get(key);
                                            const isOccupied = Boolean(owner);

                                            return (
                                              <button
                                                key={key}
                                                type="button"
                                                disabled={isOccupied}
                                                onClick={() =>
                                                  toggleSeat(
                                                    blk.block,
                                                    rowNum,
                                                    colNum
                                                  )
                                                }
                                                title={
                                                  isOccupied
                                                    ? `Sudah terisi: ${owner}`
                                                    : formatVenueSlotLabel(
                                                        blk.block,
                                                        rowNum,
                                                        colNum
                                                      )
                                                }
                                                className={`h-7 rounded border text-[10px] font-mono font-semibold tabular-nums transition-colors flex items-center justify-center ${
                                                  isSelected
                                                    ? 'bg-emerald-700 border-emerald-800 text-white'
                                                    : isOccupied
                                                    ? 'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed line-through'
                                                    : tier === 'vip'
                                                    ? 'bg-amber-50 border-amber-300 text-amber-800 hover:border-amber-600'
                                                    : tier === 'panitia'
                                                    ? 'bg-teal-50 border-teal-300 text-teal-800 hover:border-teal-600'
                                                    : 'bg-white border-slate-200 text-slate-800 hover:border-slate-900'
                                                }`}
                                              >
                                                {isSelected
                                                  ? colNum
                                                  : tier === 'vip'
                                                  ? 'VIP'
                                                  : tier === 'panitia'
                                                  ? 'P'
                                                  : colNum}
                                              </button>
                                            );
                                          }
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Duplicate Lock Option */}
            <div className="pt-3 border-t border-slate-100">
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={writeDuplicateLocks}
                  onChange={(e) => setWriteDuplicateLocks(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="leading-relaxed">
                  Simpan kunci anti-duplikat baru (<span className="font-mono">rsvp_phones</span>, <span className="font-mono">rsvp_names</span>, <span className="font-mono">rsvp_addresses</span>) jika belum ada. Kunci yang sudah ada tetap dilewati.
                </span>
              </label>
            </div>

            {errorMsg && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg space-y-2.5 text-xs">
                <div className="flex items-start gap-2 text-red-800">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    {isPermissionDenied
                      ? 'Izin tambah data (allow create/write) di Firestore Rules belum diaktifkan.'
                      : errorMsg}
                  </div>
                </div>
                {isPermissionDenied && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800">
                        Salin contoh Firestore Rules:
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyRules}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded text-slate-700 hover:text-slate-900"
                      >
                        {copiedRule ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="p-2.5 bg-slate-900 text-slate-100 rounded text-[11px] font-mono overflow-x-auto">
                      {rulesSnippet}
                    </pre>
                    <a
                      href={rulesConsoleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:underline"
                    >
                      <span>Buka Tab Rules di Firebase Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !namaLengkap.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>Simpan Data Baru</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
