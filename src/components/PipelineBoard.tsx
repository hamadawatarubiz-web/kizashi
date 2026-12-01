import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Compass,
  Download,
  GripVertical,
  Trash2,
  User,
} from 'lucide-react';
import type { PipelineItem, PipelineStage } from '../types';
import { formatRelativeTimeJa, getStageLabel } from '../lib/displayFormat';
import {
  EntityAvatar,
  FundingStatusText,
  InvestorAvatarStack,
  ScoreRing,
  SegmentedRatioBar,
} from './VisualPrimitives';

interface PipelineBoardProps {
  items: PipelineItem[];
  onSelectCandidate: (candidateId: number) => void;
  onUpdateStage: (item: PipelineItem, nextStage: PipelineStage) => Promise<void>;
  onRemoveItem: (candidateId: number) => Promise<void>;
  onExportCsv: () => Promise<void>;
  onGoToDiscovery: () => void;
}

const STAGE_META: Array<{
  id: PipelineStage;
  color: string;
  next?: PipelineStage;
}> = [
  { id: 'to_research', color: '#525B63', next: 'outreach_prep' },
  { id: 'outreach_prep', color: '#2458A6', next: 'meeting_set' },
  { id: 'meeting_set', color: '#087B65', next: 'in_review' },
  { id: 'in_review', color: '#2EC492', next: 'passed' },
  { id: 'passed', color: '#9BA3AA' },
];

