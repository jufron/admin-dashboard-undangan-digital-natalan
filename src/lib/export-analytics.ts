import * as XLSX from 'xlsx';
import { AnalyticsFilterState, AnalyticsSnapshot } from './analytics';

function filterSummaryText(filters: AnalyticsFilterState): string {
  const parts: string[] = [];
  parts.push(filters.metricMode === 'pax' ? 'Satuan: Pax (Orang)' : 'Satuan: Jumlah Data');
  parts.push(
    filters.tierFilter === 'all'
      ? 'Kategori: Semua'
      : `Kategori: ${
          filters.tierFilter === 'reguler'
            ? 'Tamu Biasa'
            : filters.tierFilter === 'vip'
            ? 'VIP'
            : 'Panitia'
        }`
  );
  parts.push(
    filters.blockFilter === 'all'
      ? 'Blok: Semua'
      : filters.blockFilter === 'none'
      ? 'Blok: Tanpa Kursi'
      : `Blok: Blok ${filters.blockFilter}`
  );
  parts.push(
    filters.checkInFilter === 'all'
      ? 'Status Hadir: Semua'
      : `Status Hadir: ${
          filters.checkInFilter === 'checked-in'
            ? 'Sudah Hadir'
            : filters.checkInFilter === 'not-checked-in'
            ? 'Belum Check-In'
            : 'Tidak Hadir'
        }`
  );
  return parts.join(' · ');
}

