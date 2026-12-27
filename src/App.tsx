import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { onSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Keyboard,
  Loader2,
  Menu,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  buildCollectionRef,
  CreateGuestInput,
  createGuestRecord,
  DEFAULT_DATABASE_ID,
  deleteGuestAndReleaseSeats,
  deleteOrphanLockRecords,
  getAccessToken,
  getTargetFirestore,
  googleSignIn,
  handleFirestoreError,
  initAuth,
  logoutGoogle,
  markGuestCheckIn,
  releaseSeatDocument,
  scanCommonCollections,
  subscribeLockCollections,
  subscribeSeats,
  TARGET_PROJECT_ID,
  updateGuestSeats,
} from './lib/firebase';
import { getRegistrationCodeMeta } from './lib/registration-code';
import { extractGuestPartyAndSeats } from './lib/guest-details';
import {
  buildGuestSeatDiagnosticsMap,
  buildSeatTrackingIndex,
  SeatAreaTier,
} from './lib/seat-layout';
import {
  analyzeSchema,
  computeSummary,
  isInternalField,
  normalizeGuestRows,
} from './lib/schema-adapter';
import { exportGuestsToExcel } from './lib/export-excel';
import {
  FirestoreErrorInfo,
  GuestRawDocument,
  LockRecord,
  NormalizedGuestRow,
  OperationType,
  RsvpCategory,
  SeatRecord,
} from './types/guest';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DashboardPage, Sidebar } from './components/Sidebar';
import { KpiStrip } from './components/KpiStrip';
import { GuestTable, SortDirection } from './components/GuestTable';
import { DocumentDrawer } from './components/DocumentDrawer';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import { QrCheckInModal } from './components/QrCheckInModal';
import { EditSeatModal } from './components/EditSeatModal';
import { DeleteGuestModal } from './components/DeleteGuestModal';
import { AddGuestModal } from './components/AddGuestModal';
import { SeatTrackingView } from './components/SeatTrackingView';
import { AnalyticsView } from './components/AnalyticsView';

const STORAGE_COLLECTION_KEY = 'guest_dashboard_collection_path_v2';
const STORAGE_RECENT_KEY = 'guest_dashboard_recent_collections';
const STORAGE_LEGACY_DB_KEY = 'guest_dashboard_database_id';
const STORAGE_LEGACY_COLLECTION_KEY = 'guest_dashboard_collection_path';

function loadStoredString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function loadStoredArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function detectPanitiaModeFromUrl(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const values = [
      params.get('role'),
      params.get('mode'),
      params.get('kategori'),
      params.get('category'),
    ];
    return values.some(
      (v) => typeof v === 'string' && v.trim().toLowerCase() === 'panitia'
    );
  } catch {
    return false;
  }
}

