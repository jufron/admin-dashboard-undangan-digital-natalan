import { NormalizedGuestRow } from '../types/guest';

export interface GuestPartySeatDetails {
  seats: string[];
  companions: string[];
  partyMembers: {
    name: string;
    isPrimary: boolean;
    assignedSeat: string | null;
  }[];
  hasSeatMismatch: boolean;
}

function splitToCleanList(rawVal: unknown): string[] {
  if (rawVal === null || rawVal === undefined) return [];

  if (Array.isArray(rawVal)) {
    const items: string[] = [];
    for (const item of rawVal) {
      if (item === null || item === undefined) continue;
      if (typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const candidate =
          obj.label ?? obj.nama ?? obj.name ?? obj.nomor ?? obj.kode ?? obj.id;
        if (candidate !== undefined && candidate !== null) {
          const text = String(candidate).trim();
          if (text) items.push(text);
        }
      } else {
        const text = String(item).trim();
        if (text) items.push(text);
      }
    }
    return items;
  }

  const str = String(rawVal).trim();
  if (!str) return [];

  return str
    .split(/[,;\n|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function pickRawValue(
  row: NormalizedGuestRow,
  candidateKeys: string[]
): unknown {
  for (const key of candidateKeys) {
    if (row.raw[key] !== undefined && row.raw[key] !== null && row.raw[key] !== '') {
      return row.raw[key];
    }
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row.raw)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of candidateKeys) {
    const found = lowerMap.get(key.toLowerCase());
    if (found !== undefined && found !== null && found !== '') {
      return found;
    }
  }
  for (const key of candidateKeys) {
    const flatVal = row.flatFields[key];
    if (flatVal) return flatVal;
  }
  return undefined;
}

export function extractGuestPartyAndSeats(
  row: NormalizedGuestRow
): GuestPartySeatDetails {
  const rawSeats = pickRawValue(row, [
    'kursiLabels',
    'kursi_labels',
    'nomorKursi',
    'nomor_kursi',
    'kursi',
    'seats',
    'seatLabels',
    'seat',
    'kursiIds',
  ]);
  const seats = splitToCleanList(rawSeats);

  const rawCompanions = pickRawValue(row, [
    'namaPendamping',
    'nama_pendamping',
    'pengikut',
    'namaPengikut',
    'nama_pengikut',
    'pendamping',
    'yangBersama',
    'yang_bersama',
    'companions',
  ]);

  const rawCompanionList = splitToCleanList(rawCompanions);
  const primaryLower = row.displayName.trim().toLowerCase();
  const companions = rawCompanionList.filter(
    (name) => name.trim().toLowerCase() !== primaryLower
  );

  const allNames = [row.displayName, ...companions];
  const canPairDirectly =
    seats.length > 0 &&
    (seats.length === allNames.length || (seats.length === 1 && allNames.length === 1));

  const partyMembers = allNames.map((name, index) => ({
    name,
    isPrimary: index === 0,
    assignedSeat: canPairDirectly
      ? seats[index] ?? null
      : index < seats.length && companions.length > 0
      ? seats[index]
      : null,
  }));

  const hasSeatMismatch =
    seats.length > 0 &&
    row.paxCount > 0 &&
    seats.length !== row.paxCount &&
    seats.length !== allNames.length;

  return {
    seats,
    companions,
    partyMembers,
    hasSeatMismatch,
  };
}

export function buildSeatId(
  side: 'kiri' | 'kanan',
  row: number,
  col: number
): string {
  const sidePrefix = side === 'kiri' ? 'KIRI' : 'KANAN';
  return `${sidePrefix}-${String(row).padStart(2, '0')}-${String(col).padStart(2, '0')}`;
}

export function buildSeatLabel(
  side: 'kiri' | 'kanan',
  row: number,
  col: number
): string {
  return `Sayap ${side === 'kiri' ? 'Kiri' : 'Kanan'} · Baris ${row} · No. ${col}`;
}

export function parseSeatId(seatId: string): {
  side: 'kiri' | 'kanan';
  row: number;
  col: number;
  tier: 'vip' | 'reguler';
} | null {
  const match = seatId
    .trim()
    .toUpperCase()
    .match(/^(KIRI|KANAN)-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const side = match[1] === 'KIRI' ? 'kiri' : 'kanan';
  const row = Number.parseInt(match[2], 10);
  const col = Number.parseInt(match[3], 10);
  if (!Number.isFinite(row) || !Number.isFinite(col) || row < 1 || col < 1) {
    return null;
  }
  return {
    side,
    row,
    col,
    tier: row <= 2 ? 'vip' : 'reguler',
  };
}

export function parseSeatLabelToId(label: string): string | null {
  const clean = label.trim();
  const direct = parseSeatId(clean);
  if (direct) {
    return buildSeatId(direct.side, direct.row, direct.col);
  }
  // Never treat 4-block venue labels (e.g. "Blok 2 (Kiri Tengah) · Baris 4 · No. 4")
  // as legacy Sayap Kiri / Sayap Kanan seats.
  if (
    /\b(?:Blok|Block)\s*[1-4]\b/i.test(clean) ||
    /Kiri\s*Tengah|Kanan\s*Tengah|Kanan\s*Pojok/i.test(clean)
  ) {
    return null;
  }
  const match = clean.match(
    /(?:Sayap\s+)?(Kiri|Kanan)\b(?!\s*(?:Tengah|Pojok)).*?Baris\s+(\d+).*?(?:No\.?|Kursi)\s*(\d+)/i
  );
  if (!match) return null;
  const side = match[1].toLowerCase() === 'kiri' ? 'kiri' : 'kanan';
  const row = Number.parseInt(match[2], 10);
  const col = Number.parseInt(match[3], 10);
  if (!Number.isFinite(row) || !Number.isFinite(col)) return null;
  return buildSeatId(side, row, col);
}

export function extractGuestSeatIds(row: NormalizedGuestRow): string[] {
  const rawIds = pickRawValue(row, ['kursiIds', 'kursi_ids', 'seatIds']);
  const explicitIds = splitToCleanList(rawIds).map((id) => id.trim()).filter(Boolean);

  if (explicitIds.length > 0) {
    return Array.from(new Set(explicitIds));
  }

  const details = extractGuestPartyAndSeats(row);
  const parsedFromLabels = details.seats
    .map((label) => parseSeatLabelToId(label) || label)
    .filter(Boolean);

  return Array.from(new Set(parsedFromLabels));
}

