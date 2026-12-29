import React, { useEffect, useState } from 'react';
import {
  Armchair,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Layers,
  Link2,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { SchemaAnalysis } from '../types/guest';
import { TARGET_PROJECT_ID } from '../lib/firebase';

const PINNED_COLLECTION = 'rsvps';

export type DashboardPage = 'guests' | 'seats' | 'analytics';

interface SidebarProps {
  activePage: DashboardPage;
  onChangePage: (page: DashboardPage) => void;
  guestCount: number;
  occupiedSeatCount: number;
  collectionPath: string;
  onApplyCollectionPath: (nextPath: string) => void;
  recentCollections: string[];
  databaseId: string;
  schema: SchemaAnalysis;
  nameField: string | null;
  statusField: string | null;
  paxField: string | null;
  onChangeNameField: (key: string | null) => void;
  onChangeStatusField: (key: string | null) => void;
  onChangePaxField: (key: string | null) => void;
  visibleColumns: string[];
  onToggleColumn: (key: string) => void;
  onSelectAllColumns: () => void;
  onResetDefaultColumns: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  isPanitiaMode?: boolean;
  onCopyPanitiaLink?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onChangePage,
  guestCount,
  occupiedSeatCount,
  collectionPath,
  onApplyCollectionPath,
  recentCollections,
  databaseId,
  schema,
  nameField,
  statusField,
  paxField,
  onChangeNameField,
  onChangeStatusField,
  onChangePaxField,
  visibleColumns,
  onToggleColumn,
  onSelectAllColumns,
  onResetDefaultColumns,
  mobileOpen,
  onCloseMobile,
  isPanitiaMode = false,
  onCopyPanitiaLink,
}) => {
  const [draftPath, setDraftPath] = useState(collectionPath);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setDraftPath(collectionPath);
  }, [collectionPath]);

  const handleSubmitCollection = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftPath.trim();
    if (!cleaned) return;
    onApplyCollectionPath(cleaned);
    onCloseMobile();
  };

  const handleQuickSelect = (path: string) => {
    setDraftPath(path);
    onApplyCollectionPath(path);
    onCloseMobile();
  };

  // Always keep 'rsvps' pinned first so it never disappears when switching paths
  const quickCollections = [
    PINNED_COLLECTION,
    ...recentCollections.filter((p) => p !== PINNED_COLLECTION),
  ].slice(0, 5);

  const content = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 text-slate-900">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 truncate">
            {isPanitiaMode ? 'Panel Panitia' : 'Panel Tamu'}
          </div>
          <div className="text-xs text-slate-500 font-mono truncate mt-0.5">
            {TARGET_PROJECT_ID}
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          aria-label="Tutup panel samping"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        {/* Primary Navigation */}
        <section className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-500 px-1 pb-1">
            Menu Utama
          </div>
          <button
            type="button"
            onClick={() => {
              onChangePage('guests');
              onCloseMobile();
            }}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              activePage === 'guests'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Users className="w-4 h-4 shrink-0" />
              <span>Daftar Tamu</span>
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                activePage === 'guests' ? 'text-slate-300' : 'text-slate-400'
              }`}
            >
              {guestCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangePage('seats');
              onCloseMobile();
            }}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              activePage === 'seats'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Armchair className="w-4 h-4 shrink-0" />
              <span>Tracking Kursi</span>
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                activePage === 'seats' ? 'text-slate-300' : 'text-slate-400'
              }`}
            >
              {occupiedSeatCount}/300
            </span>
          </button>

          {!isPanitiaMode && (
            <button
              type="button"
              onClick={() => {
                onChangePage('analytics');
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activePage === 'analytics'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <BarChart3 className="w-4 h-4 shrink-0" />
                <span>Pusat Analitik</span>
              </span>
            </button>
          )}
        </section>

        {isPanitiaMode ? (
          <div className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 leading-relaxed">
            Mode Panitia aktif. Anda dapat memindai QR, mencari &amp; memfilter tamu, menambah tamu baru secara manual, mencentang hadir, dan mengedit kursi jika ada bentrok.
          </div>
        ) : (
          <>
            <div className="border-t border-slate-200" />

            {/* Shareable Panitia Link */}
            <section className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Akses Panitia
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (onCopyPanitiaLink) {
                    onCopyPanitiaLink();
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                    return;
                  }
                  try {
                    const url = new URL(window.location.href);
                    url.search = '?role=panitia';
                    await navigator.clipboard.writeText(url.toString());
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  } catch {
                    // ignore clipboard restriction
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="text-emerald-700">Link Tersalin</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Salin Link Panitia</span>
                  </>
                )}
              </button>
              <p className="text-[11px] text-slate-500 leading-snug">
                Membuka mode khusus <span className="font-mono text-slate-700">?kategory=panitia</span> (atau <span className="font-mono text-slate-700">?role=panitia</span>) tanpa tombol hapus dan ekspor.
              </p>
            </section>

            <div className="border-t border-slate-200" />

            {/* Collection Selection */}
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
                <span>Koleksi Data</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {quickCollections.map((item) => {
                  const active = item === collectionPath;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handleQuickSelect(item)}
                      className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleSubmitCollection} className="flex gap-1.5">
                <input
                  type="text"
                  value={draftPath}
                  onChange={(e) => setDraftPath(e.target.value)}
                  placeholder="Koleksi lain..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Buka
                </button>
              </form>
            </section>
          </>
        )}

        {/* Visible Columns (only on guests table view) */}
        {activePage === 'guests' && schema.fields.length > 0 && (
          <>
            <div className="border-t border-slate-200" />
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Layers className="w-3.5 h-3.5 text-slate-500" />
                  <span>Kolom Tampil</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={onResetDefaultColumns}
                    className="text-slate-500 hover:text-slate-900 underline underline-offset-2"
                  >
                    Ringkas
                  </button>
                  <button
                    type="button"
                    onClick={onSelectAllColumns}
                    className="text-slate-500 hover:text-slate-900 underline underline-offset-2"
                  >
                    Semua
                  </button>
                </div>
              </div>

              <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                {schema.fields.map((field) => {
                  const checked = visibleColumns.includes(field.key);
                  return (
                    <label
                      key={field.key}
                      className="flex items-center justify-between gap-2 py-1 px-1.5 rounded hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleColumn(field.key)}
                          className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                        <span className="truncate text-slate-700">
                          {field.label}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                        {field.nonEmptyCount}
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {!isPanitiaMode && (
          <>
            <div className="border-t border-slate-200" />

            {/* Collapsible Advanced Options */}
            <section className="space-y-3">
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="flex items-center justify-between w-full text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Pengaturan Lanjutan</span>
                </span>
                {showAdvanced ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>

              {showAdvanced && (
                <div className="space-y-3 pt-1">
                  {schema.fields.length > 0 && (
                    <>
                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-500">
                          Field Nama Tamu
                        </label>
                        <select
                          value={nameField ?? ''}
                          onChange={(e) => onChangeNameField(e.target.value || null)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900"
                        >
                          <option value="">Otomatis</option>
                          {schema.fields.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-500">
                          Field Status RSVP
                        </label>
                        <select
                          value={statusField ?? ''}
                          onChange={(e) => onChangeStatusField(e.target.value || null)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900"
                        >
                          <option value="">Otomatis (Terdaftar)</option>
                          {schema.fields.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-500">
                          Field Jumlah Peserta (Pax)
                        </label>
                        <select
                          value={paxField ?? ''}
                          onChange={(e) => onChangePaxField(e.target.value || null)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900"
                        >
                          <option value="">Default 1 Pax</option>
                          {schema.fields.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] text-slate-500">Database ID</div>
                    <div className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-[11px] font-mono text-slate-600 break-all">
                      {databaseId}
                    </div>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0 print:hidden">
        {content}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-[272px] max-w-[85vw] h-full z-10">
            {content}
          </div>
        </div>
      )}
    </>
  );
};
