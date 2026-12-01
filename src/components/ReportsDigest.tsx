import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { DigestReport } from '../types';
import {
  cleanSummaryText,
  formatRelativeTimeJa,
  getEntityCategoryLabel,
} from '../lib/displayFormat';
import { api } from '../lib/api';
import {
  EntityAvatar,
  FundingStatusText,
  ScoreRing,
  SourceIconGlyph,
} from './VisualPrimitives';

interface Props {
  onSelectCandidate: (candidateId: number) => void;
  onOpenThesisSettings: () => void;
}

export function ReportsDigest({ onSelectCandidate, onOpenThesisSettings }: Props) {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [report, setReport] = useState<DigestReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadDigest(periodDays: number) {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDigestReport(periodDays);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ダイジェストの取得に失敗しました。');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDigest(days);
  }, [days]);

  return (
    <div className="space-y-4">
      {/* Obsidian Digest Summary Header */}
      <section className="rounded-xl bg-[#131516] px-5 py-4 text-white">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-3 gap-4 sm:flex sm:items-center sm:gap-8">
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">期間内の対象候補</div>
              <div className="mt-0.5 font-mono text-[22px] font-bold leading-none tabular-nums">
                {report?.summary.newCandidatesCount ?? '—'}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">複数投資家集中</div>
              <div className="mt-0.5 font-mono text-[22px] font-bold leading-none tabular-nums text-[#2EC492]">
                {report?.summary.convergedCandidatesCount ?? '—'}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">未確認・高適合</div>
              <div className="mt-0.5 font-mono text-[22px] font-bold leading-none tabular-nums">
                {report?.summary.unreadHighFitCount ?? '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-white/15 bg-white/[0.05] p-0.5 text-[11.5px]">
              {[
                { val: 1 as const, label: '24時間' },
                { val: 7 as const, label: '7日間' },
                { val: 30 as const, label: '30日間' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setDays(opt.val)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    days === opt.val
                      ? 'bg-white text-[#131516]'
                      : 'text-[#B6BEC4] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadDigest(days)}
              disabled={loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 text-[12px] font-medium text-white hover:bg-white/15 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>再集計</span>
            </button>
          </div>
        </div>

        {report && (
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11.5px] text-[#9BA3AA]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                適用テーマ：
                <strong className="ml-1 font-medium text-white">
                  {report.thesisApplied.focus_sectors.slice(0, 3).join(' · ') || '全領域'}
                </strong>
              </span>
              {!report.xConnected && (
                <span className="text-[#F0B469]">
                  · X待機中（Bluesky {report.summary.trackedBlueskyActiveCount}名・note・PR集計）
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenThesisSettings}
              className="inline-flex items-center gap-1 font-medium text-[#2EC492] hover:underline"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>投資テーマを編集</span>
            </button>
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-[#F5C2C0] bg-[#FEF2F2] px-4 py-3 text-[12.5px] text-[#B42318]">
          {error}
        </div>
      )}

      {/* Highlights List */}
      <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
        <div className="flex items-center justify-between border-b border-[#ECEFF1] bg-[#FAFBFB] px-4 py-2.5">
          <h2 className="text-[12.5px] font-bold text-[#131516]">
            注目ハイライト（適合度・シグナル強度順）
          </h2>
          <span className="text-[11px] text-[#6F7880]">クリックでディスカバリー詳細へ</span>
        </div>

        {loading && !report ? (
          <div className="divide-y divide-[#ECEFF1]">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5 animate-pulse">
                <div className="h-9 w-9 rounded-lg bg-[#EAECEF]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-40 rounded bg-[#EAECEF]" />
                  <div className="h-3 w-64 rounded bg-[#F2F4F6]" />
                </div>
              </div>
            ))}
          </div>
        ) : report && report.highlights.length === 0 ? (
          <div className="px-6 py-12 text-center text-[13px] text-[#525B63]">
            この期間内に新しい候補はありません。「30日間」へ切り替えるか、投資テーマ条件を調整してください。
          </div>
        ) : (
          <ul className="divide-y divide-[#ECEFF1]">
            {(report?.highlights ?? []).map((cand) => (
              <li key={cand.id}>
                <button
                  type="button"
                  onClick={() => onSelectCandidate(cand.id)}
                  className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-[#F9FAFB]"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="relative shrink-0">
                      <EntityAvatar name={cand.name} category={cand.entity_category} size="md" />
                      {!cand.is_viewed && (
                        <span
                          title="未確認"
                          className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#087B65]"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="truncate text-[13.5px] font-bold text-[#131516] group-hover:text-[#087B65]">
                          {cand.name}
                        </span>
                        <span className="text-[11px] text-[#6F7880]">
                          {getEntityCategoryLabel(cand.entity_category)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[12px] text-[#525B63]">
                        {cleanSummaryText(cand.summary, 100)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#6F7880]">
                        <SourceIconGlyph platform={cand.source_platform} size="sm" />
                        <FundingStatusText status={cand.funding_status} />
                        <span className="font-mono">
                          {formatRelativeTimeJa(cand.last_observed_at)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <ScoreRing
                      score={cand.thesis_fit}
                      size={38}
                      tone="info"
                    />
                    <ArrowRight className="h-4 w-4 text-[#C2C8CD] transition-transform group-hover:translate-x-0.5 group-hover:text-[#087B65]" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
