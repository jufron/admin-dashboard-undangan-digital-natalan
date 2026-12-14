import { Timestamp } from 'firebase/firestore';
import {
  DashboardSummary,
  GuestRawDocument,
  NormalizedGuestRow,
  SchemaAnalysis,
  SchemaFieldInfo,
} from '../types/guest';
import { getRegistrationCodeMeta } from './registration-code';

const NAME_CANDIDATES = [
  'namalengkap',
  'name',
  'nama',
  'nama_tamu',
  'namatamu',
  'full_name',
  'fullname',
  'guest_name',
  'guestname',
  'visitor_name',
  'displayname',
  'title',
  'recipient',
  'penerima',
];

const STATUS_CANDIDATES = [
  'status',
  'rsvp',
  'rsvp_status',
  'rsvpstatus',
  'kehadiran',
  'attendance',
  'attending',
  'is_attending',
  'isattending',
  'hadir',
  'konfirmasi',
  'confirmation',
  'response',
  'presence',
];

const PAX_CANDIDATES = [
  'jumlahpeserta',
  'jumlah_peserta',
  'pax',
  'jumlah',
  'jumlah_tamu',
  'jumlahtamu',
  'jumlah_hadir',
  'guest_count',
  'guestcount',
  'total_guests',
  'totalguests',
  'guests',
  'seats',
  'kursi',
  'orang',
  'count',
  'qty',
];

const CONTACT_CANDIDATES = [
  'nomorhp',
  'nomor_hp',
  'phone',
  'wa',
  'whatsapp',
  'no_hp',
  'nohp',
  'hp',
  'telepon',
  'telp',
  'googleemail',
  'email',
  'contact',
  'kontak',
];

const GROUP_CANDIDATES = [
  'kategoritamu',
  'kategori_tamu',
  'sumberundangan',
  'sumber_undangan',
  'kursilabels',
  'kursi_labels',
  'group',
  'grup',
  'kategori',
  'category',
  'side',
  'pihak',
  'keluarga',
  'asal',
  'table',
  'meja',
  'session',
  'sesi',
  'tag',
  'label',
];

const MESSAGE_CANDIDATES = [
  'namapendamping',
  'nama_pendamping',
  'alamat',
  'message',
  'ucapan',
  'pesan',
  'notes',
  'note',
  'catatan',
  'wish',
  'wishes',
  'doa',
  'komentar',
  'comment',
];

const PRIORITY_DISPLAY_ORDER = [
  'namalengkap',
  'kursilabels',
  'namapendamping',
  'jumlahpeserta',
  'kategoritamu',
  'sumberundangan',
  'nomorhp',
  'googleemail',
  'alamat',
  'createdat',
];

const FRIENDLY_FIELD_LABELS: Record<string, string> = {
  namalengkap: 'Nama Tamu',
  jumlahpeserta: 'Jumlah Pax',
  namapendamping: 'Pengikut / Yang Bersama',
  kursilabels: 'Nomor Kursi',
  kursiids: 'ID Kursi',
  kategoritamu: 'Kategori',
  sumberundangan: 'Sumber Undangan',
  nomorhp: 'No. HP / WA',
  nomorhpkanonik: 'No. HP Kanonik',
  googleemail: 'Email',
  alamat: 'Alamat',
  createdat: 'Waktu Daftar',
};

const INTERNAL_FIELDS = new Set([
  'phonehash',
  'uid',
  'kursiids',
  'nomorhpkanonik',
  'checkedin',
  'checkedinat',
  'statuskehadiran',
]);

export function isInternalField(key: string): boolean {
  return INTERNAL_FIELDS.has(key.toLowerCase());
}

function isFirestoreTimestampLike(val: unknown): val is { toDate: () => Date } {
  return (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate: unknown }).toDate === 'function'
  );
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  if (typeof val !== 'object' || val === null) return false;
  if (Array.isArray(val)) return false;
  if (val instanceof Date || val instanceof Timestamp) return false;
  if (isFirestoreTimestampLike(val)) return false;
  // GeoPoint or DocumentReference check
  if ('latitude' in val && 'longitude' in val) return false;
  if ('path' in val && 'id' in val && 'firestore' in val) return false;
  return true;
}