function DashboardApp() {
  const isPanitiaMode = useMemo(() => detectPanitiaModeFromUrl(), []);
  const [collectionPath, setCollectionPath] = useState<string>(() =>
    isPanitiaMode ? 'rsvps' : loadStoredString(STORAGE_COLLECTION_KEY, 'rsvps')
  );
  const [recentCollections, setRecentCollections] = useState<string[]>(() =>
    loadStoredArray(STORAGE_RECENT_KEY)
  );
  const databaseId = DEFAULT_DATABASE_ID;
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_LEGACY_DB_KEY);
      localStorage.removeItem(STORAGE_LEGACY_COLLECTION_KEY);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const [rawDocs, setRawDocs] = useState<GuestRawDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorInfo, setErrorInfo] = useState<FirestoreErrorInfo | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  // Schema mapping overrides (user-configurable in Sidebar)
  const [nameFieldOverride, setNameFieldOverride] = useState<string | null>(null);
  const [statusFieldOverride, setStatusFieldOverride] = useState<string | null>(null);
  const [paxFieldOverride, setPaxFieldOverride] = useState<string | null>(null);
  const [visibleColumnKeys, setVisibleColumnKeys] = useState<string[] | null>(null);

  // Filtering & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [rsvpFilter, setRsvpFilter] = useState<RsvpCategory>('all');
  const [guestTierFilter, setGuestTierFilter] = useState<'all' | SeatAreaTier>('all');
  const [seatIssueFilter, setSeatIssueFilter] = useState<
    | 'all'
    | 'any-issue'
    | 'conflict'
    | 'duplicate-ids'
    | 'over-3'
    | 'rsvp-only'
    | 'has-seat'
    | 'no-seat'
  >('all');
  const [sortKey, setSortKey] = useState<string>('__checkin__');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  // Panels & modals
  const [activePage, setActivePage] = useState<DashboardPage>('guests');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [editingSeatGuestId, setEditingSeatGuestId] = useState<string | null>(null);
  const [deletingGuestId, setDeletingGuestId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [occupiedSeats, setOccupiedSeats] = useState<SeatRecord[]>([]);
  const [seatsError, setSeatsError] = useState<FirestoreErrorInfo | null>(null);
  const [lockRecords, setLockRecords] = useState<LockRecord[]>([]);
  const [cleaningLocks, setCleaningLocks] = useState(false);
  const [lockCleanupError, setLockCleanupError] = useState<string | null>(null);
  const [copiedLockRule, setCopiedLockRule] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrInitialMode, setQrInitialMode] = useState<'camera' | 'code'>('camera');
  const [sheetsModalOpen, setSheetsModalOpen] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [deleteWarning, setDeleteWarning] = useState<string | null>(null);

  // Google Sheets OAuth state (token strictly in memory)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setAccessToken(token);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  // Subscribe directly via Firebase JS SDK (without REST probe blocking)
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    setLoading(true);
    setErrorInfo(null);
    setRawDocs([]);

    try {
      const db = getTargetFirestore(databaseId);
      const colRef = buildCollectionRef(db, collectionPath);

      unsubscribe = onSnapshot(
        colRef,
        (snapshot) => {
          if (cancelled) return;
          const docs: GuestRawDocument[] = snapshot.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, unknown>,
          }));
          setRawDocs(docs);
          setLastSyncedAt(new Date());
          setLoading(false);
          setErrorInfo(null);
        },
        (error) => {
          if (cancelled) return;
          const info = handleFirestoreError(
            error,
            OperationType.LIST,
            collectionPath
          );
          setErrorInfo(info);
          setLoading(false);
        }
      );
    } catch (err) {
      const info = handleFirestoreError(
        err,
        OperationType.LIST,
        collectionPath
      );
      setErrorInfo(info);
      setLoading(false);
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [collectionPath, databaseId, reloadNonce]);

  // Subscribe to shared seats collection so Edit Seat & Tracking Kursi know occupied seats in real time
  useEffect(() => {
    setSeatsError(null);
    const unsubscribe = subscribeSeats(
      databaseId,
      (seats) => {
        setOccupiedSeats(seats);
        setSeatsError(null);
      },
      (errInfo) => {
        setSeatsError(errInfo);
      }
    );
    return () => unsubscribe();
  }, [databaseId, reloadNonce]);

  // Subscribe to rsvp_phones & rsvp_names locks to detect orphaned duplicate locks
  useEffect(() => {
    const unsubscribe = subscribeLockCollections(databaseId, setLockRecords);
    return () => unsubscribe();
  }, [databaseId, reloadNonce]);

  // Analyze schema whenever documents arrive
  const schema = useMemo(() => analyzeSchema(rawDocs), [rawDocs]);

  const effectiveNameField = nameFieldOverride ?? schema.detectedNameField;
  const effectiveStatusField = statusFieldOverride ?? schema.detectedStatusField;
  const effectivePaxField = paxFieldOverride ?? schema.detectedPaxField;

  const effectiveVisibleColumns = useMemo(() => {
    if (visibleColumnKeys !== null) {
      const validSet = new Set(visibleColumnKeys);
      const filtered = schema.fields.filter((f) => validSet.has(f.key));
      if (filtered.length > 0) return filtered;
    }
    const cleanFields = schema.fields.filter((f) => !isInternalField(f.key));
    return (cleanFields.length > 0 ? cleanFields : schema.fields).slice(0, 10);
  }, [schema.fields, visibleColumnKeys]);

  const normalizedRows = useMemo(
    () =>
      normalizeGuestRows(rawDocs, schema, {
        nameField: effectiveNameField,
        statusField: effectiveStatusField,
        paxField: effectivePaxField,
      }),
    [rawDocs, schema, effectiveNameField, effectiveStatusField, effectivePaxField]
  );

  const summary = useMemo(
    () => computeSummary(normalizedRows),
    [normalizedRows]
  );

  const seatTrackingIndex = useMemo(
    () => buildSeatTrackingIndex(normalizedRows, occupiedSeats),
    [normalizedRows, occupiedSeats]
  );

  const occupiedSeatCount = seatTrackingIndex.stats.totalOccupiedOrSpecialSeats;

  const seatDiagnosticsMap = useMemo(
    () => buildGuestSeatDiagnosticsMap(normalizedRows, seatTrackingIndex),
    [normalizedRows, seatTrackingIndex]
  );

  const guestMonitoringCounts = useMemo(() => {
    let reguler = 0;
    let panitia = 0;
    let vip = 0;
    let anyIssue = 0;
    let conflict = 0;
    let duplicateIds = 0;
    let over3 = 0;
    let rsvpOnly = 0;
    let hasSeat = 0;
    let noSeat = 0;

    for (const row of normalizedRows) {
      const diag = seatDiagnosticsMap.get(row.id);
      if (!diag) continue;
      if (diag.tier === 'vip') vip += 1;
      else if (diag.tier === 'panitia') panitia += 1;
      else reguler += 1;

      if (diag.hasAnyDuplicateOrConflict) anyIssue += 1;
      if (diag.hasConflict) conflict += 1;
      if (diag.hasDuplicateRawIds) duplicateIds += 1;
      if (diag.exceedsMaxSeats) over3 += 1;
      if (diag.hasRsvpOnly) rsvpOnly += 1;
      if (diag.hasSeat) hasSeat += 1;
      else noSeat += 1;
    }

    return {
      reguler,
      panitia,
      vip,
      anyIssue,
      conflict,
      duplicateIds,
      over3,
      rsvpOnly,
      hasSeat,
      noSeat,
    };
  }, [normalizedRows, seatDiagnosticsMap]);

  const orphanLocks = useMemo(() => {
    if (loading || errorInfo || collectionPath.trim() !== 'rsvps') return [];
    const activeUids = new Set<string>();
    for (const row of normalizedRows) {
      activeUids.add(row.id);
      if (typeof row.raw.uid === 'string' && row.raw.uid.trim()) {
        activeUids.add(row.raw.uid.trim());
      }
      if (typeof row.raw.userId === 'string' && row.raw.userId.trim()) {
        activeUids.add(row.raw.userId.trim());
      }
    }
    return lockRecords.filter((item) => !item.uid || !activeUids.has(item.uid));
  }, [loading, errorInfo, collectionPath, normalizedRows, lockRecords]);

  const selectedGuest = useMemo(
    () =>
      selectedGuestId
        ? normalizedRows.find((r) => r.id === selectedGuestId) ?? null
        : null,
    [normalizedRows, selectedGuestId]
  );

  const editingSeatGuest = useMemo(
    () =>
      editingSeatGuestId
        ? normalizedRows.find((r) => r.id === editingSeatGuestId) ?? null
        : null,
    [normalizedRows, editingSeatGuestId]
  );

  const deletingGuest = useMemo(
    () =>
      deletingGuestId
        ? normalizedRows.find((r) => r.id === deletingGuestId) ?? null
        : null,
    [normalizedRows, deletingGuestId]
  );

  const hasActiveGuestFilters =
    Boolean(searchQuery.trim()) ||
    rsvpFilter !== 'all' ||
    guestTierFilter !== 'all' ||
    seatIssueFilter !== 'all';

  const handleResetGuestFilters = () => {
    setSearchQuery('');
    setRsvpFilter('all');
    setGuestTierFilter('all');
    setSeatIssueFilter('all');
  };

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = normalizedRows.filter((row) => {
      if (rsvpFilter === 'checked-in' && !row.checkedIn) {
        return false;
      }
      if (rsvpFilter === 'not-checked-in' && row.checkedIn) {
        return false;
      }
      if (
        (rsvpFilter === 'confirmed' ||
          rsvpFilter === 'declined' ||
          rsvpFilter === 'pending') &&
        row.rsvpStatus !== rsvpFilter
      ) {
        return false;
      }

      const diag = seatDiagnosticsMap.get(row.id);

      if (guestTierFilter !== 'all' && diag && diag.tier !== guestTierFilter) {
        return false;
      }

      if (seatIssueFilter !== 'all' && diag) {
        if (seatIssueFilter === 'any-issue' && !diag.hasAnyDuplicateOrConflict) {
          return false;
        }
        if (seatIssueFilter === 'conflict' && !diag.hasConflict) {
          return false;
        }
        if (seatIssueFilter === 'duplicate-ids' && !diag.hasDuplicateRawIds) {
          return false;
        }
        if (seatIssueFilter === 'over-3' && !diag.exceedsMaxSeats) {
          return false;
        }
        if (seatIssueFilter === 'rsvp-only' && !diag.hasRsvpOnly) {
          return false;
        }
        if (seatIssueFilter === 'has-seat' && !diag.hasSeat) {
          return false;
        }
        if (seatIssueFilter === 'no-seat' && diag.hasSeat) {
          return false;
        }
      }

      if (q) {
        const combined = diag
          ? `${row.searchBlob} ${diag.seatSearchText}`
          : row.searchBlob;
        if (!combined.includes(q)) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === '__checkin__') {
        cmp = Number(a.checkedIn) - Number(b.checkedIn);
        if (cmp === 0) cmp = a.displayName.localeCompare(b.displayName, 'id');
      } else if (sortKey === '__code__') {
        const ca = getRegistrationCodeMeta(a.id, a.raw).digits6;
        const cb = getRegistrationCodeMeta(b.id, b.raw).digits6;
        cmp = ca.localeCompare(cb);
      } else if (sortKey === '__name__') {
        cmp = a.displayName.localeCompare(b.displayName, 'id');
      } else if (sortKey === '__seats__') {
        const sa = extractGuestPartyAndSeats(a).seats.join(', ');
        const sb = extractGuestPartyAndSeats(b).seats.join(', ');
        cmp = sa.localeCompare(sb, 'id', { numeric: true });
      } else if (sortKey === '__rsvp__') {
        const rank: Record<NormalizedGuestRow['rsvpStatus'], number> = {
          confirmed: 0,
          pending: 1,
          declined: 2,
        };
        cmp = rank[a.rsvpStatus] - rank[b.rsvpStatus];
        if (cmp === 0) cmp = a.displayName.localeCompare(b.displayName, 'id');
      } else if (sortKey === '__pax__') {
        cmp = a.paxCount - b.paxCount;
      } else if (sortKey === '__id__') {
        cmp = a.id.localeCompare(b.id);
      } else {
        const va = a.sortValues[sortKey] ?? '';
        const vb = b.sortValues[sortKey] ?? '';
        if (typeof va === 'number' && typeof vb === 'number') {
          cmp = va - vb;
        } else {
          cmp = String(va).localeCompare(String(vb), 'id');
        }
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [
    normalizedRows,
    seatDiagnosticsMap,
    searchQuery,
    rsvpFilter,
    guestTierFilter,
    seatIssueFilter,
    sortKey,
    sortDir,
  ]);

  const handleChangePage = (page: DashboardPage) => {
    if (isPanitiaMode && page === 'analytics') return;
    setActivePage(page);
  };

  const handleCopyPanitiaLink = async () => {
    try {
      const url = new URL(window.location.href);
      url.search = '?role=panitia';
      await navigator.clipboard.writeText(url.toString());
      setExportFeedback(
        `Link khusus Mode Panitia berhasil disalin: ${url.toString()}`
      );
      setTimeout(() => setExportFeedback(null), 4000);
    } catch {
      const fallbackUrl = `${window.location.origin}${window.location.pathname}?role=panitia`;
      setExportFeedback(`Salin manual link panitia: ${fallbackUrl}`);
      setTimeout(() => setExportFeedback(null), 6000);
    }
  };

  const handleApplyCollectionPath = (nextPath: string) => {
    if (isPanitiaMode) return;
    const trimmed = nextPath.trim();
    if (!trimmed) return;
    setCollectionPath(trimmed);
    setNameFieldOverride(null);
    setStatusFieldOverride(null);
    setPaxFieldOverride(null);
    setVisibleColumnKeys(null);
    setSelectedGuestId(null);

    try {
      localStorage.setItem(STORAGE_COLLECTION_KEY, trimmed);
      const nextRecent = [
        trimmed,
        ...recentCollections.filter((item) => item !== trimmed),
      ].slice(0, 6);
      setRecentCollections(nextRecent);
      localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(nextRecent));
    } catch {
      // Ignore storage failures
    }
  };

  const handleToggleColumn = (key: string) => {
    const current = new Set(effectiveVisibleColumns.map((f) => f.key));
    if (current.has(key)) {
      if (current.size <= 1) return; // Keep at least 1 column visible
      current.delete(key);
    } else {
      current.add(key);
    }
    setVisibleColumnKeys(Array.from(current));
  };

  const handleSelectAllColumns = () => {
    setVisibleColumnKeys(schema.fields.map((f) => f.key));
  };

  const handleResetDefaultColumns = () => {
    setVisibleColumnKeys(null);
  };

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleToggleCheckIn = async (
    guest: NormalizedGuestRow,
    nextCheckedIn: boolean
  ) => {
    await markGuestCheckIn(databaseId, collectionPath, guest.id, nextCheckedIn);
    setExportFeedback(
      nextCheckedIn
        ? `${guest.displayName} berhasil dicentang hadir.`
        : `Status hadir ${guest.displayName} dibatalkan.`
    );
    setTimeout(() => setExportFeedback(null), 3500);
  };

  const handleSaveSeats = async (
    guest: NormalizedGuestRow,
    nextSeatIds: string[],
    nextSeatLabels: string[]
  ) => {
    await updateGuestSeats(
      databaseId,
      collectionPath,
      guest,
      nextSeatIds,
      nextSeatLabels
    );
    setExportFeedback(
      `Kursi untuk ${guest.displayName} diperbarui (${nextSeatLabels.length} kursi).`
    );
    setTimeout(() => setExportFeedback(null), 3500);
  };

  const handleCreateGuest = async (input: CreateGuestInput) => {
    if (isPanitiaMode) return;
    setDeleteWarning(null);
    const result = await createGuestRecord(
      databaseId,
      collectionPath,
      input,
      normalizedRows
    );
    if (result.warning) {
      setDeleteWarning(result.warning);
    }
    const details: string[] = [];
    if (result.savedSeatsCount > 0) {
      details.push(`${result.savedSeatsCount} kursi`);
    }
    if (result.savedLocksCount > 0) {
      details.push(`${result.savedLocksCount} kunci anti-duplikat`);
    }
    const suffix = details.length > 0 ? ` (${details.join(' + ')})` : '';
    setExportFeedback(
      `Data tamu baru "${input.namaLengkap}" berhasil ditambahkan ke ${collectionPath}${suffix}.`
    );
    setTimeout(() => setExportFeedback(null), 4000);
  };

  const handleConfirmDeleteGuest = async (guest: NormalizedGuestRow) => {
    if (isPanitiaMode) return;
    setDeleteWarning(null);
    const result = await deleteGuestAndReleaseSeats(
      databaseId,
      collectionPath,
      guest,
      occupiedSeats,
      normalizedRows
    );
    if (selectedGuestId === guest.id) {
      setSelectedGuestId(null);
    }
    if (editingSeatGuestId === guest.id) {
      setEditingSeatGuestId(null);
    }
    if (result.cleanupWarning) {
      setDeleteWarning(result.cleanupWarning);
    }
    const details: string[] = [];
    if (result.releasedSeatsCount > 0) {
      details.push(`${result.releasedSeatsCount} kursi`);
    }
    if (
      result.releasedPhoneLocksCount > 0 ||
      result.releasedNameLocksCount > 0 ||
      result.releasedAddressLocksCount > 0
    ) {
      details.push('kunci duplikat HP, nama & alamat');
    }
    const suffix = details.length > 0 ? ` (${details.join(' + ')} ikut dibersihkan)` : '';
    setExportFeedback(
      `Data tamu ${guest.displayName} benar-benar dihapus dari Firestore${suffix}.`
    );
    setTimeout(() => setExportFeedback(null), 4000);
  };

  const handleCleanupOrphanLocks = async () => {
    if (isPanitiaMode || orphanLocks.length === 0 || cleaningLocks) return;
    setCleaningLocks(true);
    setLockCleanupError(null);
    try {
      const removed = await deleteOrphanLockRecords(databaseId, orphanLocks);
      setExportFeedback(
        `${removed} kunci duplikat yatim (rsvp_phones / rsvp_names / rsvp_addresses) berhasil dihapus dari Firestore.`
      );
      setTimeout(() => setExportFeedback(null), 4000);
    } catch (err) {
      setLockCleanupError(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus kunci duplikat yatim di Firestore.'
      );
    } finally {
      setCleaningLocks(false);
    }
  };

  const handleReleaseOrphanSeat = async (seatDocId: string) => {
    if (isPanitiaMode) return;
    await releaseSeatDocument(databaseId, seatDocId);
    setExportFeedback(`Dokumen kursi seats/${seatDocId} berhasil dilepaskan dari Firestore.`);
    setTimeout(() => setExportFeedback(null), 3500);
  };

  const handleExportExcel = () => {
    if (isPanitiaMode || filteredAndSortedRows.length === 0) return;
    const fileName = exportGuestsToExcel(
      filteredAndSortedRows,
      effectiveVisibleColumns,
      collectionPath
    );
    setExportFeedback(`File ${fileName} berhasil diunduh.`);
    setTimeout(() => setExportFeedback(null), 4000);
  };

  const handleOpenSheetsModal = async () => {
    if (isPanitiaMode) return;
    const existingToken = await getAccessToken();
    if (!existingToken) {
      setAccessToken(null);
    }
    setSheetsModalOpen(true);
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setAccessToken(res.accessToken);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogle();
    setGoogleUser(null);
    setAccessToken(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <Sidebar
        activePage={isPanitiaMode && activePage === 'analytics' ? 'guests' : activePage}
        onChangePage={handleChangePage}
        guestCount={normalizedRows.length}
        occupiedSeatCount={occupiedSeatCount}
        collectionPath={collectionPath}
        onApplyCollectionPath={handleApplyCollectionPath}
        recentCollections={recentCollections}
        databaseId={databaseId}
        schema={schema}
        nameField={effectiveNameField}
        statusField={effectiveStatusField}
        paxField={effectivePaxField}
        onChangeNameField={setNameFieldOverride}
        onChangeStatusField={setStatusFieldOverride}
        onChangePaxField={setPaxFieldOverride}
        visibleColumns={effectiveVisibleColumns.map((c) => c.key)}
        onToggleColumn={handleToggleColumn}
        onSelectAllColumns={handleSelectAllColumns}
        onResetDefaultColumns={handleResetDefaultColumns}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        isPanitiaMode={isPanitiaMode}
        onCopyPanitiaLink={handleCopyPanitiaLink}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (Clean 3-Zone Contract) */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sticky top-0 z-20 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Buka panel navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight whitespace-nowrap truncate">
              {activePage === 'seats'
                ? 'Tracking & Pencocokan Kursi'
                : activePage === 'analytics'
                ? 'Pusat Analitik'
                : 'Daftar Tamu Undangan'}
            </h1>
          </div>

          <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap shrink-0">
            <span className="font-mono text-slate-700">{TARGET_PROJECT_ID}</span>
            <span aria-hidden="true">/</span>
            <span className="font-mono text-slate-900 font-medium">
              {collectionPath}
            </span>
            {lastSyncedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {lastSyncedAt.toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQrInitialMode('camera');
                setQrModalOpen(true);
              }}
              disabled={normalizedRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan QR</span>
            </button>
            {!isPanitiaMode && (
              <>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={filteredAndSortedRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  title="Unduh Excel (.xlsx)"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Unduh Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenSheetsModal}
                  disabled={filteredAndSortedRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  title="Ekspor ke Google Sheets"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Google Sheets</span>
                </button>
              </>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 space-y-5 max-w-[1440px] w-full mx-auto">
          {exportFeedback && (
            <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center justify-between gap-3 print:hidden">
              <span>{exportFeedback}</span>
              <button
                type="button"
                onClick={() => setExportFeedback(null)}
                className="text-emerald-700 hover:text-emerald-900"
                aria-label="Tutup notifikasi"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {deleteWarning && (
            <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start justify-between gap-3 print:hidden">
              <span className="leading-relaxed">{deleteWarning}</span>
              <button
                type="button"
                onClick={() => setDeleteWarning(null)}
                className="text-amber-700 hover:text-amber-950 shrink-0 mt-0.5"
                aria-label="Tutup peringatan"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!isPanitiaMode && orphanLocks.length > 0 && (
            <div className="px-4 py-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-2.5 print:hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <span className="font-semibold">
                      Ditemukan {orphanLocks.length} sisa kunci duplikat di Firestore (
                      {Array.from(new Set(orphanLocks.map((l) => l.collectionName))).join(
                        ' & '
                      )}
                      )
                    </span>{' '}
                    yang data tamunya sudah terhapus dari <span className="font-mono">rsvps</span>. Ini yang membuat pendaftaran ulang dengan nomor HP atau nama yang sama ditolak sebagai duplikat.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCleanupOrphanLocks}
                  disabled={cleaningLocks}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  {cleaningLocks ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Bersihkan Kunci Duplikat ({orphanLocks.length})</span>
                </button>
              </div>

              {lockCleanupError && (
                <div className="p-3 bg-white border border-red-200 rounded-lg space-y-2 text-red-800">
                  <div>{lockCleanupError}</div>
                  {(lockCleanupError.toLowerCase().includes('permission') ||
                    lockCleanupError.toLowerCase().includes('insufficient')) && (
                    <div className="space-y-1.5 text-slate-700">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          Tambahkan izin write pada <span className="font-mono">rsvp_phones</span>, <span className="font-mono">rsvp_names</span> &amp; <span className="font-mono">rsvp_addresses</span> di Firestore Rules:
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                `match /rsvp_phones/{hash} {\n  allow read, write: if true;\n}\nmatch /rsvp_names/{hash} {\n  allow read, write: if true;\n}\nmatch /rsvp_addresses/{hash} {\n  allow read, write: if true;\n}`
                              );
                              setCopiedLockRule(true);
                              setTimeout(() => setCopiedLockRule(false), 1800);
                            } catch {
                              // ignore
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-slate-50 border border-slate-200 rounded text-slate-700 hover:text-slate-900"
                        >
                          {copiedLockRule ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-700" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Salin Rules</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="p-2 bg-slate-900 text-slate-100 rounded text-[11px] font-mono overflow-x-auto">
{`match /rsvp_phones/{hash} {
  allow read, write: if true;
}
match /rsvp_names/{hash} {
  allow read, write: if true;
}
match /rsvp_addresses/{hash} {
  allow read, write: if true;
}`}
                      </pre>
                      <a
                        href={`https://console.firebase.google.com/project/${TARGET_PROJECT_ID}/firestore/databases/${encodeURIComponent(
                          databaseId
                        )}/rules`}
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
          )}

          {activePage === 'seats' ? (
            <SeatTrackingView
              rows={normalizedRows}
              occupiedSeats={occupiedSeats}
              seatsError={seatsError}
              loading={loading}
              collectionPath={collectionPath}
              onSelectGuest={(guest) => setSelectedGuestId(guest.id)}
              onEditSeats={(guest) => setEditingSeatGuestId(guest.id)}
              onToggleCheckIn={handleToggleCheckIn}
              onReleaseOrphanSeat={handleReleaseOrphanSeat}
              canReleaseOrphan={!isPanitiaMode}
            />
          ) : !isPanitiaMode && activePage === 'analytics' ? (
            <AnalyticsView
              rows={normalizedRows}
              trackingIndex={seatTrackingIndex}
              diagnosticsMap={seatDiagnosticsMap}
              orphanLocks={orphanLocks}
              occupiedSeats={occupiedSeats}
              seatsError={seatsError}
              loading={loading}
              collectionPath={collectionPath}
              onSelectGuest={(guest) => setSelectedGuestId(guest.id)}
              onEditSeats={(guest) => setEditingSeatGuestId(guest.id)}
              onExportFeedback={(message) => {
                setExportFeedback(message);
                setTimeout(() => setExportFeedback(null), 4000);
              }}
            />
          ) : (
            <>
              {/* KPI Summary Strip */}
              <KpiStrip summary={summary} loading={loading} />

              {/* Search & Action Toolbar */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-2xl">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama, pendamping, kode, kontak, atau kursi (mis. Blok 2 / Baris 4 / B3-04-06 / D2-04-04)..."
                      className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Hapus pencarian"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setQrInitialMode('code');
                        setQrModalOpen(true);
                      }}
                      disabled={normalizedRows.length === 0}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      <span>Cek Kode</span>
                    </button>
                    {!isPanitiaMode && (
                      <button
                        type="button"
                        onClick={() => setAddModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Tambah Data</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setReloadNonce((n) => n + 1)}
                      className="p-2 bg-white border border-slate-200 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shrink-0"
                      title="Muat ulang data Firestore"
                      aria-label="Muat ulang data Firestore"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Filter Row: Kehadiran, Kategori (Tamu Biasa / Panitia / VIP), & Monitoring Kursi */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Status Check-In / RSVP */}
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: 'Semua', count: summary.totalGuests },
                        {
                          id: 'checked-in',
                          label: 'Sudah Hadir',
                          count: summary.checkedInGuests,
                        },
                        {
                          id: 'not-checked-in',
                          label: 'Belum Check-In',
                          count: summary.notCheckedInGuests,
                        },
                        {
                          id: 'declined',
                          label: 'Tidak Hadir',
                          count: summary.declinedGuests,
                        },
                      ] as const
                    ).map((tab) => {
                      const active = rsvpFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setRsvpFilter(tab.id)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}{' '}
                          <span className="font-mono tabular-nums text-slate-400 ml-0.5">
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Kategori Tamu: Tamu Biasa / Panitia / VIP */}
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: 'Semua Tipe', count: normalizedRows.length },
                        { id: 'reguler', label: 'Tamu Biasa', count: guestMonitoringCounts.reguler },
                        { id: 'panitia', label: 'Panitia', count: guestMonitoringCounts.panitia },
                        { id: 'vip', label: 'VIP', count: guestMonitoringCounts.vip },
                      ] as const
                    ).map((tab) => {
                      const active = guestTierFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setGuestTierFilter(tab.id)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}{' '}
                          <span className="font-mono tabular-nums text-slate-400 ml-0.5">
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Monitoring Kursi & Duplikat */}
                  <select
                    value={seatIssueFilter}
                    onChange={(e) =>
                      setSeatIssueFilter(e.target.value as typeof seatIssueFilter)
                    }
                    aria-label="Filter monitoring kursi dan duplikat"
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-slate-900/15 whitespace-nowrap shrink-0 ${
                      seatIssueFilter !== 'all'
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <option value="all">Monitoring Kursi: Semua</option>
                    <option value="any-issue">
                      Duplikat / Bentrok / &gt; Peserta ({guestMonitoringCounts.anyIssue})
                    </option>
                    <option value="conflict">
                      Bentrok Antar Tamu ({guestMonitoringCounts.conflict})
                    </option>
                    <option value="duplicate-ids">
                      ID Dobel B+D ({guestMonitoringCounts.duplicateIds})
                    </option>
                    <option value="over-3">
                      Kursi &gt; Jumlah Peserta ({guestMonitoringCounts.over3})
                    </option>
                    <option value="rsvp-only">
                      Belum Tercatat di seats ({guestMonitoringCounts.rsvpOnly})
                    </option>
                    <option value="has-seat">
                      Sudah Ada Kursi ({guestMonitoringCounts.hasSeat})
                    </option>
                    <option value="no-seat">
                      Tanpa Kursi ({guestMonitoringCounts.noSeat})
                    </option>
                  </select>

                  {hasActiveGuestFilters && (
                    <button
                      type="button"
                      onClick={handleResetGuestFilters}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reset Filter</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Row count & read-only duplicate monitoring hint */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div>
                  Menampilkan{' '}
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {filteredAndSortedRows.length.toLocaleString('id-ID')}
                  </span>{' '}
                  dari{' '}
                  <span className="font-mono tabular-nums">
                    {normalizedRows.length.toLocaleString('id-ID')}
                  </span>{' '}
                  dokumen
                  <span className="hidden sm:inline">
                    {' '}
                    {isPanitiaMode
                      ? '· Mode Panitia (Hapus & tambah data nonaktif)'
                      : '· Mode pantau baca-saja (tidak mengubah data otomatis)'}
                  </span>
                </div>

                {guestMonitoringCounts.anyIssue > 0 && seatIssueFilter !== 'any-issue' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSeatIssueFilter('any-issue');
                      setGuestTierFilter('all');
                      setRsvpFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 hover:text-amber-950 hover:underline whitespace-nowrap shrink-0"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="tabular-nums">
                      {guestMonitoringCounts.anyIssue} tamu terdeteksi duplikat / bentrok kursi · Tampilkan
                    </span>
                  </button>
                )}
              </div>

              {/* Main Data Grid */}
              <GuestTable
                rows={filteredAndSortedRows}
                totalUnfilteredCount={normalizedRows.length}
                visibleFields={effectiveVisibleColumns}
                statusField={effectiveStatusField}
                paxField={effectivePaxField}
                seatDiagnosticsMap={seatDiagnosticsMap}
                loading={loading}
                errorInfo={errorInfo}
                dbDiagnostic={null}
                databaseId={databaseId}
                collectionPath={collectionPath}
                sortKey={sortKey}
                sortDir={sortDir}
                onSort={handleSort}
                onSelectGuest={(guest) => setSelectedGuestId(guest.id)}
                onToggleCheckIn={handleToggleCheckIn}
                onEditSeats={(guest) => setEditingSeatGuestId(guest.id)}
                onDeleteGuest={(guest) => setDeletingGuestId(guest.id)}
                onRetry={() => setReloadNonce((n) => n + 1)}
                onResetFilters={handleResetGuestFilters}
                onOpenSidebar={() => setMobileSidebarOpen(true)}
                onSelectCollection={handleApplyCollectionPath}
                onScanCollections={() => scanCommonCollections(databaseId)}
                canDelete={!isPanitiaMode}
              />
            </>
          )}
        </main>
      </div>

      {/* Document Inspector Drawer */}
      <DocumentDrawer
        guest={selectedGuest}
        collectionPath={collectionPath}
        fields={schema.fields}
        onClose={() => setSelectedGuestId(null)}
        onToggleCheckIn={handleToggleCheckIn}
        onEditSeats={(guest) => setEditingSeatGuestId(guest.id)}
        onDeleteGuest={(guest) => setDeletingGuestId(guest.id)}
        canDelete={!isPanitiaMode}
      />

      {/* Edit Seat Modal */}
      <EditSeatModal
        open={Boolean(editingSeatGuest)}
        guest={editingSeatGuest}
        allRows={normalizedRows}
        occupiedSeats={occupiedSeats}
        databaseId={databaseId}
        collectionPath={collectionPath}
        onClose={() => setEditingSeatGuestId(null)}
        onSaveSeats={handleSaveSeats}
      />

      {/* Delete Guest Confirmation Modal (Admin Only) */}
      {!isPanitiaMode && (
        <DeleteGuestModal
          open={Boolean(deletingGuest)}
          guest={deletingGuest}
          databaseId={databaseId}
          collectionPath={collectionPath}
          onClose={() => setDeletingGuestId(null)}
          onConfirmDelete={handleConfirmDeleteGuest}
        />
      )}

      {/* Add Guest Modal (Admin Only) */}
      {!isPanitiaMode && (
        <AddGuestModal
          open={addModalOpen}
          allRows={normalizedRows}
          occupiedSeats={occupiedSeats}
          databaseId={databaseId}
          collectionPath={collectionPath}
          onClose={() => setAddModalOpen(false)}
          onSubmit={handleCreateGuest}
        />
      )}

      {/* Camera QR Check-In Modal */}
      <QrCheckInModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        rows={normalizedRows}
        databaseId={databaseId}
        collectionPath={collectionPath}
        initialMode={qrInitialMode}
        onSearchApplied={(q) => {
          setRsvpFilter('all');
          setSearchQuery(q);
        }}
        onToggleCheckIn={handleToggleCheckIn}
      />

      {/* Google Sheets Export Modal (Admin Only) */}
      {!isPanitiaMode && (
        <GoogleSheetsModal
          open={sheetsModalOpen}
          onClose={() => setSheetsModalOpen(false)}
          rows={filteredAndSortedRows}
          columns={effectiveVisibleColumns}
          collectionPath={collectionPath}
          googleUser={googleUser}
          accessToken={accessToken}
          isSigningIn={isSigningIn}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleLogout={handleGoogleLogout}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DashboardApp />
    </ErrorBoundary>
  );
}
