import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import {
  collection,
  CollectionReference,
  deleteDoc,
  doc,
  DocumentData,
  Firestore,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import oauthFirebaseConfig from '../../firebase-applet-config.json';
import guestFirebaseConfig from '../config/guest-firebase-config.json';
import {
  DatabaseDiagnostic,
  DiscoveredCollection,
  FirestoreErrorInfo,
  LockRecord,
  NormalizedGuestRow,
  OperationType,
  SeatRecord,
} from '../types/guest';
import {
  extractGuestSeatIds,
  parseSeatId,
  parseSeatLabelToId,
} from './guest-details';
import { formatVenueSlotLabel, resolveVenueSeat } from './seat-layout';

// 1. Primary Firebase App for Google Workspace OAuth (Google Sheets Export)
const oauthApp: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp(oauthFirebaseConfig);

export const auth = getAuth(oauthApp);

const sheetsProvider = new GoogleAuthProvider();
sheetsProvider.addScope('https://www.googleapis.com/auth/spreadsheets');

let isSigningIn = false;
// Store access token strictly in memory (never localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, sheetsProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Gagal mendapatkan access token Google Sheets dari sesi login.'
      );
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    console.error('Google Sign-In error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logoutGoogle = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};

// 2. Target Firestore App for amiable-torus-jdrm3 (no login required to read)
const GUEST_APP_NAME = 'amiable-torus-guest-source';

function getGuestFirebaseApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === GUEST_APP_NAME);
  if (existing) return existing;
  return initializeApp(
    {
      projectId: guestFirebaseConfig.projectId,
      appId: guestFirebaseConfig.appId,
      apiKey: guestFirebaseConfig.apiKey,
      authDomain: guestFirebaseConfig.authDomain,
      storageBucket: guestFirebaseConfig.storageBucket,
      messagingSenderId: guestFirebaseConfig.messagingSenderId,
    },
    GUEST_APP_NAME
  );
}

const firestoreInstances = new Map<string, Firestore>();

export const TARGET_PROJECT_ID = guestFirebaseConfig.projectId;
export const DEFAULT_DATABASE_ID =
  guestFirebaseConfig.firestoreDatabaseId || '(default)';

export function getTargetFirestore(
  databaseId: string = DEFAULT_DATABASE_ID
): Firestore {
  const normalizedDbId = databaseId.trim() || '(default)';
  const cached = firestoreInstances.get(normalizedDbId);
  if (cached) return cached;

  const guestApp = getGuestFirebaseApp();
  const db =
    normalizedDbId === '(default)'
      ? getFirestore(guestApp)
      : getFirestore(guestApp, normalizedDbId);

  firestoreInstances.set(normalizedDbId, db);
  return db;
}

