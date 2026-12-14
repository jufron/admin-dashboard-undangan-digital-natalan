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
  doc,
  DocumentData,
  Firestore,
  getDocFromServer,
  getDocs,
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
  NormalizedGuestRow,
  OperationType,
  SeatRecord,
} from '../types/guest';
import { extractGuestSeatIds, parseSeatId } from './guest-details';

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
          const side =
            data.side === 'kiri' || data.side === 'kanan'
              ? data.side
              : parsed?.side ?? 'kiri';
          const row =
            typeof data.row === 'number' ? data.row : parsed?.row ?? 0;
          const col =
            typeof data.col === 'number' ? data.col : parsed?.col ?? 0;
          const tier =
            data.tier === 'vip' || data.tier === 'reguler'
              ? data.tier
              : row <= 2
              ? 'vip'
              : 'reguler';
          const uid = typeof data.uid === 'string' ? data.uid : '';
          list.push({ id: d.id, side, row, col, tier, uid });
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
        if (!nextSet.has(oldId) && parseSeatId(oldId)) {
          batch.delete(doc(db, 'seats', oldId));
        }
      }

      for (const newId of nextSeatIds) {
        const parsed = parseSeatId(newId);
        if (parsed && !prevIds.has(newId)) {
          batch.set(doc(db, 'seats', newId), {
            uid: guestUid,
            side: parsed.side,
            row: parsed.row,
            col: parsed.col,
            tier: parsed.tier,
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

export async function deleteGuestAndReleaseSeats(
  databaseId: string,
  collectionPath: string,
  guest: NormalizedGuestRow
): Promise<void> {
  const segments = collectionPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments.length % 2 === 0) {
    throw new Error(`Path koleksi "${collectionPath}" tidak valid untuk menghapus data.`);
  }

  const fullPath = `${segments.join('/')}/${guest.id}`;
  const guestUid =
    typeof guest.raw.uid === 'string' && guest.raw.uid.trim()
      ? guest.raw.uid.trim()
      : guest.id;

  try {
    const db = getTargetFirestore(databaseId);
    const batch = writeBatch(db);

    const guestDocRef = doc(db, segments[0], ...segments.slice(1), guest.id);
    batch.delete(guestDocRef);

    if (segments.length === 1 && segments[0] === 'rsvps') {
      const seatIdsToDelete = new Set<string>(
        extractGuestSeatIds(guest).filter((id) => Boolean(parseSeatId(id)))
      );

      try {
        const ownedSeatsSnap = await getDocs(
          query(collection(db, 'seats'), where('uid', '==', guestUid))
        );
        for (const d of ownedSeatsSnap.docs) {
          seatIdsToDelete.add(d.id);
        }
      } catch {
        // Fallback to kursiIds if querying seats is restricted
      }

      for (const seatId of seatIdsToDelete) {
        batch.delete(doc(db, 'seats', seatId));
      }
    }

    await batch.commit();
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.DELETE, fullPath);
    const wrapped = new Error(info.error);
    (wrapped as Error & { firestoreInfo?: FirestoreErrorInfo }).firestoreInfo = info;
    throw wrapped;
  }
}

