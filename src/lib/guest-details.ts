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
