import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  CheckCircle2,
  Eye,
  Loader2,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { FirestoreErrorInfo, NormalizedGuestRow, SeatRecord } from '../types/guest';
import {
  buildSeatTrackingIndex,
  buildVenueSlotKey,
  getColsForBlockRow,
  SeatSyncStatus,
  VENUE_BLOCKS,
  VenueSeatSlot,
} from '../lib/seat-layout';
import { extractGuestPartyAndSeats } from '../lib/guest-details';
import { getRegistrationCodeMeta } from '../lib/registration-code';

interface SeatTrackingViewProps {
  rows: NormalizedGuestRow[];
  occupiedSeats: SeatRecord[];
  seatsError: FirestoreErrorInfo | null;
  loading: boolean;
  collectionPath: string;
  onSelectGuest: (guest: NormalizedGuestRow) => void;
  onEditSeats: (guest: NormalizedGuestRow) => void;
  onToggleCheckIn: (guest: NormalizedGuestRow, nextCheckedIn: boolean) => Promise<void>;
  onReleaseOrphanSeat: (seatDocId: string) => Promise<void>;
}

type TrackingFilter =
  | 'all'
  | 'occupied'
  | 'empty'
  | 'vip'
  | 'panitia'
  | 'mismatch';

function syncStatusMeta(status: SeatSyncStatus): {
  label: string;
  colorClass: string;
} {
  switch (status) {
    case 'matched':
      return { label: 'Cocok (rsvps + seats)', colorClass: 'text-emerald-700' };
    case 'rsvp-only':
      return { label: 'Hanya di rsvps', colorClass: 'text-amber-700' };
    case 'seat-only':
      return { label: 'Hanya di seats (Yatim)', colorClass: 'text-red-700' };
    case 'conflict':
      return { label: 'Bentrok / Tidak Cocok', colorClass: 'text-red-700' };
    default:
      return { label: 'Tersedia', colorClass: 'text-slate-500' };
  }
}