export async function probeFirestoreDatabase(
  databaseId: string,
  collectionPath: string
): Promise<DatabaseDiagnostic> {
  const cleanDbId = databaseId.trim() || '(default)';
  const cleanSegments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  const pathPart = cleanSegments.length > 0 ? cleanSegments.join('/') : 'guests';

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      TARGET_PROJECT_ID
    )}/databases/${encodeURIComponent(
      cleanDbId
    )}/documents/${pathPart}?pageSize=1&key=${encodeURIComponent(
      guestFirebaseConfig.apiKey
    )}`;

    const res = await fetch(url);
    if (res.ok) {
      return {
        status: 'ok',
        projectId: TARGET_PROJECT_ID,
        databaseId: cleanDbId,
        message: 'Terhubung ke database Firestore.',
      };
    }

    const body = await res.json().catch(() => ({}));
    const rawMsg: string = body?.error?.message || `HTTP ${res.status}`;

    if (res.status === 404 || rawMsg.toLowerCase().includes('does not exist')) {
      return {
        status: 'db-not-found',
        projectId: TARGET_PROJECT_ID,
        databaseId: cleanDbId,
        message: rawMsg,
      };
    }

    if (res.status === 403 || rawMsg.toLowerCase().includes('permission')) {
      return {
        status: 'permission-denied',
        projectId: TARGET_PROJECT_ID,
        databaseId: cleanDbId,
        message: rawMsg,
      };
    }

    return {
      status: 'error',
      projectId: TARGET_PROJECT_ID,
      databaseId: cleanDbId,
      message: rawMsg,
    };
  } catch (error) {
    return {
      status: 'error',
      projectId: TARGET_PROJECT_ID,
      databaseId: cleanDbId,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export const CANDIDATE_COLLECTION_NAMES = [
  'rsvps',
  'guests',
  'tamu',
  'rsvp',
  'invitations',
  'undangan',
  'jemaat',
  'peserta',
  'kehadiran',
  'konfirmasi',
  'daftar_tamu',
  'ucapan',
  'wishes',
  'guestbook',
  'attendees',
  'messages',
  'comments',
  'registrations',
  'registrasi',
  'pendaftaran',
  'checkins',
  'ibadah',
  'users',
];

export async function scanCommonCollections(
  databaseId: string
): Promise<DiscoveredCollection[]> {
  const db = getTargetFirestore(databaseId);
  const results = await Promise.all(
    CANDIDATE_COLLECTION_NAMES.map(async (name) => {
      try {
        const snap = await getDocsFromServer(query(collection(db, name), limit(1)));
        return { path: name, hasDocuments: !snap.empty };
      } catch {
        return { path: name, hasDocuments: false };
      }
    })
  );
  return results.filter((r) => r.hasDocuments);
}

export async function testConnection(
  databaseId: string = DEFAULT_DATABASE_ID
): Promise<{ ok: boolean; offline: boolean; message?: string }> {
  try {
    const db = getTargetFirestore(databaseId);
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, offline: false };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { ok: false, offline: true, message: msg };
    }
    return { ok: true, offline: false, message: msg };
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return errInfo;
}

export function buildCollectionRef(
  db: Firestore,
  collectionPath: string
): CollectionReference<DocumentData> {
  const segments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    throw new Error('Nama koleksi Firestore tidak boleh kosong.');
  }
  if (segments.length % 2 === 0) {
    throw new Error(
      `Path "${collectionPath}" mengarah ke dokumen (${segments.length} segmen). Path koleksi harus berjumlah segmen ganjil, misalnya "guests" atau "invitations/id_acara/guests".`
    );
  }
  return collection(db, segments[0], ...segments.slice(1));
}

export async function markGuestCheckIn(
  databaseId: string,
  collectionPath: string,
  docId: string,
  checkedIn: boolean
): Promise<void> {
  const segments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments.length % 2 === 0) {
    throw new Error(`Path koleksi "${collectionPath}" tidak valid untuk pembaruan check-in.`);
  }

  const fullPath = `${segments.join('/')}/${docId}`;
  try {
    const db = getTargetFirestore(databaseId);
    const docRef = doc(db, segments[0], ...segments.slice(1), docId);
    await updateDoc(docRef, {
      checkedIn,
      checkedInAt: checkedIn ? serverTimestamp() : null,
      statusKehadiran: checkedIn ? 'Hadir' : 'Belum Hadir',
    });
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.UPDATE, fullPath);
    const wrapped = new Error(info.error);
    (wrapped as Error & { firestoreInfo?: FirestoreErrorInfo }).firestoreInfo = info;
    throw wrapped;
  }
}

export function subscribeSeats(
  databaseId: string,
  onSeats: (seats: SeatRecord[]) => void,
  onError?: (info: FirestoreErrorInfo) => void
): () => void {
  try {
    const db = getTargetFirestore(databaseId);
    const seatsRef = collection(db, 'seats');
    return onSnapshot(
      seatsRef,
      (snap) => {
        const list: SeatRecord[] = [];
        for (const d of snap.docs) {
          const data = d.data() as Record<string, unknown>;
          const parsed = parseSeatId(d.id);
          const rawBlock = data.block ?? data.blok;
          let block: 1 | 2 | 3 | 4 | undefined;
          if (rawBlock === 1 || rawBlock === '1' || rawBlock === 'Blok 1') block = 1;
          else if (rawBlock === 2 || rawBlock === '2' || rawBlock === 'Blok 2') block = 2;
          else if (rawBlock === 3 || rawBlock === '3' || rawBlock === 'Blok 3') block = 3;
          else if (rawBlock === 4 || rawBlock === '4' || rawBlock === 'Blok 4') block = 4;

          const side =
            data.side === 'kiri' || data.side === 'kanan'
              ? data.side
              : parsed?.side ?? (block === 3 || block === 4 ? 'kanan' : 'kiri');
          const row =
            typeof data.row === 'number' ? data.row : parsed?.row ?? 0;
          const col =
            typeof data.col === 'number' ? data.col : parsed?.col ?? 0;
          const tier =
            data.tier === 'vip' ||
            data.tier === 'reguler' ||
            data.tier === 'panitia'
              ? data.tier
              : row <= 2
              ? 'vip'
              : 'reguler';
          const uid = typeof data.uid === 'string' ? data.uid : '';
          const phoneHash =
            typeof data.phoneHash === 'string' ? data.phoneHash : undefined;
          const guestName =
            typeof data.namaLengkap === 'string'
              ? data.namaLengkap
              : typeof data.nama === 'string'
              ? data.nama
              : typeof data.name === 'string'
              ? data.name
              : undefined;
          const label =
            typeof data.label === 'string' ? data.label : undefined;

          list.push({
            id: d.id,
            block,
            side,
            row,
            col,
            tier,
            uid,
            phoneHash,
            guestName,
            label,
            raw: data,
          });
        }
        onSeats(list);
      },
      (err) => {
        const info = handleFirestoreError(err, OperationType.LIST, 'seats');
        onError?.(info);
      }
    );
  } catch (err) {
    const info = handleFirestoreError(err, OperationType.LIST, 'seats');
    onError?.(info);
    return () => {};
  }
}

export async function releaseSeatDocument(
  databaseId: string,
  seatDocId: string
): Promise<void> {
  const fullPath = `seats/${seatDocId}`;
  try {
    const db = getTargetFirestore(databaseId);
    const seatRef = doc(db, 'seats', seatDocId);
    await deleteDoc(seatRef);
    const verifySnap = await getDocFromServer(seatRef);
    if (verifySnap.exists()) {
      throw new Error(
        `Dokumen kursi "${fullPath}" masih ada di server Firestore. Pastikan Firestore Rules mengizinkan delete pada koleksi seats.`
      );
    }
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.DELETE, fullPath);
    const wrapped = new Error(info.error);
    (wrapped as Error & { firestoreInfo?: FirestoreErrorInfo }).firestoreInfo = info;
    throw wrapped;
  }
}

export async function updateGuestSeats(
  databaseId: string,
  collectionPath: string,
  guest: NormalizedGuestRow,
  nextSeatIds: string[],
  nextSeatLabels: string[]
): Promise<void> {
  const segments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments.length % 2 === 0) {
    throw new Error(`Path koleksi "${collectionPath}" tidak valid untuk memperbarui kursi.`);
  }

  const fullPath = `${segments.join('/')}/${guest.id}`;
  const guestUid =
    typeof guest.raw.uid === 'string' && guest.raw.uid.trim()
      ? guest.raw.uid.trim()
      : guest.id;
  const phoneHash =
    typeof guest.raw.phoneHash === 'string' ? guest.raw.phoneHash : '';

  try {
    const db = getTargetFirestore(databaseId);
    const batch = writeBatch(db);
    const guestDocRef = doc(db, segments[0], ...segments.slice(1), guest.id);

    batch.update(guestDocRef, {
      kursiIds: nextSeatIds,
      kursiLabels: nextSeatLabels,
    });

    // Keep the shared `seats` collection synchronized when working with rsvps
    if (segments.length === 1 && segments[0] === 'rsvps') {
      const prevIds = new Set(extractGuestSeatIds(guest));
      const nextSet = new Set(nextSeatIds);

      for (const oldId of prevIds) {
        if (!nextSet.has(oldId)) {
          const parsedLegacy = parseSeatId(oldId);
          const parsedVenue = resolveVenueSeat(oldId);
          if (parsedLegacy || parsedVenue) {
            batch.delete(doc(db, 'seats', oldId));
          }
          if (parsedVenue && parsedVenue.canonicalKey !== oldId) {
            batch.delete(doc(db, 'seats', parsedVenue.canonicalKey));
          }
        }
      }

      for (const newId of nextSeatIds) {
        if (prevIds.has(newId)) continue;
        const parsedVenue = resolveVenueSeat(newId);
        const parsedLegacy = parseSeatId(newId);
        if (parsedVenue && !parsedVenue.isLegacyMapped) {
          batch.set(doc(db, 'seats', parsedVenue.canonicalKey), {
            uid: guestUid,
            block: parsedVenue.block,
            side: parsedVenue.block <= 2 ? 'kiri' : 'kanan',
            row: parsedVenue.row,
            col: parsedVenue.col,
            tier: parsedVenue.tier,
            label: formatVenueSlotLabel(
              parsedVenue.block,
              parsedVenue.row,
              parsedVenue.col
            ),
            phoneHash,
            createdAt: serverTimestamp(),
          });
        } else if (parsedLegacy) {
          batch.set(doc(db, 'seats', newId), {
            uid: guestUid,
            side: parsedLegacy.side,
            row: parsedLegacy.row,
            col: parsedLegacy.col,
            tier: parsedLegacy.tier,
            phoneHash,
            createdAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.UPDATE, fullPath);
    const wrapped = new Error(info.error);
    (wrapped as Error & { firestoreInfo?: FirestoreErrorInfo }).firestoreInfo = info;
    throw wrapped;
  }
}

export interface DeleteGuestResult {
  deletedGuest: boolean;
  releasedSeatsCount: number;
  releasedPhoneLocksCount: number;
  releasedNameLocksCount: number;
  releasedAddressLocksCount: number;
  cleanupWarning?: string;
}

async function sha256Hex(text: string): Promise<string | null> {
  try {
    if (!globalThis.crypto?.subtle) return null;
    const data = new TextEncoder().encode(text);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function readRawStringFields(
  raw: Record<string, unknown>,
  keys: string[]
): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const v = raw[key];
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed && trimmed !== '-') {
        out.push(trimmed);
      }
    }
  }
  return out;
}

function collectGuestUids(guest: NormalizedGuestRow): string[] {
  return Array.from(
    new Set(
      [
        guest.id,
        typeof guest.raw.uid === 'string' ? guest.raw.uid.trim() : '',
        typeof guest.raw.userId === 'string' ? guest.raw.userId.trim() : '',
      ].filter(Boolean)
    )
  );
}

function collectGuestPhoneVariants(guest: NormalizedGuestRow): string[] {
  const raws = readRawStringFields(guest.raw, [
    'nomorHpKanonik',
    'nomorHp',
    'noHp',
    'hp',
    'telepon',
    'phone',
    'whatsapp',
    'wa',
  ]);
  const variants = new Set<string>();
  for (const val of raws) {
    variants.add(val);
    variants.add(val.toLowerCase());
    const digits = val.replace(/\D/g, '');
    if (digits) {
      variants.add(digits);
      if (digits.startsWith('0')) {
        variants.add(`62${digits.slice(1)}`);
        variants.add(`+62${digits.slice(1)}`);
      } else if (digits.startsWith('62')) {
        variants.add(`0${digits.slice(2)}`);
        variants.add(`+${digits}`);
      } else if (digits.startsWith('8')) {
        variants.add(`0${digits}`);
        variants.add(`62${digits}`);
        variants.add(`+62${digits}`);
      }
    }
  }
  return Array.from(variants);
}

function collectGuestNameVariants(guest: NormalizedGuestRow): string[] {
  const raws = Array.from(
    new Set([
      ...readRawStringFields(guest.raw, [
        'namaLengkap',
        'nama',
        'name',
        'fullName',
      ]),
      ...(guest.displayName && guest.displayName !== '(Tanpa Nama)'
        ? [guest.displayName.trim()]
        : []),
    ])
  );
  const variants = new Set<string>();
  for (const val of raws) {
    variants.add(val);
    const lower = val.toLowerCase();
    variants.add(lower);
    variants.add(lower.replace(/\s+/g, ' ').trim());
    const alnum = lower.replace(/[^a-z0-9]/g, '');
    if (alnum) variants.add(alnum);
  }
  return Array.from(variants);
}

function collectGuestAddressVariants(guest: NormalizedGuestRow): string[] {
  const raws = readRawStringFields(guest.raw, ['alamat', 'address', 'domisili']);
  const variants = new Set<string>();
  for (const val of raws) {
    variants.add(val);
    const lower = val.toLowerCase();
    variants.add(lower);
    variants.add(lower.replace(/\s+/g, ' ').trim());
    const alnum = lower.replace(/[^a-z0-9]/g, '');
    if (alnum) variants.add(alnum);
  }
  return Array.from(variants);
}

async function resolveSafeHashIds(
  directHashes: string[],
  otherDirectHashes: Set<string>,
  guestVariants: string[],
  otherVariants: Set<string>
): Promise<string[]> {
  const safeIds = new Set<string>();
  for (const h of directHashes) {
    if (h && !otherDirectHashes.has(h)) {
      safeIds.add(h);
    }
  }
  const uniqueGuestVariants = guestVariants.filter((v) => !otherVariants.has(v));
  const computed = await Promise.all(uniqueGuestVariants.map((v) => sha256Hex(v)));
  for (const h of computed) {
    if (h && !otherDirectHashes.has(h)) {
      safeIds.add(h);
    }
  }
  return Array.from(safeIds);
}

async function deleteCollectionLockDocsForGuest(
  db: Firestore,
  lockCollectionName: 'rsvp_phones' | 'rsvp_names' | 'rsvp_addresses',
  safeHashIds: string[],
  exclusiveUids: string[],
  protectedHashIds: Set<string>
): Promise<{ deletedCount: number; permissionDenied: boolean; errorMsg?: string }> {
  const docIds = new Set<string>(
    safeHashIds.filter((id) => Boolean(id) && !protectedHashIds.has(id))
  );

  // Only query by `uid` when that `uid` is NOT shared with any other remaining guest
  for (const uid of exclusiveUids) {
    try {
      const snap = await getDocsFromServer(
        query(collection(db, lockCollectionName), where('uid', '==', uid))
      );
      for (const d of snap.docs) {
        if (!protectedHashIds.has(d.id)) {
          docIds.add(d.id);
        }
      }
    } catch {
      // Fall back to direct/computed hash IDs if querying is restricted
    }
  }

  let deletedCount = 0;
  let permissionDenied = false;
  let errorMsg: string | undefined;

  for (const docId of docIds) {
    try {
      const ref = doc(db, lockCollectionName, docId);
      await deleteDoc(ref);
      deletedCount += 1;
    } catch (error) {
      const info = handleFirestoreError(
        error,
        OperationType.DELETE,
        `${lockCollectionName}/${docId}`
      );
      errorMsg = info.error;
      if (
        info.error.toLowerCase().includes('permission') ||
        info.error.toLowerCase().includes('insufficient')
      ) {
        permissionDenied = true;
      }
    }
  }

  return { deletedCount, permissionDenied, errorMsg };
}

export async function deleteGuestAndReleaseSeats(
  databaseId: string,
  collectionPath: string,
  guest: NormalizedGuestRow,
  knownOccupiedSeats: SeatRecord[] = [],
  allRows: NormalizedGuestRow[] = []
): Promise<DeleteGuestResult> {
  const segments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments.length % 2 === 0) {
    throw new Error(`Path koleksi "${collectionPath}" tidak valid untuk menghapus data.`);
  }

  const fullPath = `${segments.join('/')}/${guest.id}`;
  const candidateUids = collectGuestUids(guest);

  // Build strict isolation sets from all remaining guests so deleting 1 guest
  // NEVER touches another guest's seats or locks (even under shared Panitia UIDs).
  const remainingRows = allRows.filter((r) => r.id !== guest.id);
  const remainingUidSet = new Set<string>();
  const seatIdsClaimedByOthers = new Set<string>();
  const otherDirectPhoneHashes = new Set<string>();
  const otherDirectNameHashes = new Set<string>();
  const otherDirectAddressHashes = new Set<string>();
  const otherPhoneVariants = new Set<string>();
  const otherNameVariants = new Set<string>();
  const otherAddressVariants = new Set<string>();

  for (const row of remainingRows) {
    for (const u of collectGuestUids(row)) {
      remainingUidSet.add(u);
    }
    for (const rawId of extractGuestSeatIds(row)) {
      const cleanRaw = rawId.trim();
      if (cleanRaw && !cleanRaw.includes('/')) {
        seatIdsClaimedByOthers.add(cleanRaw);
      }
      const normalizedLegacy = parseSeatLabelToId(rawId);
      if (normalizedLegacy) {
        seatIdsClaimedByOthers.add(normalizedLegacy);
      }
      const normalizedVenue = resolveVenueSeat(rawId);
      if (normalizedVenue) {
        seatIdsClaimedByOthers.add(normalizedVenue.canonicalKey);
      }
    }
    for (const h of readRawStringFields(row.raw, ['phoneHash'])) {
      otherDirectPhoneHashes.add(h);
    }
    for (const h of readRawStringFields(row.raw, ['nameHash', 'namaHash'])) {
      otherDirectNameHashes.add(h);
    }
    for (const h of readRawStringFields(row.raw, ['addressHash', 'alamatHash'])) {
      otherDirectAddressHashes.add(h);
    }
    for (const v of collectGuestPhoneVariants(row)) {
      otherPhoneVariants.add(v);
    }
    for (const v of collectGuestNameVariants(row)) {
      otherNameVariants.add(v);
    }
    for (const v of collectGuestAddressVariants(row)) {
      otherAddressVariants.add(v);
    }
  }

  const exclusiveUids = candidateUids.filter((u) => !remainingUidSet.has(u));
  const exclusiveUidSet = new Set(exclusiveUids);

  const db = getTargetFirestore(databaseId);
  const guestDocRef = doc(db, segments[0], ...segments.slice(1), guest.id);

  // 1. Delete the primary guest document directly (not coupled in a batch)
  try {
    await deleteDoc(guestDocRef);
    const verifySnap = await getDocFromServer(guestDocRef);
    if (verifySnap.exists()) {
      throw new Error(
        `Dokumen "${fullPath}" masih ada di server Firestore setelah penghapusan. Pastikan Firestore Rules mengizinkan "allow delete: if true;".`
      );
    }
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.DELETE, fullPath);
    const wrapped = new Error(info.error);
    (wrapped as Error & { firestoreInfo?: FirestoreErrorInfo }).firestoreInfo = info;
    throw wrapped;
  }

  // 2. Release only seats bound to THIS guest and NOT claimed by any remaining guest
  const directPhoneHashes = readRawStringFields(guest.raw, ['phoneHash']);
  const directNameHashes = readRawStringFields(guest.raw, [
    'nameHash',
    'namaHash',
  ]);
  const directAddressHashes = readRawStringFields(guest.raw, [
    'addressHash',
    'alamatHash',
  ]);

  const safePhoneHashes = await resolveSafeHashIds(
    directPhoneHashes,
    otherDirectPhoneHashes,
    collectGuestPhoneVariants(guest),
    otherPhoneVariants
  );
  const safeNameHashes = await resolveSafeHashIds(
    directNameHashes,
    otherDirectNameHashes,
    collectGuestNameVariants(guest),
    otherNameVariants
  );
  const safeAddressHashes = await resolveSafeHashIds(
    directAddressHashes,
    otherDirectAddressHashes,
    collectGuestAddressVariants(guest),
    otherAddressVariants
  );
  const safePhoneHashSet = new Set(safePhoneHashes);

  const seatIdsToDelete = new Set<string>();
  for (const rawId of extractGuestSeatIds(guest)) {
    const cleanRaw = rawId.trim();
    if (cleanRaw && !cleanRaw.includes('/')) {
      seatIdsToDelete.add(cleanRaw);
    }
    const normalizedLegacy = parseSeatLabelToId(rawId);
    if (normalizedLegacy) {
      seatIdsToDelete.add(normalizedLegacy);
    }
    const normalizedVenue = resolveVenueSeat(rawId);
    if (normalizedVenue) {
      seatIdsToDelete.add(normalizedVenue.canonicalKey);
    }
  }

  for (const seat of knownOccupiedSeats) {
    const matchesExclusiveUid = Boolean(seat.uid && exclusiveUidSet.has(seat.uid));
    const matchesExclusivePhoneHash = Boolean(
      seat.phoneHash && safePhoneHashSet.has(seat.phoneHash)
    );
    if (matchesExclusiveUid || matchesExclusivePhoneHash) {
      seatIdsToDelete.add(seat.id);
    }
  }

  // Only query `seats` by `uid` when that UID is exclusive to the deleted guest
  for (const uid of exclusiveUids) {
    try {
      const ownedSeatsSnap = await getDocsFromServer(
        query(collection(db, 'seats'), where('uid', '==', uid))
      );
      for (const d of ownedSeatsSnap.docs) {
        seatIdsToDelete.add(d.id);
      }
    } catch {
      // Continue with seat IDs extracted from the guest document & live listener
    }
  }

  // Never delete a seat claimed by any remaining guest
  for (const claimedSeatId of seatIdsClaimedByOthers) {
    seatIdsToDelete.delete(claimedSeatId);
  }

  let releasedSeatsCount = 0;
  let seatErrorMsg: string | null = null;

  for (const seatId of seatIdsToDelete) {
    try {
      await deleteDoc(doc(db, 'seats', seatId));
      releasedSeatsCount += 1;
    } catch (error) {
      const info = handleFirestoreError(
        error,
        OperationType.DELETE,
        `seats/${seatId}`
      );
      seatErrorMsg = info.error;
    }
  }

  // 3. Delete phone, name & address anti-duplicate locks strictly for THIS guest
  const phoneRes = await deleteCollectionLockDocsForGuest(
    db,
    'rsvp_phones',
    safePhoneHashes,
    exclusiveUids,
    otherDirectPhoneHashes
  );
  const nameRes = await deleteCollectionLockDocsForGuest(
    db,
    'rsvp_names',
    safeNameHashes,
    exclusiveUids,
    otherDirectNameHashes
  );
  const addressRes = await deleteCollectionLockDocsForGuest(
    db,
    'rsvp_addresses',
    safeAddressHashes,
    exclusiveUids,
    otherDirectAddressHashes
  );

  const failedCollections: string[] = [];
  if (seatErrorMsg) failedCollections.push('seats');
  if (phoneRes.errorMsg) failedCollections.push('rsvp_phones');
  if (nameRes.errorMsg) failedCollections.push('rsvp_names');
  if (addressRes.errorMsg) failedCollections.push('rsvp_addresses');

  const cleanupWarning =
    failedCollections.length > 0
      ? `Data tamu "${guest.displayName}" sudah terhapus dari "${fullPath}", tetapi penghapusan pada koleksi (${failedCollections.join(', ')}) ditolak Firestore Rules. Tambahkan "allow read, write: if true;" untuk koleksi tersebut agar input ulang dengan data yang sama tidak dianggap duplikat.`
      : undefined;

  return {
    deletedGuest: true,
    releasedSeatsCount,
    releasedPhoneLocksCount: phoneRes.deletedCount,
    releasedNameLocksCount: nameRes.deletedCount,
    releasedAddressLocksCount: addressRes.deletedCount,
    cleanupWarning,
  };
}

export function subscribeLockCollections(
  databaseId: string,
  onLocks: (locks: LockRecord[]) => void
): () => void {
  try {
    const db = getTargetFirestore(databaseId);
    let phoneLocks: LockRecord[] = [];
    let nameLocks: LockRecord[] = [];
    let addressLocks: LockRecord[] = [];

    const emit = () => onLocks([...phoneLocks, ...nameLocks, ...addressLocks]);

    const unsubPhones = onSnapshot(
      collection(db, 'rsvp_phones'),
      (snap) => {
        phoneLocks = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            collectionName: 'rsvp_phones',
            id: d.id,
            uid: typeof data.uid === 'string' ? data.uid.trim() : '',
          };
        });
        emit();
      },
      () => {
        phoneLocks = [];
        emit();
      }
    );

    const unsubNames = onSnapshot(
      collection(db, 'rsvp_names'),
      (snap) => {
        nameLocks = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            collectionName: 'rsvp_names',
            id: d.id,
            uid: typeof data.uid === 'string' ? data.uid.trim() : '',
          };
        });
        emit();
      },
      () => {
        nameLocks = [];
        emit();
      }
    );

    const unsubAddresses = onSnapshot(
      collection(db, 'rsvp_addresses'),
      (snap) => {
        addressLocks = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            collectionName: 'rsvp_addresses',
            id: d.id,
            uid: typeof data.uid === 'string' ? data.uid.trim() : '',
          };
        });
        emit();
      },
      () => {
        addressLocks = [];
        emit();
      }
    );

    return () => {
      unsubPhones();
      unsubNames();
      unsubAddresses();
    };
  } catch {
    return () => {};
  }
}

export async function deleteOrphanLockRecords(
  databaseId: string,
  locks: LockRecord[]
): Promise<number> {
  const db = getTargetFirestore(databaseId);
  let deleted = 0;

  for (const item of locks) {
    const fullPath = `${item.collectionName}/${item.id}`;
    try {
      const ref = doc(db, item.collectionName, item.id);
      await deleteDoc(ref);
      const checkSnap = await getDocFromServer(ref);
      if (checkSnap.exists()) {
        throw new Error(
          `Dokumen "${fullPath}" masih ada di server Firestore. Pastikan Firestore Rules mengizinkan "allow read, write: if true;" pada koleksi ${item.collectionName}.`
        );
      }
      deleted += 1;
    } catch (error) {
      const info = handleFirestoreError(error, OperationType.DELETE, fullPath);
      const wrapped = new Error(info.error);
      (wrapped as Error & { firestoreInfo?: FirestoreErrorInfo }).firestoreInfo = info;
      throw wrapped;
    }
  }

  return deleted;
}

