import { LockRecord, NormalizedGuestRow, SeatRecord } from '../types/guest';
import {
  GuestSeatDiagnostic,
  SeatAreaTier,
  SeatTrackingIndex,
  VENUE_BLOCKS,
  VenueBlockNumber,
  VenueSeatSlot,
} from './seat-layout';

export type AnalyticsMetricMode = 'guests' | 'pax';
export type AnalyticsTierFilter = 'all' | SeatAreaTier;
export type AnalyticsBlockFilter = 'all' | VenueBlockNumber | 'none';
export type AnalyticsCheckInFilter =
  | 'all'
  | 'checked-in'
  | 'not-checked-in'
  | 'declined';

export interface AnalyticsFilterState {
  metricMode: AnalyticsMetricMode;
  tierFilter: AnalyticsTierFilter;
  blockFilter: AnalyticsBlockFilter;
  checkInFilter: AnalyticsCheckInFilter;
}

export interface AnalyticsBucket {
  id: string;
  label: string;
  color: string;
  guestCount: number;
  paxCount: number;
  value: number;
  percent: number;
  guestIds: string[];
  extraNote?: string;
}

export interface BlockOccupancyDatum {
  block: VenueBlockNumber;
  name: string;
  subtitle: string;
  fullLabel: string;
  totalSeats: number;
  matched: number;
  needsCheck: number;
  reservedEmpty: number;
  availableGeneral: number;
  occupiedTotal: number;
  occupancyPct: number;
  guestIds: string[];
}

export interface TimelineDatum {
  dateKey: string;
  dateLabel: string;
  dailyGuests: number;
  dailyPax: number;
  cumulativeGuests: number;
  cumulativePax: number;
  dailyValue: number;
  cumulativeValue: number;
  guestIds: string[];
}

export interface AuditIssueDatum {
  id: string;
  label: string;
  description: string;
  count: number;
  color: string;
  kind: 'guests' | 'orphan-seats' | 'orphan-locks';
  guestIds: string[];
  orphanSeats: VenueSeatSlot[];
  orphanLocks: LockRecord[];
}

export interface CrossMatrixRow {
  id: string;
  label: string;
  total: number;
  checkedIn: number;
  notCheckedIn: number;
  declined: number;
  checkInPct: number;
  teman: number;
  keluarga: number;
  gereja: number;
  sosmed: number;
  lainnya: number;
}

export interface AnalyticsSummaryKpis {
  totalGuests: number;
  totalPax: number;
  checkedInGuests: number;
  checkedInPax: number;
  notCheckedInGuests: number;
  notCheckedInPax: number;
  declinedGuests: number;
  declinedPax: number;
  checkInPct: number;
  avgPaxPerGuest: number;
  venueTotalCapacity: number;
  venueOccupiedTotal: number;
  venueAvailableGeneral: number;
  venueOccupancyPct: number;
  auditTotalIssues: number;
  unseatedVipCount: number;
  unseatedPanitiaCount: number;
}

export interface AnalyticsSnapshot {
  filteredRows: NormalizedGuestRow[];
  kpis: AnalyticsSummaryKpis;
  attendance: AnalyticsBucket[];
  categories: AnalyticsBucket[];
  sources: AnalyticsBucket[];
  partySizes: AnalyticsBucket[];
  blockOccupancy: BlockOccupancyDatum[];
  timeline: TimelineDatum[];
  undatedGuestIds: string[];
  peakDay: TimelineDatum | null;
  auditIssues: AuditIssueDatum[];
  crossMatrix: CrossMatrixRow[];
  allBlocksMap: Map<string, VenueBlockNumber[]>;
}

export const SOURCE_COLORS: Record<string, string> = {
  Teman: '#0F172A',
  Keluarga: '#047857',
  Gereja: '#0F766E',
  Sosmed: '#D97706',
  'Lainnya / Tidak Diisi': '#94A3B8',
};

const SOURCE_FIELD_CANDIDATES = [
  'sumberUndangan',
  'sumber_undangan',
  'sumber',
  'asalUndangan',
  'asal_undangan',
  'source',
  'invitationSource',
  'mengetahuiDari',
  'mengetahui_dari',
];

export type NormalizedSourceLabel =
  | 'Teman'
  | 'Keluarga'
  | 'Gereja'
  | 'Sosmed'
  | 'Lainnya / Tidak Diisi';

