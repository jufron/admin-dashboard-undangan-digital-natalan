import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { NormalizedGuestRow } from '../types/guest';
import { extractGuestPartyAndSeats } from '../lib/guest-details';
import { getRegistrationCodeMeta } from '../lib/registration-code';
import { TARGET_PROJECT_ID } from '../lib/firebase';

interface DeleteGuestModalProps {
  open: boolean;
  guest: NormalizedGuestRow | null;
  databaseId: string;
  collectionPath: string;
  onClose: () => void;
  onConfirmDelete: (guest: NormalizedGuestRow) => Promise<void>;
}

export const DeleteGuestModal: React.FC<DeleteGuestModalProps> = ({
  open,
  guest,
  databaseId,
  collectionPath,
  onClose,
  onConfirmDelete,
}) => {
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedRule, setCopiedRule] = useState(false);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setCopiedRule(false);
    }
  }, [open, guest?.id]);

  if (!open || !guest) return null;

  const codeMeta = getRegistrationCodeMeta(guest.id, guest.raw);
  const partySeats = extractGuestPartyAndSeats(guest);

  const handleDelete = async () => {
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onConfirmDelete(guest);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus data tamu dari Firestore.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const isPermissionDenied =
    errorMsg?.toLowerCase().includes('permission') ||
    errorMsg?.toLowerCase().includes('insufficient');

  const cleanSegments = collectionPath.split('/').filter(Boolean);
  const collectionMatchPattern =
    cleanSegments.length > 1
      ? cleanSegments
          .map((seg, i) => (i % 2 === 0 ? seg : `{doc${i}}`))
          .join('/') + '/{docId}'
      : `${cleanSegments[0] || 'rsvps'}/{docId}`;

  const rulesSnippet = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /${collectionMatchPattern} {
      allow read, write: if true;
    }
    match /seats/{seatId} {
      allow read, write: if true;
    }
    match /rsvp_phones/{hash} {
      allow read, write: if true;
    }
    match /rsvp_names/{hash} {
      allow read, write: if true;
    }
    match /rsvp_addresses/{hash} {
      allow read, write: if true;
    }
  }
}`;

  const rulesConsoleUrl = `https://console.firebase.google.com/project/${TARGET_PROJECT_ID}/firestore/databases/${encodeURIComponent(
    databaseId
  )}/rules`;

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(rulesSnippet);
      setCopiedRule(true);
      setTimeout(() => setCopiedRule(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Trash2 className="w-5 h-5 text-red-600 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              Hapus Data Tamu
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Tutup konfirmasi hapus"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            Anda yakin ingin menghapus data tamu berikut secara permanen? Dokumen tamu, kursi terkait (<span className="font-mono text-xs">seats</span>), serta kunci anti-duplikat nomor HP (<span className="font-mono text-xs">rsvp_phones</span>), nama (<span className="font-mono text-xs">rsvp_names</span>), dan alamat (<span className="font-mono text-xs">rsvp_addresses</span>) akan ikut dihapus agar data tidak menumpuk dan bisa didaftarkan ulang.
          </p>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-xs">
            <div className="text-sm font-semibold text-slate-900">
              {guest.displayName}
            </div>
            <div className="font-mono text-slate-500">
              Kode {codeMeta.digits6} ({codeMeta.prefix6}) · {guest.paxCount} pax
            </div>
            <div className="font-mono text-[11px] text-slate-400 break-all">
              Dokumen: {collectionPath}/{guest.id}
            </div>
            {partySeats.seats.length > 0 && (
              <div className="text-slate-700 pt-1">
                Kursi dilepas: <span className="font-mono">{partySeats.seats.join(', ')}</span>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg space-y-2.5 text-xs">
              <div className="flex items-start gap-2 text-red-800">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  {isPermissionDenied
                    ? 'Izin hapus (allow delete) di Firestore Rules belum diaktifkan.'
                    : errorMsg}
                </div>
              </div>
              {isPermissionDenied && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">
                      Tambahkan izin delete di Firestore Rules:
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyRules}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 hover:text-slate-900"
                    >
                      {copiedRule ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-700" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-2.5 bg-slate-900 text-slate-100 rounded text-[11px] font-mono overflow-x-auto">
                    {rulesSnippet}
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

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={deleting}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>Hapus Permanen</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