export const SeatTrackingView: React.FC<SeatTrackingViewProps> = ({
  rows,
  occupiedSeats,
  seatsError,
  loading,
  collectionPath,
  onSelectGuest,
  onEditSeats,
  onToggleCheckIn,
  onReleaseOrphanSeat,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<TrackingFilter>('all');
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null);
  const [releasingSeatId, setReleasingSeatId] = useState<string | null>(null);
  const [checkingInGuestId, setCheckingInGuestId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const index = useMemo(
    () => buildSeatTrackingIndex(rows, occupiedSeats),
    [rows, occupiedSeats]
  );

  const { stats } = index;
  const mismatchTotal =
    stats.rsvpOnlyCount + stats.seatOnlyCount + stats.conflictCount;

  const q = searchQuery.trim().toLowerCase();

  const matchesSlotSearch = (slot: VenueSeatSlot): boolean => {
    if (!q) return true;
    if (slot.displayLabel.toLowerCase().includes(q)) return true;
    if (slot.key.toLowerCase().includes(q)) return true;
    if (slot.rawSeatLabels.some((lbl) => lbl.toLowerCase().includes(q))) {
      return true;
    }
    for (const owner of slot.rsvpOwners) {
      if (owner.searchBlob.includes(q)) return true;
    }
    for (const sr of slot.seatRecords) {
      if (
        sr.id.toLowerCase().includes(q) ||
        sr.uid.toLowerCase().includes(q) ||
        (sr.guestName && sr.guestName.toLowerCase().includes(q))
      ) {
        return true;
      }
    }
    return false;
  };

  const matchesSlotFilter = (slot: VenueSeatSlot): boolean => {
    if (activeFilter === 'occupied') return slot.syncStatus !== 'empty';
    if (activeFilter === 'empty') return slot.syncStatus === 'empty';
    if (activeFilter === 'vip') return slot.tier === 'vip';
    if (activeFilter === 'panitia') return slot.tier === 'panitia';
    if (activeFilter === 'mismatch') {
      return (
        slot.syncStatus === 'rsvp-only' ||
        slot.syncStatus === 'seat-only' ||
        slot.syncStatus === 'conflict'
      );
    }
    return true;
  };

  const filteredTableSlots = useMemo(() => {
    return index.allOccupiedOrMismatchedSlots
      .filter((slot) => matchesSlotFilter(slot) && matchesSlotSearch(slot))
      .sort((a, b) => a.key.localeCompare(b.key, 'id', { numeric: true }));
  }, [index.allOccupiedOrMismatchedSlots, activeFilter, q]);

  const filteredUnseatedAreaGuests = useMemo(() => {
    return index.unseatedAreaGuests
      .filter((item) => {
        if (activeFilter === 'empty' || activeFilter === 'mismatch') {
          return false;
        }
        if (activeFilter === 'vip' && item.tier !== 'vip') return false;
        if (activeFilter === 'panitia' && item.tier !== 'panitia') return false;
        if (!q) return true;
        const areaText =
          item.tier === 'vip'
            ? 'vip blok 2 blok 3 area vip tanpa nomor kursi'
            : 'panitia pengisi blok 4 area panitia tanpa nomor kursi';
        return item.guest.searchBlob.includes(q) || areaText.includes(q);
      })
      .sort((a, b) =>
        a.guest.displayName.localeCompare(b.guest.displayName, 'id')
      );
  }, [index.unseatedAreaGuests, activeFilter, q]);

  const totalListCount =
    filteredTableSlots.length + filteredUnseatedAreaGuests.length;

  const selectedSlot = useMemo(() => {
    if (!selectedSlotKey) return null;
    return (
      index.slotsByKey.get(selectedSlotKey) ??
      index.extraSlots.find((s) => s.key === selectedSlotKey) ??
      null
    );
  }, [selectedSlotKey, index]);

  const handleReleaseSeat = async (seatDocId: string) => {
    setReleasingSeatId(seatDocId);
    setActionError(null);
    try {
      await onReleaseOrphanSeat(seatDocId);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal melepaskan dokumen kursi dari Firestore.'
      );
    } finally {
      setReleasingSeatId(null);
    }
  };

  const handleQuickCheckIn = async (guest: NormalizedGuestRow) => {
    setCheckingInGuestId(guest.id);
    setActionError(null);
    try {
      await onToggleCheckIn(guest, !guest.checkedIn);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui status check-in tamu.'
      );
    } finally {
      setCheckingInGuestId(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 flex items-center justify-center gap-2.5 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Memuat peta &amp; pencocokan kursi dari Firestore...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Terisi &amp; Terdaftar</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {stats.totalOccupiedOrSpecialSeats}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              / {stats.totalCapacity} kursi
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Area VIP (Blok 2 &amp; 3 · Brs 1–3)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-amber-700 font-mono tabular-nums">
              {stats.vipTotalUsed}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              / {stats.vipCapacity} VIP ({stats.vipGuestCount} data)
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Umum &amp; Panitia (Blok 4)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
              {stats.availableGeneralSeats}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              sisa umum · {stats.panitiaTotalUsed}/{stats.panitiaCapacity} Panitia ({stats.panitiaGuestCount} data)
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Pencocokan ({collectionPath} ↔ seats)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {stats.matchedCount}
            </span>
            <span
              className={`text-xs font-medium tabular-nums ${
                mismatchTotal > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              cocok{mismatchTotal > 0 ? ` · ${mismatchTotal} perlu cek` : ''}
            </span>
          </div>
        </div>
      </div>

      {seatsError && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            Pembacaan langsung koleksi <span className="font-mono font-semibold">seats</span> ditolak ({seatsError.error}). Peta di bawah tetap menampilkan kursi dari koleksi <span className="font-mono font-semibold">{collectionPath}</span>; aktifkan <span className="font-mono">allow read: if true;</span> pada <span className="font-mono">match /seats/{'{seatId}'}</span> di Firestore Rules untuk pencocokan dua arah.
          </div>
        </div>
      )}

      {actionError && (
        <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-start justify-between gap-3">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-700 hover:text-red-950 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama tamu, pengikut, kode, atau kursi (misal Blok 1 / Baris 4 / B2-01-03)..."
            className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              aria-label="Hapus pencarian kursi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Semua' },
              {
                id: 'occupied',
                label: `Terisi (${
                  stats.occupiedGuestSeats +
                  stats.extraSeatCount +
                  index.unseatedAreaGuests.length
                })`,
              },
              { id: 'empty', label: 'Kosong' },
              { id: 'vip', label: `VIP (${stats.vipTotalUsed}/${stats.vipCapacity})` },
              {
                id: 'panitia',
                label: `Panitia (${stats.panitiaTotalUsed}/${stats.panitiaCapacity})`,
              },
              { id: 'mismatch', label: `Perlu Cek (${mismatchTotal})` },
            ] as const
          ).map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-Block Venue Floorplan */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        {/* Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded border border-slate-300 bg-white inline-flex items-center justify-center text-[10px] font-mono text-slate-700">
                1
              </span>
              Tersedia
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-emerald-700 border border-emerald-800 inline-flex items-center justify-center text-[10px] font-mono font-bold text-white">
                ✓
              </span>
              Terisi Tamu (Cocok)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-amber-50 border border-amber-300 inline-flex items-center justify-center text-[9px] font-semibold text-amber-800">
                VIP
              </span>
              VIP (39)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-teal-50 border border-teal-300 inline-flex items-center justify-center text-[10px] font-semibold text-teal-800">
                P
              </span>
              Panitia &amp; Pengisi (56)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 h-5 rounded bg-amber-600 border border-amber-700 inline-flex items-center justify-center text-[10px] font-mono font-bold text-white">
                !
              </span>
              Selisih / Bentrok
            </span>
          </div>
          <span className="text-[11px] text-slate-400">
            Klik kursi mana saja untuk melihat nama tamu &amp; pencocokan data
          </span>
        </div>

        {/* Stage Bar */}
        <div className="max-w-lg mx-auto text-center space-y-2 pt-1">
          <div className="h-2 bg-slate-900 rounded-full w-full" />
          <div className="text-xs font-semibold tracking-[0.22em] text-slate-800">
            PANGGUNG
          </div>
          <div className="h-px bg-amber-500/40 w-3/4 mx-auto" />
          <p className="text-[11px] text-slate-500">
            Blok 2 &amp; Blok 3 (Baris 1–3) merupakan Area VIP (39 kursi) · Blok 4 sisi kanan depan merupakan Area Panitia &amp; Pengisi (56 kursi)
          </p>
        </div>

        {/* 4 Blocks Grid */}
        <div className="overflow-x-auto pb-2">
          <div className="min-w-[1040px] grid grid-cols-[minmax(235px,7fr)_minmax(235px,7fr)_minmax(205px,6fr)_minmax(235px,7fr)] gap-4 items-start">
            {VENUE_BLOCKS.map((cfg) => {
              const blockOccupiedCount = Array.from(index.slotsByKey.values()).filter(
                (s) => s.block === cfg.block && s.syncStatus !== 'empty'
              ).length;

              return (
                <div key={cfg.block} className="space-y-2">
                  <div className="text-center space-y-0.5">
                    <div className="text-xs font-semibold text-slate-900">
                      {cfg.name}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {cfg.subtitle} · {cfg.cols} kol ·{' '}
                      <span className="text-slate-900 font-semibold">
                        {stats.blockRemaining[cfg.block]} sisa
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 bg-slate-50/70 border border-slate-200 rounded-lg p-2.5">
                    {Array.from({ length: cfg.rows }, (_, rIdx) => {
                      const rowNum = rIdx + 1;
                      const colsCount = getColsForBlockRow(cfg, rowNum);

                      return (
                        <div key={rowNum} className="flex items-center gap-1.5">
                          {cfg.block === 1 && (
                            <span className="w-5 text-right text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                              {rowNum}
                            </span>
                          )}
                          <div
                            className="grid gap-1 flex-1"
                            style={{
                              gridTemplateColumns: `repeat(${cfg.cols}, minmax(0, 1fr))`,
                            }}
                          >
                            {Array.from({ length: colsCount }, (_, cIdx) => {
                              const colNum = cIdx + 1;
                              const key = buildVenueSlotKey(cfg.block, rowNum, colNum);
                              const slot = index.slotsByKey.get(key)!;
                              const isSelected = selectedSlotKey === key;
                              const isOccupied = slot.syncStatus !== 'empty';
                              const isMatchFilter = matchesSlotFilter(slot);
                              const isMatchSearch = !q || matchesSlotSearch(slot);
                              const dimmed = !isMatchFilter || (Boolean(q) && !isMatchSearch);

                              const primaryOwner = slot.rsvpOwners[0];
                              const tooltipText = isOccupied
                                ? `${slot.displayLabel} — ${
                                    primaryOwner
                                      ? `${primaryOwner.displayName} (${primaryOwner.paxCount} pax)`
                                      : slot.seatRecords[0]?.guestName || `UID ${slot.seatRecords[0]?.uid || '-'}`
                                  } · ${syncStatusMeta(slot.syncStatus).label}`
                                : `${slot.displayLabel} · ${
                                    slot.tier === 'vip'
                                      ? 'VIP (Tersedia)'
                                      : slot.tier === 'panitia'
                                      ? 'Panitia & Pengisi'
                                      : 'Tersedia'
                                  }`;

                              let cellClass =
                                'bg-white border-slate-200 text-slate-700 hover:border-slate-900';
                              let labelText = String(colNum);

                              if (slot.syncStatus === 'matched') {
                                cellClass =
                                  'bg-emerald-700 border-emerald-800 text-white hover:bg-emerald-800';
                              } else if (slot.syncStatus === 'rsvp-only') {
                                cellClass =
                                  'bg-amber-600 border-amber-700 text-white hover:bg-amber-700';
                              } else if (
                                slot.syncStatus === 'seat-only' ||
                                slot.syncStatus === 'conflict'
                              ) {
                                cellClass =
                                  'bg-red-600 border-red-700 text-white hover:bg-red-700';
                              } else if (slot.tier === 'vip') {
                                cellClass =
                                  'bg-amber-50 border-amber-300 text-amber-800 hover:border-amber-600';
                                labelText = 'VIP';
                              } else if (slot.tier === 'panitia') {
                                cellClass =
                                  'bg-teal-50 border-teal-300 text-teal-800 hover:border-teal-600';
                                labelText = 'P';
                              }

                              return (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => setSelectedSlotKey(key)}
                                  title={tooltipText}
                                  className={`h-7 rounded border text-[10px] font-mono font-semibold tabular-nums transition-all flex items-center justify-center ${cellClass} ${
                                    isSelected
                                      ? 'ring-2 ring-slate-900 ring-offset-1 z-10'
                                      : ''
                                  } ${dimmed ? 'opacity-25' : ''}`}
                                >
                                  {labelText}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="text-center text-[11px] font-mono text-slate-500 tabular-nums">
                    {cfg.totalSeats} kursi ({blockOccupiedCount} terisi)
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Seat Detail Inspector */}
      {selectedSlot && (
        <div className="bg-white border border-slate-300 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-slate-900">
                  {selectedSlot.key}
                </span>
                <span className="text-slate-300">·</span>
                <span
                  className={`font-semibold ${
                    syncStatusMeta(selectedSlot.syncStatus).colorClass
                  }`}
                >
                  {syncStatusMeta(selectedSlot.syncStatus).label}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-500 uppercase font-mono">
                  {selectedSlot.tier}
                </span>
              </div>
              <h3 className="text-base font-semibold text-slate-900 mt-1">
                {selectedSlot.displayLabel}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{selectedSlot.syncNote}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSlotKey(null)}
              className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md"
              aria-label="Tutup detail kursi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Data from rsvps */}
            <div className="border border-slate-200 rounded-lg p-3.5 space-y-2 bg-slate-50/50">
              <div className="text-xs font-semibold text-slate-700">
                Data di Koleksi Tamu ({collectionPath})
              </div>
              {selectedSlot.rsvpOwners.length > 0 ? (
                <div className="space-y-3">
                  {selectedSlot.rsvpOwners.map((owner) => {
                    const codeMeta = getRegistrationCodeMeta(owner.id, owner.raw);
                    const ps = extractGuestPartyAndSeats(owner);
                    const isCheckingIn = checkingInGuestId === owner.id;
                    return (
                      <div
                        key={owner.id}
                        className="bg-white border border-slate-200 rounded-lg p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 break-words">
                              {owner.displayName}
                            </div>
                            <div className="text-xs font-mono text-slate-500 mt-0.5">
                              Kode {codeMeta.digits6} ({codeMeta.prefix6}) ·{' '}
                              {owner.paxCount} pax
                            </div>
                          </div>
                          <span
                            className={`text-xs font-semibold shrink-0 ${
                              owner.checkedIn ? 'text-emerald-700' : 'text-amber-600'
                            }`}
                          >
                            {owner.checkedIn ? 'Sudah Hadir' : 'Belum Check-In'}
                          </span>
                        </div>

                        {ps.companions.length > 0 && (
                          <div className="text-xs text-slate-600">
                            <span className="text-slate-400">Bersama: </span>
                            {ps.companions.join(', ')}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onSelectGuest(owner)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail Tamu</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditSeats(owner)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                          >
                            <Armchair className="w-3.5 h-3.5" />
                            <span>Edit Kursi</span>
                          </button>
                          <button
                            type="button"
                            disabled={isCheckingIn}
                            onClick={() => handleQuickCheckIn(owner)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                              owner.checkedIn
                                ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                                : 'text-white bg-emerald-700 hover:bg-emerald-800'
                            }`}
                          >
                            {isCheckingIn ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                            <span>{owner.checkedIn ? 'Batalkan Hadir' : 'Centang Hadir'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : selectedSlot.tier === 'vip' || selectedSlot.tier === 'panitia' ? (
                (() => {
                  const areaGuests = index.unseatedAreaGuests.filter(
                    (g) => g.tier === selectedSlot.tier
                  );
                  if (areaGuests.length === 0) {
                    return (
                      <div className="text-xs text-slate-500">
                        Belum ada data tamu {selectedSlot.tier === 'vip' ? 'VIP' : 'Panitia'} di{' '}
                        <span className="font-mono">{collectionPath}</span>.
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-2.5">
                      <div className="text-[11px] text-slate-500">
                        Kursi area {selectedSlot.tier === 'vip' ? 'VIP' : 'Panitia'} tidak di-set per nomor kursi. Berikut data pendaftar di area ini ({areaGuests.length}):
                      </div>
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {areaGuests.map(({ guest: areaGuest }) => {
                          const codeMeta = getRegistrationCodeMeta(
                            areaGuest.id,
                            areaGuest.raw
                          );
                          const isCheckingIn = checkingInGuestId === areaGuest.id;
                          return (
                            <div
                              key={areaGuest.id}
                              className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-900 truncate">
                                  {areaGuest.displayName}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  Kode {codeMeta.digits6} · {areaGuest.paxCount} pax ·{' '}
                                  <span
                                    className={
                                      areaGuest.checkedIn
                                        ? 'text-emerald-700 font-semibold'
                                        : 'text-amber-600'
                                    }
                                  >
                                    {areaGuest.checkedIn ? 'Hadir' : 'Belum'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onSelectGuest(areaGuest)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
                                >
                                  Detail
                                </button>
                                <button
                                  type="button"
                                  disabled={isCheckingIn}
                                  onClick={() => handleQuickCheckIn(areaGuest)}
                                  className={`px-2 py-1 text-[11px] font-medium rounded ${
                                    areaGuest.checkedIn
                                      ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                                      : 'text-white bg-emerald-700 hover:bg-emerald-800'
                                  }`}
                                >
                                  {areaGuest.checkedIn ? 'Batal' : 'Hadir'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="text-xs text-slate-500">
                  Tidak ada tamu di <span className="font-mono">{collectionPath}</span> yang memakai kursi ini.
                </div>
              )}
            </div>

            {/* Data from seats */}
            <div className="border border-slate-200 rounded-lg p-3.5 space-y-2 bg-slate-50/50">
              <div className="text-xs font-semibold text-slate-700">
                Data di Koleksi Kursi (seats)
              </div>
              {selectedSlot.seatRecords.length > 0 ? (
                <div className="space-y-2.5">
                  {selectedSlot.seatRecords.map((sr) => (
                    <div
                      key={sr.id}
                      className="bg-white border border-slate-200 rounded-lg p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          seats/{sr.id}
                        </span>
                        <span className="font-mono text-slate-500 uppercase">
                          {sr.tier}
                        </span>
                      </div>
                      <div className="text-slate-600 space-y-0.5 font-mono text-[11px] break-all">
                        <div>UID: {sr.uid || '—'}</div>
                        {sr.guestName && <div>Nama: {sr.guestName}</div>}
                        {sr.label && <div>Label: {sr.label}</div>}
                      </div>

                      {selectedSlot.rsvpOwners.length === 0 && (
                        <button
                          type="button"
                          disabled={releasingSeatId === sr.id}
                          onClick={() => handleReleaseSeat(sr.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50"
                        >
                          {releasingSeatId === sr.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>Lepaskan Kursi Yatim</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  {selectedSlot.tier === 'panitia'
                    ? 'Area Panitia & Pengisi (belum ada dokumen tamu di koleksi seats).'
                    : 'Belum ada dokumen kunci kursi ini di koleksi seats.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Extra / Legacy Format Seats outside 4-Block Grid */}
      {index.extraSlots.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Kursi di Luar Peta 4 Blok ({index.extraSlots.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Kursi dengan format lama (misal Sayap Kanan / kolom &gt; 7) atau label manual tetap ditampilkan di sini agar tidak terlewat.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {index.extraSlots.map((slot) => {
              const owner = slot.rsvpOwners[0];
              const isSelected = selectedSlotKey === slot.key;
              return (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => setSelectedSlotKey(slot.key)}
                  className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-900'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold">
                    {slot.displayLabel}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {owner
                      ? owner.displayName
                      : slot.seatRecords[0]?.guestName || 'Tanpa nama di rsvps'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Matching Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-700">
            Daftar Kursi, VIP, Panitia &amp; Nama Tamu ({totalListCount})
          </div>
          <div className="text-[11px] text-slate-400">
            Menampilkan kursi bernomor serta data tamu VIP &amp; Panitia (tanpa set kursi)
          </div>
        </div>

        {totalListCount === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Tidak ada data kursi, VIP, atau Panitia yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Kursi</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Area</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap min-w-[210px]">
                    Nama Tamu &amp; Pengikut
                  </th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Kode</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Check-In</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">
                    Pencocokan ({collectionPath} ↔ seats)
                  </th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {filteredUnseatedAreaGuests.map(({ guest, tier }) => {
                  const codeMeta = getRegistrationCodeMeta(guest.id, guest.raw);
                  const ps = extractGuestPartyAndSeats(guest);
                  const isCheckingIn = checkingInGuestId === guest.id;
                  return (
                    <tr
                      key={`area-${guest.id}`}
                      onClick={() => onSelectGuest(guest)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors align-top"
                    >
                      <td className="py-3 px-3.5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        <div>Tanpa Nomor Kursi</div>
                        <div className="text-[11px] font-normal text-slate-400 mt-0.5">
                          {tier === 'vip'
                            ? 'Area VIP · Blok 2 & 3'
                            : 'Area Panitia · Blok 4'}
                          {guest.paxCount > 1 ? ` · ${guest.paxCount} pax` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-xs whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            tier === 'vip' ? 'text-amber-700' : 'text-teal-700'
                          }`}
                        >
                          {tier === 'vip' ? 'VIP' : 'Panitia (P)'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 min-w-[210px] max-w-[320px]">
                        <div className="font-semibold text-slate-900 text-sm">
                          {guest.displayName}
                        </div>
                        {ps.companions.length > 0 && (
                          <div className="text-xs text-slate-500 mt-0.5">
                            Bersama: {ps.companions.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 font-mono text-xs tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {codeMeta.digits6}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {codeMeta.prefix6}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-xs whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            guest.checkedIn ? 'text-emerald-700' : 'text-amber-600'
                          }`}
                        >
                          {guest.checkedIn ? 'Hadir' : 'Belum'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-xs whitespace-nowrap">
                        <div
                          className={`font-medium ${
                            tier === 'vip' ? 'text-amber-700' : 'text-teal-700'
                          }`}
                        >
                          Data Area {tier === 'vip' ? 'VIP' : 'Panitia'} (Tidak Set Kursi)
                        </div>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectGuest(guest);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditSeats(guest);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap"
                          >
                            <Armchair className="w-3.5 h-3.5" />
                            <span>Set Kursi</span>
                          </button>
                          <button
                            type="button"
                            disabled={isCheckingIn}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickCheckIn(guest);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                              guest.checkedIn
                                ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                                : 'text-white bg-emerald-700 hover:bg-emerald-800'
                            }`}
                          >
                            {isCheckingIn ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                            <span>{guest.checkedIn ? 'Batal' : 'Hadir'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredTableSlots.map((slot) => {
                  const primaryOwner = slot.rsvpOwners[0];
                  const codeMeta = primaryOwner
                    ? getRegistrationCodeMeta(primaryOwner.id, primaryOwner.raw)
                    : null;
                  const ps = primaryOwner
                    ? extractGuestPartyAndSeats(primaryOwner)
                    : null;
                  const syncMeta = syncStatusMeta(slot.syncStatus);
                  const orphanSeat =
                    slot.rsvpOwners.length === 0 ? slot.seatRecords[0] : null;

                  return (
                    <tr
                      key={slot.key}
                      onClick={() => setSelectedSlotKey(slot.key)}
                      className={`hover:bg-slate-50 cursor-pointer transition-colors align-top ${
                        selectedSlotKey === slot.key ? 'bg-slate-50' : ''
                      }`}
                    >
                      <td className="py-3 px-3.5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        <div>{slot.displayLabel}</div>
                        <div className="text-[11px] font-normal text-slate-400 mt-0.5">
                          {slot.key}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-xs whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            slot.tier === 'vip'
                              ? 'text-amber-700'
                              : slot.tier === 'panitia'
                              ? 'text-teal-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {slot.tier === 'vip'
                            ? 'VIP'
                            : slot.tier === 'panitia'
                            ? 'Panitia (P)'
                            : 'Reguler'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 min-w-[210px] max-w-[320px]">
                        {slot.rsvpOwners.length > 0 ? (
                          <div className="space-y-1">
                            {slot.rsvpOwners.map((owner, idx) => (
                              <div key={owner.id}>
                                <div className="font-semibold text-slate-900 text-sm">
                                  {slot.rsvpOwners.length > 1 ? `${idx + 1}. ` : ''}
                                  {owner.displayName}
                                </div>
                              </div>
                            ))}
                            {ps && ps.companions.length > 0 && (
                              <div className="text-xs text-slate-500">
                                Bersama: {ps.companions.join(', ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500">
                            {orphanSeat?.guestName || 'Tidak ditemukan di rsvps'}
                            {orphanSeat?.uid && (
                              <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                                UID: {orphanSeat.uid}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 font-mono text-xs tabular-nums whitespace-nowrap">
                        {codeMeta ? (
                          <div>
                            <div className="font-semibold text-slate-900">
                              {codeMeta.digits6}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {codeMeta.prefix6}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-xs whitespace-nowrap">
                        {primaryOwner ? (
                          <span
                            className={`font-semibold ${
                              primaryOwner.checkedIn
                                ? 'text-emerald-700'
                                : 'text-amber-600'
                            }`}
                          >
                            {primaryOwner.checkedIn ? 'Hadir' : 'Belum'}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-xs whitespace-nowrap">
                        <div className={`font-semibold inline-flex items-center gap-1 ${syncMeta.colorClass}`}>
                          {slot.syncStatus === 'matched' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{syncMeta.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {primaryOwner && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectGuest(primaryOwner);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Detail</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditSeats(primaryOwner);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap"
                              >
                                <Armchair className="w-3.5 h-3.5" />
                                <span>Edit Kursi</span>
                              </button>
                            </>
                          )}
                          {orphanSeat && (
                            <button
                              type="button"
                              disabled={releasingSeatId === orphanSeat.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleReleaseSeat(orphanSeat.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              {releasingSeatId === orphanSeat.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>Lepaskan</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
