import { NormalizedGuestRow } from '../types/guest';

export interface RegistrationCodeMeta {
  uid: string;
  digits6: string;
  hash6: string;
  prefix6: string;
  suffix6: string;
  explicitCode: string | null;
}

function fnv1aSixDigits(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const num = (hash >>> 0) % 1_000_000;
  return String(num).padStart(6, '0');
}

function extractSixDigitsFromUid(uid: string): string {
  const onlyDigits = uid.replace(/\D/g, '');
  if (onlyDigits.length >= 6) {
    return onlyDigits.slice(0, 6);
  }
  const hashFallback = fnv1aSixDigits(uid);
  return (onlyDigits + hashFallback).slice(0, 6);
}

export function getRegistrationCodeMeta(
  docId: string,
  raw: Record<string, unknown>
): RegistrationCodeMeta {
  const uid =
    typeof raw.uid === 'string' && raw.uid.trim() ? raw.uid.trim() : docId;

  const explicitCandidates = [
    raw.kodeRegistrasi,
    raw.registrationCode,
    raw.kode_registrasi,
    raw.kode,
    raw.code,
  ];
  const explicitRaw = explicitCandidates.find(
    (v) => (typeof v === 'string' || typeof v === 'number') && String(v).trim()
  );

  return {
    uid,
    digits6: extractSixDigitsFromUid(uid),
    hash6: fnv1aSixDigits(uid),
    prefix6: uid.slice(0, 6).toUpperCase(),
    suffix6: uid.slice(-6).toUpperCase(),
    explicitCode: explicitRaw !== undefined ? String(explicitRaw).trim() : null,
  };
}

export function extractScanTokens(scannedText: string): string[] {
  const trimmed = scannedText.trim();
  if (!trimmed) return [];

  const tokens = new Set<string>([trimmed]);

  // Try parsing JSON payload if QR embeds JSON
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      for (const key of [
        'uid',
        'id',
        'docId',
        'kodeRegistrasi',
        'registrationCode',
        'kode',
        'code',
      ]) {
        const val = obj[key];
        if (typeof val === 'string' || typeof val === 'number') {
          const s = String(val).trim();
          if (s) tokens.add(s);
        }
      }
    } catch {
      // Not valid JSON
    }
  }

  // Try parsing URL query parameters or trailing path segment
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
    try {
      const url = new URL(
        trimmed.startsWith('http') ? trimmed : `https://placeholder.local/${trimmed}`
      );
      for (const param of ['uid', 'id', 'code', 'kode', 'kodeRegistrasi', 'reg']) {
        const val = url.searchParams.get(param);
        if (val && val.trim()) tokens.add(val.trim());
      }
      const lastSeg = url.pathname.split('/').filter(Boolean).pop();
      if (lastSeg && lastSeg.length >= 4) {
        tokens.add(lastSeg.trim());
      }
    } catch {
      // Ignore malformed URL
    }
  }

  return Array.from(tokens);
}

export function findGuestByRegistrationCode(
  rows: NormalizedGuestRow[],
  scannedInput: string
): {
  guest: NormalizedGuestRow | null;
  matchedBy: string | null;
  normalizedQuery: string;
} {
  const tokens = extractScanTokens(scannedInput);
  if (tokens.length === 0) {
    return { guest: null, matchedBy: null, normalizedQuery: '' };
  }

  const metas = rows.map((row) => ({
    row,
    meta: getRegistrationCodeMeta(row.id, row.raw),
  }));

  for (const token of tokens) {
    const clean = token.trim();
    const upper = clean.toUpperCase();

    // 1. Exact Document ID / UID match
    const exactUid = metas.find(
      ({ row, meta }) => row.id === clean || meta.uid === clean
    );
    if (exactUid) {
      return {
        guest: exactUid.row,
        matchedBy: 'UID Dokumen Penuh',
        normalizedQuery: clean,
      };
    }

    // 2. Explicit registration code field match
    const exactExplicit = metas.find(
      ({ meta }) =>
        meta.explicitCode && meta.explicitCode.toUpperCase() === upper
    );
    if (exactExplicit) {
      return {
        guest: exactExplicit.row,
        matchedBy: 'Kode Registrasi',
        normalizedQuery: clean,
      };
    }

    // 3. Case-insensitive UID match
    const ciUid = metas.find(
      ({ row, meta }) =>
        row.id.toUpperCase() === upper || meta.uid.toUpperCase() === upper
    );
    if (ciUid) {
      return {
        guest: ciUid.row,
        matchedBy: 'UID Dokumen',
        normalizedQuery: clean,
      };
    }

    // 4. 6-character prefix or suffix of UID
    if (clean.length === 6) {
      const prefixMatch = metas.find(({ meta }) => meta.prefix6 === upper);
      if (prefixMatch) {
        return {
          guest: prefixMatch.row,
          matchedBy: '6 Karakter Awal UID',
          normalizedQuery: clean,
        };
      }

      const suffixMatch = metas.find(({ meta }) => meta.suffix6 === upper);
      if (suffixMatch) {
        return {
          guest: suffixMatch.row,
          matchedBy: '6 Karakter Akhir UID',
          normalizedQuery: clean,
        };
      }

      // 5. 6 numeric digits extracted from UID or 6-digit hash
      if (/^\d{6}$/.test(clean)) {
        const digitsMatch = metas.find(({ meta }) => meta.digits6 === clean);
        if (digitsMatch) {
          return {
            guest: digitsMatch.row,
            matchedBy: '6 Digit Angka UID',
            normalizedQuery: clean,
          };
        }
        const hashMatch = metas.find(({ meta }) => meta.hash6 === clean);
        if (hashMatch) {
          return {
            guest: hashMatch.row,
            matchedBy: 'Kode 6 Digit Hash UID',
            normalizedQuery: clean,
          };
        }
      }
    }

    // 6. Unique partial UID / ID match (>= 5 chars)
    if (clean.length >= 5) {
      const partials = metas.filter(
        ({ row, meta }) =>
          row.id.toUpperCase().includes(upper) ||
          meta.uid.toUpperCase().includes(upper)
      );
      if (partials.length === 1) {
        return {
          guest: partials[0].row,
          matchedBy: 'Potongan UID Dokumen',
          normalizedQuery: clean,
        };
      }
    }
  }

  return {
    guest: null,
    matchedBy: null,
    normalizedQuery: tokens[tokens.length - 1] || scannedInput.trim(),
  };
}
