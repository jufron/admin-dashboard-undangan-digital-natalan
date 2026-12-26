import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Armchair,
  BarChart3,
  Download,
  Eye,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AnalyticsBlockFilter,
  AnalyticsBucket,
  AnalyticsCheckInFilter,
  AnalyticsFilterState,
  AnalyticsMetricMode,
  AnalyticsTierFilter,
  AuditIssueDatum,
  BlockOccupancyDatum,
  buildAnalyticsSnapshot,
  normalizeInvitationSource,
  TimelineDatum,
} from '../lib/analytics';
import { exportAnalyticsToExcel } from '../lib/export-analytics';
import { getRegistrationCodeMeta } from '../lib/registration-code';
import {
  GuestSeatDiagnostic,
  SeatTrackingIndex,
  VenueSeatSlot,
} from '../lib/seat-layout';
import {
  FirestoreErrorInfo,
  LockRecord,
  NormalizedGuestRow,
  SeatRecord,
} from '../types/guest';

interface AnalyticsViewProps {
  rows: NormalizedGuestRow[];
  trackingIndex: SeatTrackingIndex;
  diagnosticsMap: Map<string, GuestSeatDiagnostic>;
  orphanLocks: LockRecord[];
  occupiedSeats: SeatRecord[];
  seatsError: FirestoreErrorInfo | null;
  loading: boolean;
  collectionPath: string;
  onSelectGuest: (guest: NormalizedGuestRow) => void;
  onEditSeats: (guest: NormalizedGuestRow) => void;
  onExportFeedback?: (message: string) => void;
}

type DrillDownState =
  | {
      kind: 'guests';
      title: string;
      subtitle: string;
      guestIds: string[];
    }
  | {
      kind: 'orphan-seats';
      title: string;
      subtitle: string;
      seats: VenueSeatSlot[];
    }
  | {
      kind: 'orphan-locks';
      title: string;
      subtitle: string;
      locks: LockRecord[];
    };

const TIER_LABEL: Record<string, string> = {
  reguler: 'Tamu Biasa',
  vip: 'VIP',
  panitia: 'Panitia & Pengisi',
};

const BLOCK_COLOR_LEGEND = [
  { label: 'Terisi Cocok', color: '#047857' },
  { label: 'Perlu Cek / Bentrok', color: '#DC2626' },
  { label: 'Cadangan VIP/Panitia', color: '#D97706' },
  { label: 'Tersedia Umum', color: '#E2E8F0' },
];

function formatNumber(n: number): string {
  return n.toLocaleString('id-ID');
}

function formatPct(n: number): string {
  return `${n.toLocaleString('id-ID', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  })}%`;
}

function getTierFilterLabel(value: AnalyticsTierFilter): string {
  if (value === 'reguler') return 'Tamu Biasa';
  if (value === 'vip') return 'VIP';
  if (value === 'panitia') return 'Panitia & Pengisi';
  return 'Semua Kategori';
}

function getBlockFilterLabel(value: AnalyticsBlockFilter): string {
  if (value === 'none') return 'Tanpa Kursi';
  if (value === 'all') return 'Semua Blok';
  return `Blok ${value}`;
}

