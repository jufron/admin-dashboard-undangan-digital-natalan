import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Keyboard,
  Loader2,
  QrCode,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { NormalizedGuestRow } from '../types/guest';
import {
  findGuestByRegistrationCode,
  getRegistrationCodeMeta,
  searchGuestsByCodeOrName,
} from '../lib/registration-code';
import { extractGuestPartyAndSeats } from '../lib/guest-details';
import { TARGET_PROJECT_ID } from '../lib/firebase';

interface QrCheckInModalProps {
  open: boolean;
  onClose: () => void;
  rows: NormalizedGuestRow[];
  databaseId: string;
  collectionPath: string;
  initialMode?: 'camera' | 'code';
  onSearchApplied: (queryText: string) => void;
  onToggleCheckIn: (guest: NormalizedGuestRow, nextCheckedIn: boolean) => Promise<void>;
}

const READER_ELEMENT_ID = 'qr-checkin-camera-reader';

export const QrCheckInModal: React.FC<QrCheckInModalProps> = ({
  open,
  onClose,
  rows,
  databaseId,
  collectionPath,
  initialMode = 'camera',
  onSearchApplied,
  onToggleCheckIn,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isScanningRef = useRef(false);

  const [mode, setMode] = useState<'camera' | 'code'>(initialMode);
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [scanningActive, setScanningActive] = useState(true);

  const [manualCode, setManualCode] = useState('');
  const [scannedRaw, setScannedRaw] = useState<string | null>(null);
  const [matchedGuestId, setMatchedGuestId] = useState<string | null>(null);
  const [matchedBy, setMatchedBy] = useState<string | null>(null);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);

  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [copiedRule, setCopiedRule] = useState(false);

  const liveGuest = useMemo(
    () => (matchedGuestId ? rows.find((r) => r.id === matchedGuestId) ?? null : null),
    [rows, matchedGuestId]
  );

  const liveSuggestions = useMemo(() => {
    if (liveGuest) return [];
    const queryForSuggestions = manualCode.trim() || notFoundCode || '';
    if (!queryForSuggestions && mode !== 'code') return [];
    return searchGuestsByCodeOrName(rows, queryForSuggestions, 10);
  }, [rows, manualCode, notFoundCode, mode, liveGuest]);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) return;
    try {
      if (isScanningRef.current) {
        await instance.stop();
        isScanningRef.current = false;
      }
      instance.clear();
    } catch {
      isScanningRef.current = false;
    }
  }, []);

  const selectGuestDirectly = useCallback(
    (guest: NormalizedGuestRow, sourceLabel: string) => {
      setWriteError(null);
      setScanningActive(false);
      void stopCamera();
      setMatchedGuestId(guest.id);
      setMatchedBy(sourceLabel);
      setNotFoundCode(null);
      const codeMeta = getRegistrationCodeMeta(guest.id, guest.raw);
      onSearchApplied(codeMeta.digits6);
    },
    [onSearchApplied, stopCamera]
  );

  const handleDecodedCode = useCallback(
    (decodedText: string) => {
      const cleaned = decodedText.trim();
      if (!cleaned) return;

      setScannedRaw(cleaned);
      setWriteError(null);
      setScanningActive(false);
      void stopCamera();

      const { guest, matchedBy: how, normalizedQuery } = findGuestByRegistrationCode(
        rows,
        cleaned
      );

      if (guest) {
        setMatchedGuestId(guest.id);
        setMatchedBy(how);
        setNotFoundCode(null);
        onSearchApplied(normalizedQuery);
      } else {
        setMatchedGuestId(null);
        setMatchedBy(null);
        setNotFoundCode(cleaned);
      }
    },
    [rows, onSearchApplied, stopCamera]
  );

  const handleDecodedRef = useRef(handleDecodedCode);
  useEffect(() => {
    handleDecodedRef.current = handleDecodedCode;
  }, [handleDecodedCode]);

  // Reset state whenever modal opens/closes
  useEffect(() => {
    if (!open) {
      void stopCamera();
      setScannedRaw(null);
      setMatchedGuestId(null);
      setMatchedBy(null);
      setNotFoundCode(null);
      setWriteError(null);
      setCameraError(null);
      setManualCode('');
      setScanningActive(true);
    } else {
      setMode(initialMode);
      setScanningActive(initialMode === 'camera');
    }
  }, [open, initialMode, stopCamera]);

  // Start camera only when modal is open, mode === 'camera', and scanningActive is true
  useEffect(() => {
    if (!open || mode !== 'camera' || !scanningActive) {
      void stopCamera();
      return;
    }

    let cancelled = false;

    async function initAndStartCamera() {
      setCameraError(null);
      setCameraStarting(true);

      try {
        const list = await Html5Qrcode.getCameras();
        if (cancelled) return;

        setCameras(list.map((c) => ({ id: c.id, label: c.label || 'Kamera' })));

        if (list.length === 0) {
          setCameraError(
            'Tidak ada kamera yang terdeteksi. Gunakan tab "Pakai Kode Tabel" atau ketik kode di bawah.'
          );
          setCameraStarting(false);
          return;
        }

        const preferred =
          selectedCameraId && list.some((c) => c.id === selectedCameraId)
            ? selectedCameraId
            : list.find((c) => /back|rear|environment|belakang/i.test(c.label))?.id ||
              list[0].id;

        if (!selectedCameraId) {
          setSelectedCameraId(preferred);
        }

        await stopCamera();
        if (cancelled) return;

        const instance = new Html5Qrcode(READER_ELEMENT_ID, { verbose: false });
        scannerRef.current = instance;

        await instance.start(
          preferred,
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            handleDecodedRef.current(decodedText);
          },
          () => {
            // Ignore per-frame decode misses
          }
        );

        if (cancelled) {
          await instance.stop().catch(() => {});
          instance.clear();
          return;
        }

        isScanningRef.current = true;
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('notallowed')
        ) {
          setCameraError(
            'Izin kamera ditolak browser. Gunakan tab "Pakai Kode Tabel" atau ketik kode dari tabel di bawah.'
          );
        } else {
          setCameraError(
            `Kamera tidak dapat dijalankan (${msg}). Gunakan tab "Pakai Kode Tabel" di atas.`
          );
        }
      } finally {
        if (!cancelled) {
          setCameraStarting(false);
        }
      }
    }

    void initAndStartCamera();

    return () => {
      cancelled = true;
      void stopCamera();
    };
  }, [open, mode, scanningActive, selectedCameraId, stopCamera]);

  if (!open) return null;

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleDecodedCode(manualCode);
  };

  const handleResumeScan = () => {
    setScannedRaw(null);
    setMatchedGuestId(null);
    setMatchedBy(null);
    setNotFoundCode(null);
    setWriteError(null);
    setManualCode('');
    setScanningActive(mode === 'camera');
  };

  const handleSwitchMode = (nextMode: 'camera' | 'code') => {
    setMode(nextMode);
    setMatchedGuestId(null);
    setMatchedBy(null);
    setNotFoundCode(null);
    setScannedRaw(null);
    setWriteError(null);
    setScanningActive(nextMode === 'camera');
  };

  const handleCheckInClick = async (nextCheckedIn: boolean) => {
    if (!liveGuest) return;
    setSavingCheckIn(true);
    setWriteError(null);
    try {
      await onToggleCheckIn(liveGuest, nextCheckedIn);
    } catch (err) {
      setWriteError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan status kehadiran ke Firestore.'
      );
    } finally {
      setSavingCheckIn(false);
    }
  };

  const isUpdatePermissionDenied =
    writeError?.toLowerCase().includes('permission') ||
    writeError?.toLowerCase().includes('insufficient');

  const rootCol = collectionPath.split('/').filter(Boolean)[0] || 'rsvps';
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

  const rulesConsoleUrl = `https://console.firebase.google.com/project/${TARGET_PROJECT_ID}/firestore/databases/${encodeURIComponent(
    databaseId
  )}/rules`;

  const handleCopyUpdateRule = async () => {
    try {
      await navigator.clipboard.writeText(updateRuleSnippet);
      setCopiedRule(true);
      setTimeout(() => setCopiedRule(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const guestCodeMeta = liveGuest
    ? getRegistrationCodeMeta(liveGuest.id, liveGuest.raw)
    : null;
  const partySeats = liveGuest ? extractGuestPartyAndSeats(liveGuest) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-slate-900 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Check-In Tamu &amp; Scan QR
              </h2>
              <p className="text-xs text-slate-500">
                Pindai QR atau ketik kode dari tabel untuk verifikasi hadir
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Tutup pemindai QR"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-3.5 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => handleSwitchMode('code')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'code'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5 shrink-0" />
              <span>Pakai Kode Tabel</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('camera')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'camera'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Scan Kamera QR</span>
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Camera Viewfinder */}
          {mode === 'camera' && scanningActive && (
            <div className="space-y-3">
              {cameras.length > 1 && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5" />
                    Pilih Kamera
                  </span>
                  <select
                    value={selectedCameraId}
                    onChange={(e) => setSelectedCameraId(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs text-slate-900 max-w-[240px]"
                  >
                    {cameras.map((cam) => (
                      <option key={cam.id} value={cam.id}>
                        {cam.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="relative bg-slate-950 rounded-xl overflow-hidden border border-slate-200 min-h-[240px] flex items-center justify-center">
                <div id={READER_ELEMENT_ID} className="w-full" />
                {cameraStarting && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Mengaktifkan kamera...</span>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 leading-relaxed">
                  {cameraError}
                </div>
              )}
            </div>
          )}

          {/* Code / Name Lookup Bar */}
          {!liveGuest && (
            <form onSubmit={handleManualLookup} className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-600">
                Masukkan kode dari tabel (6 digit / kode UID / nama tamu):
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={manualCode}
                    onChange={(e) => {
                      setManualCode(e.target.value);
                      if (notFoundCode) setNotFoundCode(null);
                    }}
                    placeholder="Contoh: 563222, PBXC5D, atau nama tamu..."
                    autoFocus={mode === 'code'}
                    className="w-full pl-8 pr-8 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                  />
                  {manualCode && (
                    <button
                      type="button"
                      onClick={() => setManualCode('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="Hapus kode"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Cari
                </button>
              </div>
            </form>
          )}

          {/* Not Found Notice (non-blocking, with scanned payload + quick fallback) */}
          {notFoundCode && !liveGuest && (
            <div className="border border-amber-200 rounded-xl p-3.5 space-y-2.5 bg-amber-50/70">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-amber-950">
                    Kode QR belum cocok otomatis
                  </div>
                  <div className="text-xs text-amber-900">
                    Hasil scan: <span className="font-mono break-all">{scannedRaw}</span>
                  </div>
                </div>
                {mode === 'camera' && (
                  <button
                    type="button"
                    onClick={handleResumeScan}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md hover:bg-slate-50 shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Scan Ulang</span>
                  </button>
                )}
              </div>
              <p className="text-xs text-amber-900">
                Silakan ketik kode 6 digit dari tabel atau pilih tamu langsung dari daftar di bawah:
              </p>
            </div>
          )}

          {/* Live Quick Match List (from table codes or search) */}
          {!liveGuest && liveSuggestions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500 flex items-center justify-between">
                <span>
                  {manualCode.trim()
                    ? `Kecocokan di tabel (${liveSuggestions.length})`
                    : `Daftar kode di tabel (${rows.length} tamu)`}
                </span>
                <span className="text-[11px] text-slate-400">
                  Klik tamu untuk verifikasi
                </span>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-[260px] overflow-y-auto bg-white">
                {liveSuggestions.map((item) => {
                  const meta = getRegistrationCodeMeta(item.id, item.raw);
                  const ps = extractGuestPartyAndSeats(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectGuestDirectly(item, 'Kode Tabel')}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900 tabular-nums shrink-0">
                            {meta.digits6}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">
                            {meta.prefix6}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {item.displayName}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                          {ps.seats.length > 0
                            ? `Kursi: ${ps.seats.join(', ')}`
                            : `${item.paxCount} pax`}
                          {ps.companions.length > 0
                            ? ` · Bersama: ${ps.companions.join(', ')}`
                            : ''}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 pt-0.5 ${
                          item.checkedIn ? 'text-emerald-700' : 'text-amber-600'
                        }`}
                      >
                        {item.checkedIn ? 'Hadir' : 'Belum'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Found Guest Verification Card */}
          {liveGuest && guestCodeMeta && partySeats && (
            <div className="border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 bg-white">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">
                    Cocok via {matchedBy} · Kode{' '}
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {guestCodeMeta.digits6}
                    </span>{' '}
                    <span className="font-mono text-slate-400">
                      ({guestCodeMeta.prefix6})
                    </span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 leading-snug mt-0.5 break-words">
                    {liveGuest.displayName}
                  </h3>
                  <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {liveGuest.flatFields.kategoriTamu && (
                      <span>{liveGuest.flatFields.kategoriTamu}</span>
                    )}
                    {liveGuest.flatFields.kategoriTamu &&
                      liveGuest.flatFields.sumberUndangan && (
                        <span aria-hidden="true">·</span>
                      )}
                    {liveGuest.flatFields.sumberUndangan && (
                      <span>{liveGuest.flatFields.sumberUndangan}</span>
                    )}
                    {liveGuest.flatFields.nomorHp && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {liveGuest.flatFields.nomorHp}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div
                  className={`text-xs font-semibold shrink-0 pt-0.5 ${
                    liveGuest.checkedIn ? 'text-emerald-700' : 'text-amber-600'
                  }`}
                >
                  {liveGuest.checkedIn ? 'Sudah Hadir' : 'Belum Hadir'}
                </div>
              </div>

              {/* Seat Numbers & Total Pax Highlight */}
              <div className="pt-3.5 border-t border-slate-200 flex items-start justify-between gap-4">
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      Nomor Kursi
                    </span>
                    {partySeats.seats.length > 0 && (
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        ({partySeats.seats.length} kursi)
                      </span>
                    )}
                  </div>
                  {partySeats.seats.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {partySeats.seats.map((seat, idx) => (
                        <span
                          key={`${seat}-${idx}`}
                          className="px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-md text-base font-mono font-bold text-slate-900 tabular-nums"
                        >
                          {seat}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-slate-500">
                      Nomor kursi belum ditentukan
                    </div>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <div className="text-xs font-medium text-slate-500">
                    Total Peserta
                  </div>
                  <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                    {liveGuest.paxCount}
                    <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                      org
                    </span>
                  </div>
                </div>
              </div>

              {/* Party / Companion / Follower Names */}
              <div className="pt-3.5 border-t border-slate-100 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    Tamu &amp; Pengikut / Yang Bersama
                  </span>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {partySeats.companions.length > 0
                      ? `1 + ${partySeats.companions.length} pengikut`
                      : 'Tamu utama'}
                  </span>
                </div>

                <ol className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/70">
                  {partySeats.partyMembers.map((member, index) => (
                    <li
                      key={`${member.name}-${index}`}
                      className="px-3 py-2 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                          {index + 1}.
                        </span>
                        <span
                          className={`break-words ${
                            member.isPrimary
                              ? 'font-semibold text-slate-900'
                              : 'font-medium text-slate-800'
                          }`}
                        >
                          {member.name}
                        </span>
                        {member.isPrimary && (
                          <span className="text-xs text-slate-400 shrink-0">
                            · Utama
                          </span>
                        )}
                      </div>
                      {member.assignedSeat && (
                        <span className="font-mono text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded px-2 py-0.5 tabular-nums shrink-0">
                          {member.assignedSeat}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>

                {partySeats.companions.length === 0 && liveGuest.paxCount > 1 && (
                  <p className="text-xs text-slate-500">
                    Tercatat {liveGuest.paxCount} peserta, belum ada nama pengikut yang diisi.
                  </p>
                )}
              </div>

              {liveGuest.checkedIn && liveGuest.checkedInAtText && (
                <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    Tercatat hadir pada{' '}
                    <span className="font-mono">{liveGuest.checkedInAtText}</span>
                  </span>
                </div>
              )}

              {writeError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg space-y-2.5 text-xs">
                  <div className="flex items-start gap-2 text-red-800">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      {isUpdatePermissionDenied
                        ? 'Izin ubah (allow update) di Firestore Rules belum diaktifkan untuk kolom check-in.'
                        : writeError}
                    </div>
                  </div>
                  {isUpdatePermissionDenied && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-800">
                          Tambahkan izin update check-in di Firestore Rules:
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyUpdateRule}
                          className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900"
                        >
                          {copiedRule ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Salin</span>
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

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!liveGuest.checkedIn ? (
                  <button
                    type="button"
                    onClick={() => handleCheckInClick(true)}
                    disabled={savingCheckIn}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                  >
                    {savingCheckIn ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserCheck className="w-4 h-4" />
                    )}
                    <span>Centang Tamu Hadir</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleCheckInClick(false)}
                    disabled={savingCheckIn}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors"
                  >
                    {savingCheckIn && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>Batalkan Status Hadir</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleResumeScan}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-900 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{mode === 'camera' ? 'Scan Lagi' : 'Cari Lain'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
