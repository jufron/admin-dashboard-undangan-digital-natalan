import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  LogOut,
  X,
} from 'lucide-react';
import { NormalizedGuestRow, SchemaFieldInfo } from '../types/guest';
import {
  createGuestSpreadsheet,
  fetchSpreadsheetMetadata,
  SpreadsheetMetadata,
  updateExistingSpreadsheet,
} from '../lib/export-sheets';

interface GoogleSheetsModalProps {
  open: boolean;
  onClose: () => void;
  rows: NormalizedGuestRow[];
  columns: SchemaFieldInfo[];
  collectionPath: string;
  googleUser: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleLogout: () => Promise<void>;
}

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  open,
  onClose,
  rows,
  columns,
  collectionPath,
  googleUser,
  accessToken,
  isSigningIn,
  onGoogleSignIn,
  onGoogleLogout,
}) => {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [newTitle, setNewTitle] = useState(
    `Daftar Tamu Undangan (${collectionPath}) - ${new Date().toISOString().slice(0, 10)}`
  );
  const [spreadsheetInput, setSpreadsheetInput] = useState('');
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState('');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<string | null>(null);

  if (!open) return null;

  const isAuthenticated = Boolean(googleUser && accessToken);

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    setErrorMsg(null);
    setResultUrl(null);
    try {
      const res = await createGuestSpreadsheet(
        newTitle,
        rows,
        columns,
        accessToken
      );
      setResultUrl(res.spreadsheetUrl);
      setResultSummary(
        `Spreadsheet "${res.title}" berhasil dibuat dengan ${rows.length} data tamu dan tab Ringkasan.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membuat Google Spreadsheet.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLookupMetadata = async () => {
    if (!accessToken || !spreadsheetInput.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setMetadata(null);
    setConfirmOverwrite(false);
    try {
      const meta = await fetchSpreadsheetMetadata(spreadsheetInput, accessToken);
      setMetadata(meta);
      setSelectedTab(meta.sheets[0]?.title || '');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal membaca metadata spreadsheet.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmUpdateExisting = async () => {
    if (!accessToken || !metadata || !selectedTab) return;
    setBusy(true);
    setErrorMsg(null);
    setResultUrl(null);
    try {
      const res = await updateExistingSpreadsheet(
        metadata.spreadsheetId,
        selectedTab,
        rows,
        columns,
        accessToken
      );
      setConfirmOverwrite(false);
      setResultUrl(res.spreadsheetUrl);
      setResultSummary(
        `Tab "${selectedTab}" pada "${metadata.title}" berhasil diperbarui dengan ${res.updatedRows} baris tamu.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui Google Spreadsheet.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Ekspor ke Google Sheets
              </h2>
              <p className="text-xs text-slate-500">
                {rows.length.toLocaleString('id-ID')} tamu dari koleksi{' '}
                <span className="font-mono">{collectionPath}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            aria-label="Tutup modal Google Sheets"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {!isAuthenticated ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 leading-relaxed">
                Dashboard tamu tetap terbuka tanpa login. Untuk membuat atau menulis langsung ke Google Sheets Anda, masuk dengan akun Google yang memiliki akses Google Drive/Sheets.
              </p>
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Menghubungkan...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Signed-in user bar */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <div className="min-w-0">
                  <div className="text-slate-500">Terhubung sebagai</div>
                  <div className="font-medium text-slate-900 truncate">
                    {googleUser?.email || googleUser?.displayName || 'Akun Google'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onGoogleLogout}
                  className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </div>

              {/* Mode Selector */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('new');
                    setErrorMsg(null);
                    setConfirmOverwrite(false);
                  }}
                  className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'new'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Buat Spreadsheet Baru
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('existing');
                    setErrorMsg(null);
                    setConfirmOverwrite(false);
                  }}
                  className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'existing'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Perbarui Spreadsheet Ada
                </button>
              </div>

              {mode === 'new' ? (
                <form onSubmit={handleCreateNew} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      Judul Google Spreadsheet Baru
                    </label>
                    <input
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      required
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      Tutup
                    </button>
                    <button
                      type="submit"
                      disabled={busy || rows.length === 0}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Buat &amp; Ekspor Data</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      ID atau URL Google Spreadsheet
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={spreadsheetInput}
                        onChange={(e) => {
                          setSpreadsheetInput(e.target.value);
                          setMetadata(null);
                          setConfirmOverwrite(false);
                        }}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
                      />
                      <button
                        type="button"
                        onClick={handleLookupMetadata}
                        disabled={busy || !spreadsheetInput.trim()}
                        className="px-3 py-2 text-xs font-medium text-slate-900 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap"
                      >
                        Cek Tab
                      </button>
                    </div>
                  </div>

                  {metadata && (
                    <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <div className="text-xs">
                        <span className="text-slate-500">File ditemukan:</span>{' '}
                        <span className="font-semibold text-slate-900">
                          {metadata.title}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs text-slate-600">
                          Pilih Tab Sheet Tujuan
                        </label>
                        <select
                          value={selectedTab}
                          onChange={(e) => {
                            setSelectedTab(e.target.value);
                            setConfirmOverwrite(false);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                        >
                          {metadata.sheets.map((s) => (
                            <option key={s.sheetId} value={s.title}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      {!confirmOverwrite ? (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => setConfirmOverwrite(true)}
                            disabled={!selectedTab || rows.length === 0}
                            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                          >
                            Lanjutkan Ekspor ke Tab Ini
                          </button>
                        </div>
                      ) : (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-3">
                          <div className="flex items-start gap-2 text-xs text-amber-900">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <p className="leading-relaxed">
                              Konfirmasi pembaruan: Seluruh isi tab{' '}
                              <strong>&ldquo;{selectedTab}&rdquo;</strong> pada spreadsheet{' '}
                              <strong>&ldquo;{metadata.title}&rdquo;</strong> akan dibersihkan dan diganti dengan{' '}
                              <strong className="font-mono">
                                {rows.length}
                              </strong>{' '}
                              baris daftar tamu saat ini.
                            </p>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmOverwrite(false)}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={handleConfirmUpdateExisting}
                              disabled={busy}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-amber-700 rounded-md hover:bg-amber-800 disabled:opacity-50"
                            >
                              {busy && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              )}
                              <span>Ya, Perbarui Tab Ini</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          {resultUrl && resultSummary && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2">
              <div className="flex items-start gap-2 text-xs text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{resultSummary}</span>
              </div>
              <a
                href={resultUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline"
              >
                <span>Buka Google Spreadsheet</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
