import React, { useState } from 'react';
import { Armchair, Copy, Check, Loader2, Trash2, UserCheck, X } from 'lucide-react';
import { NormalizedGuestRow, SchemaFieldInfo } from '../types/guest';
import { getRegistrationCodeMeta } from '../lib/registration-code';
import { extractGuestPartyAndSeats } from '../lib/guest-details';

interface DocumentDrawerProps {
  guest: NormalizedGuestRow | null;
  collectionPath: string;
  fields: SchemaFieldInfo[];
  onClose: () => void;
  onToggleCheckIn: (guest: NormalizedGuestRow, nextCheckedIn: boolean) => Promise<void>;
  onEditSeats: (guest: NormalizedGuestRow) => void;
  onDeleteGuest: (guest: NormalizedGuestRow) => void;
  canDelete?: boolean;
}

export const DocumentDrawer: React.FC<DocumentDrawerProps> = ({
  guest,
  collectionPath,
  fields,
  onClose,
  onToggleCheckIn,
  onEditSeats,
  onDeleteGuest,
  canDelete = true,
}) => {
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);

  if (!guest) return null;

  const rawJson = JSON.stringify(guest.raw, null, 2);
  const codeMeta = getRegistrationCodeMeta(guest.id, guest.raw);
  const partySeats = extractGuestPartyAndSeats(guest);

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
            <h2 className="text-lg font-semibold text-slate-900 truncate">
              {guest.displayName}
            </h2>
            <div className="text-xs text-slate-500 font-mono truncate mt-0.5">
              Kode {codeMeta.digits6} · {collectionPath}/{guest.id}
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

          {/* Seat Assignment Summary (Registration Desk Priority) */}
          <div className="space-y-2.5 pb-5 border-b border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Informasi Kursi
                </h3>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {partySeats.seats.length > 0
                    ? `${partySeats.seats.length} kursi · ${guest.paxCount} pax`
                    : `${guest.paxCount} pax`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onEditSeats(guest)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Armchair className="w-3.5 h-3.5 text-slate-600" />
                <span>Edit Kursi</span>
              </button>
            </div>

            {partySeats.seats.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {partySeats.seats.map((seat, idx) => (
                  <div
                    key={`${seat}-${idx}`}
                    className="px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-md text-base font-mono font-bold text-slate-900 tabular-nums"
                  >
                    {seat}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm text-slate-500">
                Nomor kursi belum ditentukan
              </div>
            )}
          </div>

          {/* Primary Guest & Companion / Follower List */}
          <div className="space-y-2.5 pb-5 border-b border-slate-200">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-700">
                Tamu Utama &amp; Pengikut / Yang Bersama
              </h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {partySeats.companions.length > 0
                  ? `1 utama + ${partySeats.companions.length} pengikut`
                  : '1 tamu utama'}
              </span>
            </div>

            <ol className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
              {partySeats.partyMembers.map((member, index) => (
                <li
                  key={`${member.name}-${index}`}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-baseline gap-2.5 min-w-0">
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
                    <span className="font-mono text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-200 rounded px-2 py-0.5 tabular-nums shrink-0">
                      {member.assignedSeat}
                    </span>
                  )}
                </li>
              ))}
            </ol>

            {partySeats.companions.length === 0 && guest.paxCount > 1 && (
              <p className="text-xs text-slate-500">
                Terdaftar {guest.paxCount} peserta, belum ada daftar nama pengikut terpisah.
              </p>
            )}
          </div>

          {/* Normalized Summary & Registration Code */}
          <div className="grid grid-cols-3 gap-4 pb-5 border-b border-slate-200 text-sm">
            <div>
              <div className="text-xs text-slate-500">Kode 6 Digit</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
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
                    <dt
                      className="col-span-2 text-slate-500 truncate"
                      title={field.key}
                    >
                      {field.label}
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

          {/* Delete Guest Action */}
          {canDelete && (
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Hapus tamu &amp; lepaskan kursinya dari database
              </span>
              <button
                type="button"
                onClick={() => onDeleteGuest(guest)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 hover:text-red-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Tamu</span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
