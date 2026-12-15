import { NormalizedGuestRow, SeatRecord } from '../types/guest';
import { extractGuestPartyAndSeats, extractGuestSeatIds, parseSeatId } from './guest-details';

export type VenueBlockNumber = 1 | 2 | 3 | 4;
export type SeatAreaTier = 'vip' | 'panitia' | 'reguler';
export type SeatSyncStatus = 'matched' | 'rsvp-only' | 'seat-only' | 'conflict' | 'empty';

export interface VenueBlockConfig {
  block: VenueBlockNumber;
  name: string;
  subtitle: string;
  cols: number;
  rows: number;
  rowColOverrides?: Record<number, number>;
  vipRows: number[];
  panitiaRows: number[];
  totalSeats: number;
}

export const VENUE_BLOCKS: VenueBlockConfig[] = [
  {
    block: 1,
    name: 'Blok 1',
    subtitle: 'Kiri',
    cols: 7,
    rows: 12,
    rowColOverrides: { 12: 3 },
    vipRows: [],
    panitiaRows: [],
    totalSeats: 80,
  },
  {
    block: 2,
    name: 'Blok 2',
    subtitle: 'Kiri Tengah',
    cols: 7,
    rows: 11,
    vipRows: [1, 2, 3],
    panitiaRows: [],
    totalSeats: 77,
  },
  {
    block: 3,
    name: 'Blok 3',
    subtitle: 'Kanan Tengah',
    cols: 6,
    rows: 11,
    vipRows: [1, 2, 3],
    panitiaRows: [],
    totalSeats: 66,
  },
  {
    block: 4,
    name: 'Blok 4',
    subtitle: 'Kanan Pojok',
    cols: 7,
    rows: 11,
    vipRows: [],
    panitiaRows: [1, 2, 3, 4, 5, 6, 7, 8],
    totalSeats: 77,
  },
];

export const TOTAL_VENUE_CAPACITY = 300;
export const TOTAL_VIP_CAPACITY = 39;
export const TOTAL_PANITIA_CAPACITY = 56;
export const TOTAL_GENERAL_CAPACITY =
  TOTAL_VENUE_CAPACITY - TOTAL_VIP_CAPACITY - TOTAL_PANITIA_CAPACITY;

export function getColsForBlockRow(
  config: VenueBlockConfig,
  row: number
): number {
  return config.rowColOverrides?.[row] ?? config.cols;
}

export function getBlockSeatTier(
  block: VenueBlockNumber,
  row: number
): SeatAreaTier {
  const cfg = VENUE_BLOCKS.find((b) => b.block === block);
  if (!cfg) return 'reguler';
  if (cfg.vipRows.includes(row)) return 'vip';
  if (cfg.panitiaRows.includes(row)) return 'panitia';
  return 'reguler';
}

export function isValidVenuePosition(
  block: VenueBlockNumber,
  row: number,
  col: number
): boolean {
  const cfg = VENUE_BLOCKS.find((b) => b.block === block);
  if (!cfg) return false;
  if (row < 1 || row > cfg.rows) return false;
  const maxCol = getColsForBlockRow(cfg, row);
  return col >= 1 && col <= maxCol;
}

export function buildVenueSlotKey(
  block: VenueBlockNumber,
  row: number,
  col: number
): string {
  return `B${block}-${String(row).padStart(2, '0')}-${String(col).padStart(2, '0')}`;
}

export function formatVenueSlotLabel(
  block: VenueBlockNumber,
  row: number,
  col: number
): string {
  const cfg = VENUE_BLOCKS.find((b) => b.block === block);
  const sub = cfg ? ` (${cfg.subtitle})` : '';
  return `Blok ${block}${sub} · Baris ${row} · No. ${col}`;
}

export interface ParsedVenueSeat {
  canonicalKey: string;
  block: VenueBlockNumber;
  row: number;
  col: number;
  tier: SeatAreaTier;
  isLegacyMapped: boolean;
}

