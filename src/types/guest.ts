export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export type RsvpCategory =
  | 'all'
  | 'checked-in'
  | 'not-checked-in'
  | 'confirmed'
  | 'declined'
  | 'pending';

export interface GuestRawDocument {
  id: string;
  data: Record<string, unknown>;
}

export interface NormalizedGuestRow {
  id: string;
  raw: Record<string, unknown>;
  flatFields: Record<string, string>;
  sortValues: Record<string, string | number>;
  displayName: string;
  rsvpStatus: 'confirmed' | 'declined' | 'pending';
  rawStatusLabel: string;
  paxCount: number;
  checkedIn: boolean;
  checkedInAtText: string;
  searchBlob: string;
}

export interface SchemaFieldInfo {
  key: string;
  label: string;
  sampleValues: string[];
  nonEmptyCount: number;
  isNumeric: boolean;
  isDateLike: boolean;
}

export interface SchemaAnalysis {
  fields: SchemaFieldInfo[];
  detectedNameField: string | null;
  detectedStatusField: string | null;
  detectedPaxField: string | null;
  detectedContactField: string | null;
  detectedGroupField: string | null;
  detectedMessageField: string | null;
}

export interface DashboardSummary {
  totalGuests: number;
  confirmedGuests: number;
  confirmedPax: number;
  declinedGuests: number;
  pendingGuests: number;
  totalPaxAll: number;
  checkedInGuests: number;
  checkedInPax: number;
  notCheckedInGuests: number;
}

export interface DatabaseDiagnostic {
  status: 'ok' | 'db-not-found' | 'permission-denied' | 'error';
  projectId: string;
  databaseId: string;
  message: string;
}

export interface DiscoveredCollection {
  path: string;
  hasDocuments: boolean;
}

export interface SeatRecord {
  id: string;
  block?: 1 | 2 | 3 | 4;
  side: 'kiri' | 'kanan';
  row: number;
  col: number;
  tier: 'vip' | 'reguler' | 'panitia';
  uid: string;
  phoneHash?: string;
  guestName?: string;
  label?: string;
  raw?: Record<string, unknown>;
}

export interface LockRecord {
  collectionName: 'rsvp_phones' | 'rsvp_names' | 'rsvp_addresses';
  id: string;
  uid: string;
}

