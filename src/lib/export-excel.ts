import * as XLSX from 'xlsx';
import {
  DashboardSummary,
  NormalizedGuestRow,
  SchemaFieldInfo,
} from '../types/guest';
import { computeSummary } from './schema-adapter';
import { getRegistrationCodeMeta } from './registration-code';

function statusToIndonesian(status: NormalizedGuestRow['rsvpStatus']): string {
  switch (status) {
    case 'confirmed':
      return 'Terdaftar';
    case 'declined':
      return 'Tidak Hadir';
    case 'pending':
      return 'Belum Konfirmasi';
  }
}

export function buildExportMatrix(
  rows: NormalizedGuestRow[],
  columns: SchemaFieldInfo[],
  includeSummary = true
): {
  headers: string[];
  dataRows: (string | number)[][];
  summaryRows: (string | number)[][];
  summary: DashboardSummary;
} {
  const headers = [
    'No',
    'Document ID',
    'Kode 6-Digit (UID)',
    'Status Check-In',
    'Waktu Check-In',
    'Status RSVP',
    'Jumlah Pax',
    ...columns.map((c) => c.label),
  ];

  const dataRows = rows.map((row, index) => {
    const codeMeta = getRegistrationCodeMeta(row.id, row.raw);
    return [
      index + 1,
      row.id,
      codeMeta.digits6,
      row.checkedIn ? 'Hadir (Check-In)' : 'Belum Hadir',
      row.checkedInAtText || '',
      statusToIndonesian(row.rsvpStatus),
      row.paxCount,
      ...columns.map((col) => row.flatFields[col.key] ?? ''),
    ];
  });

  const summary = computeSummary(rows);
  const summaryRows: (string | number)[][] = includeSummary
    ? [
        ['Ringkasan Daftar Tamu Undangan'],
        ['Tanggal Ekspor', new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeStyle: 'short' }).format(new Date())],
        [],
        ['Metrik', 'Nilai'],
        ['Total Undangan / Tamu', summary.totalGuests],
        ['Sudah Hadir (Check-In)', summary.checkedInGuests],
        ['Total Pax Sudah Hadir', summary.checkedInPax],
        ['Belum Check-In', summary.notCheckedInGuests],
        ['Total Estimasi Pax Keseluruhan', summary.totalPaxAll],
      ]
    : [];

  return { headers, dataRows, summaryRows, summary };
}

export function exportGuestsToExcel(
  rows: NormalizedGuestRow[],
  columns: SchemaFieldInfo[],
  collectionPath: string
): string {
  const { headers, dataRows, summaryRows } = buildExportMatrix(
    rows,
    columns,
    true
  );

  const wb = XLSX.utils.book_new();

  // Sheet 1: Daftar Tamu
  const guestAoA = [headers, ...dataRows];
  const guestSheet = XLSX.utils.aoa_to_sheet(guestAoA);

  // Auto-fit column widths based on cell content length
  guestSheet['!cols'] = headers.map((header, colIdx) => {
    let maxLen = header.length;
    for (const r of dataRows) {
      const cellStr = String(r[colIdx] ?? '');
      if (cellStr.length > maxLen) {
        maxLen = cellStr.length;
      }
    }
    return { wch: Math.min(Math.max(maxLen + 4, 10), 48) };
  });

  XLSX.utils.book_append_sheet(wb, guestSheet, 'Daftar Tamu');

  // Sheet 2: Ringkasan
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 34 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Ringkasan');

  const safeCollection = collectionPath
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'tamu';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `daftar-tamu-${safeCollection}-${dateStamp}.xlsx`;

  XLSX.writeFile(wb, fileName);
  return fileName;
}