export function resolveVenueSeat(
  rawIdOrLabel: string,
  seatMeta?: Partial<SeatRecord>
): ParsedVenueSeat | null {
  const text = rawIdOrLabel.trim();

  // 0. Explicit block + row + col in Firestore `seats` document metadata
  if (
    seatMeta?.block &&
    seatMeta.row &&
    seatMeta.col &&
    isValidVenuePosition(seatMeta.block, seatMeta.row, seatMeta.col)
  ) {
    return {
      canonicalKey: buildVenueSlotKey(seatMeta.block, seatMeta.row, seatMeta.col),
      block: seatMeta.block,
      row: seatMeta.row,
      col: seatMeta.col,
      tier: getBlockSeatTier(seatMeta.block, seatMeta.row),
      isLegacyMapped: false,
    };
  }

  // 1. Explicit Block ID formats: B1-04-05, BLOK1-04-05, BLOK-1-04-05, BLOCK_1_4_5
  const blockIdMatch = text
    .toUpperCase()
    .match(/^(?:B|BLOK|BLOCK)[-_ ]?([1-4])[-_ :](\d{1,2})[-_ :](\d{1,2})$/);
  if (blockIdMatch) {
    const block = Number(blockIdMatch[1]) as VenueBlockNumber;
    const row = Number(blockIdMatch[2]);
    const col = Number(blockIdMatch[3]);
    if (isValidVenuePosition(block, row, col)) {
      return {
        canonicalKey: buildVenueSlotKey(block, row, col),
        block,
        row,
        col,
        tier: getBlockSeatTier(block, row),
        isLegacyMapped: false,
      };
    }
  }

  // 2. Explicit Block Label formats: "Blok 1 · Baris 4 · No. 5" or "Blok 2 - Brs 1 Kursi 3"
  const blockLabelMatch = text.match(
    /(?:Blok|Block)\s*([1-4]).*?(?:Baris|Brs|Row)\s*(\d+).*?(?:No\.?|Kursi|Seat|Col)?\s*(\d+)/i
  );
  if (blockLabelMatch) {
    const block = Number(blockLabelMatch[1]) as VenueBlockNumber;
    const row = Number(blockLabelMatch[2]);
    const col = Number(blockLabelMatch[3]);
    if (isValidVenuePosition(block, row, col)) {
      return {
        canonicalKey: buildVenueSlotKey(block, row, col),
        block,
        row,
        col,
        tier: getBlockSeatTier(block, row),
        isLegacyMapped: false,
      };
    }
  }

  // 3. Area-named IDs or labels: Kiri Tengah (Blok 2), Kanan Tengah (Blok 3), Kanan Pojok (Blok 4)
  const areaLabelMatch = text.match(
    /(Kiri\s*Tengah|Kanan\s*Tengah|Kanan\s*Pojok).*?(?:Baris|Brs|Row)?\s*(\d+).*?(?:No\.?|Kursi|Seat)?\s*(\d+)/i
  );
  if (areaLabelMatch) {
    const areaLower = areaLabelMatch[1].toLowerCase().replace(/\s+/g, '');
    const block: VenueBlockNumber =
      areaLower === 'kiritengah' ? 2 : areaLower === 'kanantengah' ? 3 : 4;
    const row = Number(areaLabelMatch[2]);
    const col = Number(areaLabelMatch[3]);
    if (isValidVenuePosition(block, row, col)) {
      return {
        canonicalKey: buildVenueSlotKey(block, row, col),
        block,
        row,
        col,
        tier: getBlockSeatTier(block, row),
        isLegacyMapped: false,
      };
    }
  }

  // 4. Compact Area IDs: KT-01-02, KIRITENGAH-01-02, KANAN_TENGAH-01-02, KP-09-01, KANANPOJOK-09-01
  const areaIdMatch = text
    .toUpperCase()
    .match(/^(KT|KIRI[_-]?TENGAH|KANAN[_-]?TENGAH|KP|KANAN[_-]?POJOK)[-_](\d{1,2})[-_](\d{1,2})$/);
  if (areaIdMatch) {
    const prefix = areaIdMatch[1].replace(/[_-]/g, '');
    const block: VenueBlockNumber =
      prefix === 'KT' || prefix === 'KIRITENGAH'
        ? 2
        : prefix === 'KANANTENGAH'
        ? 3
        : 4;
    const row = Number(areaIdMatch[2]);
    const col = Number(areaIdMatch[3]);
    if (isValidVenuePosition(block, row, col)) {
      return {
        canonicalKey: buildVenueSlotKey(block, row, col),
        block,
        row,
        col,
        tier: getBlockSeatTier(block, row),
        isLegacyMapped: false,
      };
    }
  }

  // 5. Legacy "Kiri" format (KIRI-05-01 or "Kiri · Baris 5 No. 1") -> maps into Blok 1 (Kiri) if coords fit
  const parsedLegacy = parseSeatId(text);
  if (parsedLegacy && parsedLegacy.side === 'kiri') {
    if (isValidVenuePosition(1, parsedLegacy.row, parsedLegacy.col)) {
      return {
        canonicalKey: buildVenueSlotKey(1, parsedLegacy.row, parsedLegacy.col),
        block: 1,
        row: parsedLegacy.row,
        col: parsedLegacy.col,
        tier: 'reguler',
        isLegacyMapped: true,
      };
    }
  }

  const kiriLabelMatch = text.match(
    /^(?:Sayap\s+)?Kiri\b(?!\s*Tengah).*?(?:Baris|Brs)\s*(\d+).*?(?:No\.?|Kursi)?\s*(\d+)/i
  );
  if (kiriLabelMatch) {
    const row = Number(kiriLabelMatch[1]);
    const col = Number(kiriLabelMatch[2]);
    if (isValidVenuePosition(1, row, col)) {
      return {
        canonicalKey: buildVenueSlotKey(1, row, col),
        block: 1,
        row,
        col,
        tier: 'reguler',
        isLegacyMapped: true,
      };
    }
  }

  // 6. Fallback from seatMeta row/col if side === 'kiri' without block
  if (
    seatMeta &&
    !seatMeta.block &&
    seatMeta.side === 'kiri' &&
    seatMeta.row &&
    seatMeta.col &&
    isValidVenuePosition(1, seatMeta.row, seatMeta.col)
  ) {
    return {
      canonicalKey: buildVenueSlotKey(1, seatMeta.row, seatMeta.col),
      block: 1,
      row: seatMeta.row,
      col: seatMeta.col,
      tier: 'reguler',
      isLegacyMapped: true,
    };
  }

  return null;
}

