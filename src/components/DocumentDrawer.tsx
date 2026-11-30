import React, { useState } from 'react';
import { Copy, Check, Loader2, UserCheck, X } from 'lucide-react';
import { NormalizedGuestRow, SchemaFieldInfo } from '../types/guest';
import { getRegistrationCodeMeta } from '../lib/registration-code';

interface DocumentDrawerProps {
  guest: NormalizedGuestRow | null;
  collectionPath: string;
  fields: SchemaFieldInfo[];
  onClose: () => void;
  onToggleCheckIn: (guest: NormalizedGuestRow, nextCheckedIn: boolean) => Promise<void>;
}

export const DocumentDrawer: React.FC<DocumentDrawerProps> = ({
  guest,
  collectionPath,
  fields,
  onClose,
  onToggleCheckIn,
}) => {
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);

  if (!guest) return null;

  const rawJson = JSON.stringify(guest.raw, null, 2);
  const codeMeta = getRegistrationCodeMeta(guest.id, guest.raw);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(rawJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleCheckInToggle = async () => {
    setSaving(true);
    setCheckInError(null);
    try {
      await onToggleCheckIn(guest, !guest.checkedIn);
    } catch (err) {
      setCheckInError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan status kehadiran ke Firestore.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/30 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 truncate">
              {guest.displayName}
            </h2>
            <div className="text-xs text-slate-500 font-mono truncate mt-0.5">
              {collectionPath}/{guest.id}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Tutup detail dokumen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Check-In Action Card */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">Status Kehadiran</div>
                <div
                  className={`text-sm font-semibold mt-0.5 ${
                    guest.checkedIn ? 'text-emerald-700' : 'text-amber-600'
                  }`}
                >
                  {guest.checkedIn ? 'Sudah Hadir (Check-In)' : 'Belum Check-In'}
                </div>
                {guest.checkedIn && guest.checkedInAtText && (
                  <div className="text-xs font-mono text-slate-500 mt-0.5">
                    {guest.checkedInAtText}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={handleCheckInToggle}
                disabled={saving}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  guest.checkedIn
                    ? 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    : 'bg-emerald-700 text-white hover:bg-emerald-800'
                } disabled:opacity-50`}
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5" />
                )}
                <span>
                  {guest.checkedIn ? 'Batalkan Hadir' : 'Centang Hadir'}
                </span>
              </button>
            </div>

            {checkInError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                {checkInError}
              </div>
            )}
          </div>

          {/* Normalized Summary & Registration Code */}
          <div className="grid grid-cols-3 gap-4 pb-5 border-b border-slate-200 text-sm">
            <div>
              <div className="text-xs text-slate-500">Kode 6 Digit</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">
                {codeMeta.digits6}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Prefix UID</div>
              <div className="font-mono font-medium text-slate-700 mt-0.5">
                {codeMeta.prefix6}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Jumlah Pax</div>
              <div className="font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                {guest.paxCount} orang
              </div>
            </div>
          </div>

          {/* All Flattened Fields */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-700">
              Seluruh Field Dokumen
            </h3>
            <dl className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {fields.map((field) => {
                const value = guest.flatFields[field.key];
                return (
                  <div
                    key={field.key}
                    className="px-3.5 py-2.5 grid grid-cols-5 gap-3 text-xs"
                  >
                    <dt className="col-span-2 text-slate-500 font-mono truncate">
                      {field.key}
                    </dt>
                    <dd className="col-span-3 text-slate-900 break-words">
                      {value || <span className="text-slate-400">—</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>

          {/* Raw JSON Firestore */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-700">
                Struktur Mentah Firestore (JSON)
              </h3>
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
              {rawJson}
            </pre>
          </div>
        </div>
      </aside>
    </div>
  );
};