export function formatFieldValue(val: unknown): {
  text: string;
  sortValue: string | number;
  isNumeric: boolean;
  isDateLike: boolean;
} {
  if (val === null || val === undefined) {
    return { text: '', sortValue: '', isNumeric: false, isDateLike: false };
  }
  if (val instanceof Timestamp || isFirestoreTimestampLike(val)) {
    try {
      const date = val.toDate();
      const formatted = new Intl.DateTimeFormat('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
      return {
        text: formatted,
        sortValue: date.getTime(),
        isNumeric: false,
        isDateLike: true,
      };
    } catch {
      return {
        text: String(val),
        sortValue: String(val),
        isNumeric: false,
        isDateLike: false,
      };
    }
  }
  if (val instanceof Date) {
    const formatted = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(val);
    return {
      text: formatted,
      sortValue: val.getTime(),
      isNumeric: false,
      isDateLike: true,
    };
  }
  if (typeof val === 'number') {
    return {
      text: String(val),
      sortValue: val,
      isNumeric: true,
      isDateLike: false,
    };
  }
  if (typeof val === 'boolean') {
    return {
      text: val ? 'Ya' : 'Tidak',
      sortValue: val ? 1 : 0,
      isNumeric: false,
      isDateLike: false,
    };
  }
  if (Array.isArray(val)) {
    const joined = val
      .map((item) =>
        isPlainRecord(item) ? JSON.stringify(item) : formatFieldValue(item).text
      )
      .filter(Boolean)
      .join(', ');
    return {
      text: joined,
      sortValue: joined.toLowerCase(),
      isNumeric: false,
      isDateLike: false,
    };
  }
  if (typeof val === 'object' && 'latitude' in val && 'longitude' in val) {
    const gp = val as { latitude: number; longitude: number };
    const text = `${gp.latitude.toFixed(5)}, ${gp.longitude.toFixed(5)}`;
    return { text, sortValue: text, isNumeric: false, isDateLike: false };
  }
  if (typeof val === 'object' && 'path' in val) {
    const refPath = String((val as { path: unknown }).path);
    return { text: refPath, sortValue: refPath, isNumeric: false, isDateLike: false };
  }

  const str = String(val).trim();
  return {
    text: str,
    sortValue: str.toLowerCase(),
    isNumeric: false,
    isDateLike: false,
  };
}

export function flattenDocumentData(
  data: Record<string, unknown>,
  prefix = '',
  depth = 0
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (isPlainRecord(value) && depth < 2) {
      const nested = flattenDocumentData(value, fullKey, depth + 1);
      if (Object.keys(nested).length > 0) {
        Object.assign(result, nested);
      } else {
        result[fullKey] = '';
      }
    } else {
      result[fullKey] = value;
    }
  }
  return result;
}

