import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  EyeOff,
  FileText,
  Globe,
  HelpCircle,
  Mail,
  MapPin,
  RotateCcw,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Candidate, PipelineStage, UserProfile } from '../types';
import { api } from '../lib/api';
import {
  buildOutreachDraft,
  cleanSummaryText,
  formatDateTimeJa,
  formatRelativeTimeJa,
  getEntityCategoryLabel,
  getStageLabel,
  getTierLabel,
} from '../lib/displayFormat';
import {
  analyzeSignalMomentum,
  buildInternalShareBrief,
  buildWarmIntroDraft,
  DISMISS_REASONS,
  extractConnectorInvestors,
  getDismissReasonLabel,
  type BriefFormat,
  type DismissReasonId,
} from '../lib/sourcingWorkflow';
import {
  EntityAvatar,
  FundingStatusText,
  ScoreRing,
  SourceIconGlyph,
} from './VisualPrimitives';

interface CandidateBriefingPanelProps {
  candidateId: number;
  user: UserProfile;
  isSheet?: boolean;
  onClose: () => void;
  onSaved: () => void;
  onDismiss?: (candidate: Candidate, reason: DismissReasonId) => Promise<void> | void;
  onRestoreDismissed?: (candidate: Candidate) => Promise<void> | void;
}

const STAGES: PipelineStage[] = [
  'to_research',
  'outreach_prep',
  'meeting_set',
  'in_review',
  'passed',
];

const EVENT_LABELS: Record<string, { label: string; accent: boolean }> = {
  new_follow: { label: '新規フォロー差分', accent: true },
  baseline_follow: { label: 'ベースライン観測', accent: false },
  founder_note: { label: '起業家一次発信', accent: true },
  pr_release: { label: 'プレスリリース', accent: false },
  funding_release: { label: '資金調達発表', accent: true },
  github_builder: { label: 'GitHub開発活動', accent: false },
  unfollow: { label: 'フォロー解除', accent: false },
};

function getScoreTierLabel(score: number | null): string {
  if (score === null) return '算出対象外';
  if (score >= 70) return '高優先';
  if (score >= 45) return '注目';
  return '初期観測';
}

