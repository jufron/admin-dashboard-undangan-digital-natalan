import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import { NormalizedGuestRow, SeatRecord } from '../types/guest';
import {
  buildSeatLabel,
  extractGuestSeatIds,
  parseSeatId,
} from '../lib/guest-details';
import {
  buildVenueSlotKey,
  formatVenueSlotLabel,
  getBlockSeatTier,
  getColsForBlockRow,
  resolveVenueSeat,
  VENUE_BLOCKS,
  VenueBlockNumber,
} from '../lib/seat-layout';
import { TARGET_PROJECT_ID } from '../lib/firebase';

interface EditSeatModalProps {
  open: boolean;
  guest: NormalizedGuestRow | null;
  allRows: NormalizedGuestRow[];
  occupiedSeats: SeatRecord[];
  databaseId: string;
  collectionPath: string;
  onClose: () => void;
  onSaveSeats: (
    guest: NormalizedGuestRow,
    nextSeatIds: string[],
    nextSeatLabels: string[]
  ) => Promise<void>;
}

export const EditSeatModal: React.FC<EditSeatModalProps> = ({
  open,
  guest,
  allRows,
  occupiedSeats,
  databaseId,
  collectionPath,
  onClose,
  onSaveSeats,
}) => {
  const [activeBlock, setActiveBlock] = useState<VenueBlockNumber>(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customLabelsById, setCustomLabelsById] = useState<Record<string, string>>(
    {}
  );
  const [customInput, setCustomInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedRule, setCopiedRule] = useState(false);

  const guestUid = useMemo(() => {
    if (!guest) return '';
    return typeof guest.raw.uid === 'string' && guest.raw.uid.trim()
      ? guest.raw.uid.trim()
      : guest.id;
  }, [guest]);

  // Initialize selected seats when modal opens for a guest
  useEffect(() => {
    if (!open || !guest) return;
    const rawIds = extractGuestSeatIds(guest);
    const rawLabels = Array.isArray(guest.raw.kursiLabels)
      ? guest.raw.kursiLabels.map((x) => String(x))
      : [];

    const normalizedIds: string[] = [];
    const customMap: Record<string, string> = {};

    rawIds.forEach((id, idx) => {
      const venue = resolveVenueSeat(id);
      if (venue) {
        if (!normalizedIds.includes(venue.canonicalKey)) {
          normalizedIds.push(venue.canonicalKey);
        }
      } else {
        if (!normalizedIds.includes(id)) {
          normalizedIds.push(id);
        }
        const parsedLegacy = parseSeatId(id);
        customMap[id] = parsedLegacy
          ? buildSeatLabel(parsedLegacy.side, parsedLegacy.row, parsedLegacy.col)
          : rawLabels[idx] || id;
      }
    });

    setSelectedIds(normalizedIds);
    setCustomLabelsById(customMap);
    setCustomInput('');
    setErrorMsg(null);

    const firstBlock = normalizedIds
      .map((id) => resolveVenueSeat(id)?.block)
      .find((b): b is VenueBlockNumber => Boolean(b));
    setActiveBlock(firstBlock ?? 1);
  }, [open, guest]);

  // Map canonical seat key -> owner name for seats occupied by OTHER guests
  const occupiedByOtherMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!guest) return map;

    const ownerNameByUid = new Map<string, string>();
    for (const r of allRows) {
      const uid =
        typeof r.raw.uid === 'string' && r.raw.uid.trim()
          ? r.raw.uid.trim()
          : r.id;
      if (!ownerNameByUid.has(uid)) {
        ownerNameByUid.set(uid, r.displayName);
      }
      ownerNameByUid.set(r.id, r.displayName);
    }

    for (const r of allRows) {
      if (r.id === guest.id) continue;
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
      if (s.uid && s.uid !== guestUid && s.uid !== guest.id) {
        const ownerName = ownerNameByUid.get(s.uid) || s.guestName || 'Tamu lain';
        const resolved = resolveVenueSeat(s.id, s);
        if (resolved && !map.has(resolved.canonicalKey)) {
          map.set(resolved.canonicalKey, ownerName);
        }
        if (!map.has(s.id)) {
          map.set(s.id, ownerName);
        }
      }
    }
    return map;
  }, [occupiedSeats, allRows, guest, guestUid]);

  if (!open || !guest) return null;

  const maxSeatsForGuest = Math.max(1, guest.paxCount);

  const sortedSelectedIds = [...selectedIds].sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );

  const labelForId = (id: string): string => {
    const venue = resolveVenueSeat(id);
    if (venue) {
      return formatVenueSlotLabel(venue.block, venue.row, venue.col);
    }
    const legacy = parseSeatId(id);
    if (legacy) {
      return buildSeatLabel(legacy.side, legacy.row, legacy.col);
    }
    return customLabelsById[id] || id;
  };

  const toggleGridSeat = (block: VenueBlockNumber, row: number, col: number) => {
    const seatKey = buildVenueSlotKey(block, row, col);
    if (occupiedByOtherMap.has(seatKey)) return;

    if (selectedIds.includes(seatKey)) {
      setErrorMsg(null);
      setSelectedIds((prev) => prev.filter((id) => id !== seatKey));
      return;
    }

    if (selectedIds.length >= maxSeatsForGuest) {
      setErrorMsg(
        `Maksimal ${maxSeatsForGuest} kursi sesuai jumlah peserta (${maxSeatsForGuest} orang). Lepas salah satu kursi terlebih dahulu untuk mengganti posisi.`
      );
      return;
    }

    setErrorMsg(null);
    setSelectedIds((prev) => [...prev, seatKey]);
  };

  const removeSeatId = (id: string) => {
    setErrorMsg(null);
    setSelectedIds((prev) => prev.filter((x) => x !== id));
  };

  const handleAddCustomSeat = (e: React.FormEvent) => {
    e.preventDefault();
    const val = customInput.trim();
    if (!val) return;
    const resolved = resolveVenueSeat(val);
    const idToAdd = resolved ? resolved.canonicalKey : val;
    if (!selectedIds.includes(idToAdd)) {
      if (selectedIds.length >= maxSeatsForGuest) {
        setErrorMsg(
          `Maksimal ${maxSeatsForGuest} kursi sesuai jumlah peserta (${maxSeatsForGuest} orang). Lepas salah satu kursi terlebih dahulu.`
        );
        return;
      }
      if (!resolved) {
        setCustomLabelsById((prev) => ({ ...prev, [idToAdd]: val }));
      }
      setErrorMsg(null);
      setSelectedIds((prev) => [...prev, idToAdd]);
    }
    setCustomInput('');
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const nextIds = sortedSelectedIds;
      const nextLabels = nextIds.map(labelForId);
      await onSaveSeats(guest, nextIds, nextLabels);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan perubahan kursi ke Firestore.'
      );
    } finally {
      setSaving(false);
    }
  };

  const activeBlockConfig =
    VENUE_BLOCKS.find((b) => b.block === activeBlock) ?? VENUE_BLOCKS[0];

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
      <div className="relative z-10 w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <Armchair className="w-5 h-5 text-slate-900 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 truncate">
                Edit Kursi — {guest.displayName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Jumlah peserta terdaftar:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {guest.paxCount} orang
                </span>{' '}
                · Terpilih:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {selectedIds.length}/{maxSeatsForGuest} kursi
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Tutup edit kursi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selected Seats Preview */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700">
              Kursi Dipilih ({sortedSelectedIds.length})
            </span>
            {sortedSelectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-slate-500 hover:text-red-700 font-medium"
              >
                Kosongkan Semua
              </button>
            )}
          </div>

          {sortedSelectedIds.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {sortedSelectedIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => removeSeatId(id)}
                  title="Klik untuk melepas kursi ini"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-300 rounded-md text-xs font-mono font-semibold text-slate-900 hover:border-red-300 hover:text-red-700 transition-colors"
                >
                  <span>{labelForId(id)}</span>
                  <X className="w-3 h-3 text-slate-400" />
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              Belum ada kursi dipilih. Klik nomor kursi di peta Blok 1–4 di bawah untuk memilih.
            </div>
          )}

          {selectedIds.length > 0 && selectedIds.length !== guest.paxCount && (
            <div className="text-xs text-amber-700">
              Catatan: Jumlah kursi dipilih ({selectedIds.length}) berbeda dengan jumlah peserta ({guest.paxCount} orang).
            </div>
          )}
        </div>

        {/* Body: 4-Block Interactive Seat Grid */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {VENUE_BLOCKS.map((blk) => {
                const countInBlock = selectedIds.filter(
                  (id) => resolveVenueSeat(id)?.block === blk.block
                ).length;
                const active = activeBlock === blk.block;
                return (
                  <button
                    key={blk.block}
                    type="button"
                    onClick={() => setActiveBlock(blk.block)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {blk.name} · {blk.subtitle}
                    {countInBlock > 0 && (
                      <span className="font-mono text-emerald-700 ml-1">
                        ({countInBlock})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-white inline-block" />
                Tersedia
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-emerald-700 inline-block" />
                Dipilih Tamu Ini
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-amber-50 border border-amber-300 inline-block" />
                Area VIP
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-teal-50 border border-teal-300 inline-block" />
                Panitia (P)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-slate-200 border border-slate-300 inline-block" />
                Terisi Tamu Lain
              </span>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
            <div className="min-w-[420px] divide-y divide-slate-100">
              {Array.from({ length: activeBlockConfig.rows }, (_, rIdx) => {
                const rowNum = rIdx + 1;
                const colsCount = getColsForBlockRow(activeBlockConfig, rowNum);
                const tier = getBlockSeatTier(activeBlockConfig.block, rowNum);

                return (
                  <div
                    key={rowNum}
                    className={`px-3.5 py-2 flex items-center gap-3 ${
                      tier === 'vip'
                        ? 'bg-amber-50/40'
                        : tier === 'panitia'
                        ? 'bg-teal-50/40'
                        : ''
                    }`}
                  >
                    <div className="w-24 shrink-0 text-xs font-mono text-slate-600 tabular-nums flex items-center justify-between">
                      <span>Baris {rowNum}</span>
                      <span
                        className={`text-[10px] font-sans font-semibold ${
                          tier === 'vip'
                            ? 'text-amber-700'
                            : tier === 'panitia'
                            ? 'text-teal-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {tier === 'vip' ? 'VIP' : tier === 'panitia' ? 'Panitia' : 'Reg'}
                      </span>
                    </div>

                    <div
                      className="grid gap-1.5 flex-1"
                      style={{
                        gridTemplateColumns: `repeat(${activeBlockConfig.cols}, minmax(0, 1fr))`,
                      }}
                    >
                      {Array.from({ length: colsCount }, (_, cIdx) => {
                        const colNum = cIdx + 1;
                        const seatKey = buildVenueSlotKey(
                          activeBlockConfig.block,
                          rowNum,
                          colNum
                        );
                        const isSelected = selectedIds.includes(seatKey);
                        const otherOwner = occupiedByOtherMap.get(seatKey);
                        const isOccupied = Boolean(otherOwner) && !isSelected;

                        return (
                          <button
                            key={seatKey}
                            type="button"
                            disabled={isOccupied}
                            onClick={() =>
                              toggleGridSeat(activeBlockConfig.block, rowNum, colNum)
                            }
                            title={
                              isOccupied
                                ? `Terisi oleh ${otherOwner}`
                                : formatVenueSlotLabel(
                                    activeBlockConfig.block,
                                    rowNum,
                                    colNum
                                  )
                            }
                            className={`h-8 rounded text-xs font-mono font-semibold tabular-nums transition-colors border ${
                              isSelected
                                ? 'bg-emerald-700 border-emerald-800 text-white'
                                : isOccupied
                                ? 'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed line-through'
                                : tier === 'vip'
                                ? 'bg-amber-50 border-amber-300 text-amber-800 hover:border-amber-600'
                                : tier === 'panitia'
                                ? 'bg-teal-50 border-teal-300 text-teal-800 hover:border-teal-600'
                                : 'bg-white border-slate-200 text-slate-800 hover:border-slate-900 hover:bg-slate-50'
                            }`}
                          >
                            {isSelected
                              ? colNum
                              : tier === 'vip'
                              ? `VIP ${colNum}`
                              : tier === 'panitia'
                              ? `P${colNum}`
                              : colNum}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom seat fallback */}
          <form onSubmit={handleAddCustomSeat} className="flex gap-2 items-center">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Atau tambah label kursi manual (misal: Balkon A1)..."
              className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
            />
            <button
              type="submit"
              disabled={!customInput.trim()}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Manual</span>
            </button>
          </form>

          {errorMsg && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg space-y-2.5 text-xs">
              <div className="flex items-start gap-2 text-red-800">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  {isPermissionDenied
                    ? 'Izin ubah kursi (allow update/write) di Firestore Rules belum diaktifkan.'
                    : errorMsg}
                </div>
              </div>
              {isPermissionDenied && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">
                      Perbarui Firestore Rules agar Edit Kursi &amp; Hapus berfungsi:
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
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Simpan Perubahan Kursi</span>
          </button>
        </div>
      </div>
    </div>
  );
};