function getCheckInFilterLabel(value: AnalyticsCheckInFilter): string {
  if (value === 'checked-in') return 'Sudah Hadir';
  if (value === 'not-checked-in') return 'Belum Check-In';
  if (value === 'declined') return 'Tidak Hadir';
  return 'Semua Status';
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  rows,
  trackingIndex,
  diagnosticsMap,
  orphanLocks,
  occupiedSeats,
  seatsError,
  loading,
  collectionPath,
  onSelectGuest,
  onEditSeats,
  onExportFeedback,
}) => {
  const [filters, setFilters] = useState<AnalyticsFilterState>({
    metricMode: 'guests',
    tierFilter: 'all',
    blockFilter: 'all',
    checkInFilter: 'all',
  });
  const [drillDown, setDrillDown] = useState<DrillDownState | null>(null);
  const [drawerQuery, setDrawerQuery] = useState('');

  const snapshot = useMemo(
    () =>
      buildAnalyticsSnapshot(
        rows,
        trackingIndex,
        diagnosticsMap,
        orphanLocks,
        occupiedSeats,
        filters
      ),
    [rows, trackingIndex, diagnosticsMap, orphanLocks, occupiedSeats, filters]
  );

  const rowMap = useMemo(() => {
    const map = new Map<string, NormalizedGuestRow>();
    for (const row of rows) map.set(row.id, row);
    return map;
  }, [rows]);

  const metricUnit = filters.metricMode === 'pax' ? 'pax' : 'data';
  const metricTitle =
    filters.metricMode === 'pax' ? 'Jumlah Orang (Pax)' : 'Jumlah Data';

  const hasActiveFilter =
    filters.tierFilter !== 'all' ||
    filters.blockFilter !== 'all' ||
    filters.checkInFilter !== 'all';

  const handleResetFilters = () => {
    setFilters((prev) => ({
      ...prev,
      tierFilter: 'all',
      blockFilter: 'all',
      checkInFilter: 'all',
    }));
  };

  const openGuestDrillDown = (
    title: string,
    subtitle: string,
    guestIds: string[]
  ) => {
    setDrawerQuery('');
    setDrillDown({
      kind: 'guests',
      title,
      subtitle,
      guestIds,
    });
  };

  const openAuditDrillDown = (issue: AuditIssueDatum) => {
    setDrawerQuery('');
    if (issue.kind === 'orphan-seats') {
      setDrillDown({
        kind: 'orphan-seats',
        title: issue.label,
        subtitle: issue.description,
        seats: issue.orphanSeats,
      });
      return;
    }
    if (issue.kind === 'orphan-locks') {
      setDrillDown({
        kind: 'orphan-locks',
        title: issue.label,
        subtitle: issue.description,
        locks: issue.orphanLocks,
      });
      return;
    }
    setDrillDown({
      kind: 'guests',
      title: issue.label,
      subtitle: issue.description,
      guestIds: issue.guestIds,
    });
  };

  const openBlockDrillDown = (block: BlockOccupancyDatum) => {
    openGuestDrillDown(
      block.fullLabel,
      `${formatNumber(block.occupiedTotal)} dari ${formatNumber(
        block.totalSeats
      )} kursi terisi (${formatPct(block.occupancyPct)}) · Menampilkan tamu sesuai filter aktif.`,
      block.guestIds
    );
  };

  const openTimelineDrillDown = (item: TimelineDatum) => {
    openGuestDrillDown(
      `Pendaftaran ${item.dateLabel}`,
      `${formatNumber(item.dailyGuests)} data (${formatNumber(
        item.dailyPax
      )} pax) masuk pada tanggal ini.`,
      item.guestIds
    );
  };

  const openMatrixDrillDown = (
    rowId: string,
    rowLabel: string,
    columnKind:
      | 'all'
      | 'checked-in'
      | 'not-checked-in'
      | 'declined'
      | 'Teman'
      | 'Keluarga'
      | 'Gereja'
      | 'Sosmed'
      | 'Lainnya / Tidak Diisi'
  ) => {
    const matchedIds = snapshot.filteredRows
      .filter((r) => {
        const tier = diagnosticsMap.get(r.id)?.tier ?? 'reguler';
        if (rowId !== 'total' && tier !== rowId) return false;
        if (columnKind === 'all') return true;
        if (columnKind === 'checked-in') return r.checkedIn;
        if (columnKind === 'not-checked-in')
          return !r.checkedIn && r.rsvpStatus !== 'declined';
        if (columnKind === 'declined')
          return !r.checkedIn && r.rsvpStatus === 'declined';
        return normalizeInvitationSource(r) === columnKind;
      })
      .map((r) => r.id);

    const colLabel =
      columnKind === 'all'
        ? 'Semua'
        : columnKind === 'checked-in'
        ? 'Sudah Hadir'
        : columnKind === 'not-checked-in'
        ? 'Belum Check-In'
        : columnKind === 'declined'
        ? 'Tidak Hadir'
        : columnKind;

    openGuestDrillDown(
      `${rowLabel} · ${colLabel}`,
      `Irisan matriks silang (${formatNumber(matchedIds.length)} data ditemukan).`,
      matchedIds
    );
  };

  const handleExportExcel = () => {
    const fileName = exportAnalyticsToExcel(snapshot, filters, collectionPath);
    onExportFeedback?.(`Laporan analitik ${fileName} berhasil diunduh.`);
  };

  const handlePrint = () => {
    window.print();
  };

  const filteredDrawerGuests = useMemo(() => {
    if (!drillDown || drillDown.kind !== 'guests') return [];
    const q = drawerQuery.trim().toLowerCase();
    return drillDown.guestIds
      .map((id) => rowMap.get(id))
      .filter((item): item is NormalizedGuestRow => Boolean(item))
      .filter((guest) => {
        if (!q) return true;
        const diag = diagnosticsMap.get(guest.id);
        const blob = diag
          ? `${guest.searchBlob} ${diag.seatSearchText}`
          : guest.searchBlob;
        return blob.includes(q);
      });
  }, [drillDown, drawerQuery, rowMap, diagnosticsMap]);

  const filteredDrawerSeats = useMemo(() => {
    if (!drillDown || drillDown.kind !== 'orphan-seats') return [];
    const q = drawerQuery.trim().toLowerCase();
    if (!q) return drillDown.seats;
    return drillDown.seats.filter(
      (s) =>
        s.displayLabel.toLowerCase().includes(q) ||
        s.key.toLowerCase().includes(q) ||
        s.rawSeatLabels.some((lbl) => lbl.toLowerCase().includes(q)) ||
        s.seatRecords.some(
          (sr) =>
            sr.id.toLowerCase().includes(q) ||
            (sr.guestName ?? '').toLowerCase().includes(q) ||
            sr.uid.toLowerCase().includes(q)
        )
    );
  }, [drillDown, drawerQuery]);

  const filteredDrawerLocks = useMemo(() => {
    if (!drillDown || drillDown.kind !== 'orphan-locks') return [];
    const q = drawerQuery.trim().toLowerCase();
    if (!q) return drillDown.locks;
    return drillDown.locks.filter(
      (l) =>
        l.collectionName.toLowerCase().includes(q) ||
        l.id.toLowerCase().includes(q) ||
        l.uid.toLowerCase().includes(q)
    );
  }, [drillDown, drawerQuery]);

  const printDateText = useMemo(
    () =>
      new Intl.DateTimeFormat('id-ID', {
        dateStyle: 'full',
        timeStyle: 'short',
      }).format(new Date()),
    []
  );

  const attendanceChartData = useMemo(
    () => snapshot.attendance.filter((b) => b.value > 0),
    [snapshot.attendance]
  );

  const categoryChartData = useMemo(
    () => snapshot.categories.filter((b) => b.value > 0),
    [snapshot.categories]
  );

  const totalMetricDisplay =
    filters.metricMode === 'pax'
      ? snapshot.kpis.totalPax
      : snapshot.kpis.totalGuests;

  const checkedInMetricDisplay =
    filters.metricMode === 'pax'
      ? snapshot.kpis.checkedInPax
      : snapshot.kpis.checkedInGuests;

  const hasAuditIssues = snapshot.kpis.auditTotalIssues > 0;

  if (loading && rows.length === 0) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-14 bg-white border border-slate-200 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 bg-white border border-slate-200 rounded-xl"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-80 bg-white border border-slate-200 rounded-xl" />
          <div className="h-80 bg-white border border-slate-200 rounded-xl" />
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5 analytics-print-root">
      {/* Print-Only Summary Header */}
      <div className="hidden print:block border-b border-slate-300 pb-4 mb-4">
        <h2 className="text-xl font-semibold text-slate-900">
          Laporan Pusat Analitik Undangan
        </h2>
        <div className="mt-1 text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
          <span>
            Koleksi: <strong className="font-mono">{collectionPath}</strong>
          </span>
          <span>Dicetak: {printDateText}</span>
          <span>Satuan: {metricTitle}</span>
          <span>
            Filter: {getTierFilterLabel(filters.tierFilter)} ·{' '}
            {getBlockFilterLabel(filters.blockFilter)} ·{' '}
            {getCheckInFilterLabel(filters.checkInFilter)}
          </span>
        </div>
      </div>

      {/* Subtle Seats Warning if read failed */}
      {seatsError && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            Pembacaan koleksi <span className="font-mono">seats</span> gagal (
            {seatsError.error}). Okupansi dan audit silang sementara hanya
            berdasarkan dokumen <span className="font-mono">{collectionPath}</span>.
          </div>
        </div>
      )}

      {/* Cross-Filter & Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col gap-3 print:hidden">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Metric Mode + Category Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200/80"
              role="group"
              aria-label="Pilih satuan hitung analitik"
            >
              {(
                [
                  { id: 'guests', label: 'Jumlah Data' },
                  { id: 'pax', label: 'Jumlah Orang (Pax)' },
                ] as { id: AnalyticsMetricMode; label: string }[]
              ).map((opt) => {
                const active = filters.metricMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({ ...prev, metricMode: opt.id }))
                    }
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div
              className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200/80 overflow-x-auto max-w-full"
              role="group"
              aria-label="Filter kategori tamu"
            >
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'reguler', label: 'Tamu Biasa' },
                  { id: 'panitia', label: 'Panitia' },
                  { id: 'vip', label: 'VIP' },
                ] as { id: AnalyticsTierFilter; label: string }[]
              ).map((tab) => {
                const active = filters.tierFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({ ...prev, tierFilter: tab.id }))
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Export Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor Excel</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Laporan</span>
            </button>
          </div>
        </div>

        {/* Second Toolbar Row: Selects & Info */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={String(filters.blockFilter)}
              onChange={(e) => {
                const v = e.target.value;
                setFilters((prev) => ({
                  ...prev,
                  blockFilter:
                    v === 'all' || v === 'none'
                      ? v
                      : (Number(v) as 1 | 2 | 3 | 4),
                }));
              }}
              aria-label="Filter blok kursi"
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-slate-900/15 whitespace-nowrap shrink-0 ${
                filters.blockFilter !== 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              <option value="all">Blok Kursi: Semua</option>
              <option value="1">Blok 1 · Kiri</option>
              <option value="2">Blok 2 · Kiri Tengah</option>
              <option value="3">Blok 3 · Kanan Tengah</option>
              <option value="4">Blok 4 · Kanan Pojok</option>
              <option value="none">Tanpa Nomor Kursi</option>
            </select>

            <select
              value={filters.checkInFilter}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  checkInFilter: e.target.value as AnalyticsCheckInFilter,
                }))
              }
              aria-label="Filter status kehadiran"
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-slate-900/15 whitespace-nowrap shrink-0 ${
                filters.checkInFilter !== 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              <option value="all">Status Hadir: Semua</option>
              <option value="checked-in">Sudah Hadir</option>
              <option value="not-checked-in">Belum Check-In</option>
              <option value="declined">Tidak Hadir</option>
            </select>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>
              Mode baca-saja · Menampilkan{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {formatNumber(snapshot.kpis.totalGuests)}
              </strong>{' '}
              data (
              <strong className="font-mono text-slate-900 tabular-nums">
                {formatNumber(snapshot.kpis.totalPax)}
              </strong>{' '}
              pax) · Klik diagram untuk rincian
            </span>
          </div>
        </div>
      </div>

      {/* Empty Filter State */}
      {snapshot.kpis.totalGuests === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <div className="mx-auto w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-slate-900">
            Tidak ada data yang cocok dengan filter aktif
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Coba ubah kategori tamu, blok kursi, atau status kehadiran untuk
            melihat kembali seluruh diagram analitik.
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 4-Column KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 analytics-break-avoid">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Total Terdaftar
                </span>
                <Users className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
              <div>
                <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums tracking-tight">
                  {formatNumber(totalMetricDisplay)}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  {filters.metricMode === 'pax'
                    ? `${formatNumber(snapshot.kpis.totalGuests)} pendaftaran · Rata-rata ${snapshot.kpis.avgPaxPerGuest.toLocaleString('id-ID')} pax`
                    : `${formatNumber(snapshot.kpis.totalPax)} total orang (pax) · Rata-rata ${snapshot.kpis.avgPaxPerGuest.toLocaleString('id-ID')} pax`}
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Rasio Check-In
                </span>
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              </div>
              <div>
                <div className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums tracking-tight">
                  {formatPct(snapshot.kpis.checkInPct)}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  {formatNumber(checkedInMetricDisplay)} dari{' '}
                  {formatNumber(totalMetricDisplay)} {metricUnit} sudah hadir
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Okupansi Venue
                </span>
                <Armchair className="w-4 h-4 text-teal-700 shrink-0" />
              </div>
              <div>
                <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums tracking-tight">
                  {formatNumber(snapshot.kpis.venueOccupiedTotal)}
                  <span className="text-base font-normal text-slate-400">
                    /{formatNumber(snapshot.kpis.venueTotalCapacity)}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  {formatPct(snapshot.kpis.venueOccupancyPct)} terpakai ·{' '}
                  {formatNumber(snapshot.kpis.venueAvailableGeneral)} kursi umum
                  tersedia
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const firstIssue = snapshot.auditIssues.find((a) => a.count > 0);
                if (firstIssue) openAuditDrillDown(firstIssue);
              }}
              className="bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 flex flex-col justify-between gap-2 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Temuan Audit
                </span>
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    hasAuditIssues ? 'text-amber-600' : 'text-emerald-700'
                  }`}
                />
              </div>
              <div>
                <div
                  className={`text-2xl font-semibold font-mono tabular-nums tracking-tight ${
                    hasAuditIssues ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatNumber(snapshot.kpis.auditTotalIssues)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {hasAuditIssues
                    ? 'Perlu dicek manual · Klik untuk rincian'
                    : 'Tidak ada duplikat atau selisih kursi'}
                </div>
              </div>
            </button>
          </div>

          {/* Row 1: Kehadiran & Kategori Tamu */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Kehadiran & Check-In Donut */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 analytics-break-avoid">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Kehadiran &amp; Check-In
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Proporsi status kehadiran berdasarkan {metricTitle.toLowerCase()}.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                  {formatNumber(totalMetricDisplay)} {metricUnit}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4">
                <div className="sm:col-span-6 h-[220px] min-w-0 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={attendanceChartData}
                        dataKey="value"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={88}
                        paddingAngle={2}
                        strokeWidth={0}
                        onClick={(_data, index) => {
                          const entry = attendanceChartData[index];
                          if (!entry) return;
                          openGuestDrillDown(
                            entry.label,
                            `${formatNumber(entry.guestCount)} data · ${formatNumber(
                              entry.paxCount
                            )} pax (${formatPct(entry.percent)}).`,
                            entry.guestIds
                          );
                        }}
                        className="cursor-pointer outline-none"
                      >
                        {attendanceChartData.map((entry) => (
                          <Cell key={entry.id} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<BucketTooltip metricUnit={metricUnit} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
                      {formatPct(snapshot.kpis.checkInPct)}
                    </span>
                    <span className="text-[11px] text-slate-500">Hadir</span>
                  </div>
                </div>

                <div className="sm:col-span-6 space-y-2">
                  {snapshot.attendance.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        openGuestDrillDown(
                          item.label,
                          `${formatNumber(item.guestCount)} data · ${formatNumber(
                            item.paxCount
                          )} pax (${formatPct(item.percent)}).`,
                          item.guestIds
                        )
                      }
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-100 hover:border-slate-200 hover:bg-slate-50 transition-colors text-left"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-xs font-medium text-slate-700 truncate">
                          {item.label}
                        </span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="text-xs font-semibold font-mono text-slate-900 tabular-nums block">
                          {formatNumber(item.value)}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums block">
                          {formatPct(item.percent)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Kategori Tamu Donut */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 analytics-break-avoid">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Kategori Tamu
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Distribusi Tamu Biasa, VIP, dan Panitia &amp; Pengisi.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                  {formatNumber(totalMetricDisplay)} {metricUnit}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4">
                <div className="sm:col-span-6 h-[220px] min-w-0 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryChartData}
                        dataKey="value"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={88}
                        paddingAngle={2}
                        strokeWidth={0}
                        onClick={(_data, index) => {
                          const entry = categoryChartData[index];
                          if (!entry) return;
                          openGuestDrillDown(
                            `Kategori: ${entry.label}`,
                            `${formatNumber(entry.guestCount)} data · ${formatNumber(
                              entry.paxCount
                            )} pax (${formatPct(entry.percent)}).`,
                            entry.guestIds
                          );
                        }}
                        className="cursor-pointer outline-none"
                      >
                        {categoryChartData.map((entry) => (
                          <Cell key={entry.id} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<BucketTooltip metricUnit={metricUnit} />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
                      {formatNumber(totalMetricDisplay)}
                    </span>
                    <span className="text-[11px] text-slate-500 uppercase">
                      {metricUnit}
                    </span>
                  </div>
                </div>

                <div className="sm:col-span-6 space-y-2">
                  {snapshot.categories.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        openGuestDrillDown(
                          `Kategori: ${item.label}`,
                          `${formatNumber(item.guestCount)} data · ${formatNumber(
                            item.paxCount
                          )} pax (${formatPct(item.percent)}).`,
                          item.guestIds
                        )
                      }
                      className="w-full flex items-start justify-between gap-2 px-3 py-2 rounded-lg border border-slate-100 hover:border-slate-200 hover:bg-slate-50 transition-colors text-left"
                    >
                      <div className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="text-xs font-medium text-slate-700 truncate">
                            {item.label}
                          </span>
                        </span>
                        {item.extraNote && (
                          <span className="text-[11px] text-slate-400 mt-0.5 block pl-4.5">
                            {item.extraNote}
                          </span>
                        )}
                      </div>
                      <span className="text-right shrink-0">
                        <span className="text-xs font-semibold font-mono text-slate-900 tabular-nums block">
                          {formatNumber(item.value)}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums block">
                          {formatPct(item.percent)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Row 2: Kapasitas & Okupansi 4 Blok Kursi (Full Width) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 analytics-break-avoid">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Kapasitas &amp; Okupansi 4 Blok Kursi
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbandingan kursi terisi, bentrok/perlu cek, cadangan VIP/Panitia, dan sisa kursi umum di seluruh venue (300 kursi).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
                {BLOCK_COLOR_LEGEND.map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="h-[260px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={snapshot.blockOccupancy}
                  margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                  barSize={48}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#F1F5F9"
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    content={<BlockTooltip />}
                  />
                  <Bar
                    dataKey="matched"
                    name="Terisi Cocok"
                    stackId="a"
                    fill="#047857"
                    className="cursor-pointer"
                    onClick={(data) =>
                      openBlockDrillDown(data.payload as BlockOccupancyDatum)
                    }
                  />
                  <Bar
                    dataKey="needsCheck"
                    name="Perlu Cek / Bentrok"
                    stackId="a"
                    fill="#DC2626"
                    className="cursor-pointer"
                    onClick={(data) =>
                      openBlockDrillDown(data.payload as BlockOccupancyDatum)
                    }
                  />
                  <Bar
                    dataKey="reservedEmpty"
                    name="Cadangan VIP/Panitia"
                    stackId="a"
                    fill="#D97706"
                    className="cursor-pointer"
                    onClick={(data) =>
                      openBlockDrillDown(data.payload as BlockOccupancyDatum)
                    }
                  />
                  <Bar
                    dataKey="availableGeneral"
                    name="Tersedia Umum"
                    stackId="a"
                    fill="#E2E8F0"
                    radius={[6, 6, 0, 0]}
                    className="cursor-pointer"
                    onClick={(data) =>
                      openBlockDrillDown(data.payload as BlockOccupancyDatum)
                    }
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Per-Block Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
              {snapshot.blockOccupancy.map((blk) => (
                <button
                  key={blk.block}
                  type="button"
                  onClick={() => openBlockDrillDown(blk)}
                  className="text-left p-3 rounded-lg border border-slate-200/90 hover:border-slate-300 hover:bg-slate-50 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {blk.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {formatPct(blk.occupancyPct)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">{blk.subtitle}</div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
                    <div
                      className="h-full bg-emerald-700"
                      style={{
                        width: `${(blk.matched / Math.max(1, blk.totalSeats)) * 100}%`,
                      }}
                    />
                    <div
                      className="h-full bg-red-600"
                      style={{
                        width: `${(blk.needsCheck / Math.max(1, blk.totalSeats)) * 100}%`,
                      }}
                    />
                    <div
                      className="h-full bg-amber-500"
                      style={{
                        width: `${(blk.reservedEmpty / Math.max(1, blk.totalSeats)) * 100}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums font-mono">
                    <span>
                      {blk.occupiedTotal}/{blk.totalSeats} terisi
                    </span>
                    <span>{blk.availableGeneral} umum sisa</span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Row 3: Sumber Undangan & Ukuran Rombongan */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Sumber Undangan */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 analytics-break-avoid">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Sumber Undangan
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Asal undangan tamu (Teman, Keluarga, Gereja, Sosmed, dan lainnya).
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                  {metricTitle}
                </span>
              </div>

              <div className="h-[240px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={snapshot.sources}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                    barSize={24}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke="#F1F5F9"
                    />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={130}
                      tick={{ fontSize: 12, fill: '#334155' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      content={<BucketTooltip metricUnit={metricUnit} />}
                    />
                    <Bar
                      dataKey="value"
                      radius={[0, 6, 6, 0]}
                      className="cursor-pointer"
                      onClick={(data) => {
                        const bucket = data.payload as AnalyticsBucket;
                        if (!bucket) return;
                        openGuestDrillDown(
                          `Sumber: ${bucket.label}`,
                          `${formatNumber(bucket.guestCount)} data · ${formatNumber(
                            bucket.paxCount
                          )} pax (${formatPct(bucket.percent)}).`,
                          bucket.guestIds
                        );
                      }}
                    >
                      {snapshot.sources.map((entry) => (
                        <Cell key={entry.id} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Ukuran Rombongan */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 analytics-break-avoid">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Distribusi Ukuran Rombongan
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Rata-rata{' '}
                    <span className="font-mono font-medium text-slate-900 tabular-nums">
                      {snapshot.kpis.avgPaxPerGuest.toLocaleString('id-ID')}
                    </span>{' '}
                    orang per pendaftaran.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                  {metricTitle}
                </span>
              </div>

              <div className="h-[240px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={snapshot.partySizes}
                    margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                    barSize={44}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#F1F5F9"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#334155' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      content={<BucketTooltip metricUnit={metricUnit} />}
                    />
                    <Bar
                      dataKey="value"
                      radius={[6, 6, 0, 0]}
                      className="cursor-pointer"
                      onClick={(data) => {
                        const bucket = data.payload as AnalyticsBucket;
                        if (!bucket) return;
                        openGuestDrillDown(
                          `Rombongan: ${bucket.label}`,
                          `${formatNumber(bucket.guestCount)} data · ${formatNumber(
                            bucket.paxCount
                          )} pax (${formatPct(bucket.percent)}).`,
                          bucket.guestIds
                        );
                      }}
                    >
                      {snapshot.partySizes.map((entry) => (
                        <Cell key={entry.id} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Row 4: Tren Waktu Pendaftaran (Full Width) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 analytics-break-avoid">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Tren Waktu Pendaftaran
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Jumlah pendaftaran harian (batang) dan total kumulatif (garis) berdasarkan {metricTitle.toLowerCase()}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                {snapshot.peakDay && (
                  <span className="tabular-nums">
                    Hari tersibuk:{' '}
                    <strong className="text-slate-900">
                      {snapshot.peakDay.dateLabel}
                    </strong>{' '}
                    (
                    <span className="font-mono">
                      {formatNumber(snapshot.peakDay.dailyValue)} {metricUnit}
                    </span>
                    )
                  </span>
                )}
                {snapshot.undatedGuestIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      openGuestDrillDown(
                        'Tanpa Tanggal Daftar',
                        'Dokumen tamu yang tidak memiliki field waktu pendaftaran (createdAt / timestamp).',
                        snapshot.undatedGuestIds
                      )
                    }
                    className="text-amber-700 hover:text-amber-900 underline underline-offset-2 tabular-nums"
                  >
                    {formatNumber(snapshot.undatedGuestIds.length)} tanpa tanggal
                  </button>
                )}
              </div>
            </div>

            {snapshot.timeline.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                Belum ada dokumen dengan informasi tanggal pendaftaran (<span className="font-mono">createdAt</span> / <span className="font-mono">timestamp</span>) pada filter ini.
              </div>
            ) : (
              <div className="h-[280px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={snapshot.timeline}
                    margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#F1F5F9"
                    />
                    <XAxis
                      dataKey="dateLabel"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 11, fill: '#0F766E' }}
                      axisLine={false}
                      tickLine={false}
                      width={42}
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      content={<TimelineTooltip metricUnit={metricUnit} />}
                    />
                    <Area
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumulativeValue"
                      name="Kumulatif"
                      fill="#CCFBF1"
                      fillOpacity={0.55}
                      stroke="none"
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="dailyValue"
                      name="Harian"
                      fill="#0F172A"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                      className="cursor-pointer"
                      onClick={(data) => {
                        const item = data.payload as TimelineDatum;
                        if (item) openTimelineDrillDown(item);
                      }}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumulativeValue"
                      name="Kumulatif"
                      stroke="#0F766E"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#0F766E', strokeWidth: 0 }}
                      activeDot={{
                        r: 5,
                        fill: '#0F766E',
                        onClick: (_e: unknown, payload: unknown) => {
                          const p = payload as { payload?: TimelineDatum };
                          if (p?.payload) openTimelineDrillDown(p.payload);
                        },
                      }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Row 5: Audit Kualitas Data & Matriks Silang */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Audit Kualitas Data (Read-Only) */}
            <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 analytics-break-avoid">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Audit Kualitas Data (Baca-Saja)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Deteksi duplikat, bentrok, dan selisih tanpa mengubah dokumen Firestore.
                  </p>
                </div>
                <span
                  className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                    hasAuditIssues ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatNumber(snapshot.kpis.auditTotalIssues)} temuan
                </span>
              </div>

              <div className="h-[220px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={snapshot.auditIssues}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                    barSize={18}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke="#F1F5F9"
                    />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={136}
                      tick={{ fontSize: 11, fill: '#334155' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      content={<AuditTooltip />}
                    />
                    <Bar
                      dataKey="count"
                      radius={[0, 5, 5, 0]}
                      className="cursor-pointer"
                      onClick={(data) => {
                        const issue = data.payload as AuditIssueDatum;
                        if (issue) openAuditDrillDown(issue);
                      }}
                    >
                      {snapshot.auditIssues.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={entry.count > 0 ? entry.color : '#E2E8F0'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                {snapshot.auditIssues.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => openAuditDrillDown(issue)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md hover:bg-slate-50 transition-colors text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{
                          backgroundColor:
                            issue.count > 0 ? issue.color : '#CBD5E1',
                        }}
                      />
                      <span className="text-xs text-slate-700 truncate">
                        {issue.label}
                      </span>
                    </span>
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${
                        issue.count > 0 ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {formatNumber(issue.count)}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* Matriks Silang */}
            <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 analytics-break-avoid">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Matriks Silang Kategori × Kehadiran &amp; Sumber
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Angka dalam satuan {metricTitle.toLowerCase()}. Klik angka untuk membuka daftar tamu terkait.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full text-xs border-collapse min-w-[640px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 text-left font-medium">
                        Kategori
                      </th>
                      <th className="py-2 px-2 text-right font-medium">Total</th>
                      <th className="py-2 px-2 text-right font-medium text-emerald-700">
                        Hadir
                      </th>
                      <th className="py-2 px-2 text-right font-medium text-amber-700">
                        Belum
                      </th>
                      <th className="py-2 px-2 text-right font-medium text-red-700">
                        Tidak
                      </th>
                      <th className="py-2 px-2 text-right font-medium border-r border-slate-100">
                        % Hadir
                      </th>
                      <th className="py-2 px-2 text-right font-medium">Teman</th>
                      <th className="py-2 px-2 text-right font-medium">
                        Keluarga
                      </th>
                      <th className="py-2 px-2 text-right font-medium">
                        Gereja
                      </th>
                      <th className="py-2 px-2 text-right font-medium">
                        Sosmed
                      </th>
                      <th className="py-2 pl-2 text-right font-medium">
                        Lainnya
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.crossMatrix.map((row) => {
                      const isTotal = row.id === 'total';
                      const cellBtn = (
                        val: number,
                        colKey: Parameters<typeof openMatrixDrillDown>[2],
                        extraClass = ''
                      ) => (
                        <button
                          type="button"
                          disabled={val === 0}
                          onClick={() =>
                            openMatrixDrillDown(row.id, row.label, colKey)
                          }
                          className={`font-mono tabular-nums transition-colors ${
                            val > 0
                              ? `hover:underline cursor-pointer ${extraClass}`
                              : 'text-slate-300 cursor-default'
                          }`}
                        >
                          {formatNumber(val)}
                        </button>
                      );

                      return (
                        <tr
                          key={row.id}
                          className={
                            isTotal
                              ? 'bg-slate-50 font-semibold text-slate-900 border-t border-slate-200'
                              : 'hover:bg-slate-50/70 text-slate-700'
                          }
                        >
                          <td className="py-2.5 pr-3 whitespace-nowrap font-medium text-slate-900">
                            {row.label}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(row.total, 'all', 'text-slate-900')}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(
                              row.checkedIn,
                              'checked-in',
                              'text-emerald-700'
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(
                              row.notCheckedIn,
                              'not-checked-in',
                              'text-amber-700'
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(row.declined, 'declined', 'text-red-700')}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 border-r border-slate-100">
                            {formatPct(row.checkInPct)}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(row.teman, 'Teman')}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(row.keluarga, 'Keluarga')}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(row.gereja, 'Gereja')}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            {cellBtn(row.sosmed, 'Sosmed')}
                          </td>
                          <td className="py-2.5 pl-2 text-right">
                            {cellBtn(row.lainnya, 'Lainnya / Tidak Diisi')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-auto pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Catatan: VIP &amp; Panitia tanpa nomor kursi tetap dihitung dalam
                  total dan terpantau pada diagram Kategori Tamu.
                </span>
                <span className="font-mono tabular-nums">
                  {formatNumber(snapshot.kpis.unseatedVipCount)} VIP ·{' '}
                  {formatNumber(snapshot.kpis.unseatedPanitiaCount)} Panitia
                  tanpa kursi
                </span>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Right-Side Drill-Down Drawer */}
      {drillDown && (
        <div className="fixed inset-0 z-40 flex justify-end print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setDrillDown(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 truncate">
                  {drillDown.title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {drillDown.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrillDown(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md shrink-0"
                aria-label="Tutup panel rincian"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-100">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={drawerQuery}
                  onChange={(e) => setDrawerQuery(e.target.value)}
                  placeholder="Cari di dalam daftar rincian..."
                  className="w-full pl-8 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                />
                {drawerQuery && (
                  <button
                    type="button"
                    onClick={() => setDrawerQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Bersihkan pencarian rincian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
              {drillDown.kind === 'guests' &&
                (filteredDrawerGuests.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Tidak ada tamu pada kategori ini.
                  </div>
                ) : (
                  filteredDrawerGuests.map((guest) => {
                    const meta = getRegistrationCodeMeta(guest.id, guest.raw);
                    const diag = diagnosticsMap.get(guest.id);
                    const tierText = TIER_LABEL[diag?.tier ?? 'reguler'] ?? 'Tamu Biasa';
                    const statusText = guest.checkedIn
                      ? 'Sudah Hadir'
                      : guest.rsvpStatus === 'declined'
                      ? 'Tidak Hadir'
                      : 'Belum Check-In';
                    const statusColor = guest.checkedIn
                      ? 'text-emerald-700'
                      : guest.rsvpStatus === 'declined'
                      ? 'text-red-700'
                      : 'text-amber-700';

                    return (
                      <div
                        key={guest.id}
                        className="p-3 rounded-lg border border-slate-200 bg-white space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {guest.displayName}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono text-slate-700">
                                {meta.digits6}
                              </span>
                              <span>·</span>
                              <span>{tierText}</span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                {guest.paxCount} pax
                              </span>
                              <span>·</span>
                              <span className={`font-medium ${statusColor}`}>
                                {statusText}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-500">
                          Kursi:{' '}
                          <span className="font-mono text-slate-700">
                            {diag && diag.rawSeatIds.length > 0
                              ? diag.rawSeatIds.join(', ')
                              : 'Belum ada kursi'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onSelectGuest(guest)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Detail</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditSeats(guest)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors"
                          >
                            <Armchair className="w-3 h-3" />
                            <span>Edit Kursi</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                ))}

              {drillDown.kind === 'orphan-seats' &&
                (filteredDrawerSeats.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Tidak ada kursi yatim pada koleksi <span className="font-mono">seats</span>.
                  </div>
                ) : (
                  filteredDrawerSeats.map((slot) => (
                    <div
                      key={slot.key}
                      className="p-3 rounded-lg border border-slate-200 bg-white space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {slot.displayLabel}
                        </span>
                        <span className="font-mono text-[11px] text-red-700">
                          {slot.key}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {slot.syncNote}
                      </div>
                      {slot.seatRecords.map((sr) => (
                        <div
                          key={sr.id}
                          className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-100 rounded px-2 py-1"
                        >
                          seats/{sr.id} · UID: {sr.uid || '-'} · Nama:{' '}
                          {sr.guestName || '-'}
                        </div>
                      ))}
                    </div>
                  ))
                ))}

              {drillDown.kind === 'orphan-locks' &&
                (filteredDrawerLocks.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Tidak ada kunci duplikat yatim yang ditemukan.
                  </div>
                ) : (
                  filteredDrawerLocks.map((lock) => (
                    <div
                      key={`${lock.collectionName}/${lock.id}`}
                      className="p-3 rounded-lg border border-slate-200 bg-white space-y-1 text-xs"
                    >
                      <div className="font-mono font-medium text-slate-900 break-all">
                        {lock.collectionName}/{lock.id}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 break-all">
                        UID pemilik lama: {lock.uid || '(kosong)'}
                      </div>
                    </div>
                  ))
                ))}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 text-[11px] text-slate-500 flex items-center justify-between gap-2">
              <span>Panel baca-saja (perubahan hanya lewat tombol manual)</span>
              <span className="font-mono tabular-nums">
                {drillDown.kind === 'guests'
                  ? `${formatNumber(filteredDrawerGuests.length)} data`
                  : drillDown.kind === 'orphan-seats'
                  ? `${formatNumber(filteredDrawerSeats.length)} kursi`
                  : `${formatNumber(filteredDrawerLocks.length)} kunci`}
              </span>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

/* ---------- Custom Tooltips ---------- */

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  payload?: unknown;
}

const BucketTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
  metricUnit: string;
}> = ({ active, payload, metricUnit }) => {
  if (!active || !payload || payload.length === 0) return null;
  const bucket = payload[0].payload as AnalyticsBucket | undefined;
  if (!bucket) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-sm text-xs space-y-1">
      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
        <span
          className="w-2 h-2 rounded-sm shrink-0"
          style={{ backgroundColor: bucket.color }}
        />
        <span>{bucket.label}</span>
      </div>
      <div className="font-mono tabular-nums text-slate-700">
        {formatNumber(bucket.value)} {metricUnit} ({formatPct(bucket.percent)})
      </div>
      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
        {formatNumber(bucket.guestCount)} data · {formatNumber(bucket.paxCount)}{' '}
        pax
      </div>
    </div>
  );
};

const BlockTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const blk = payload[0].payload as BlockOccupancyDatum | undefined;
  if (!blk) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-sm text-xs space-y-1.5 min-w-[180px]">
      <div className="font-semibold text-slate-900">{blk.fullLabel}</div>
      <div className="space-y-0.5 text-[11px] font-mono tabular-nums">
        <div className="flex justify-between gap-4 text-emerald-700">
          <span>Terisi Cocok</span>
          <span>{formatNumber(blk.matched)}</span>
        </div>
        <div className="flex justify-between gap-4 text-red-700">
          <span>Perlu Cek / Bentrok</span>
          <span>{formatNumber(blk.needsCheck)}</span>
        </div>
        <div className="flex justify-between gap-4 text-amber-700">
          <span>Cadangan VIP/Panitia</span>
          <span>{formatNumber(blk.reservedEmpty)}</span>
        </div>
        <div className="flex justify-between gap-4 text-slate-500">
          <span>Tersedia Umum</span>
          <span>{formatNumber(blk.availableGeneral)}</span>
        </div>
      </div>
      <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-600 font-mono tabular-nums flex justify-between gap-4">
        <span>Okupansi</span>
        <span className="font-semibold text-slate-900">
          {blk.occupiedTotal}/{blk.totalSeats} ({formatPct(blk.occupancyPct)})
        </span>
      </div>
    </div>
  );
};

const TimelineTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
  metricUnit: string;
}> = ({ active, payload, metricUnit }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload as TimelineDatum | undefined;
  if (!item) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-sm text-xs space-y-1">
      <div className="font-semibold text-slate-900">{item.dateLabel}</div>
      <div className="text-[11px] font-mono tabular-nums space-y-0.5">
        <div className="flex justify-between gap-4 text-slate-700">
          <span>Masuk harian</span>
          <span>
            {formatNumber(item.dailyValue)} {metricUnit}
          </span>
        </div>
        <div className="flex justify-between gap-4 text-teal-700 font-semibold">
          <span>Kumulatif</span>
          <span>
            {formatNumber(item.cumulativeValue)} {metricUnit}
          </span>
        </div>
        <div className="text-slate-400 pt-0.5">
          Harian: {item.dailyGuests} data · {item.dailyPax} pax
        </div>
      </div>
    </div>
  );
};

const AuditTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const issue = payload[0].payload as AuditIssueDatum | undefined;
  if (!issue) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-sm text-xs space-y-1 max-w-[240px]">
      <div className="font-semibold text-slate-900 flex items-center justify-between gap-3">
        <span>{issue.label}</span>
        <span className="font-mono tabular-nums">{formatNumber(issue.count)}</span>
      </div>
      <div className="text-[11px] text-slate-500 leading-relaxed">
        {issue.description}
      </div>
    </div>
  );
};
