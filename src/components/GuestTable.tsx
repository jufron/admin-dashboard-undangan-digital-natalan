import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Armchair,
  Check,
  Copy,
  Database,
  ExternalLink,
  FileSearch,
  Loader2,
  RefreshCw,
  Search,
  Square,
  CheckSquare,
  Trash2,
} from 'lucide-react';
import {
  DatabaseDiagnostic,
  DiscoveredCollection,
  FirestoreErrorInfo,
  NormalizedGuestRow,
  SchemaFieldInfo,
} from '../types/guest';
import { TARGET_PROJECT_ID } from '../lib/firebase';
import { getRegistrationCodeMeta } from '../lib/registration-code';
import { extractGuestPartyAndSeats } from '../lib/guest-details';
import { GuestSeatDiagnostic } from '../lib/seat-layout';

export type SortDirection = 'asc' | 'desc';

interface GuestTableProps {
  rows: NormalizedGuestRow[];
  totalUnfilteredCount: number;
  visibleFields: SchemaFieldInfo[];
  statusField: string | null;
  paxField: string | null;
  seatDiagnosticsMap?: Map<string, GuestSeatDiagnostic>;
  loading: boolean;
  errorInfo: FirestoreErrorInfo | null;
  dbDiagnostic: DatabaseDiagnostic | null;
  databaseId: string;
  collectionPath: string;
  sortKey: string;
  sortDir: SortDirection;
  onSort: (key: string) => void;
  onSelectGuest: (guest: NormalizedGuestRow) => void;
  onToggleCheckIn: (guest: NormalizedGuestRow, nextCheckedIn: boolean) => Promise<void>;
  onEditSeats: (guest: NormalizedGuestRow) => void;
  onDeleteGuest: (guest: NormalizedGuestRow) => void;
  onRetry: () => void;
  onResetFilters: () => void;
  onOpenSidebar: () => void;
  onSelectCollection: (path: string) => void;
  onScanCollections: () => Promise<DiscoveredCollection[]>;
  canDelete?: boolean;
}