export function CandidateBriefingPanel({
  candidateId,
  user,
  isSheet = false,
  onClose,
  onSaved,
  onDismiss,
  onRestoreDismissed,
}: CandidateBriefingPanelProps) {
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Top-level progressive disclosure tabs
  const [activeTab, setActiveTab] = useState<'overview' | 'pipeline' | 'outreach'>('overview');
  const [showScoreGuide, setShowScoreGuide] = useState(false);

  // Pipeline form state
  const [stage, setStage] = useState<PipelineStage>('to_research');
  const [memo, setMemo] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [assignee, setAssignee] = useState(user.name);
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // Fast Triage Dismiss Picker state
  const [showDismissPicker, setShowDismissPicker] = useState(false);

  // Internal IC Share Brief state
  const [briefFormat, setBriefFormat] = useState<BriefFormat>('slack');
  const [briefText, setBriefText] = useState('');
  const [headerBriefCopied, setHeaderBriefCopied] = useState(false);
  const [briefCopied, setBriefCopied] = useState(false);

  // Outreach mode: direct DM vs Warm Intro via observed connector investor
  const [outreachMode, setOutreachMode] = useState<'direct' | 'warm_intro'>('direct');
  const [selectedConnectorIdx, setSelectedConnectorIdx] = useState(0);
  const [outreachText, setOutreachText] = useState('');
  const [copied, setCopied] = useState(false);

  const connectors = useMemo(
    () => (candidate ? extractConnectorInvestors(candidate) : []),
    [candidate]
  );

  const momentum = useMemo(
    () => (candidate ? analyzeSignalMomentum(candidate) : null),
    [candidate]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSaveFeedback(null);
    setActiveTab('overview');
    setShowDismissPicker(false);
    setOutreachMode('direct');
    setSelectedConnectorIdx(0);

    api
      .getCandidateDetail(candidateId)
      .then((res) => {
        if (!active) return;
        const c = res.candidate;
        setCandidate(c);
        setStage(c.pipeline?.stage ?? 'to_research');
        setMemo(c.pipeline?.memo ?? '');
        setNextAction(c.pipeline?.next_action ?? '');
        setAssignee(c.pipeline?.assignee || user.name);
        setDueDate(c.pipeline?.due_date ? c.pipeline.due_date.slice(0, 10) : '');
        setOutreachText(buildOutreachDraft(c, user.name, user.organization));
        setBriefText(buildInternalShareBrief(c, 'slack', user.name, user.organization));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '詳細の取得に失敗しました。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [candidateId, user.name, user.organization]);

  // Regenerate share brief when format or candidate changes
  useEffect(() => {
    if (!candidate) return;
    setBriefText(buildInternalShareBrief(candidate, briefFormat, user.name, user.organization));
  }, [candidate, briefFormat, user.name, user.organization]);

  // Regenerate outreach draft when switching between Direct DM and Warm Intro or changing connector
  useEffect(() => {
    if (!candidate) return;
    if (outreachMode === 'warm_intro') {
      const conn = connectors[selectedConnectorIdx] ?? connectors[0] ?? null;
      setOutreachText(buildWarmIntroDraft(candidate, user.name, user.organization, conn));
    } else {
      setOutreachText(buildOutreachDraft(candidate, user.name, user.organization));
    }
  }, [candidate, outreachMode, selectedConnectorIdx, connectors, user.name, user.organization]);

  const handleSavePipeline = async (overrideStage?: PipelineStage) => {
    if (!candidate) return;
    const targetStage = overrideStage ?? stage;
    setStage(targetStage);
    setSaving(true);
    setSaveFeedback(null);
    try {
      const res = await api.upsertPipeline(candidate.id, {
        stage: targetStage,
        memo,
        next_action:
          nextAction || (overrideStage && !candidate.pipeline ? '一次情報と創業者を確認' : ''),
        assignee,
        due_date: dueDate || null,
      });
      setCandidate({ ...candidate, pipeline: res.item });
      if (!nextAction && res.item.next_action) setNextAction(res.item.next_action);
      setSaveFeedback(`「${getStageLabel(targetStage)}」で保存しました`);
      onSaved();
    } catch (err) {
      setSaveFeedback(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleRemovePipeline = async () => {
    if (!candidate) return;
    setSaving(true);
    try {
      await api.removePipeline(candidate.id);
      setCandidate({ ...candidate, pipeline: null });
      setMemo('');
      setNextAction('');
      setDueDate('');
      setSaveFeedback('パイプラインから解除しました');
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  };

  const handleQuickCopyHeaderBrief = async () => {
    if (!candidate) return;
    const text = buildInternalShareBrief(candidate, 'slack', user.name, user.organization);
    const ok = await copyTextSafely(text);
    if (ok) {
      setHeaderBriefCopied(true);
      setTimeout(() => setHeaderBriefCopied(false), 2000);
    }
  };

  const handleCopyBrief = async () => {
    const ok = await copyTextSafely(briefText);
    if (ok) {
      setBriefCopied(true);
      setTimeout(() => setBriefCopied(false), 1800);
    }
  };

  const handleCopyOutreach = async () => {
    const ok = await copyTextSafely(outreachText);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleConfirmDismiss = async (reason: DismissReasonId) => {
    if (!candidate) return;
    setShowDismissPicker(false);
    if (onDismiss) {
      await onDismiss(candidate, reason);
    } else {
      await handleSavePipeline('passed');
    }
  };

  if (loading) {
    return (
      <div className="p-6 space-y-4 animate-pulse">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-lg bg-[#EAECEF]" />
          <div className="space-y-2 flex-1">
            <div className="h-4 w-40 rounded bg-[#EAECEF]" />
            <div className="h-3 w-28 rounded bg-[#F2F4F6]" />
          </div>
        </div>
        <div className="h-24 rounded-xl bg-[#F2F4F6]" />
        <div className="h-40 rounded-xl bg-[#F2F4F6]" />
      </div>
    );
  }

  if (error || !candidate) {
    return (
      <div className="p-6 text-center">
        <p className="text-[13px] font-medium text-[#B42318]">
          {error || '候補データが見つかりませんでした。'}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-3 rounded-lg border border-[#DFE3E6] px-3 py-1.5 text-[12px] text-[#131516]"
        >
          閉じる
        </button>
      </div>
    );
  }

  const signals = candidate.signals ?? [];
  const fundingEvents = candidate.funding_events ?? [];

  return (
    <div
      className={`flex flex-col bg-white ${
        isSheet ? 'h-full' : 'max-h-[calc(100vh-104px)]'
      }`}
    >
      {/* Top Identity Header with Single Clear Primary CTA */}
      <div className="shrink-0 border-b border-[#ECEFF1] bg-white px-5 pt-4 pb-3.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-start gap-3">
            <EntityAvatar name={candidate.name} category={candidate.entity_category} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="truncate text-[16px] font-bold tracking-tight text-[#131516]">
                  {candidate.name}
                </h2>
                <span className="text-[11px] font-medium text-[#6F7880]">
                  {getEntityCategoryLabel(candidate.entity_category)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <FundingStatusText status={candidate.funding_status} />
                {candidate.location && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#6F7880]">
                    <MapPin className="h-3 w-3" />
                    {candidate.location}
                  </span>
                )}
                {candidate.dismissed_at && (
                  <span className="text-[11px] font-medium text-[#9A580D]">
                    · 見送り中（{getDismissReasonLabel(candidate.dismissed_reason)}）
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {candidate.pipeline ? (
              <button
                type="button"
                onClick={() => setActiveTab('pipeline')}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BEE3D8] bg-[#EDF7F4] px-2.5 text-[11.5px] font-semibold text-[#087B65] hover:bg-[#DFF2EC]"
              >
                <BookmarkCheck className="h-3.5 w-3.5" />
                <span>{getStageLabel(candidate.pipeline.stage)}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePipeline('to_research')}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#131516] px-3 text-[11.5px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-50"
              >
                <Bookmark className="h-3.5 w-3.5" />
                <span>要調査に追加</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DFE3E6] text-[#525B63] hover:bg-[#F7F8F9] hover:text-[#131516]"
              aria-label="詳細パネルを閉じる"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 2-line Summary + Direct Source Links + 1-Click Internal Share */}
        <p className="mt-3 line-clamp-3 text-[12.5px] leading-relaxed text-[#323B43]">
          {cleanSummaryText(candidate.summary, 200)}
        </p>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {candidate.source_url && (
              <a
                href={candidate.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#DFE3E6] bg-[#FAFBFB] px-2.5 py-1 font-medium text-[#131516] hover:border-[#131516]"
              >
                <SourceIconGlyph platform={candidate.source_platform} size="sm" />
                <span>一次ソース</span>
                <ExternalLink className="h-3 w-3 text-[#6F7880]" />
              </a>
            )}
            {candidate.website_url && (
              <a
                href={candidate.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 font-medium text-[#454E56] hover:border-[#131516] hover:text-[#131516]"
              >
                <Globe className="h-3 w-3" />
                <span>公式サイト</span>
                <ExternalLink className="h-3 w-3 text-[#6F7880]" />
              </a>
            )}
            {candidate.pr_reference_url && (
              <a
                href={candidate.pr_reference_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 font-medium text-[#454E56] hover:border-[#131516] hover:text-[#131516]"
              >
                <span>発表記事</span>
                <ExternalLink className="h-3 w-3 text-[#6F7880]" />
              </a>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleQuickCopyHeaderBrief()}
            title="Slack・定例チャット用の社内共有ブリーフを1クリックでコピー"
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 font-semibold transition-colors ${
              headerBriefCopied
                ? 'border-[#087B65] bg-[#087B65] text-white'
                : 'border-[#BEE3D8] bg-[#EDF7F4] text-[#087B65] hover:bg-[#DFF2EC]'
            }`}
          >
            {headerBriefCopied ? (
              <>
                <Check className="h-3 w-3" />
                <span>共有コピー済</span>
              </>
            ) : (
              <>
                <Share2 className="h-3 w-3" />
                <span>社内共有コピー</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Top-Level Progressive Disclosure Tabs */}
      <div
        role="tablist"
        aria-label="候補詳細タブ"
        className="flex shrink-0 border-b border-[#ECEFF1] bg-[#FAFBFB] px-3 text-[12px]"
      >
        {[
          { id: 'overview' as const, label: `概要・根拠 (${signals.length})` },
          {
            id: 'pipeline' as const,
            label: candidate.pipeline
              ? `進行・メモ (${getStageLabel(candidate.pipeline.stage)})`
              : '進行・メモ',
          },
          { id: 'outreach' as const, label: 'アプローチ・共有' },
        ].map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`flex-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-center font-semibold transition-colors ${
                active
                  ? 'border-[#131516] bg-white text-[#131516]'
                  : 'border-transparent text-[#6F7880] hover:text-[#131516]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Tab Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            {/* 3-Axis Visual Score Card with Built-in Plain-Japanese Guide */}
            <div className="rounded-xl border border-[#DFE3E6] bg-[#FAFBFB] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] font-bold text-[#131516]">3軸スコア評価</span>
                  <span className="font-mono text-[10.5px] font-semibold text-[#087B65]">
                    {getScoreTierLabel(candidate.signal_strength)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScoreGuide((v) => !v)}
                  aria-expanded={showScoreGuide}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#525B63] hover:text-[#131516]"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>{showScoreGuide ? '説明を閉じる' : 'スコアの見方'}</span>
                </button>
              </div>

              {showScoreGuide && (
                <div className="mb-3.5 space-y-1.5 rounded-lg border border-[#DFE3E6] bg-white p-3 text-[11px] text-[#454E56]">
                  <div>
                    <strong className="text-[#131516]">シグナル強度：</strong>
                    複数VCのフォロー集中・新規差分・一次発信の強さ（0〜100）
                  </div>
                  <div>
                    <strong className="text-[#131516]">テーマ適合度：</strong>
                    「投資テーマ設定」の領域・キーワードとの一致度（0〜100）
                  </div>
                  <div>
                    <strong className="text-[#131516]">情報確度：</strong>
                    公式サイト・法人情報・一次URLの検証充実度（0〜100）
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 border-b border-[#ECEFF1] pb-3.5">
                <div className="flex justify-center">
                  <ScoreRing
                    score={candidate.signal_strength}
                    size={52}
                    label="シグナル強度"
                    tone="signal"
                  />
                </div>
                <div className="flex justify-center">
                  <ScoreRing
                    score={candidate.thesis_fit}
                    size={52}
                    label="テーマ適合度"
                    tone="info"
                  />
                </div>
                <div className="flex justify-center">
                  <ScoreRing
                    score={candidate.info_confidence}
                    size={52}
                    label="情報確度"
                    tone="ink"
                  />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                <div>
                  <div className="font-mono text-[14px] font-bold text-[#131516] tabular-nums">
                    {candidate.independent_org_count}
                  </div>
                  <div className="text-[10px] text-[#6F7880]">独立機関</div>
                </div>
                <div>
                  <div className="font-mono text-[14px] font-bold text-[#131516] tabular-nums">
                    {candidate.unique_investor_count}
                  </div>
                  <div className="text-[10px] text-[#6F7880]">関心投資家</div>
                </div>
                <div>
                  <div className="font-mono text-[14px] font-bold text-[#087B65] tabular-nums">
                    +{candidate.delta_follow_count}
                  </div>
                  <div className="text-[10px] text-[#6F7880]">新規差分</div>
                </div>
                <div>
                  <div className="font-mono text-[14px] font-bold text-[#131516] tabular-nums">
                    {candidate.freshness_score}
                  </div>
                  <div className="text-[10px] text-[#6F7880]">鮮度指標</div>
                </div>
              </div>
            </div>

            {/* Why Surfaced + Honest Uncertainty */}
            {(candidate.score_breakdown.rationale.length > 0 ||
              candidate.uncertainty_note ||
              candidate.score_breakdown.limitations.length > 0) && (
              <div className="space-y-2">
                <div className="text-[11.5px] font-bold text-[#131516]">抽出の根拠</div>
                <div className="space-y-1.5 text-[12px]">
                  {candidate.score_breakdown.rationale.slice(0, 3).map((r, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-[#323B43]">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087B65]" />
                      <span>{r}</span>
                    </div>
                  ))}
                </div>
                {(candidate.uncertainty_note || candidate.score_breakdown.limitations[0]) && (
                  <details className="group rounded-lg border border-[#E6C9A2] bg-[#FDF8F2] px-3 py-2 text-[#7A4409]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-medium">
                      <span className="flex items-center gap-1.5 truncate">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#9A580D]" />
                        <span className="truncate">
                          {(
                            candidate.uncertainty_note || candidate.score_breakdown.limitations[0]
                          ).split('。')[0]}
                          。
                        </span>
                      </span>
                      <span className="shrink-0 text-[10.5px] underline group-open:hidden">
                        補足を見る
                      </span>
                      <span className="hidden shrink-0 text-[10.5px] underline group-open:inline">
                        閉じる
                      </span>
                    </summary>
                    <p className="mt-1.5 pl-5 text-[11px] leading-relaxed text-[#7A4409]">
                      {candidate.uncertainty_note || candidate.score_breakdown.limitations[0]}
                    </p>
                  </details>
                )}
              </div>
            )}

            {/* 4-Stage Signal Momentum Progression (Why Look Now) */}
            {momentum && (
              <div className="rounded-xl border border-[#DFE3E6] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] font-bold text-[#131516]">兆しモメンタム</span>
                  <span
                    className={`text-[11px] font-bold ${
                      momentum.windowState === 'pre_pr_window'
                        ? 'text-[#087B65]'
                        : momentum.windowState === 'early_traction'
                          ? 'text-[#2458A6]'
                          : 'text-[#525B63]'
                    }`}
                  >
                    {momentum.windowLabel}
                  </span>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-[#323B43]">
                  {momentum.headline}
                </p>

                <ol className="mt-3.5 grid grid-cols-4 gap-1.5">
                  {momentum.stages.map((st, idx) => (
                    <li key={st.key} className="relative">
                      <div className="flex items-center">
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                            st.state === 'completed'
                              ? 'bg-[#087B65] text-white'
                              : st.state === 'active'
                                ? 'border-2 border-[#087B65] bg-[#EDF7F4] text-[#087B65]'
                                : 'border border-[#D4D9DD] bg-[#F7F8F9] text-[#8A939B]'
                          }`}
                        >
                          {st.state === 'completed' ? <Check className="h-3 w-3" /> : idx + 1}
                        </span>
                        {idx < momentum.stages.length - 1 && (
                          <span
                            aria-hidden="true"
                            className={`ml-1 h-px flex-1 ${
                              st.state === 'completed' ? 'bg-[#087B65]' : 'bg-[#DFE3E6]'
                            }`}
                          />
                        )}
                      </div>
                      <div className="mt-1.5 text-[11px] font-semibold text-[#131516]">
                        {st.label}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-[#6F7880] tabular-nums">
                        {st.detail}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {/* Observed Signal Timeline */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-bold text-[#131516]">
                  観測タイムライン（{signals.length}件）
                </span>
                <span className="font-mono text-[10.5px] text-[#7D868E]">
                  初回 {formatRelativeTimeJa(candidate.first_observed_at)}
                </span>
              </div>

              {signals.length === 0 ? (
                <p className="rounded-lg border border-[#ECEFF1] bg-[#FAFBFB] py-5 text-center text-[12px] text-[#6F7880]">
                  記録されている観測シグナルはありません。
                </p>
              ) : (
                <ol className="relative space-y-3 border-l border-[#DFE3E6] pl-4">
                  {signals.map((sig) => {
                    const evMeta = EVENT_LABELS[sig.event_type] ?? {
                      label: sig.event_type,
                      accent: false,
                    };
                    const isDelta = sig.event_type === 'new_follow';
                    return (
                      <li key={sig.id} className="relative">
                        <span
                          className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white ${
                            isDelta
                              ? 'bg-[#087B65]'
                              : sig.is_baseline
                                ? 'bg-[#8A939B]'
                                : 'bg-[#131516]'
                          }`}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <SourceIconGlyph platform={sig.source_platform} size="sm" />
                            <span
                              className={`text-[11px] font-semibold ${
                                evMeta.accent ? 'text-[#087B65]' : 'text-[#525B63]'
                              }`}
                            >
                              {evMeta.label}
                            </span>
                          </div>
                          <span
                            className="shrink-0 font-mono text-[10.5px] text-[#7D868E]"
                            title={formatDateTimeJa(sig.observed_at)}
                          >
                            {formatRelativeTimeJa(sig.observed_at)}
                          </span>
                        </div>

                        {sig.investor_name && (
                          <div className="mt-1 text-[12px] font-semibold text-[#131516]">
                            {sig.investor_name}
                            {sig.investor_org && (
                              <span className="ml-1.5 font-normal text-[#525B63]">
                                {sig.investor_org}
                              </span>
                            )}
                            {sig.investor_tier && (
                              <span className="ml-1.5 text-[10.5px] font-normal text-[#7D868E]">
                                · {getTierLabel(sig.investor_tier)}
                              </span>
                            )}
                          </div>
                        )}

                        {sig.evidence_text && (
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#525B63]">
                            {cleanSummaryText(sig.evidence_text, 160)}
                          </p>
                        )}

                        {sig.evidence_url && (
                          <a
                            href={sig.evidence_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#087B65] hover:underline"
                          >
                            <span>根拠リンクを開く</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        )}

        {activeTab === 'pipeline' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[12.5px] font-bold text-[#131516]">検討ステージを選択</div>
                <p className="text-[11px] text-[#6F7880]">
                  ボタンを押すと即座にマイパイプラインへ反映されます。
                </p>
              </div>
              {candidate.pipeline && (
                <button
                  type="button"
                  onClick={handleRemovePipeline}
                  disabled={saving}
                  className="inline-flex items-center gap-1 text-[11px] text-[#6F7880] hover:text-[#B42318]"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>解除</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {STAGES.map((st) => {
                const isCurrent = candidate.pipeline ? stage === st : false;
                const isSelected = stage === st;
                return (
                  <button
                    key={st}
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSavePipeline(st)}
                    className={`rounded-lg border px-1 py-2 text-center text-[10.5px] font-semibold transition-colors ${
                      isCurrent
                        ? 'border-[#131516] bg-[#131516] text-white'
                        : isSelected
                          ? 'border-[#087B65] bg-[#EBF5F2] text-[#087B65]'
                          : 'border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63] hover:border-[#131516] hover:text-[#131516]'
                    }`}
                  >
                    {getStageLabel(st)}
                  </button>
                );
              })}
            </div>

            <div className="space-y-3 border-t border-[#ECEFF1] pt-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#525B63]">
                    次のアクション
                  </label>
                  <input
                    type="text"
                    value={nextAction}
                    onChange={(e) => setNextAction(e.target.value)}
                    placeholder="例：共通の知人経由で紹介依頼"
                    className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-2.5 text-[12px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#525B63]">
                    期日
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    aria-label="アクション期日"
                    className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-2.5 font-mono text-[12px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#525B63]">
                  投資メモ・確認事項
                </label>
                <textarea
                  rows={4}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="プロダクト所感、既存ポートフォリオとの競合有無、面談で確認したい論点..."
                  className="w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-2.5 text-[12px] leading-relaxed text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11.5px] font-medium text-[#087B65]">
                  {saveFeedback ||
                    (candidate.pipeline
                      ? `最終更新: ${formatRelativeTimeJa(candidate.pipeline.updated_at)}`
                      : '')}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSavePipeline()}
                  disabled={saving}
                  className="rounded-lg bg-[#131516] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-50"
                >
                  {saving ? '保存中...' : 'メモ・アクションを保存'}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'outreach' && (
          <div className="space-y-5">
            {/* Section 1: 1-Click Internal IC / Team Share Brief */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#131516]">
                  <FileText className="h-3.5 w-3.5 text-[#087B65]" />
                  社内共有ブリーフ（IC・定例メモ）
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyBrief()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#131516] hover:border-[#131516]"
                >
                  {briefCopied ? (
                    <>
                      <Check className="h-3 w-3 text-[#087B65]" />
                      <span className="text-[#087B65]">コピー済み</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>ブリーフをコピー</span>
                    </>
                  )}
                </button>
              </div>

              <div
                className="inline-flex rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-0.5 text-[11.5px]"
                role="group"
                aria-label="共有フォーマット選択"
              >
                <button
                  type="button"
                  onClick={() => setBriefFormat('slack')}
                  aria-pressed={briefFormat === 'slack'}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    briefFormat === 'slack'
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  Slack・チャット用
                </button>
                <button
                  type="button"
                  onClick={() => setBriefFormat('markdown')}
                  aria-pressed={briefFormat === 'markdown'}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    briefFormat === 'markdown'
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  Notion・Markdown用
                </button>
              </div>

              <textarea
                aria-label="社内共有ブリーフ本文"
                rows={8}
                value={briefText}
                onChange={(e) => setBriefText(e.target.value)}
                className="w-full rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] p-3 font-mono text-[11.5px] leading-relaxed text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Section 2: Direct DM vs Warm Intro via Connector Investor */}
            <div className="space-y-2.5 border-t border-[#ECEFF1] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#131516]">
                  {outreachMode === 'warm_intro' ? (
                    <Users className="h-3.5 w-3.5 text-[#087B65]" />
                  ) : (
                    <Mail className="h-3.5 w-3.5 text-[#087B65]" />
                  )}
                  アウトリーチ文面（編集可）
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyOutreach()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#131516] hover:border-[#131516]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-[#087B65]" />
                      <span className="text-[#087B65]">コピー済み</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>文面をコピー</span>
                    </>
                  )}
                </button>
              </div>

              <div
                className="grid grid-cols-2 rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-0.5 text-[11.5px]"
                role="group"
                aria-label="アプローチ方式切替"
              >
                <button
                  type="button"
                  onClick={() => setOutreachMode('direct')}
                  aria-pressed={outreachMode === 'direct'}
                  className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    outreachMode === 'direct'
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  本人へ直接DM
                </button>
                <button
                  type="button"
                  onClick={() => setOutreachMode('warm_intro')}
                  aria-pressed={outreachMode === 'warm_intro'}
                  className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    outreachMode === 'warm_intro'
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  投資家経由で紹介依頼
                </button>
              </div>

              {outreachMode === 'warm_intro' && (
                <div className="rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] p-2.5">
                  <label
                    htmlFor="warm-intro-connector"
                    className="mb-1 block text-[11px] font-semibold text-[#454E56]"
                  >
                    経由する注目投資家（観測済み {connectors.length}名）
                  </label>
                  {connectors.length > 0 ? (
                    <select
                      id="warm-intro-connector"
                      value={selectedConnectorIdx}
                      onChange={(e) => setSelectedConnectorIdx(Number(e.target.value))}
                      className="h-8.5 w-full rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px] text-[#131516] focus:border-[#131516] focus:outline-none"
                    >
                      {connectors.map((conn, idx) => (
                        <option key={`${conn.label}-${idx}`} value={idx}>
                          {conn.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-[11px] text-[#6F7880]">
                      この候補に紐づく投資家アカウントはまだ観測されていません。宛先名（〇〇）を補記してご利用ください。
                    </p>
                  )}
                </div>
              )}

              <textarea
                aria-label="アウトリーチ文面本文"
                rows={8}
                value={outreachText}
                onChange={(e) => setOutreachText(e.target.value)}
                className="w-full rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] p-3 text-[12px] leading-relaxed text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Structured Profile Metadata */}
            <div className="space-y-3 border-t border-[#ECEFF1] pt-4 text-[12px]">
              <div className="text-[12px] font-bold text-[#131516]">基本情報・調達照合</div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                <div>
                  <dt className="text-[10.5px] text-[#6F7880]">ハンドル / 識別子</dt>
                  <dd className="truncate font-mono text-[#131516]">{candidate.handle || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[10.5px] text-[#6F7880]">初回観測日</dt>
                  <dd className="font-mono text-[#131516]">
                    {formatDateTimeJa(candidate.first_observed_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10.5px] text-[#6F7880]">創業者・代表</dt>
                  <dd className="text-[#131516]">
                    {candidate.founder_names.length > 0
                      ? candidate.founder_names.join(', ')
                      : '公開情報から未特定'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10.5px] text-[#6F7880]">セクター</dt>
                  <dd className="text-[#131516]">
                    {candidate.sectors.length > 0 ? candidate.sectors.join(' / ') : '未分類'}
                  </dd>
                </div>
              </dl>

              {candidate.classification_rationale && (
                <div className="rounded-lg border border-[#ECEFF1] bg-[#FAFBFB] p-2.5">
                  <div className="text-[10.5px] font-semibold text-[#525B63]">自動分類の根拠</div>
                  <p className="mt-0.5 text-[11.5px] text-[#323B43]">
                    {candidate.classification_rationale}
                  </p>
                </div>
              )}

              {fundingEvents.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-semibold text-[#131516]">資金調達・発表履歴</div>
                  {fundingEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-[#DFE3E6] p-2.5 text-[11.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#131516]">
                          {ev.round_name}
                          {ev.amount_text ? ` · ${ev.amount_text}` : ''}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#6F7880]">
                          {formatDateTimeJa(ev.announced_at)}
                        </span>
                      </div>
                      {ev.is_lead_detected && ev.lead_days !== null && (
                        <div className="mt-1 text-[11px] font-semibold text-[#087B65]">
                          先行検知実績: 公表の {ev.lead_days} 日前にシグナルを記録
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Inline Fast-Triage Dismiss Reason Picker */}
      {showDismissPicker && (
        <div className="shrink-0 border-t border-[#DFE3E6] bg-[#FFFDF9] px-4 py-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#454E56]">
              見送り理由を選択（1クリックで一覧から非表示）
            </span>
            <button
              type="button"
              onClick={() => setShowDismissPicker(false)}
              aria-label="理由選択を閉じる"
              className="text-[#6F7880] hover:text-[#131516]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DISMISS_REASONS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void handleConfirmDismiss(r.id)}
                className="rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 text-[11px] font-medium text-[#323B43] transition-colors hover:border-[#131516] hover:bg-[#131516] hover:text-white"
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Quick-Triage Bar (Always 1-click clear next action) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#ECEFF1] bg-[#FAFBFB] px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          {candidate.pipeline ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSavePipeline('outreach_prep')}
              className="rounded-lg border border-[#DFE3E6] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#131516] hover:border-[#131516] disabled:opacity-50"
            >
              コンタクト準備へ
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSavePipeline('to_research')}
              className="rounded-lg border border-[#DFE3E6] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#131516] hover:border-[#131516] disabled:opacity-50"
            >
              要調査へ保存 (S)
            </button>
          )}

          {candidate.dismissed_at && onRestoreDismissed ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onRestoreDismissed(candidate)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#BEE3D8] bg-[#EDF7F4] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#087B65] hover:bg-[#DFF2EC]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>見送り解除</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => setShowDismissPicker((v) => !v)}
              aria-expanded={showDismissPicker}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
                showDismissPicker
                  ? 'border-[#131516] bg-[#131516] text-white'
                  : 'border-transparent text-[#6F7880] hover:bg-[#ECEFF1] hover:text-[#131516]'
              }`}
            >
              <EyeOff className="h-3 w-3" />
              <span>見送り (X)</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('outreach')}
          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#087B65] hover:underline"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span>共有・文面を作成</span>
        </button>
      </div>
    </div>
  );
}
