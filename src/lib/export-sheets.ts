import { NormalizedGuestRow, SchemaFieldInfo } from '../types/guest';
import { buildExportMatrix } from './export-excel';

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: { sheetId: number; title: string }[];
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  return trimmed;
}

function toColumnLetter(colCount: number): string {
  let n = colCount;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || 'A';
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      errBody?.error?.message ||
      `Gagal membaca metadata spreadsheet (${res.status}). Pastikan ID valid dan akun Anda memiliki akses.`;
    throw new Error(msg);
  }

  const data = await res.json();
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Spreadsheet',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}`,
    sheets: (data.sheets || []).map(
      (s: { properties: { sheetId: number; title: string } }) => ({
        sheetId: s.properties.sheetId,
        title: s.properties.title,
      })
    ),
  };
}

export async function createGuestSpreadsheet(
  title: string,
  rows: NormalizedGuestRow[],
  columns: SchemaFieldInfo[],
  accessToken: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string }> {
  const { headers, dataRows, summaryRows } = buildExportMatrix(
    rows,
    columns,
    true
  );

  // 1. Create the new spreadsheet with two explicit sheets
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: title.trim() || 'Daftar Tamu Undangan',
      },
      sheets: [
        { properties: { title: 'Daftar Tamu', gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: 'Ringkasan' } },
      ],
    }),
  });

  if (!createRes.ok) {
    const errBody = await createRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        `Gagal membuat Google Spreadsheet baru (${createRes.status}).`
    );
  }

  const created = await createRes.json();
  const spreadsheetId = created.spreadsheetId as string;
  const spreadsheetUrl =
    (created.spreadsheetUrl as string) ||
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;

  // 2. Populate both tabs via batchUpdate
  const guestValues = [headers, ...dataRows];
  const lastCol = toColumnLetter(headers.length);
  const guestRange = `'Daftar Tamu'!A1:${lastCol}${guestValues.length}`;
  const summaryRange = `'Ringkasan'!A1:B${summaryRows.length}`;

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: guestRange, values: guestValues },
          { range: summaryRange, values: summaryRows },
        ],
      }),
    }
  );

  if (!updateRes.ok) {
    const errBody = await updateRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        `Spreadsheet dibuat, tetapi gagal mengisi data (${updateRes.status}).`
    );
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: created.properties?.title || title,
  };
}

export async function updateExistingSpreadsheet(
  spreadsheetId: string,
  sheetTitle: string,
  rows: NormalizedGuestRow[],
  columns: SchemaFieldInfo[],
  accessToken: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; updatedRows: number }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const { headers, dataRows } = buildExportMatrix(rows, columns, false);
  const values = [headers, ...dataRows];
  const escapedTab = `'${sheetTitle.replace(/'/g, "''")}'`;

  // 1. Clear existing range in the chosen sheet tab
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(escapedTab)}:clear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!clearRes.ok) {
    const errBody = await clearRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        `Gagal membersihkan tab "${sheetTitle}" (${clearRes.status}).`
    );
  }

  // 2. Write fresh headers + rows
  const lastCol = toColumnLetter(headers.length);
  const targetRange = `${escapedTab}!A1:${lastCol}${values.length}`;

  const putRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(targetRange)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: targetRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  if (!putRes.ok) {
    const errBody = await putRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        `Gagal menulis data ke tab "${sheetTitle}" (${putRes.status}).`
    );
  }

  return {
    spreadsheetId: cleanId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${cleanId}`,
    updatedRows: dataRows.length,
  };
}