export function exportAnalyticsToExcel(
  snapshot: AnalyticsSnapshot,
  filters: AnalyticsFilterState,
  collectionPath: string
): string {
  const wb = XLSX.utils.book_new();
  const timestamp = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(new Date());

  // 1. Ringkasan KPI
  const kpiAoA: (string | number)[][] = [
    ['Laporan Pusat Analitik Undangan'],
    ['Koleksi Sumber', collectionPath],
    ['Waktu Ekspor', timestamp],
    ['Filter Aktif', filterSummaryText(filters)],
    [],
    ['Metrik', 'Nilai'],
    ['Total Pendaftaran (Data)', snapshot.kpis.totalGuests],
    ['Total Peserta (Pax)', snapshot.kpis.totalPax],
    ['Rata-rata Pax per Pendaftaran', snapshot.kpis.avgPaxPerGuest],
    ['Sudah Hadir (Data)', snapshot.kpis.checkedInGuests],
    ['Sudah Hadir (Pax)', snapshot.kpis.checkedInPax],
    ['Belum Check-In (Data)', snapshot.kpis.notCheckedInGuests],
    ['Belum Check-In (Pax)', snapshot.kpis.notCheckedInPax],
    ['Tidak Hadir (Data)', snapshot.kpis.declinedGuests],
    ['Rasio Check-In (%)', snapshot.kpis.checkInPct],
    ['Kapasitas Total Venue (Kursi)', snapshot.kpis.venueTotalCapacity],
    ['Total Terisi & Terdaftar (Kursi/Pax)', snapshot.kpis.venueOccupiedTotal],
    ['Okupansi Venue (%)', snapshot.kpis.venueOccupancyPct],
    ['Sisa Kursi Umum', snapshot.kpis.venueAvailableGeneral],
    ['Total Temuan Audit', snapshot.kpis.auditTotalIssues],
  ];
  const kpiSheet = XLSX.utils.aoa_to_sheet(kpiAoA);
  kpiSheet['!cols'] = [{ wch: 36 }, { wch: 46 }];
  XLSX.utils.book_append_sheet(wb, kpiSheet, 'Ringkasan KPI');

  // 2. Kehadiran & Kategori
  const breakdownAoA: (string | number)[][] = [
    ['Kehadiran & Check-In'],
    ['Status', 'Jumlah Data', 'Jumlah Pax', 'Persentase (%)'],
    ...snapshot.attendance.map((b) => [b.label, b.guestCount, b.paxCount, b.percent]),
    [],
    ['Kategori Tamu'],
    ['Kategori', 'Jumlah Data', 'Jumlah Pax', 'Persentase (%)', 'Catatan'],
    ...snapshot.categories.map((b) => [
      b.label,
      b.guestCount,
      b.paxCount,
      b.percent,
      b.extraNote ?? '',
    ]),
  ];
  const breakdownSheet = XLSX.utils.aoa_to_sheet(breakdownAoA);
  breakdownSheet['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, breakdownSheet, 'Kehadiran & Kategori');

  // 3. Okupansi 4 Blok
  const blockAoA: (string | number)[][] = [
    ['Blok', 'Kapasitas Total', 'Terisi Cocok', 'Perlu Cek / Bentrok', 'Cadangan VIP/Panitia Kosong', 'Tersedia Umum', 'Total Terisi', 'Okupansi (%)'],
    ...snapshot.blockOccupancy.map((b) => [
      b.fullLabel,
      b.totalSeats,
      b.matched,
      b.needsCheck,
      b.reservedEmpty,
      b.availableGeneral,
      b.occupiedTotal,
      b.occupancyPct,
    ]),
  ];
  const blockSheet = XLSX.utils.aoa_to_sheet(blockAoA);
  blockSheet['!cols'] = [
    { wch: 26 },
    { wch: 16 },
    { wch: 14 },
    { wch: 20 },
    { wch: 28 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, blockSheet, 'Okupansi 4 Blok');

  // 4. Sumber Undangan & Ukuran Rombongan
  const sourceAoA: (string | number)[][] = [
    ['Sumber Undangan'],
    ['Sumber', 'Jumlah Data', 'Jumlah Pax', 'Persentase (%)'],
    ...snapshot.sources.map((b) => [b.label, b.guestCount, b.paxCount, b.percent]),
    [],
    ['Ukuran Rombongan'],
    ['Ukuran', 'Jumlah Data', 'Jumlah Pax', 'Persentase (%)'],
    ...snapshot.partySizes.map((b) => [b.label, b.guestCount, b.paxCount, b.percent]),
  ];
  const sourceSheet = XLSX.utils.aoa_to_sheet(sourceAoA);
  sourceSheet['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, sourceSheet, 'Sumber & Rombongan');

  // 5. Tren Pendaftaran Harian
  const trendAoA: (string | number)[][] = [
    ['Tanggal', 'Label', 'Daftar Harian (Data)', 'Daftar Harian (Pax)', 'Kumulatif (Data)', 'Kumulatif (Pax)'],
    ...snapshot.timeline.map((t) => [
      t.dateKey,
      t.dateLabel,
      t.dailyGuests,
      t.dailyPax,
      t.cumulativeGuests,
      t.cumulativePax,
    ]),
  ];
  const trendSheet = XLSX.utils.aoa_to_sheet(trendAoA);
  trendSheet['!cols'] = [{ wch: 14 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, trendSheet, 'Tren Harian');

  // 6. Audit Kualitas & Matriks Silang
  const auditAoA: (string | number)[][] = [
    ['Audit Kualitas Data (Baca-Saja)'],
    ['Jenis Temuan', 'Jumlah', 'Keterangan'],
    ...snapshot.auditIssues.map((a) => [a.label, a.count, a.description]),
    [],
    [`Matriks Silang (${filters.metricMode === 'pax' ? 'Pax' : 'Jumlah Data'})`],
    ['Kategori', 'Total', 'Sudah Hadir', 'Belum Check-In', 'Tidak Hadir', '% Hadir', 'Teman', 'Keluarga', 'Gereja', 'Sosmed', 'Lainnya'],
    ...snapshot.crossMatrix.map((m) => [
      m.label,
      m.total,
      m.checkedIn,
      m.notCheckedIn,
      m.declined,
      m.checkInPct,
      m.teman,
      m.keluarga,
      m.gereja,
      m.sosmed,
      m.lainnya,
    ]),
  ];
  const auditSheet = XLSX.utils.aoa_to_sheet(auditAoA);
  auditSheet['!cols'] = [
    { wch: 24 },
    { wch: 12 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, auditSheet, 'Audit & Matriks');

  const safeCollection =
    collectionPath.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') ||
    'tamu';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `analitik-undangan-${safeCollection}-${dateStamp}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