export function PipelineBoard({
  items,
  onSelectCandidate,
  onUpdateStage,
  onRemoveItem,
  onExportCsv,
  onGoToDiscovery,
}: PipelineBoardProps) {
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverStage, setDragOverStage] = useState<PipelineStage | null>(null);
  const [focusedStage, setFocusedStage] = useState<PipelineStage | 'all'>('all');
  const [exporting, setExporting] = useState(false);

  const grouped = useMemo(() => {
    const map: Record<PipelineStage, PipelineItem[]> = {
      to_research: [],
      outreach_prep: [],
      meeting_set: [],
      in_review: [],
      passed: [],
    };
    for (const item of items) {
      if (map[item.stage]) {
        map[item.stage].push(item);
      }
    }
    return map;
  }, [items]);

  const activeDealsCount = items.filter((i) => i.stage !== 'passed').length;

  const handleExport = async () => {
    setExporting(true);
    try {
      await onExportCsv();
    } finally {
      setExporting(false);
    }
  };

  const handleDrop = async (targetStage: PipelineStage) => {
    setDragOverStage(null);
    if (draggingId === null) return;
    const item = items.find((i) => i.candidate_id === draggingId);
    setDraggingId(null);
    if (!item || item.stage === targetStage) return;
    await onUpdateStage(item, targetStage);
  };

  const visibleStages =
    focusedStage === 'all'
      ? STAGE_META
      : STAGE_META.filter((s) => s.id === focusedStage);

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      {/* Obsidian Pipeline Funnel Situational Strip */}
      <section className="rounded-xl bg-[#131516] px-5 py-4 text-white">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-[16px] font-bold tracking-tight">ディールパイプライン</h1>
              <span className="font-mono text-[12px] text-[#2EC492]">
                進行中 {activeDealsCount}件
              </span>
              <span className="font-mono text-[11px] text-[#8A939B]">
                / 全 {items.length}件
              </span>
            </div>
            <p className="mt-1 text-[11.5px] text-[#9BA3AA]">
              カードをドラッグするか「次へ」ボタンでステージを即座に更新できます。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting || items.length === 0}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-[12px] font-medium text-white hover:bg-white/10 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? '出力中...' : 'CSV出力'}</span>
            </button>
            <button
              type="button"
              onClick={onGoToDiscovery}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#2EC492] px-3 text-[12px] font-semibold text-[#131516] hover:bg-[#3BD4A2]"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>候補を探す</span>
            </button>
          </div>
        </div>

        {/* Visual Funnel Ratio Bar + Stage Quick Filters */}
        <div className="mt-4 space-y-2.5">
          <SegmentedRatioBar
            onDark
            height={7}
            segments={STAGE_META.map((s) => ({
              key: s.id,
              label: getStageLabel(s.id),
              value: grouped[s.id].length,
              color: s.color,
            }))}
          />
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setFocusedStage('all')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                focusedStage === 'all'
                  ? 'bg-white text-[#131516]'
                  : 'bg-white/5 text-[#B6BEC4] hover:bg-white/10'
              }`}
            >
              全ステージ ({items.length})
            </button>
            {STAGE_META.map((s) => {
              const count = grouped[s.id].length;
              const active = focusedStage === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setFocusedStage(active ? 'all' : s.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                    active
                      ? 'bg-white text-[#131516]'
                      : 'bg-white/5 text-[#B6BEC4] hover:bg-white/10'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                  />
                  <span>{getStageLabel(s.id)}</span>
                  <span className="font-mono opacity-80">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {items.length === 0 ? (
        <section className="rounded-xl border border-[#DFE3E6] bg-white px-6 py-16 text-center">
          <p className="text-[14px] font-semibold text-[#131516]">
            パイプラインに保存された投資候補はまだありません
          </p>
          <p className="mt-1 text-[12px] text-[#525B63]">
            注目候補フィードで気になるスタートアップや創業者をブックマークすると、ここで進捗を管理できます。
          </p>
          <button
            type="button"
            onClick={onGoToDiscovery}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#131516] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#2A2F33]"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>注目候補フィードを開く</span>
          </button>
        </section>
      ) : (
        <div
          className={`grid gap-3 ${
            focusedStage === 'all'
              ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-5'
              : 'grid-cols-1 max-w-2xl'
          }`}
        >
          {visibleStages.map((stageMeta) => {
            const stageItems = grouped[stageMeta.id];
            const isDropTarget = dragOverStage === stageMeta.id;

            return (
              <section
                key={stageMeta.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStage !== stageMeta.id) setDragOverStage(stageMeta.id);
                }}
                onDragLeave={() => {
                  if (dragOverStage === stageMeta.id) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleDrop(stageMeta.id);
                }}
                className={`flex min-h-[380px] flex-col rounded-xl border transition-colors ${
                  isDropTarget
                    ? 'border-[#087B65] bg-[#EBF5F2]/60'
                    : 'border-[#DFE3E6] bg-[#F2F4F6]/60'
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between border-b border-[#DFE3E6] bg-white px-3.5 py-2.5 rounded-t-xl">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: stageMeta.color }}
                    />
                    <h2 className="text-[12.5px] font-bold text-[#131516]">
                      {getStageLabel(stageMeta.id)}
                    </h2>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-[#525B63] tabular-nums">
                    {stageItems.length}
                  </span>
                </div>

                {/* Cards */}
                <div className="flex-1 space-y-2.5 p-2.5">
                  {stageItems.length === 0 ? (
                    <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-[#CFD5DA] text-[11px] text-[#8A939B]">
                      ここにドロップ
                    </div>
                  ) : (
                    stageItems.map((item) => {
                      const c = item.candidate;
                      const due = item.due_date ? item.due_date.slice(0, 10) : null;
                      const isOverdue = Boolean(due && due <= todayIso && item.stage !== 'passed');

                      return (
                        <article
                          key={item.candidate_id}
                          draggable
                          onDragStart={() => setDraggingId(item.candidate_id)}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setDragOverStage(null);
                          }}
                          className={`group rounded-lg border border-[#DFE3E6] bg-white p-3 transition-shadow hover:border-[#B8C0C7] ${
                            draggingId === item.candidate_id ? 'opacity-50' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectCandidate(item.candidate_id)}
                              className="flex min-w-0 items-start gap-2 text-left"
                            >
                              {c && (
                                <EntityAvatar
                                  name={c.name}
                                  category={c.entity_category}
                                  size="sm"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-[13px] font-bold text-[#131516] group-hover:text-[#087B65]">
                                  {c?.name || `候補 #${item.candidate_id}`}
                                </div>
                                {c && (
                                  <div className="mt-0.5">
                                    <FundingStatusText status={c.funding_status} />
                                  </div>
                                )}
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {c && <ScoreRing score={c.signal_strength} size={32} strokeWidth={2.8} />}
                              <GripVertical className="h-3.5 w-3.5 cursor-grab text-[#B6BEC4]" />
                            </div>
                          </div>

                          {/* Next Action / Memo */}
                          {item.next_action && (
                            <div className="mt-2.5 rounded-md bg-[#F7F8F9] px-2.5 py-1.5 text-[11px] font-medium text-[#131516]">
                              次: {item.next_action}
                            </div>
                          )}
                          {item.memo && (
                            <p className="mt-1.5 line-clamp-2 text-[11px] text-[#525B63]">
                              {item.memo}
                            </p>
                          )}

                          {/* Metadata Row */}
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#6F7880]">
                            <div className="flex items-center gap-2">
                              {c && (
                                <InvestorAvatarStack
                                  names={c.investor_names}
                                  orgs={c.investor_orgs}
                                  maxVisible={2}
                                />
                              )}
                              {due && (
                                <span
                                  className={`inline-flex items-center gap-0.5 font-mono ${
                                    isOverdue ? 'font-semibold text-[#B42318]' : 'text-[#525B63]'
                                  }`}
                                >
                                  <Calendar className="h-3 w-3" />
                                  {due.slice(5)}
                                </span>
                              )}
                            </div>
                            {item.assignee && (
                              <span className="inline-flex items-center gap-0.5 truncate max-w-[90px]">
                                <User className="h-2.5 w-2.5" />
                                {item.assignee}
                              </span>
                            )}
                          </div>

                          {/* Card Footer Actions */}
                          <div className="mt-2.5 flex items-center justify-between border-t border-[#F0F2F4] pt-2">
                            <span className="font-mono text-[10px] text-[#8A939B]">
                              {formatRelativeTimeJa(item.updated_at)}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void onRemoveItem(item.candidate_id)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-[#8A939B] hover:bg-[#FEF2F2] hover:text-[#B42318]"
                                title="パイプラインから削除"
                                aria-label="パイプラインから削除"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                              {stageMeta.next && (
                                <button
                                  type="button"
                                  onClick={() => void onUpdateStage(item, stageMeta.next!)}
                                  className="inline-flex items-center gap-1 rounded border border-[#DFE3E6] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#131516] hover:border-[#131516] hover:bg-[#131516] hover:text-white transition-colors"
                                >
                                  <span>{getStageLabel(stageMeta.next)}</span>
                                  <ArrowRight className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