export const GuestTable: React.FC<GuestTableProps> = ({
  rows,
  totalUnfilteredCount,
  visibleFields,
  statusField,
  paxField,
  seatDiagnosticsMap,
  loading,
  errorInfo,
  dbDiagnostic,
  databaseId,
  collectionPath,
  sortKey,
  sortDir,
  onSort,
  onSelectGuest,
  onToggleCheckIn,
  onEditSeats,
  onDeleteGuest,
  onRetry,
  onResetFilters,
  onOpenSidebar,
  onSelectCollection,
  onScanCollections,
  canDelete = true,
}) => {
  const [copiedRule, setCopiedRule] = useState(false);
  const [copiedUpdateRule, setCopiedUpdateRule] = useState(false);
  const [ruleTab, setRuleTab] = useState<'collection' | 'all-readonly'>('collection');
  const [scanning, setScanning] = useState(false);
  const [scanDone, setScanDone] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredCollection[]>([]);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);

  useEffect(() => {
    setScanDone(false);
    setDiscovered([]);
    setWriteError(null);
  }, [collectionPath]);

  const isDbNotFound = dbDiagnostic?.status === 'db-not-found';
  const isPermissionError =
    dbDiagnostic?.status === 'permission-denied' ||
    errorInfo?.error?.toLowerCase().includes('permission') ||
    errorInfo?.error?.toLowerCase().includes('insufficient');

  const cleanSegments = collectionPath.split('/').filter(Boolean);
  const collectionMatchPattern =
    cleanSegments.length > 1
      ? cleanSegments
          .map((seg, i) => (i % 2 === 0 ? seg : `{doc${i}}`))
          .join('/') + '/{guestId}'
      : `${cleanSegments[0] || 'guests'}/{docId}`;

  const collectionRuleSnippet = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /${collectionMatchPattern} {
      allow read: if true;
    }
  }
}`;

  const allReadonlyRuleSnippet = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read: if true;
      allow write: if false;
    }
  }
}`;

  const rootCol = cleanSegments[0] || 'rsvps';
  const updateRuleSnippet = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /${rootCol}/{docId} {
      allow read: if true;
      allow update: if request.resource.data.diff(resource.data).affectedKeys()
        .hasOnly(['checkedIn', 'checkedInAt', 'statusKehadiran']);
    }
  }
}`;

  const activeSnippet =
    ruleTab === 'collection' ? collectionRuleSnippet : allReadonlyRuleSnippet;

  const rulesConsoleUrl = `https://console.firebase.google.com/project/${TARGET_PROJECT_ID}/firestore/databases/${encodeURIComponent(
    databaseId
  )}/rules`;

  const handleCopyRule = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopiedRule(true);
      setTimeout(() => setCopiedRule(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyUpdateRule = async () => {
    try {
      await navigator.clipboard.writeText(updateRuleSnippet);
      setCopiedUpdateRule(true);
      setTimeout(() => setCopiedUpdateRule(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleRowCheckIn = async (
    e: React.MouseEvent,
    row: NormalizedGuestRow
  ) => {
    e.stopPropagation();
    if (updatingId) return;
    setUpdatingId(row.id);
    setWriteError(null);
    try {
      await onToggleCheckIn(row, !row.checkedIn);
    } catch (err) {
      setWriteError(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui status hadir tamu di Firestore.'
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleScan = async () => {
    setScanning(true);
    setScanDone(false);
    try {
      const found = await onScanCollections();
      setDiscovered(found);
      setScanDone(true);
    } finally {
      setScanning(false);
    }
  };

  if (isDbNotFound) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Database className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-slate-900">
              Database Target Tidak Ditemukan
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Server Firestore mengembalikan <span className="font-mono text-xs">404 NOT_FOUND</span> untuk database{' '}
              <span className="font-mono text-xs text-slate-800">{databaseId}</span> pada proyek{' '}
              <span className="font-mono text-xs text-slate-800">{TARGET_PROJECT_ID}</span>.
            </p>
            {dbDiagnostic?.message && (
              <div className="text-xs font-mono text-slate-500">
                {dbDiagnostic.message}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Uji Koneksi Ulang
          </button>
          <a
            href={`https://console.firebase.google.com/project/${TARGET_PROJECT_ID}/firestore/databases`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
          >
            <span>Buka Daftar Database Firebase Console</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  if (errorInfo || isPermissionError) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-slate-900">
              {isPermissionError
                ? 'Database Terhubung, Tetapi Akses Baca Ditolak (PERMISSION_DENIED)'
                : 'Gagal Memuat Data dari Firestore'}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {isPermissionError
                ? `Database "${databaseId}" pada proyek ${TARGET_PROJECT_ID} sudah ditemukan, tetapi Firestore Rules saat ini belum mengizinkan pembacaan tanpa login untuk koleksi "${collectionPath}".`
                : errorInfo?.error || dbDiagnostic?.message}
            </p>
            <div className="text-xs font-mono text-slate-500 pt-0.5 break-all">
              Database: {databaseId} · Koleksi: {errorInfo?.path || collectionPath}
            </div>
          </div>
        </div>

        {isPermissionError && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => {
                    setRuleTab('collection');
                    setCopiedRule(false);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    ruleTab === 'collection'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Khusus Koleksi Ini
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRuleTab('all-readonly');
                    setCopiedRule(false);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    ruleTab === 'all-readonly'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua Koleksi (Read-Only)
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopyRule}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 self-start sm:self-auto"
              >
                {copiedRule ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Rules</span>
                  </>
                )}
              </button>
            </div>

            <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
              {activeSnippet}
            </pre>

            <div className="text-xs text-slate-600 leading-relaxed space-y-1">
              <div>
                <strong>Langkah penting di Firebase Console:</strong>
              </div>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>
                  Buka tab <strong>Rules</strong> khusus milik database ini lewat tautan di bawah.
                </li>
                <li>
                  Jika sudah ada aturan <span className="font-mono">allow write</span> untuk formulir undangan, pertahankan blok tersebut dan tambahkan <span className="font-mono">allow read: if true;</span> di dalam <span className="font-mono">match /databases/{'{database}'}/documents</span>.
                </li>
                <li>
                  Pastikan tidak ada aturan <span className="font-mono">allow read, write: if false;</span> yang menghalangi, lalu klik <strong>Publish</strong>.
                </li>
              </ol>
            </div>

            <a
              href={rulesConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 hover:underline pt-1"
            >
              <span>Buka Tab Rules Database Ini di Firebase Console</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Uji Koneksi Sekarang
          </button>
          <button
            type="button"
            onClick={onOpenSidebar}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            Cek Nama Koleksi Lain
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="divide-y divide-slate-100">
          <div className="h-10 bg-slate-50 border-b border-slate-200 px-4 flex items-center gap-4">
            <div className="h-3 w-24 bg-slate-200 rounded animate-pulse" />
            <div className="h-3 w-32 bg-slate-200 rounded animate-pulse" />
            <div className="h-3 w-20 bg-slate-200 rounded animate-pulse" />
            <div className="h-3 w-28 bg-slate-200 rounded animate-pulse hidden sm:block" />
          </div>
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-10 px-4 flex items-center justify-between gap-4"
            >
              <div className="h-3.5 w-36 bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-24 bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-16 bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-40 bg-slate-100 rounded animate-pulse hidden md:block" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (totalUnfilteredCount === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <FileSearch className="w-8 h-8 text-slate-400 mx-auto" />
        <div className="space-y-1 max-w-lg mx-auto">
          <h3 className="text-sm font-semibold text-slate-900">
            Koleksi &ldquo;{collectionPath}&rdquo; Tidak Memiliki Dokumen
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Koneksi ke database <span className="font-mono text-slate-700">{databaseId}</span> berhasil dan izin baca aktif, tetapi koleksi{' '}
            <span className="font-mono text-slate-700">{collectionPath}</span> kosong. Pindai nama koleksi populer atau masukkan nama koleksi Anda di panel kiri.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={handleScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>{scanning ? 'Memindai Koleksi...' : 'Pindai Nama Koleksi Populer'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSidebar}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Masukkan Koleksi Manual
          </button>
        </div>

        {scanDone && (
          <div className="max-w-md mx-auto pt-2">
            {discovered.length > 0 ? (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2 text-left">
                <div className="text-xs font-medium text-emerald-900">
                  Koleksi berikut ditemukan berisi dokumen. Klik untuk memuat:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {discovered.map((c) => (
                    <button
                      key={c.path}
                      type="button"
                      onClick={() => onSelectCollection(c.path)}
                      className="px-3 py-1.5 text-xs font-mono font-medium bg-white text-emerald-800 border border-emerald-300 rounded-md hover:bg-emerald-100"
                    >
                      {c.path}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                Tidak ada koleksi umum yang berisi dokumen. Periksa nama koleksi atau subkoleksi Anda di Firebase Console tab Data.
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-sm font-semibold text-slate-900">
            Tidak Ada Tamu yang Cocok
          </h3>
          <p className="text-xs text-slate-500">
            Coba ubah kata kunci pencarian (nama/kode/kursi) atau reset filter kategori, status hadir, dan monitoring kursi.
          </p>
        </div>
        <button
          type="button"
          onClick={onResetFilters}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
        >
          Reset Filter
        </button>
      </div>
    );
  }

  const renderSortIcon = (key: string) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-slate-900 shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-slate-900 shrink-0" />
    );
  };

  const dedicatedKeys = new Set([
    'namalengkap',
    'name',
    'nama',
    'kursilabels',
    'kursi_labels',
    'nomorkursi',
    'kursi',
    'namapendamping',
    'nama_pendamping',
    'pengikut',
    'pendamping',
  ]);

  const displayFields = visibleFields.filter(
    (f) =>
      f.key !== statusField &&
      f.key !== paxField &&
      !dedicatedKeys.has(f.key.toLowerCase())
  );

  const isUpdatePermissionDenied =
    writeError?.toLowerCase().includes('permission') ||
    writeError?.toLowerCase().includes('insufficient');

  return (
    <div className="space-y-3">
      {writeError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-red-800">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                {isUpdatePermissionDenied
                  ? 'Izin ubah (allow update) di Firestore Rules belum diaktifkan untuk kolom check-in.'
                  : writeError}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWriteError(null)}
              className="text-red-700 hover:text-red-900 font-medium shrink-0"
            >
              Tutup
            </button>
          </div>
          {isUpdatePermissionDenied && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-800">
                  Tambahkan izin update check-in di Firestore Rules:
                </span>
                <button
                  type="button"
                  onClick={handleCopyUpdateRule}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 rounded text-slate-700 hover:text-slate-900"
                >
                  {copiedUpdateRule ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Rules</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-2.5 bg-slate-900 text-slate-100 rounded text-[11px] font-mono overflow-x-auto">
                {updateRuleSnippet}
              </pre>
              <a
                href={rulesConsoleUrl}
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-3.5 w-11 text-right font-mono">#</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onSort('__checkin__')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900"
                  >
                    <span>Check-In</span>
                    {renderSortIcon('__checkin__')}
                  </button>
                </th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onSort('__code__')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900"
                  >
                    <span>Kode</span>
                    {renderSortIcon('__code__')}
                  </button>
                </th>
                <th className="py-2.5 px-3.5 whitespace-nowrap min-w-[230px]">
                  <button
                    type="button"
                    onClick={() => onSort('__name__')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900"
                  >
                    <span>Tamu &amp; Pengikut / Yang Bersama</span>
                    {renderSortIcon('__name__')}
                  </button>
                </th>
                <th className="py-2.5 px-3.5 whitespace-nowrap min-w-[180px]">
                  <button
                    type="button"
                    onClick={() => onSort('__seats__')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900"
                  >
                    <span>Nomor Kursi</span>
                    {renderSortIcon('__seats__')}
                  </button>
                </th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">
                  <span>Aksi</span>
                </th>
                <th className="py-2.5 px-3.5 whitespace-nowrap text-right">
                  <button
                    type="button"
                    onClick={() => onSort('__pax__')}
                    className="inline-flex items-center justify-end gap-1.5 hover:text-slate-900"
                  >
                    <span>Pax</span>
                    {renderSortIcon('__pax__')}
                  </button>
                </th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onSort('__rsvp__')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900"
                  >
                    <span>Status RSVP</span>
                    {renderSortIcon('__rsvp__')}
                  </button>
                </th>
                {displayFields.map((field) => (
                  <th
                    key={field.key}
                    className={`py-2.5 px-3.5 whitespace-nowrap ${
                      field.isNumeric ? 'text-right' : 'text-left'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSort(field.key)}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900"
                    >
                      <span>{field.label}</span>
                      {renderSortIcon(field.key)}
                    </button>
                  </th>
                ))}
                <th className="py-2.5 px-3.5 whitespace-nowrap text-right font-mono">
                  <button
                    type="button"
                    onClick={() => onSort('__id__')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900"
                  >
                    <span>ID Dokumen</span>
                    {renderSortIcon('__id__')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {rows.map((row, idx) => {
                const statusLabel =
                  row.rsvpStatus === 'confirmed'
                    ? 'Hadir'
                    : row.rsvpStatus === 'declined'
                    ? 'Tidak Hadir'
                    : 'Belum Konfirmasi';
                const statusColor =
                  row.rsvpStatus === 'confirmed'
                    ? 'text-emerald-700'
                    : row.rsvpStatus === 'declined'
                    ? 'text-red-600'
                    : 'text-amber-600';
                const codeMeta = getRegistrationCodeMeta(row.id, row.raw);
                const partySeats = extractGuestPartyAndSeats(row);
                const seatDiag = seatDiagnosticsMap?.get(row.id);
                const isUpdating = updatingId === row.id;

                return (
                  <tr
                    key={row.id}
                    onClick={() => onSelectGuest(row)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors align-top"
                  >
                    <td className="py-3 px-3.5 text-right text-xs font-mono text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => handleRowCheckIn(e, row)}
                        disabled={Boolean(updatingId)}
                        title={
                          row.checkedIn
                            ? `Sudah hadir${row.checkedInAtText ? ` (${row.checkedInAtText})` : ''} · Klik untuk batalkan`
                            : 'Centang tamu hadir'
                        }
                        className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          row.checkedIn
                            ? 'text-emerald-700 hover:text-emerald-900'
                            : 'text-slate-500 hover:text-slate-900'
                        } disabled:opacity-50`}
                      >
                        {isUpdating ? (
                          <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                        ) : row.checkedIn ? (
                          <CheckSquare className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span>{row.checkedIn ? 'Hadir' : 'Belum'}</span>
                      </button>
                    </td>
                    <td className="py-3 px-3.5 font-mono tabular-nums whitespace-nowrap">
                      <div className="text-xs font-semibold text-slate-900">
                        {codeMeta.digits6}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {codeMeta.prefix6}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 min-w-[230px] max-w-[340px]">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-slate-900 text-sm leading-snug">
                          {row.displayName}
                        </span>
                        {seatDiag && (
                          <span
                            className={`text-[11px] font-semibold whitespace-nowrap ${
                              seatDiag.tier === 'vip'
                                ? 'text-amber-700'
                                : seatDiag.tier === 'panitia'
                                ? 'text-teal-700'
                                : 'text-slate-400 font-medium'
                            }`}
                          >
                            {seatDiag.tier === 'vip'
                              ? 'VIP'
                              : seatDiag.tier === 'panitia'
                              ? 'Panitia'
                              : 'Tamu Biasa'}
                          </span>
                        )}
                      </div>
                      {partySeats.companions.length > 0 ? (
                        <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                          <div className="text-[11px] font-medium text-slate-400">
                            Bersama ({partySeats.companions.length}):
                          </div>
                          {partySeats.companions.map((comp, cIdx) => (
                            <div
                              key={`${comp}-${cIdx}`}
                              className="flex items-baseline gap-1.5 leading-snug text-slate-700"
                            >
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                                {cIdx + 1}.
                              </span>
                              <span className="break-words">{comp}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        row.paxCount > 1 && (
                          <div className="mt-1 text-xs text-slate-400">
                            {row.paxCount} peserta (tanpa nama pengikut)
                          </div>
                        )
                      )}
                    </td>
                    <td className="py-3 px-3.5 min-w-[180px] max-w-[280px]">
                      {partySeats.seats.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            {partySeats.seats.map((seat, sIdx) => (
                              <span
                                key={`${seat}-${sIdx}`}
                                className="inline-block px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-xs font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap"
                              >
                                {seat}
                              </span>
                            ))}
                          </div>
                          {seatDiag && seatDiag.hasAnyDuplicateOrConflict && (
                            <div className="space-y-0.5 text-[11px] leading-snug">
                              {seatDiag.conflictSeats.map((cs) => (
                                <div
                                  key={cs.canonicalKey}
                                  className="text-red-700 font-medium"
                                >
                                  Bentrok {cs.canonicalKey}
                                  {cs.otherGuestNames.length > 0
                                    ? ` dengan ${cs.otherGuestNames.join(', ')}`
                                    : cs.seatUidMismatch
                                    ? ' (UID beda di seats)'
                                    : ''}
                                </div>
                              ))}
                              {seatDiag.duplicateIdGroups.map((dg) => (
                                <div
                                  key={dg.canonicalKey}
                                  className="text-amber-800 font-medium font-mono"
                                >
                                  ID dobel: {dg.rawIds.join(' + ')}
                                </div>
                              ))}
                              {seatDiag.exceedsMaxSeats && (
                                <div className="text-amber-800 font-medium font-mono">
                                  {seatDiag.rawSeatIds.length} ID ({seatDiag.canonicalKeys.length} posisi) · batas {Math.max(1, row.paxCount)} pax
                                </div>
                              )}
                            </div>
                          )}
                          {seatDiag &&
                            !seatDiag.hasConflict &&
                            seatDiag.hasRsvpOnly && (
                              <div className="text-[11px] text-amber-700 font-mono">
                                Belum tercatat di seats ({seatDiag.rsvpOnlyKeys.length})
                              </div>
                            )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditSeats(row);
                          }}
                          title="Edit nomor kursi tamu ini"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Armchair className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          <span>Edit Kursi</span>
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteGuest(row);
                            }}
                            title="Hapus tamu dan lepaskan kursi"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 hover:text-red-800 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {row.paxCount}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <span className={`font-medium ${statusColor}`}>
                        {statusLabel}
                      </span>
                      {row.rawStatusLabel &&
                        row.rawStatusLabel.toLowerCase() !==
                          statusLabel.toLowerCase() && (
                          <span className="text-xs text-slate-400 ml-1.5">
                            · {row.rawStatusLabel}
                          </span>
                        )}
                    </td>
                    {displayFields.map((field) => {
                      const value = row.flatFields[field.key];
                      return (
                        <td
                          key={field.key}
                          className={`py-3 px-3.5 max-w-[240px] truncate ${
                            field.isNumeric || field.isDateLike
                              ? 'font-mono tabular-nums text-slate-700'
                              : 'text-slate-700'
                          } ${field.isNumeric ? 'text-right' : 'text-left'}`}
                          title={value}
                        >
                          {value || <span className="text-slate-300">—</span>}
                        </td>
                      );
                    })}
                    <td className="py-3 px-3.5 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap max-w-[130px] truncate">
                      {row.id}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
