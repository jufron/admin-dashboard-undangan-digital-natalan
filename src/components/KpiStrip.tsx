import React from 'react';
import { DashboardSummary } from '../types/guest';

interface KpiStripProps {
  summary: DashboardSummary;
  loading: boolean;
}

export const KpiStrip: React.FC<KpiStripProps> = ({ summary, loading }) => {
  const checkInRate =
    summary.totalGuests > 0
      ? Math.round((summary.checkedInGuests / summary.totalGuests) * 100)
      : 0;

  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="text-xs font-medium text-slate-500">
          Total Undangan Terdaftar
        </div>
        {loading ? (
          <div className="h-8 w-20 bg-slate-100 rounded mt-2 animate-pulse" />
        ) : (
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {summary.totalGuests.toLocaleString('id-ID')}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              · {summary.totalPaxAll.toLocaleString('id-ID')} pax
            </span>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="text-xs font-medium text-slate-500">
          Sudah Hadir (Check-In)
        </div>
        {loading ? (
          <div className="h-8 w-24 bg-slate-100 rounded mt-2 animate-pulse" />
        ) : (
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
              {summary.checkedInGuests.toLocaleString('id-ID')}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              · {summary.checkedInPax.toLocaleString('id-ID')} pax ({checkInRate}%)
            </span>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="text-xs font-medium text-slate-500">
          Belum Check-In
        </div>
        {loading ? (
          <div className="h-8 w-16 bg-slate-100 rounded mt-2 animate-pulse" />
        ) : (
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-amber-600 font-mono tabular-nums">
              {summary.notCheckedInGuests.toLocaleString('id-ID')}
            </span>
            <span className="text-xs text-slate-500">
              undangan
            </span>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="text-xs font-medium text-slate-500">
          Tidak Hadir / Batal
        </div>
        {loading ? (
          <div className="h-8 w-16 bg-slate-100 rounded mt-2 animate-pulse" />
        ) : (
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-red-600 font-mono tabular-nums">
              {summary.declinedGuests.toLocaleString('id-ID')}
            </span>
            <span className="text-xs text-slate-500">
              undangan
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