export function normalizeInvitationSource(
  row: NormalizedGuestRow
): NormalizedSourceLabel {
  let rawValue = '';
  for (const key of SOURCE_FIELD_CANDIDATES) {
    const val = row.raw[key] ?? row.flatFields[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      rawValue = String(val).trim();
      break;
    }
  }
  if (!rawValue) {
    // Fallback case-insensitive lookup
    for (const [k, v] of Object.entries(row.raw)) {
      const lowerKey = k.toLowerCase();
      if (
        (lowerKey.includes('sumber') || lowerKey.includes('source')) &&
        v !== undefined &&
        v !== null &&
        String(v).trim() !== ''
      ) {
        rawValue = String(v).trim();
        break;
      }
    }
  }

  const lower = rawValue.toLowerCase();
  if (!lower || lower === '-') return 'Lainnya / Tidak Diisi';
  if (lower.includes('teman') || lower.includes('sahabat') || lower.includes('rekan') || lower.includes('friend')) {
    return 'Teman';
  }
  if (lower.includes('keluarga') || lower.includes('saudara') || lower.includes('fam')) {
    return 'Keluarga';
  }
  if (lower.includes('gereja') || lower.includes('jemaat') || lower.includes('church') || lower.includes('komunitas')) {
    return 'Gereja';
  }
  if (
    lower.includes('sosmed') ||
    lower.includes('sosial') ||
    lower.includes('social') ||
    lower.includes('instagram') ||
    lower.includes('ig') ||
    lower.includes('tiktok') ||
    lower.includes('facebook') ||
    lower.includes('fb') ||
    lower.includes('wa') ||
    lower.includes('whatsapp') ||
    lower.includes('medsos')
  ) {
    return 'Sosmed';
  }
  return 'Lainnya / Tidak Diisi';
}

function parseTimestampValue(rawVal: unknown): Date | null {
  if (!rawVal) return null;
  if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
    return rawVal;
  }
  if (typeof rawVal === 'object' && rawVal !== null) {
    const obj = rawVal as {
      toDate?: () => Date;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) return d;
      } catch {
        return null;
      }
    }
    const secs =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
        ? obj._seconds
        : null;
    if (secs !== null && Number.isFinite(secs)) {
      const d = new Date(secs * 1000);
      if (!Number.isNaN(d.getTime())) return d;
    }
    return null;
  }
  if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
    const d = new Date(rawVal > 1e12 ? rawVal : rawVal * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof rawVal === 'string') {
    const trimmed = rawVal.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function extractCreatedDate(row: NormalizedGuestRow): Date | null {
  const candidates = [
    row.raw.createdAt,
    row.raw.created_at,
    row.raw.waktuDaftar,
    row.raw.waktu_daftar,
    row.raw.timestamp,
    row.raw.submittedAt,
  ];
  for (const val of candidates) {
    const parsed = parseTimestampValue(val);
    if (parsed) return parsed;
  }
  return null;
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(y, m - 1, d));
}

function pickGuestBlocks(
  guestId: string,
  diag: GuestSeatDiagnostic | undefined
): VenueBlockNumber[] {
  if (!diag || diag.canonicalKeys.length === 0) return [];
  const blockSet = new Set<VenueBlockNumber>();
  for (const ck of diag.canonicalKeys) {
    const match = ck.match(/^B([1-4])-/);
    if (match) {
      blockSet.add(Number(match[1]) as VenueBlockNumber);
    }
  }
  return Array.from(blockSet).sort((a, b) => a - b);
}

function safePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function buildAnalyticsSnapshot(
  allRows: NormalizedGuestRow[],
  trackingIndex: SeatTrackingIndex,
  diagnosticsMap: Map<string, GuestSeatDiagnostic>,
  orphanLocks: LockRecord[],
  _occupiedSeats: SeatRecord[],
  filters: AnalyticsFilterState
): AnalyticsSnapshot {
  const { metricMode, tierFilter, blockFilter, checkInFilter } = filters;

  const allBlocksMap = new Map<string, VenueBlockNumber[]>();
  for (const row of allRows) {
    allBlocksMap.set(row.id, pickGuestBlocks(row.id, diagnosticsMap.get(row.id)));
  }

  // 1. Apply cross-filters
  const filteredRows = allRows.filter((row) => {
    const diag = diagnosticsMap.get(row.id);
    const tier: SeatAreaTier = diag?.tier ?? 'reguler';
    if (tierFilter !== 'all' && tier !== tierFilter) return false;

    const blocks = allBlocksMap.get(row.id) ?? [];
    if (blockFilter === 'none') {
      if (diag?.hasSeat) return false;
    } else if (blockFilter !== 'all') {
      if (!blocks.includes(blockFilter)) return false;
    }

    if (checkInFilter === 'checked-in' && !row.checkedIn) return false;
    if (
      checkInFilter === 'not-checked-in' &&
      (row.checkedIn || row.rsvpStatus === 'declined')
    ) {
      return false;
    }
    if (
      checkInFilter === 'declined' &&
      (row.checkedIn || row.rsvpStatus !== 'declined')
    ) {
      return false;
    }
    return true;
  });

  const metricOf = (g: number, p: number) => (metricMode === 'pax' ? p : g);

  // 2. KPI aggregation
  let totalPax = 0;
  let checkedInGuests = 0;
  let checkedInPax = 0;
  let notCheckedInGuests = 0;
  let notCheckedInPax = 0;
  let declinedGuests = 0;
  let declinedPax = 0;

  const checkedInIds: string[] = [];
  const notCheckedInIds: string[] = [];
  const declinedIds: string[] = [];

  const tierAcc: Record<
    SeatAreaTier,
    { g: number; p: number; ids: string[]; unseatedG: number; unseatedP: number }
  > = {
    reguler: { g: 0, p: 0, ids: [], unseatedG: 0, unseatedP: 0 },
    vip: { g: 0, p: 0, ids: [], unseatedG: 0, unseatedP: 0 },
    panitia: { g: 0, p: 0, ids: [], unseatedG: 0, unseatedP: 0 },
  };

  const sourceAcc = new Map<
    NormalizedSourceLabel,
    { g: number; p: number; ids: string[] }
  >([
    ['Teman', { g: 0, p: 0, ids: [] }],
    ['Keluarga', { g: 0, p: 0, ids: [] }],
    ['Gereja', { g: 0, p: 0, ids: [] }],
    ['Sosmed', { g: 0, p: 0, ids: [] }],
    ['Lainnya / Tidak Diisi', { g: 0, p: 0, ids: [] }],
  ]);

  const partyAcc = {
    p1: { g: 0, p: 0, ids: [] as string[] },
    p2: { g: 0, p: 0, ids: [] as string[] },
    p3: { g: 0, p: 0, ids: [] as string[] },
    p4plus: { g: 0, p: 0, ids: [] as string[] },
  };

  const dailyMap = new Map<string, { g: number; p: number; ids: string[] }>();
  const undatedGuestIds: string[] = [];

  const conflictIds: string[] = [];
  const dupRawIdIds: string[] = [];
  const rsvpOnlyIds: string[] = [];
  const overPaxIds: string[] = [];

  const matrixAcc: Record<
    SeatAreaTier,
    {
      total: number;
      checkedIn: number;
      notCheckedIn: number;
      declined: number;
      teman: number;
      keluarga: number;
      gereja: number;
      sosmed: number;
      lainnya: number;
    }
  > = {
    reguler: {
      total: 0,
      checkedIn: 0,
      notCheckedIn: 0,
      declined: 0,
      teman: 0,
      keluarga: 0,
      gereja: 0,
      sosmed: 0,
      lainnya: 0,
    },
    vip: {
      total: 0,
      checkedIn: 0,
      notCheckedIn: 0,
      declined: 0,
      teman: 0,
      keluarga: 0,
      gereja: 0,
      sosmed: 0,
      lainnya: 0,
    },
    panitia: {
      total: 0,
      checkedIn: 0,
      notCheckedIn: 0,
      declined: 0,
      teman: 0,
      keluarga: 0,
      gereja: 0,
      sosmed: 0,
      lainnya: 0,
    },
  };

  for (const row of filteredRows) {
    const pax = Math.max(1, row.paxCount);
    const weight = metricOf(1, pax);
    totalPax += pax;

    const diag = diagnosticsMap.get(row.id);
    const tier: SeatAreaTier = diag?.tier ?? 'reguler';
    tierAcc[tier].g += 1;
    tierAcc[tier].p += pax;
    tierAcc[tier].ids.push(row.id);
    if (!diag?.hasSeat) {
      tierAcc[tier].unseatedG += 1;
      tierAcc[tier].unseatedP += pax;
    }

    matrixAcc[tier].total += weight;

    if (row.checkedIn) {
      checkedInGuests += 1;
      checkedInPax += pax;
      checkedInIds.push(row.id);
      matrixAcc[tier].checkedIn += weight;
    } else if (row.rsvpStatus === 'declined') {
      declinedGuests += 1;
      declinedPax += pax;
      declinedIds.push(row.id);
      matrixAcc[tier].declined += weight;
    } else {
      notCheckedInGuests += 1;
      notCheckedInPax += pax;
      notCheckedInIds.push(row.id);
      matrixAcc[tier].notCheckedIn += weight;
    }

    const src = normalizeInvitationSource(row);
    const srcBucket = sourceAcc.get(src)!;
    srcBucket.g += 1;
    srcBucket.p += pax;
    srcBucket.ids.push(row.id);
    if (src === 'Teman') matrixAcc[tier].teman += weight;
    else if (src === 'Keluarga') matrixAcc[tier].keluarga += weight;
    else if (src === 'Gereja') matrixAcc[tier].gereja += weight;
    else if (src === 'Sosmed') matrixAcc[tier].sosmed += weight;
    else matrixAcc[tier].lainnya += weight;

    if (pax <= 1) {
      partyAcc.p1.g += 1;
      partyAcc.p1.p += pax;
      partyAcc.p1.ids.push(row.id);
    } else if (pax === 2) {
      partyAcc.p2.g += 1;
      partyAcc.p2.p += pax;
      partyAcc.p2.ids.push(row.id);
    } else if (pax === 3) {
      partyAcc.p3.g += 1;
      partyAcc.p3.p += pax;
      partyAcc.p3.ids.push(row.id);
    } else {
      partyAcc.p4plus.g += 1;
      partyAcc.p4plus.p += pax;
      partyAcc.p4plus.ids.push(row.id);
    }

    const createdDate = extractCreatedDate(row);
    if (createdDate) {
      const dk = toLocalDateKey(createdDate);
      const bucket = dailyMap.get(dk) ?? { g: 0, p: 0, ids: [] };
      bucket.g += 1;
      bucket.p += pax;
      bucket.ids.push(row.id);
      dailyMap.set(dk, bucket);
    } else {
      undatedGuestIds.push(row.id);
    }

    if (diag?.hasConflict) conflictIds.push(row.id);
    if (diag?.hasDuplicateRawIds) dupRawIdIds.push(row.id);
    if (diag?.hasRsvpOnly) rsvpOnlyIds.push(row.id);
    if (diag?.exceedsMaxSeats) overPaxIds.push(row.id);
  }

  const totalMetric = metricOf(filteredRows.length, totalPax);

  const attendance: AnalyticsBucket[] = [
    {
      id: 'checked-in',
      label: 'Sudah Hadir',
      color: '#047857',
      guestCount: checkedInGuests,
      paxCount: checkedInPax,
      value: metricOf(checkedInGuests, checkedInPax),
      percent: safePercent(metricOf(checkedInGuests, checkedInPax), totalMetric),
      guestIds: checkedInIds,
    },
    {
      id: 'not-checked-in',
      label: 'Belum Check-In',
      color: '#D97706',
      guestCount: notCheckedInGuests,
      paxCount: notCheckedInPax,
      value: metricOf(notCheckedInGuests, notCheckedInPax),
      percent: safePercent(metricOf(notCheckedInGuests, notCheckedInPax), totalMetric),
      guestIds: notCheckedInIds,
    },
    {
      id: 'declined',
      label: 'Tidak Hadir',
      color: '#DC2626',
      guestCount: declinedGuests,
      paxCount: declinedPax,
      value: metricOf(declinedGuests, declinedPax),
      percent: safePercent(metricOf(declinedGuests, declinedPax), totalMetric),
      guestIds: declinedIds,
    },
  ];

  const categories: AnalyticsBucket[] = [
    {
      id: 'reguler',
      label: 'Tamu Biasa',
      color: '#0F172A',
      guestCount: tierAcc.reguler.g,
      paxCount: tierAcc.reguler.p,
      value: metricOf(tierAcc.reguler.g, tierAcc.reguler.p),
      percent: safePercent(metricOf(tierAcc.reguler.g, tierAcc.reguler.p), totalMetric),
      guestIds: tierAcc.reguler.ids,
      extraNote:
        tierAcc.reguler.unseatedG > 0
          ? `${tierAcc.reguler.unseatedG} belum pilih kursi`
          : undefined,
    },
    {
      id: 'vip',
      label: 'VIP',
      color: '#D97706',
      guestCount: tierAcc.vip.g,
      paxCount: tierAcc.vip.p,
      value: metricOf(tierAcc.vip.g, tierAcc.vip.p),
      percent: safePercent(metricOf(tierAcc.vip.g, tierAcc.vip.p), totalMetric),
      guestIds: tierAcc.vip.ids,
      extraNote:
        tierAcc.vip.unseatedG > 0
          ? `${tierAcc.vip.unseatedG} tanpa nomor kursi`
          : undefined,
    },
    {
      id: 'panitia',
      label: 'Panitia & Pengisi',
      color: '#0F766E',
      guestCount: tierAcc.panitia.g,
      paxCount: tierAcc.panitia.p,
      value: metricOf(tierAcc.panitia.g, tierAcc.panitia.p),
      percent: safePercent(metricOf(tierAcc.panitia.g, tierAcc.panitia.p), totalMetric),
      guestIds: tierAcc.panitia.ids,
      extraNote:
        tierAcc.panitia.unseatedG > 0
          ? `${tierAcc.panitia.unseatedG} tanpa nomor kursi`
          : undefined,
    },
  ];

  const sources: AnalyticsBucket[] = Array.from(sourceAcc.entries())
    .map(([label, bucket]) => ({
      id: label,
      label,
      color: SOURCE_COLORS[label] ?? '#64748B',
      guestCount: bucket.g,
      paxCount: bucket.p,
      value: metricOf(bucket.g, bucket.p),
      percent: safePercent(metricOf(bucket.g, bucket.p), totalMetric),
      guestIds: bucket.ids,
    }))
    .sort((a, b) => b.value - a.value);

  const partySizes: AnalyticsBucket[] = [
    {
      id: '1',
      label: '1 Orang',
      color: '#0F172A',
      guestCount: partyAcc.p1.g,
      paxCount: partyAcc.p1.p,
      value: metricOf(partyAcc.p1.g, partyAcc.p1.p),
      percent: safePercent(metricOf(partyAcc.p1.g, partyAcc.p1.p), totalMetric),
      guestIds: partyAcc.p1.ids,
    },
    {
      id: '2',
      label: '2 Orang',
      color: '#047857',
      guestCount: partyAcc.p2.g,
      paxCount: partyAcc.p2.p,
      value: metricOf(partyAcc.p2.g, partyAcc.p2.p),
      percent: safePercent(metricOf(partyAcc.p2.g, partyAcc.p2.p), totalMetric),
      guestIds: partyAcc.p2.ids,
    },
    {
      id: '3',
      label: '3 Orang',
      color: '#0F766E',
      guestCount: partyAcc.p3.g,
      paxCount: partyAcc.p3.p,
      value: metricOf(partyAcc.p3.g, partyAcc.p3.p),
      percent: safePercent(metricOf(partyAcc.p3.g, partyAcc.p3.p), totalMetric),
      guestIds: partyAcc.p3.ids,
    },
    {
      id: '4+',
      label: '4+ Orang',
      color: '#D97706',
      guestCount: partyAcc.p4plus.g,
      paxCount: partyAcc.p4plus.p,
      value: metricOf(partyAcc.p4plus.g, partyAcc.p4plus.p),
      percent: safePercent(metricOf(partyAcc.p4plus.g, partyAcc.p4plus.p), totalMetric),
      guestIds: partyAcc.p4plus.ids,
    },
  ];

  // 3. 4-Block venue seat occupancy (venue-wide counts cross-linked with filtered guest IDs)
  const blockOccupancy: BlockOccupancyDatum[] = VENUE_BLOCKS.map((cfg) => {
    let matched = 0;
    let needsCheck = 0;
    let reservedEmpty = 0;
    let availableGeneral = 0;
    const guestIdSet = new Set<string>();
    const filteredIdSet = new Set(filteredRows.map((r) => r.id));

    for (const slot of trackingIndex.slotsByKey.values()) {
      if (slot.block !== cfg.block) continue;
      for (const owner of slot.rsvpOwners) {
        if (filteredIdSet.has(owner.id)) {
          guestIdSet.add(owner.id);
        }
      }
      if (slot.syncStatus === 'empty') {
        if (slot.tier === 'vip' || slot.tier === 'panitia') {
          reservedEmpty += 1;
        } else {
          availableGeneral += 1;
        }
      } else if (slot.syncStatus === 'matched' && !slot.hasDuplicateIssue) {
        matched += 1;
      } else {
        needsCheck += 1;
      }
    }

    const occupiedTotal = matched + needsCheck;
    return {
      block: cfg.block,
      name: cfg.name,
      subtitle: cfg.subtitle,
      fullLabel: `${cfg.name} · ${cfg.subtitle}`,
      totalSeats: cfg.totalSeats,
      matched,
      needsCheck,
      reservedEmpty,
      availableGeneral,
      occupiedTotal,
      occupancyPct: safePercent(occupiedTotal, cfg.totalSeats),
      guestIds: Array.from(guestIdSet),
    };
  });

  // 4. Daily & cumulative timeline
  const sortedDates = Array.from(dailyMap.keys()).sort((a, b) => a.localeCompare(b));
  let cumG = 0;
  let cumP = 0;
  const timeline: TimelineDatum[] = sortedDates.map((dk) => {
    const entry = dailyMap.get(dk)!;
    cumG += entry.g;
    cumP += entry.p;
    return {
      dateKey: dk,
      dateLabel: formatShortDate(dk),
      dailyGuests: entry.g,
      dailyPax: entry.p,
      cumulativeGuests: cumG,
      cumulativePax: cumP,
      dailyValue: metricOf(entry.g, entry.p),
      cumulativeValue: metricOf(cumG, cumP),
      guestIds: entry.ids,
    };
  });

  let peakDay: TimelineDatum | null = null;
  for (const item of timeline) {
    if (!peakDay || item.dailyValue > peakDay.dailyValue) {
      peakDay = item;
    }
  }

  // 5. Data quality audit (read-only)
  const orphanSeats = trackingIndex.allOccupiedOrMismatchedSlots.filter(
    (s) => s.syncStatus === 'seat-only'
  );

  const auditIssues: AuditIssueDatum[] = [
    {
      id: 'conflict',
      label: 'Bentrok Antar Tamu',
      description: 'Satu posisi kursi diklaim lebih dari 1 tamu atau UID seats berbeda.',
      count: conflictIds.length,
      color: '#DC2626',
      kind: 'guests',
      guestIds: conflictIds,
      orphanSeats: [],
      orphanLocks: [],
    },
    {
      id: 'duplicate-ids',
      label: 'ID Dobel (B+D)',
      description: 'Tamu memiliki lebih dari 1 kode mentah (mis. B dan D) di posisi kursi yang sama.',
      count: dupRawIdIds.length,
      color: '#D97706',
      kind: 'guests',
      guestIds: dupRawIdIds,
      orphanSeats: [],
      orphanLocks: [],
    },
    {
      id: 'rsvp-only',
      label: 'Hanya di rsvps',
      description: 'Kursi tercatat pada dokumen tamu tetapi belum memiliki dokumen di koleksi seats.',
      count: rsvpOnlyIds.length,
      color: '#F59E0B',
      kind: 'guests',
      guestIds: rsvpOnlyIds,
      orphanSeats: [],
      orphanLocks: [],
    },
    {
      id: 'over-pax',
      label: 'Kursi > Peserta',
      description: 'Jumlah ID atau posisi kursi melebihi jumlah peserta yang terdaftar.',
      count: overPaxIds.length,
      color: '#B45309',
      kind: 'guests',
      guestIds: overPaxIds,
      orphanSeats: [],
      orphanLocks: [],
    },
    {
      id: 'seat-only',
      label: 'Yatim di seats',
      description: 'Dokumen kursi ada di koleksi seats tanpa pemilik aktif di rsvps.',
      count: orphanSeats.length,
      color: '#B91C1C',
      kind: 'orphan-seats',
      guestIds: [],
      orphanSeats,
      orphanLocks: [],
    },
    {
      id: 'orphan-locks',
      label: 'Kunci Duplikat Yatim',
      description: 'Sisa hash HP/nama/alamat yang dokumen tamunya sudah terhapus dari rsvps.',
      count: orphanLocks.length,
      color: '#475569',
      kind: 'orphan-locks',
      guestIds: [],
      orphanSeats: [],
      orphanLocks,
    },
  ];

  // 6. Cross-tab matrix (Kategori x Kehadiran & Sumber)
  const makeRow = (id: string, label: string, m: typeof matrixAcc.reguler): CrossMatrixRow => ({
    id,
    label,
    total: m.total,
    checkedIn: m.checkedIn,
    notCheckedIn: m.notCheckedIn,
    declined: m.declined,
    checkInPct: safePercent(m.checkedIn, m.total),
    teman: m.teman,
    keluarga: m.keluarga,
    gereja: m.gereja,
    sosmed: m.sosmed,
    lainnya: m.lainnya,
  });

  const totalMatrix = {
    total: matrixAcc.reguler.total + matrixAcc.vip.total + matrixAcc.panitia.total,
    checkedIn:
      matrixAcc.reguler.checkedIn +
      matrixAcc.vip.checkedIn +
      matrixAcc.panitia.checkedIn,
    notCheckedIn:
      matrixAcc.reguler.notCheckedIn +
      matrixAcc.vip.notCheckedIn +
      matrixAcc.panitia.notCheckedIn,
    declined:
      matrixAcc.reguler.declined +
      matrixAcc.vip.declined +
      matrixAcc.panitia.declined,
    teman:
      matrixAcc.reguler.teman + matrixAcc.vip.teman + matrixAcc.panitia.teman,
    keluarga:
      matrixAcc.reguler.keluarga +
      matrixAcc.vip.keluarga +
      matrixAcc.panitia.keluarga,
    gereja:
      matrixAcc.reguler.gereja + matrixAcc.vip.gereja + matrixAcc.panitia.gereja,
    sosmed:
      matrixAcc.reguler.sosmed + matrixAcc.vip.sosmed + matrixAcc.panitia.sosmed,
    lainnya:
      matrixAcc.reguler.lainnya +
      matrixAcc.vip.lainnya +
      matrixAcc.panitia.lainnya,
  };

  const crossMatrix: CrossMatrixRow[] = [
    makeRow('reguler', 'Tamu Biasa', matrixAcc.reguler),
    makeRow('vip', 'VIP', matrixAcc.vip),
    makeRow('panitia', 'Panitia & Pengisi', matrixAcc.panitia),
    makeRow('total', 'Total', totalMatrix),
  ];

  const auditTotalIssues = auditIssues.reduce((sum, item) => sum + item.count, 0);

  return {
    filteredRows,
    kpis: {
      totalGuests: filteredRows.length,
      totalPax,
      checkedInGuests,
      checkedInPax,
      notCheckedInGuests,
      notCheckedInPax,
      declinedGuests,
      declinedPax,
      checkInPct: safePercent(
        metricOf(checkedInGuests, checkedInPax),
        totalMetric
      ),
      avgPaxPerGuest:
        filteredRows.length > 0
          ? Math.round((totalPax / filteredRows.length) * 100) / 100
          : 0,
      venueTotalCapacity: trackingIndex.stats.totalCapacity,
      venueOccupiedTotal: trackingIndex.stats.totalOccupiedOrSpecialSeats,
      venueAvailableGeneral: trackingIndex.stats.availableGeneralSeats,
      venueOccupancyPct: safePercent(
        trackingIndex.stats.totalOccupiedOrSpecialSeats,
        trackingIndex.stats.totalCapacity
      ),
      auditTotalIssues,
      unseatedVipCount: tierAcc.vip.unseatedG,
      unseatedPanitiaCount: tierAcc.panitia.unseatedG,
    },
    attendance,
    categories,
    sources,
    partySizes,
    blockOccupancy,
    timeline,
    undatedGuestIds,
    peakDay,
    auditIssues,
    crossMatrix,
    allBlocksMap,
  };
}