export interface VenueSeatSlot {
  key: string;
  block: VenueBlockNumber | null;
  blockLabel: string;
  row: number;
  col: number;
  tier: SeatAreaTier;
  displayLabel: string;
  rsvpOwners: NormalizedGuestRow[];
  seatRecords: SeatRecord[];
  rawSeatLabels: string[];
  syncStatus: SeatSyncStatus;
  syncNote: string;
  isLegacyFormat: boolean;
}

export interface UnseatedAreaGuest {
  guest: NormalizedGuestRow;
  tier: 'vip' | 'panitia';
}

export interface SeatTrackingStats {
  totalCapacity: number;
  occupiedGuestSeats: number;
  totalOccupiedOrSpecialSeats: number;
  vipCapacity: number;
  vipOccupied: number;
  vipGuestCount: number;
  unseatedVipPax: number;
  vipTotalUsed: number;
  panitiaCapacity: number;
  panitiaOccupiedByGuest: number;
  panitiaGuestCount: number;
  unseatedPanitiaPax: number;
  panitiaTotalUsed: number;
  availableGeneralSeats: number;
  matchedCount: number;
  rsvpOnlyCount: number;
  seatOnlyCount: number;
  conflictCount: number;
  extraSeatCount: number;
  blockRemaining: Record<VenueBlockNumber, number>;
}

export interface SeatTrackingIndex {
  slotsByKey: Map<string, VenueSeatSlot>;
  extraSlots: VenueSeatSlot[];
  allOccupiedOrMismatchedSlots: VenueSeatSlot[];
  unseatedAreaGuests: UnseatedAreaGuest[];
  stats: SeatTrackingStats;
}