export function humanizeFieldLabel(key: string): string {
  const friendly = FRIENDLY_FIELD_LABELS[key.toLowerCase()];
  if (friendly) return friendly;
  return key
    .replace(/\./g, ' · ')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function pickCandidateField(
  keys: string[],
  candidates: string[]
): string | null {
  const lowerMap = new Map<string, string>();
  for (const k of keys) {
    lowerMap.set(k.toLowerCase(), k);
    const tail = k.split('.').pop()?.toLowerCase();
    if (tail && !lowerMap.has(tail)) {
      lowerMap.set(tail, k);
    }
  }

  for (const cand of candidates) {
    if (lowerMap.has(cand)) return lowerMap.get(cand)!;
  }

  for (const cand of candidates) {
    const partial = keys.find((k) => k.toLowerCase().includes(cand));
    if (partial) return partial;
  }
  return null;
}

export function analyzeSchema(docs: GuestRawDocument[]): SchemaAnalysis {
  const fieldStats = new Map<
    string,
    {
      samples: Set<string>;
      nonEmptyCount: number;
      numericVotes: number;
      dateVotes: number;
    }
  >();

  for (const docItem of docs) {
    const flat = flattenDocumentData(docItem.data);
    for (const [key, rawVal] of Object.entries(flat)) {
      const formatted = formatFieldValue(rawVal);
      if (!fieldStats.has(key)) {
        fieldStats.set(key, {
          samples: new Set(),
          nonEmptyCount: 0,
          numericVotes: 0,
          dateVotes: 0,
        });
      }
      const stat = fieldStats.get(key)!;
      if (formatted.text !== '') {
        stat.nonEmptyCount += 1;
        if (stat.samples.size < 3) {
          stat.samples.add(formatted.text.slice(0, 48));
        }
      }
      if (formatted.isNumeric) stat.numericVotes += 1;
      if (formatted.isDateLike) stat.dateVotes += 1;
    }
  }

  const allKeys = Array.from(fieldStats.keys());
  const detectedNameField = pickCandidateField(allKeys, NAME_CANDIDATES);
  const detectedStatusField = pickCandidateField(allKeys, STATUS_CANDIDATES);
  const detectedPaxField = pickCandidateField(allKeys, PAX_CANDIDATES);
  const detectedContactField = pickCandidateField(allKeys, CONTACT_CANDIDATES);
  const detectedGroupField = pickCandidateField(allKeys, GROUP_CANDIDATES);
  const detectedMessageField = pickCandidateField(allKeys, MESSAGE_CANDIDATES);

  const priorityOrder = [
    detectedNameField,
    detectedStatusField,
    detectedPaxField,
    ...PRIORITY_DISPLAY_ORDER.map((target) =>
      allKeys.find((k) => k.toLowerCase() === target)
    ),
    detectedGroupField,
    detectedContactField,
    detectedMessageField,
  ].filter((k): k is string => Boolean(k));

  const uniquePriority = Array.from(new Set(priorityOrder));
  const remainingNormal = allKeys
    .filter((k) => !uniquePriority.includes(k) && !INTERNAL_FIELDS.has(k.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  const internalTrailing = allKeys
    .filter((k) => !uniquePriority.includes(k) && INTERNAL_FIELDS.has(k.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));

  const sortedKeys = [
    ...uniquePriority,
    ...remainingNormal,
    ...internalTrailing,
  ];

  const fields: SchemaFieldInfo[] = sortedKeys.map((key) => {
    const stat = fieldStats.get(key)!;
    return {
      key,
      label: humanizeFieldLabel(key),
      sampleValues: Array.from(stat.samples),
      nonEmptyCount: stat.nonEmptyCount,
      isNumeric:
        stat.nonEmptyCount > 0 && stat.numericVotes >= stat.nonEmptyCount * 0.6,
      isDateLike:
        stat.nonEmptyCount > 0 && stat.dateVotes >= stat.nonEmptyCount * 0.6,
    };
  });

  return {
    fields,
    detectedNameField,
    detectedStatusField,
    detectedPaxField,
    detectedContactField,
    detectedGroupField,
    detectedMessageField,
  };
}

export function classifyRsvpValue(
  rawVal: unknown
): { category: 'confirmed' | 'declined' | 'pending'; label: string } {
  if (rawVal === null || rawVal === undefined || rawVal === '') {
    return { category: 'pending', label: 'Belum Konfirmasi' };
  }
  if (typeof rawVal === 'boolean') {
    return rawVal
      ? { category: 'confirmed', label: 'Hadir' }
      : { category: 'declined', label: 'Tidak Hadir' };
  }
  if (typeof rawVal === 'number') {
    if (rawVal > 0) return { category: 'confirmed', label: 'Hadir' };
    if (rawVal === 0) return { category: 'declined', label: 'Tidak Hadir' };
  }

  const text = String(rawVal).trim();
  const lower = text.toLowerCase();

  if (
    lower.includes('tidak') ||
    lower.includes('batal') ||
    lower.includes('maaf') ||
    lower.includes('absent') ||
    lower.includes('declin') ||
    lower.includes('cannot') ||
    lower.includes("can't") ||
    lower === 'no' ||
    lower === 'false' ||
    lower === 'not attending' ||
    lower === 'not_attending' ||
    lower === 'berhalangan'
  ) {
    return { category: 'declined', label: text };
  }

  if (
    lower.includes('hadir') ||
    lower.includes('datang') ||
    lower.includes('attend') ||
    lower.includes('confirm') ||
    lower.includes('accept') ||
    lower === 'yes' ||
    lower === 'ya' ||
    lower === 'iya' ||
    lower === 'true' ||
    lower === 'ok'
  ) {
    return { category: 'confirmed', label: text };
  }

  if (
    lower.includes('pending') ||
    lower.includes('wait') ||
    lower.includes('belum') ||
    lower.includes('ragu') ||
    lower.includes('maybe')
  ) {
    return { category: 'pending', label: text };
  }

  return { category: 'pending', label: text };
}

function parsePaxValue(rawVal: unknown): number {
  if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 0) {
    return Math.round(rawVal);
  }
  if (typeof rawVal === 'string') {
    const match = rawVal.match(/\d+/);
    if (match) {
      const parsed = Number.parseInt(match[0], 10);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  }
  return 1;
}

export function normalizeGuestRows(
  docs: GuestRawDocument[],
  schema: SchemaAnalysis,
  overrides: {
    nameField?: string | null;
    statusField?: string | null;
    paxField?: string | null;
  }
): NormalizedGuestRow[] {
  const nameKey = overrides.nameField ?? schema.detectedNameField;
  const statusKey = overrides.statusField ?? schema.detectedStatusField;
  const paxKey = overrides.paxField ?? schema.detectedPaxField;

  return docs.map((docItem) => {
    const flatRaw = flattenDocumentData(docItem.data);
    const flatFields: Record<string, string> = {};
    const sortValues: Record<string, string | number> = {};

    for (const field of schema.fields) {
      const formatted = formatFieldValue(flatRaw[field.key]);
      flatFields[field.key] = formatted.text;
      sortValues[field.key] = formatted.sortValue;
    }

    const displayName =
      (nameKey ? flatFields[nameKey] : '') ||
      flatFields[schema.fields[0]?.key ?? ''] ||
      docItem.id;

    const paxCount = paxKey
      ? parsePaxValue(flatRaw[paxKey])
      : 1;

    const rsvpParsed = statusKey
      ? classifyRsvpValue(flatRaw[statusKey])
      : paxCount > 0
      ? { category: 'confirmed' as const, label: 'Terdaftar' }
      : { category: 'declined' as const, label: 'Tidak Hadir' };

    const checkedIn =
      docItem.data.checkedIn === true ||
      String(docItem.data.statusKehadiran ?? '')
        .trim()
        .toLowerCase() === 'hadir';

    const checkedInAtFormatted = formatFieldValue(docItem.data.checkedInAt);
    const codeMeta = getRegistrationCodeMeta(docItem.id, docItem.data);

    const searchBlob = [
      docItem.id,
      codeMeta.uid,
      codeMeta.digits6,
      `ntl26-${codeMeta.digits6}`,
      codeMeta.hash6,
      codeMeta.prefix6,
      `ntl26-${codeMeta.prefix6}`,
      codeMeta.suffix6,
      codeMeta.explicitCode ?? '',
      displayName,
      rsvpParsed.label,
      checkedIn ? 'sudah hadir check-in' : 'belum hadir',
      ...Object.values(flatFields),
    ]
      .join(' ')
      .toLowerCase();

    return {
      id: docItem.id,
      raw: docItem.data,
      flatFields,
      sortValues,
      displayName,
      rsvpStatus: rsvpParsed.category,
      rawStatusLabel: rsvpParsed.label,
      paxCount,
      checkedIn,
      checkedInAtText: checkedInAtFormatted.text,
      searchBlob,
    };
  });
}

export function computeSummary(rows: NormalizedGuestRow[]): DashboardSummary {
  let confirmedGuests = 0;
  let confirmedPax = 0;
  let declinedGuests = 0;
  let pendingGuests = 0;
  let totalPaxAll = 0;
  let checkedInGuests = 0;
  let checkedInPax = 0;

  for (const row of rows) {
    totalPaxAll += row.paxCount;
    if (row.checkedIn) {
      checkedInGuests += 1;
      checkedInPax += row.paxCount;
    }
    if (row.rsvpStatus === 'confirmed') {
      confirmedGuests += 1;
      confirmedPax += row.paxCount;
    } else if (row.rsvpStatus === 'declined') {
      declinedGuests += 1;
    } else {
      pendingGuests += 1;
    }
  }

  return {
    totalGuests: rows.length,
    confirmedGuests,
    confirmedPax,
    declinedGuests,
    pendingGuests,
    totalPaxAll,
    checkedInGuests,
    checkedInPax,
    notCheckedInGuests: Math.max(0, rows.length - checkedInGuests),
  };
}
