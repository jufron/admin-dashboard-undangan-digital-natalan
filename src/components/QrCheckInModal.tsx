import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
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
} from '../lib/registration-code';
import { TARGET_PROJECT_ID } from '../lib/firebase';

interface QrCheckInModalProps {
  open: boolean;
  onClose: () => void;
  rows: NormalizedGuestRow[];
  databaseId: string;
  collectionPath: string;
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
  onSearchApplied,
  onToggleCheckIn,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isScanningRef = useRef(false);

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
        onSearchApplied(normalizedQuery);
      }
    },
    [rows, onSearchApplied, stopCamera]
  );

  // Store latest callback in ref so camera listener doesn't restart unnecessarily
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
    }
  }, [open, stopCamera]);

  // Start camera when modal is open & scanningActive is true
  useEffect(() => {
    if (!open || !scanningActive) return;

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
            'Tidak ada kamera yang terdeteksi pada perangkat ini. Anda masih bisa memasukkan kode registrasi di bawah.'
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
            'Izin kamera ditolak oleh browser. Aktifkan izin kamera pada situs ini atau gunakan kolom pencarian kode di bawah.'
          );
        } else {
          setCameraError(
            `Kamera tidak dapat dijalankan (${msg}). Gunakan kolom pencarian kode registrasi di bawah.`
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
  }, [open, scanningActive, selectedCameraId, stopCamera]);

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
    setScanningActive(true);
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
                Scan QR &amp; Check-In Tamu
              </h2>
              <p className="text-xs text-slate-500">
                Arahkan kamera ke QR kode registrasi tamu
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

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Camera Viewfinder */}
          {scanningActive && (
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

              <div className="relative bg-slate-950 rounded-xl overflow-hidden border border-slate-200 min-h-[260px] flex items-center justify-center">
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

          {/* Fallback / Quick Manual Code Search */}
          <form onSubmit={handleManualLookup} className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600">
              Cari manual dengan kode registrasi (6 digit / UID):
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Masukkan kode 6 digit atau UID..."
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-400"
                />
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

          {/* Found Guest Verification Card */}
          {liveGuest && guestCodeMeta && (
            <div className="border border-slate-200 rounded-xl p-4 space-y-4 bg-white">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">
                    Cocok via {matchedBy}
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 truncate mt-0.5">
                    {liveGuest.displayName}
                  </h3>
                  <div className="text-xs font-mono text-slate-500 mt-0.5 break-all">
                    Kode: {guestCodeMeta.digits6} · UID: {guestCodeMeta.uid}
                  </div>
                </div>
                <div
                  className={`text-xs font-semibold shrink-0 ${
                    liveGuest.checkedIn ? 'text-emerald-700' : 'text-amber-600'
                  }`}
                >
                  {liveGuest.checkedIn ? 'Sudah Hadir' : 'Belum Hadir'}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">Jumlah Peserta</div>
                  <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                    {liveGuest.paxCount} orang
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Nomor Kursi</div>
                  <div className="font-mono font-medium text-slate-900 mt-0.5">
                    {liveGuest.flatFields.kursiLabels || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Pendamping</div>
                  <div className="text-slate-800 mt-0.5">
                    {liveGuest.flatFields.namaPendamping || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Kategori · Sumber</div>
                  <div className="text-slate-800 mt-0.5">
                    {[
                      liveGuest.flatFields.kategoriTamu,
                      liveGuest.flatFields.sumberUndangan,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </div>
                </div>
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
                  <span>Scan Lagi</span>
                </button>
              </div>
            </div>
          )}

          {/* Not Found Result */}
          {notFoundCode && !liveGuest && (
            <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-900">
                  Data Tamu Tidak Ditemukan
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Tidak ada tamu di koleksi <span className="font-mono">{collectionPath}</span> yang cocok dengan hasil scan:
                </p>
                <div className="px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs font-mono text-slate-800 break-all">
                  {scannedRaw}
                </div>
              </div>
              <button
                type="button"
                onClick={handleResumeScan}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Scan Ulang</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