export function detectGuestSeatTier(guest: NormalizedGuestRow): SeatAreaTier {
  const candidateFields = [
    guest.raw.kategoriTamu,
    guest.raw.kategori_tamu,
    guest.raw.tipeTempatDuduk,
    guest.raw.tipe_tempat_duduk,
    guest.raw.jenisKursi,
    guest.raw.jenis_kursi,
    guest.raw.tier,
    guest.raw.kategori,
    guest.raw.category,
    guest.raw.area,
    guest.raw.role,
    guest.flatFields.kategoriTamu,
    guest.flatFields.tipeTempatDuduk,
  ];

  const combined = candidateFields
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).toLowerCase())
    .join(' ');

  if (/\bvip\b/.test(combined)) {
    return 'vip';
  }
  if (
    combined.includes('panitia') ||
    combined.includes('pengisi') ||
    combined.includes('pelayan') ||
    combined.includes('petugas') ||
    combined.includes('usher')
  ) {
    return 'panitia';
  }

  // Fallback check on kursiLabels if someone wrote "VIP" or "Panitia" as text without coordinates
  const rawLabels = Array.isArray(guest.raw.kursiLabels)
    ? guest.raw.kursiLabels.map((x) => String(x).toLowerCase()).join(' ')
    : '';
  if (/\bvip\b/.test(rawLabels)) return 'vip';
  if (rawLabels.includes('panitia') || rawLabels.includes('pengisi')) {
    return 'panitia';
  }

  return 'reguler';
}

function getGuestCandidateUids(guest: NormalizedGuestRow): Set<string> {
  const uids = new Set<string>([guest.id]);
  if (typeof guest.raw.uid === 'string' && guest.raw.uid.trim()) {
    uids.add(guest.raw.uid.trim());
  }
  if (typeof guest.raw.userId === 'string' && guest.raw.userId.trim()) {
    uids.add(guest.raw.userId.trim());
  }
  return uids;
}

function computeSlotSyncStatus(slot: VenueSeatSlot): {
  status: SeatSyncStatus;
  note: string;
} {
  const hasRsvp = slot.rsvpOwners.length > 0;
  const hasSeat = slot.seatRecords.length > 0;

  if (!hasRsvp && !hasSeat) {
    return { status: 'empty', note: 'Tersedia' };
  }
  if (slot.rsvpOwners.length > 1) {
    return {
      status: 'conflict',
      note: `Bentrok: ${slot.rsvpOwners.length} tamu mengklaim kursi yang sama`,
    };
  }
  if (hasRsvp && !hasSeat) {
    return {
      status: 'rsvp-only',
      note: 'Tercatat di rsvps, belum ada dokumen di koleksi seats',
    };
  }
  if (!hasRsvp && hasSeat) {
    const uidText = slot.seatRecords.map((s) => s.uid).filter(Boolean).join(', ');
    return {
      status: 'seat-only',
      note: uidText
        ? `Tercatat di seats (UID: ${uidText}), tamu tidak ditemukan di rsvps`
        : 'Tercatat di seats tanpa pemilik di rsvps',
    };
  }

  // Both rsvpOwners (length 1) and seatRecords (>= 1) exist — verify UID match
  const guest = slot.rsvpOwners[0];
  const guestUids = getGuestCandidateUids(guest);
  const allSeatsMatchUid = slot.seatRecords.every(
    (s) => !s.uid || guestUids.has(s.uid)
  );

  if (!allSeatsMatchUid) {
    return {
      status: 'conflict',
      note: 'UID pemilik di rsvps dan koleksi seats berbeda',
    };
  }

  return {
    status: 'matched',
    note: slot.isLegacyFormat
      ? 'Cocok di rsvps & seats (format lama)'
      : 'Cocok di rsvps & seats',
  };
}

