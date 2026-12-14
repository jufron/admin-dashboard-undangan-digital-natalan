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
    raw.kodeManual,
    raw.kode_manual,
    raw.kodeUnik,
    raw.shortCode,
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

function collectJsonPrimitives(obj: Record<string, unknown>, out: Set<string>, depth = 0) {
  if (depth > 2) return;
  for (const val of Object.values(obj)) {
    if (typeof val === 'string' || typeof val === 'number') {
      const s = String(val).trim();
      if (s) out.add(s);
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      collectJsonPrimitives(val as Record<string, unknown>, out, depth + 1);
    }
  }
}

export function extractScanTokens(scannedText: string): string[] {
  const trimmed = scannedText.trim();
  if (!trimmed) return [];

  const baseTokens = new Set<string>([trimmed]);

  // 1. JSON payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        collectJsonPrimitives(parsed as Record<string, unknown>, baseTokens);
      }
    } catch {
      // Not valid JSON
    }
  }

  // 2. URL query params, hash, or trailing path segments
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?') || trimmed.includes('#')) {
    try {
      const url = new URL(
        /^https?:\/\//i.test(trimmed)
          ? trimmed
          : `https://placeholder.local/${trimmed.replace(/^\/+/, '')}`
      );
      url.searchParams.forEach((value) => {
        const v = value.trim();
        if (v) baseTokens.add(v);
      });
      if (url.hash) {
        const cleanHash = url.hash.replace(/^#/, '').trim();
        if (cleanHash) {
          baseTokens.add(cleanHash);
          if (cleanHash.includes('=')) {
            const hashParams = new URLSearchParams(cleanHash);
            hashParams.forEach((value) => {
              const v = value.trim();
              if (v) baseTokens.add(v);
            });
          }
        }
      }
      const pathSegs = url.pathname.split('/').filter(Boolean);
      for (const seg of pathSegs.slice(-2)) {
        if (seg.trim().length >= 4) {
          baseTokens.add(seg.trim());
        }
      }
    } catch {
      // Ignore malformed URL
    }
  }

  // 3. Expand prefixed / formatted tokens (e.g. "NTL26-JAMESX", "Kode: 563222")
  const expanded = new Set<string>(baseTokens);
  for (const token of baseTokens) {
    // Split on colon (e.g. "Kode Registrasi: NTL26-PBXC5D")
    if (token.includes(':')) {
      const parts = token.split(':').map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        if (p.length >= 4) expanded.add(p);
      }
    }

    // Split on hyphen/underscore (e.g. "NTL26-PBXC5D" -> "PBXC5D")
    if (token.includes('-') || token.includes('_')) {
      const segs = token.split(/[-_]+/).map((p) => p.trim()).filter(Boolean);
      const last = segs[segs.length - 1];
      if (last && last.length >= 5) {
        expanded.add(last);
      }
      for (const seg of segs) {
        if (seg.length >= 6) expanded.add(seg);
      }
    }

    // Split whitespace tokens (e.g. "J A M E S X" or "Kode 563222")
    const compactSpaces = token.replace(/\s+/g, '');
    if (compactSpaces.length === 6 && token.includes(' ')) {
      expanded.add(compactSpaces);
    }
    for (const word of token.split(/\s+/)) {
      const w = word.trim();
      if (w.length >= 5) expanded.add(w);
    }
  }

  return Array.from(expanded);
}

function buildNameCodeFallback(displayName: string): string {
  const letters = displayName.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!letters) return '';
  return (letters + 'XXXXXX').slice(0, 6);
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
    nameCode6: buildNameCodeFallback(row.displayName),
    firstWordCode6: buildNameCodeFallback(row.displayName.split(/\s+/)[0] || ''),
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
    const exactExplicit = metas.find(({ meta }) => {
      if (!meta.explicitCode) return false;
      const expUpper = meta.explicitCode.toUpperCase();
      if (expUpper === upper) return true;
      const expSuffix = expUpper.split(/[-_]+/).pop();
      return Boolean(expSuffix && expSuffix === upper);
    });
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

    // 4. 6-character codes (table digits6, UID prefix6, UID suffix6, hash6)
    if (clean.length === 6) {
      const digitsMatch = metas.find(({ meta }) => meta.digits6 === clean);
      if (digitsMatch) {
        return {
          guest: digitsMatch.row,
          matchedBy: 'Kode Tabel (6 Digit)',
          normalizedQuery: clean,
        };
      }

      const prefixMatch = metas.find(({ meta }) => meta.prefix6 === upper);
      if (prefixMatch) {
        return {
          guest: prefixMatch.row,
          matchedBy: 'Kode UID (6 Karakter Awal)',
          normalizedQuery: clean,
        };
      }

      const suffixMatch = metas.find(({ meta }) => meta.suffix6 === upper);
      if (suffixMatch) {
        return {
          guest: suffixMatch.row,
          matchedBy: 'Kode UID (6 Karakter Akhir)',
          normalizedQuery: clean,
        };
      }

      if (/^\d{6}$/.test(clean)) {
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

    // 5. Unique partial UID / ID match (>= 5 chars)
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

    // 6. Unique 6-char name-derived code fallback (e.g. "JAMESX" -> "James")
    if (clean.length === 6 && /^[A-Z0-9]{6}$/.test(upper)) {
      const nameCodeMatches = metas.filter(
        ({ nameCode6, firstWordCode6 }) =>
          nameCode6 === upper || firstWordCode6 === upper
      );
      if (nameCodeMatches.length === 1) {
        return {
          guest: nameCodeMatches[0].row,
          matchedBy: 'Kode Nama Registrasi',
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

export function searchGuestsByCodeOrName(
  rows: NormalizedGuestRow[],
  queryText: string,
  limit = 12
): NormalizedGuestRow[] {
  const q = queryText.trim().toLowerCase();
  if (!q) {
    return rows.slice(0, limit);
  }
  const cleanTokens = extractScanTokens(queryText).map((t) => t.toLowerCase());
  return rows
    .filter((row) => {
      if (row.searchBlob.includes(q)) return true;
      return cleanTokens.some((tok) => tok.length >= 3 && row.searchBlob.includes(tok));
    })
    .slice(0, limit);
}