export function buildSeatTrackingIndex(
  rows: NormalizedGuestRow[],
  seatRecords: SeatRecord[]
): SeatTrackingIndex {
  const slotsByKey = new Map<string, VenueSeatSlot>();
  const extraSlotsMap = new Map<string, VenueSeatSlot>();
  const guestsWithAssignedSeats = new Set<string>();

  // 1. Initialize all 300 venue slots in exact 4-block structure
  for (const cfg of VENUE_BLOCKS) {
    for (let r = 1; r <= cfg.rows; r += 1) {
      const colsCount = getColsForBlockRow(cfg, r);
      for (let c = 1; c <= colsCount; c += 1) {
        const key = buildVenueSlotKey(cfg.block, r, c);
        slotsByKey.set(key, {
          key,
          block: cfg.block,
          blockLabel: `${cfg.name} (${cfg.subtitle})`,
          row: r,
          col: c,
          tier: getBlockSeatTier(cfg.block, r),
          displayLabel: formatVenueSlotLabel(cfg.block, r, c),
          rsvpOwners: [],
          seatRecords: [],
          rawSeatLabels: [],
          syncStatus: 'empty',
          syncNote: 'Tersedia',
          isLegacyFormat: false,
        });
      }
    }
  }

  const getOrCreateExtraSlot = (
    rawToken: string,
    displayLabel: string,
    tier: SeatAreaTier = 'reguler'
  ): VenueSeatSlot => {
    const cleanKey = `EXTRA:${rawToken.trim().toUpperCase()}`;
    let existing = extraSlotsMap.get(cleanKey);
    if (!existing) {
      existing = {
        key: cleanKey,
        block: null,
        blockLabel: 'Luar Peta 4 Blok',
        row: 0,
        col: 0,
        tier,
        displayLabel,
        rsvpOwners: [],
        seatRecords: [],
        rawSeatLabels: [],
        syncStatus: 'empty',
        syncNote: '',
        isLegacyFormat: true,
      };
      extraSlotsMap.set(cleanKey, existing);
    }
    return existing;
  };

  // 2. Map every guest's seats from `rsvps`
  for (const guest of rows) {
    const seatIds = extractGuestSeatIds(guest);
    const partySeats = extractGuestPartyAndSeats(guest);
    const seenKeysForGuest = new Set<string>();

    // Pair IDs and labels when counts match
    const count = Math.max(seatIds.length, partySeats.seats.length);
    for (let i = 0; i < count; i += 1) {
      const idToken = seatIds[i] ?? '';
      const labelToken = partySeats.seats[i] ?? '';
      const resolved =
        (idToken ? resolveVenueSeat(idToken) : null) ??
        (labelToken ? resolveVenueSeat(labelToken) : null);

      if (resolved) {
        const slot = slotsByKey.get(resolved.canonicalKey);
        if (slot && !seenKeysForGuest.has(slot.key)) {
          seenKeysForGuest.add(slot.key);
          guestsWithAssignedSeats.add(guest.id);
          slot.rsvpOwners.push(guest);
          if (resolved.isLegacyMapped) {
            slot.isLegacyFormat = true;
          }
          const rawLabel = labelToken || idToken;
          if (rawLabel && !slot.rawSeatLabels.includes(rawLabel)) {
            slot.rawSeatLabels.push(rawLabel);
          }
        }
      } else {
        const token = idToken || labelToken;
        if (!token) continue;
        // Ignore pure area label text like "VIP" or "Panitia" without seat coordinates
        const lowerTok = token.trim().toLowerCase();
        if (
          lowerTok === 'vip' ||
          lowerTok === 'panitia' ||
          lowerTok === 'pengisi' ||
          lowerTok === 'area vip' ||
          lowerTok === 'area panitia'
        ) {
          continue;
        }
        const extra = getOrCreateExtraSlot(
          token,
          labelToken || idToken,
          detectGuestSeatTier(guest)
        );
        if (!seenKeysForGuest.has(extra.key)) {
          seenKeysForGuest.add(extra.key);
          guestsWithAssignedSeats.add(guest.id);
          extra.rsvpOwners.push(guest);
          if (!extra.rawSeatLabels.includes(token)) {
            extra.rawSeatLabels.push(token);
          }
        }
      }
    }
  }

  // Collect VIP & Panitia guests (especially those without numbered seats assigned)
  const unseatedAreaGuests: UnseatedAreaGuest[] = [];
  let vipGuestCount = 0;
  let unseatedVipPax = 0;
  let panitiaGuestCount = 0;
  let unseatedPanitiaPax = 0;

  for (const guest of rows) {
    const guestTier = detectGuestSeatTier(guest);
    if (guestTier === 'vip') {
      vipGuestCount += 1;
      if (!guestsWithAssignedSeats.has(guest.id)) {
        unseatedAreaGuests.push({ guest, tier: 'vip' });
        unseatedVipPax += Math.max(1, guest.paxCount);
      }
    } else if (guestTier === 'panitia') {
      panitiaGuestCount += 1;
      if (!guestsWithAssignedSeats.has(guest.id)) {
        unseatedAreaGuests.push({ guest, tier: 'panitia' });
        unseatedPanitiaPax += Math.max(1, guest.paxCount);
      }
    }
  }

  // 3. Map every `seats` collection document
  for (const sRec of seatRecords) {
    const resolved =
      resolveVenueSeat(sRec.id, sRec) ??
      (sRec.label ? resolveVenueSeat(sRec.label, sRec) : null);

    if (resolved) {
      const slot = slotsByKey.get(resolved.canonicalKey);
      if (slot) {
        slot.seatRecords.push(sRec);
        if (resolved.isLegacyMapped) {
          slot.isLegacyFormat = true;
        }
        if (sRec.label && !slot.rawSeatLabels.includes(sRec.label)) {
          slot.rawSeatLabels.push(sRec.label);
        }
      }
    } else {
      const extra = getOrCreateExtraSlot(
        sRec.id,
        sRec.label || sRec.id,
        sRec.tier === 'vip'
          ? 'vip'
          : sRec.tier === 'panitia'
          ? 'panitia'
          : 'reguler'
      );
      extra.seatRecords.push(sRec);
    }
  }

  // 4. Finalize syncStatus and compute statistics
  let occupiedGuestSeats = 0;
  let vipOccupied = 0;
  let panitiaOccupiedByGuest = 0;
  let generalOccupied = 0;
  let matchedCount = 0;
  let rsvpOnlyCount = 0;
  let seatOnlyCount = 0;
  let conflictCount = 0;

  const blockRemaining: Record<VenueBlockNumber, number> = {
    1: 80,
    2: 56, // 77 total - 21 VIP
    3: 48, // 66 total - 18 VIP
    4: 21, // 77 total - 56 Panitia
  };

  const allOccupiedOrMismatchedSlots: VenueSeatSlot[] = [];

  for (const slot of slotsByKey.values()) {
    const { status, note } = computeSlotSyncStatus(slot);
    slot.syncStatus = status;
    slot.syncNote = note;

    if (status !== 'empty') {
      allOccupiedOrMismatchedSlots.push(slot);
      occupiedGuestSeats += 1;

      if (slot.tier === 'vip') {
        vipOccupied += 1;
      } else if (slot.tier === 'panitia') {
        panitiaOccupiedByGuest += 1;
      } else {
        generalOccupied += 1;
        if (slot.block) {
          blockRemaining[slot.block] = Math.max(0, blockRemaining[slot.block] - 1);
        }
      }

      if (status === 'matched') matchedCount += 1;
      else if (status === 'rsvp-only') rsvpOnlyCount += 1;
      else if (status === 'seat-only') seatOnlyCount += 1;
      else if (status === 'conflict') conflictCount += 1;
    }
  }

  const extraSlots = Array.from(extraSlotsMap.values());
  for (const extra of extraSlots) {
    const { status, note } = computeSlotSyncStatus(extra);
    extra.syncStatus = status;
    extra.syncNote = note;
    if (status !== 'empty') {
      allOccupiedOrMismatchedSlots.push(extra);
      if (status === 'matched') matchedCount += 1;
      else if (status === 'rsvp-only') rsvpOnlyCount += 1;
      else if (status === 'seat-only') seatOnlyCount += 1;
      else if (status === 'conflict') conflictCount += 1;
    }
  }

  const vipTotalUsed = vipOccupied + unseatedVipPax;
  const panitiaTotalUsed = panitiaOccupiedByGuest + unseatedPanitiaPax;

  return {
    slotsByKey,
    extraSlots,
    allOccupiedOrMismatchedSlots,
    unseatedAreaGuests,
    stats: {
      totalCapacity: TOTAL_VENUE_CAPACITY,
      occupiedGuestSeats,
      totalOccupiedOrSpecialSeats:
        occupiedGuestSeats + unseatedVipPax + unseatedPanitiaPax,
      vipCapacity: TOTAL_VIP_CAPACITY,
      vipOccupied,
      vipGuestCount,
      unseatedVipPax,
      vipTotalUsed,
      panitiaCapacity: TOTAL_PANITIA_CAPACITY,
      panitiaOccupiedByGuest,
      panitiaGuestCount,
      unseatedPanitiaPax,
      panitiaTotalUsed,
      availableGeneralSeats: Math.max(0, TOTAL_GENERAL_CAPACITY - generalOccupied),
      matchedCount,
      rsvpOnlyCount,
      seatOnlyCount,
      conflictCount,
      extraSeatCount: extraSlots.length,
      blockRemaining,
    },
  };
}
