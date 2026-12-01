import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  Columns2,
  EyeOff,
  Filter,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { Candidate, SavedSearch } from '../types';
import {
  cleanSummaryText,
  formatInvestorCountSummary,
  formatRelativeTimeJa,
  getEntityCategoryLabel,
  getFundingStatusMeta,
  getPlatformShortLabel,
  getSignalStrengthTier,
} from '../lib/displayFormat';
import { getDismissReasonLabel, type DismissReasonId } from '../lib/sourcingWorkflow';
import {
  EntityAvatar,
  InvestorAvatarStack,
  SegmentedRatioBar,
  SourceIconGlyph,
} from './VisualPrimitives';

export interface DiscoveryFilters {
  category: string;
  q: string;
  platform: string;
  sector: string;
  timeframe: string;
  fundingStatus: string;
  minInvestors: number;
  minOrgs: number;
  minThesisFit: number;
  unreadOnly: boolean;
  applyThesis: boolean;
  includeDismissed: boolean;
  sort: string;
}

interface DiscoveryStats {
  startupCount: number;
  founderCount: number;
  convergedCount: number;
  filteredNonStartupCount: number;
  trackedXCount: number;
  trackedBlueskyCount: number;
  xConnected: boolean;
  lastObservedAt: string | null;
  dismissedCount: number;
}

interface DiscoveryFeedProps {
  candidates: Candidate[];
  loading: boolean;
  stats: DiscoveryStats;
  filters: DiscoveryFilters;
  onChangeFilters: (next: DiscoveryFilters) => void;
  onResetFilters: () => void;
  selectedId: number | null;
  onSelectCandidate: (candidate: Candidate) => void;
  onOpenSplitView?: () => void;
  onCloseSplitView?: () => void;
  onQuickSavePipeline: (candidate: Candidate) => void;
  onSaveAndAdvance?: (candidate: Candidate) => void;
  onDismissCandidate?: (candidate: Candidate, reason: DismissReasonId) => void;
  onRestoreDismissed?: (candidate: Candidate) => void;
  lastDismissedUndo?: { candidate: Candidate; reason: DismissReasonId } | null;
  onUndoDismiss?: () => void;
  onClearUndo?: () => void;
  savedSearches: SavedSearch[];
  onSaveSearch: (name: string) => Promise<void>;
  onDeleteSavedSearch: (id: number) => Promise<void>;
  onNavigateDataStatus: () => void;
  topGuideSlot?: React.ReactNode;
  topSpotlightSlot?: React.ReactNode;
  detailSlot?: React.ReactNode;
}

const SECTORS = [
  'AI / LLM',
  'B2B SaaS',
  'DeepTech',
  'FinTech',
  'Robotics',
  'Healthcare',
  'Climate',
  'DevTools',
  'Security',
  'Consumer',
];

const FUNDING_OPTIONS = [
  { value: 'all', label: 'すべての調達・発表状態' },
  { value: 'lead_detected', label: '先行検知実績' },
  { value: 'founding_signal', label: '創業準備シグナル' },
  { value: 'funding_unconfirmed', label: '調達発表未確認' },
  { value: 'product_announced', label: '創業・製品発表済み' },
  { value: 'funding_announced', label: '資金調達発表済み' },
  { value: 'funding_unknown', label: '調達状況不明' },
];

const FUNDING_TEXT_TONE: Record<'signal' | 'info' | 'warning' | 'neutral', string> = {
  signal: 'text-[#087B65]',
  info: 'text-[#2458A6]',
  warning: 'text-[#9A580D]',
  neutral: 'text-[#525B63]',
};

type DensityMode = 'comfortable' | 'compact';

function MetricBarCell({
  score,
  tone,
}: {
  score: number | null;
  tone: 'signal' | 'thesis';
}) {
  if (score === null) {
    return (
      <div className="flex flex-col items-end">
        <span className="font-mono text-[14px] font-medium tabular-nums text-[#8A939B]">—</span>
        <span className="mt-1 text-[11px] text-[#8A939B]">対象外</span>
      </div>
    );
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const tier = getSignalStrengthTier(clamped);

  const numberClass =
    tone === 'signal'
      ? tier.level === 'high'
        ? 'text-[#087B65]'
        : tier.level === 'medium'
          ? 'text-[#131516]'
          : 'text-[#525B63]'
      : clamped >= 65
        ? 'text-[#2458A6]'
        : 'text-[#131516]';

  const barClass =
    tone === 'signal'
      ? tier.level === 'high'
        ? 'bg-[#087B65]'
        : tier.level === 'medium'
          ? 'bg-[#2458A6]'
          : 'bg-[#8A939B]'
      : clamped >= 65
        ? 'bg-[#2458A6]'
        : 'bg-[#6F7880]';

  return (
    <div className="flex flex-col items-end gap-1.5">
      <span
        className={`font-mono leading-none tabular-nums ${
          tone === 'signal' ? 'text-[15px] font-bold' : 'text-[14px] font-semibold'
        } ${numberClass}`}
      >
        {clamped}
      </span>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#E9EDF0]">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}

export function DiscoveryFeed({
  candidates,
  loading,
  stats,
  filters,
  onChangeFilters,
  onResetFilters,
  selectedId,
  onSelectCandidate,
  onOpenSplitView,
  onCloseSplitView,
  onQuickSavePipeline,
  onSaveAndAdvance,
  onDismissCandidate,
  onRestoreDismissed,
  lastDismissedUndo,
  onUndoDismiss,
  onClearUndo,
  savedSearches,
  onSaveSearch,
  onDeleteSavedSearch,
  onNavigateDataStatus,
  topGuideSlot,
  topSpotlightSlot,
  detailSlot,
}: DiscoveryFeedProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [density, setDensity] = useState<DensityMode>('comfortable');
  const [saveSearchName, setSaveSearchName] = useState('');
  const [savingSearch, setSavingSearch] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isSplitOpen = Boolean(detailSlot);

  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (filters.platform !== 'all') count++;
    if (filters.sector !== 'all') count++;
    if (filters.timeframe !== 'all') count++;
    if (filters.fundingStatus !== 'all') count++;
    if (filters.minOrgs > 0) count++;
    if (filters.minThesisFit > 0) count++;
    return count;
  }, [filters]);

  const hasAnyFilter =
    filters.category !== 'all_eligible' ||
    filters.q.trim() !== '' ||
    filters.minInvestors > 0 ||
    filters.unreadOnly ||
    filters.applyThesis ||
    filters.includeDismissed ||
    activeAdvancedCount > 0;

  // Keyboard shortcuts: / focuses search, j/k or ArrowDown/ArrowUp moves selection, s saves & advances, x dismisses & advances, Escape returns to full table
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape' && !isInput && isSplitOpen && onCloseSplitView) {
        e.preventDefault();
        onCloseSplitView();
        return;
      }

      if (isInput || candidates.length === 0) return;

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        const idx = candidates.findIndex((c) => c.id === selectedId);
        const nextIdx = idx < 0 ? 0 : Math.min(candidates.length - 1, idx + 1);
        onSelectCandidate(candidates[nextIdx]);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        const idx = candidates.findIndex((c) => c.id === selectedId);
        const prevIdx = idx <= 0 ? 0 : idx - 1;
        onSelectCandidate(candidates[prevIdx]);
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        const active = candidates.find((c) => c.id === selectedId) ?? candidates[0];
        if (active) {
          if (onSaveAndAdvance) onSaveAndAdvance(active);
          else onQuickSavePipeline(active);
        }
      } else if (e.key.toLowerCase() === 'x' && onDismissCandidate) {
        e.preventDefault();
        const active = candidates.find((c) => c.id === selectedId) ?? candidates[0];
        if (active && !active.dismissed_at) {
          onDismissCandidate(active, 'out_of_sector');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    candidates,
    selectedId,
    isSplitOpen,
    onSelectCandidate,
    onCloseSplitView,
    onSaveAndAdvance,
    onQuickSavePipeline,
    onDismissCandidate,
  ]);

  const applySavedSearch = (s: SavedSearch) => {
    onChangeFilters({
      category: s.filters.category || 'all_eligible',
      q: s.filters.q || '',
      platform: s.filters.platform || 'all',
      sector: s.filters.sector || 'all',
      timeframe: s.filters.timeframe || 'all',
      fundingStatus: s.filters.fundingStatus || 'all',
      minInvestors: s.filters.minInvestors ?? 0,
      minOrgs: s.filters.minOrgs ?? 0,
      minThesisFit: s.filters.minThesisFit ?? 0,
      unreadOnly: Boolean(s.filters.unreadOnly),
      applyThesis: filters.applyThesis,
      includeDismissed: false,
      sort: s.filters.sort || 'signal_strength',
    });
  };

  const handleSaveCurrentSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveSearchName.trim()) return;
    setSavingSearch(true);
    try {
      await onSaveSearch(saveSearchName.trim());
      setSaveSearchName('');
    } finally {
      setSavingSearch(false);
    }
  };

  const unreadCount = useMemo(
    () => candidates.filter((c) => !c.is_viewed).length,
    [candidates]
  );

  const rowPadY = density === 'compact' ? 'py-2.5' : 'py-4';

  const renderSortHeader = (
    sortKey: string,
    label: string,
    align: 'left' | 'right' = 'right'
  ) => {
    const active = filters.sort === sortKey;
    return (
      <button
        type="button"
        onClick={() => onChangeFilters({ ...filters, sort: sortKey })}
        className={`inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-semibold transition-colors ${
          align === 'right' ? 'justify-end' : 'justify-start'
        } ${active ? 'text-[#131516]' : 'text-[#525B63] hover:text-[#131516]'}`}
        aria-pressed={active}
      >
        <span>{label}</span>
        {active && <ArrowDown className="h-3.5 w-3.5 text-[#087B65]" aria-hidden="true" />}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {topGuideSlot}
      {topSpotlightSlot}

      {/* Situational Intelligence Strip (Single-Elevation Obsidian, Hairline Dividers) */}
      <section
        aria-label="観測サマリー"
        className="overflow-hidden rounded-xl bg-[#131516] text-white"
      >
        <div className="flex flex-col lg:flex-row lg:items-stretch lg:justify-between">
          {/* Clickable KPI Quick-Filters separated by clean hairlines */}
          <div className="grid grid-cols-3 divide-x divide-white/10">
            <button
              type="button"
              onClick={() =>
                onChangeFilters({
                  ...filters,
                  category: filters.category === 'startup' ? 'all_eligible' : 'startup',
                })
              }
              aria-pressed={filters.category === 'startup'}
              className={`relative px-5 py-4 text-left transition-colors sm:px-6 sm:py-5 ${
                filters.category === 'startup'
                  ? 'bg-[#192924]'
                  : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="text-[12px] font-medium text-[#A3ACB3]">スタートアップ</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-[26px] font-bold leading-none tabular-nums text-white">
                  {stats.startupCount}
                </span>
                <span className="text-[12px] text-[#8A939B]">社</span>
              </div>
              {filters.category === 'startup' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#2EC492]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeFilters({
                  ...filters,
                  category:
                    filters.category === 'founder_candidate' ? 'all_eligible' : 'founder_candidate',
                })
              }
              aria-pressed={filters.category === 'founder_candidate'}
              className={`relative px-5 py-4 text-left transition-colors sm:px-6 sm:py-5 ${
                filters.category === 'founder_candidate'
                  ? 'bg-[#192924]'
                  : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="text-[12px] font-medium text-[#A3ACB3]">創業者候補</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-[26px] font-bold leading-none tabular-nums text-white">
                  {stats.founderCount}
                </span>
                <span className="text-[12px] text-[#8A939B]">名</span>
              </div>
              {filters.category === 'founder_candidate' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#2EC492]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeFilters({
                  ...filters,
                  minInvestors: filters.minInvestors >= 2 ? 0 : 2,
                })
              }
              aria-pressed={filters.minInvestors >= 2}
              className={`relative px-5 py-4 text-left transition-colors sm:px-6 sm:py-5 ${
                filters.minInvestors >= 2
                  ? 'bg-[#192924]'
                  : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="text-[12px] font-medium text-[#A3ACB3]">複数投資家集中</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-[26px] font-bold leading-none tabular-nums text-[#2EC492]">
                  {stats.convergedCount}
                </span>
                <span className="text-[12px] text-[#8A939B]">件</span>
              </div>
              {filters.minInvestors >= 2 && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#2EC492]" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Right: Composition Bar + Data Source Shortcut */}
          <div className="flex flex-col justify-center gap-2.5 border-t border-white/10 px-5 py-4 sm:px-6 lg:w-[440px] lg:border-l lg:border-t-0">
            <div className="flex items-center justify-between gap-3 text-[12px]">
              <span className="whitespace-nowrap text-[#A3ACB3]">
                対象構成
                <span className="ml-2 font-mono text-[11.5px] tabular-nums text-[#8A939B]">
                  非対象 {stats.filteredNonStartupCount}件除外
                </span>
              </span>
              <button
                type="button"
                onClick={onNavigateDataStatus}
                className={`inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium transition-colors ${
                  stats.xConnected
                    ? 'text-[#2EC492] hover:text-white'
                    : 'text-[#F0B469] hover:text-white'
                }`}
              >
                <span>
                  {stats.xConnected
                    ? `X接続中 · ${formatRelativeTimeJa(stats.lastObservedAt)}`
                    : 'X未接続 · 補助ソース稼働中'}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
            <SegmentedRatioBar
              onDark
              height={7}
              segments={[
                {
                  key: 'startup',
                  label: 'スタートアップ',
                  value: stats.startupCount,
                  color: '#2EC492',
                },
                {
                  key: 'founder',
                  label: '創業者候補',
                  value: stats.founderCount,
                  color: '#62A3E8',
                },
                {
                  key: 'excluded',
                  label: '除外済みノイズ',
                  value: Math.min(stats.filteredNonStartupCount, Math.max(stats.startupCount, 12)),
                  color: '#3A4147',
                },
              ]}
            />
            <div className="flex items-center justify-between text-[11.5px] text-[#9BA3AA]">
              <span className="inline-flex items-center gap-4">
                <span className="text-[#2EC492]">スタートアップ</span>
                <span className="text-[#62A3E8]">創業者候補</span>
              </span>
              <span className="font-mono tabular-nums">
                最終観測 {formatRelativeTimeJa(stats.lastObservedAt)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Streamlined Command & Filter Bar */}
      <section className="rounded-xl border border-[#DFE3E6] bg-white">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 sm:px-5">
          {/* Search Input */}
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F7880]" />
            <input
              ref={searchInputRef}
              type="text"
              value={filters.q}
              onChange={(e) => onChangeFilters({ ...filters, q: e.target.value })}
              placeholder="企業名・起業家・領域・投資家名で絞り込み..."
              className="h-10 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] pl-10 pr-12 text-[13px] text-[#131516] placeholder-[#8A939B] focus:border-[#131516] focus:bg-white focus:outline-none"
            />
            {filters.q ? (
              <button
                type="button"
                onClick={() => onChangeFilters({ ...filters, q: '' })}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6F7880] hover:text-[#131516]"
                aria-label="検索をクリア"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-[#D4D9DD] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#6F7880]">
                /
              </kbd>
            )}
          </div>

          {/* Category Segmented Toggle */}
          <div className="inline-flex rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-1 text-[12.5px]">
            {[
              { id: 'all_eligible', label: 'すべて' },
              { id: 'startup', label: 'スタートアップ' },
              { id: 'founder_candidate', label: '創業者候補' },
            ].map((tab) => {
              const active = filters.category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeFilters({ ...filters, category: tab.id })}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors ${
                    active
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* High-Frequency Toggles */}
          <button
            type="button"
            onClick={() =>
              onChangeFilters({ ...filters, applyThesis: !filters.applyThesis })
            }
            aria-pressed={filters.applyThesis}
            title="「投資テーマ設定」で登録した領域・除外キーワードに一致する候補だけ表示"
            className={`h-10 whitespace-nowrap rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors ${
              filters.applyThesis
                ? 'border-[#087B65] bg-[#EBF5F2] text-[#087B65]'
                : 'border-[#DFE3E6] bg-white text-[#454E56] hover:bg-[#F7F8F9]'
            }`}
          >
            テーマ一致のみ
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeFilters({ ...filters, unreadOnly: !filters.unreadOnly })
            }
            aria-pressed={filters.unreadOnly}
            className={`inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors ${
              filters.unreadOnly
                ? 'border-[#131516] bg-[#131516] text-white'
                : 'border-[#DFE3E6] bg-white text-[#454E56] hover:bg-[#F7F8F9]'
            }`}
          >
            <span>未確認</span>
            {unreadCount > 0 && (
              <span className="font-mono text-[11.5px] tabular-nums opacity-80">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Sort Dropdown (always accessible on mobile and quick-switch) */}
          <select
            aria-label="並び替え"
            value={filters.sort}
            onChange={(e) => onChangeFilters({ ...filters, sort: e.target.value })}
            className="h-10 rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12.5px] font-medium text-[#131516] focus:border-[#131516] focus:outline-none"
          >
            <option value="investors">投資家数順</option>
            <option value="signal_strength">シグナル強度順</option>
            <option value="thesis_fit">テーマ適合度順</option>
            <option value="recent">最新観測順</option>
          </select>

          {/* Advanced Filter Toggle */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className={`inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors ${
              showAdvanced || activeAdvancedCount > 0
                ? 'border-[#131516] bg-[#F2F4F6] text-[#131516]'
                : 'border-[#DFE3E6] bg-white text-[#454E56] hover:bg-[#F7F8F9]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>詳細条件</span>
            {activeAdvancedCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#131516] px-1.5 font-mono text-[11px] text-white">
                {activeAdvancedCount}
              </span>
            )}
          </button>

          {hasAnyFilter && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] font-medium text-[#525B63] hover:bg-[#F7F8F9] hover:text-[#131516]"
              title="条件をリセット"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>解除</span>
            </button>
          )}
        </div>

        {/* Saved Searches Quick Strip (if any) */}
        {savedSearches.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#ECEFF1] bg-[#FAFBFB] px-4 py-2.5 text-[12px] sm:px-5">
            <span className="font-medium text-[#6F7880]">保存検索:</span>
            {savedSearches.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 text-[#131516]"
              >
                <button
                  type="button"
                  onClick={() => applySavedSearch(s)}
                  className="font-medium hover:text-[#087B65]"
                >
                  {s.name}
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteSavedSearch(s.id)}
                  className="text-[#8A939B] hover:text-[#B42318]"
                  aria-label={`${s.name}を削除`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Expandable Advanced Filter Drawer */}
        {showAdvanced && (
          <div className="space-y-4 border-t border-[#ECEFF1] bg-[#FAFBFB] px-5 py-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[#525B63]">
                  セクター
                </label>
                <select
                  value={filters.sector}
                  onChange={(e) => onChangeFilters({ ...filters, sector: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12.5px] text-[#131516]"
                >
                  <option value="all">全セクター</option>
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[#525B63]">
                  観測ソース
                </label>
                <select
                  value={filters.platform}
                  onChange={(e) => onChangeFilters({ ...filters, platform: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12.5px] text-[#131516]"
                >
                  <option value="all">すべてのソース</option>
                  <option value="x_api_v2">X（公式API）</option>
                  <option value="bluesky">Bluesky</option>
                  <option value="note">note一次発信</option>
                  <option value="prtimes">PR TIMES</option>
                  <option value="github">GitHub</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[#525B63]">
                  調達・発表ステータス
                </label>
                <select
                  value={filters.fundingStatus}
                  onChange={(e) =>
                    onChangeFilters({ ...filters, fundingStatus: e.target.value })
                  }
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12.5px] text-[#131516]"
                >
                  {FUNDING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[11.5px] font-medium text-[#525B63]">
                  観測期間
                </label>
                <select
                  value={filters.timeframe}
                  onChange={(e) => onChangeFilters({ ...filters, timeframe: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12.5px] text-[#131516]"
                >
                  <option value="all">全期間</option>
                  <option value="7d">直近7日</option>
                  <option value="30d">直近30日</option>
                  <option value="90d">直近90日</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF1] pt-3.5">
              <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#454E56]">
                <label className="inline-flex items-center gap-2">
                  <span>最小投資家数:</span>
                  <select
                    value={filters.minInvestors}
                    onChange={(e) =>
                      onChangeFilters({ ...filters, minInvestors: Number(e.target.value) })
                    }
                    className="h-8 rounded-md border border-[#DFE3E6] bg-white px-2.5 font-mono text-[12px]"
                  >
                    <option value={0}>指定なし</option>
                    <option value={1}>1名以上</option>
                    <option value={2}>2名以上</option>
                    <option value={3}>3名以上</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-2">
                  <span>独立VC・機関:</span>
                  <select
                    value={filters.minOrgs}
                    onChange={(e) =>
                      onChangeFilters({ ...filters, minOrgs: Number(e.target.value) })
                    }
                    className="h-8 rounded-md border border-[#DFE3E6] bg-white px-2.5 font-mono text-[12px]"
                  >
                    <option value={0}>指定なし</option>
                    <option value={2}>2社以上</option>
                    <option value={3}>3社以上</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-2">
                  <span>テーマ適合下限:</span>
                  <select
                    value={filters.minThesisFit}
                    onChange={(e) =>
                      onChangeFilters({ ...filters, minThesisFit: Number(e.target.value) })
                    }
                    className="h-8 rounded-md border border-[#DFE3E6] bg-white px-2.5 font-mono text-[12px]"
                  >
                    <option value={0}>指定なし</option>
                    <option value={50}>50以上</option>
                    <option value={70}>70以上</option>
                  </select>
                </label>
              </div>

              <form onSubmit={handleSaveCurrentSearch} className="flex items-center gap-2">
                <input
                  type="text"
                  value={saveSearchName}
                  onChange={(e) => setSaveSearchName(e.target.value)}
                  placeholder="条件名を入力して保存..."
                  className="h-8 w-48 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px] focus:border-[#131516] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingSearch || !saveSearchName.trim()}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-[#131516] px-3 text-[12px] font-medium text-white hover:bg-[#2A2F33] disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>保存</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </section>

      {/* Main Hybrid Comparison Table + Optional Split Detail Workspace */}
      <div
        className={`grid items-start gap-6 ${
          isSplitOpen
            ? 'lg:grid-cols-[minmax(0,1fr)_440px] xl:grid-cols-[minmax(0,1fr)_470px]'
            : 'grid-cols-1'
        }`}
      >
        {/* Left / Full-Width Comparison Table Container */}
        <section
          aria-label="候補一覧テーブル"
          className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white"
        >
          {/* Table Utility Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#ECEFF1] bg-[#FAFBFB] px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-2.5 text-[12.5px] text-[#525B63]">
              <span className="whitespace-nowrap">
                <strong className="font-mono text-[14px] font-bold tabular-nums text-[#131516]">
                  {candidates.length}
                </strong>{' '}
                件の候補
              </span>
              {!isSplitOpen && (
                <>
                  <span className="hidden text-[#CBD2D6] sm:inline">|</span>
                  <span className="hidden text-[12px] text-[#6F7880] sm:inline">
                    ↑↓ / J・Kで移動 · Sで要調査保存 · Xで見送り · Escで全幅比較
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(stats.dismissedCount > 0 || filters.includeDismissed) && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      includeDismissed: !filters.includeDismissed,
                    })
                  }
                  aria-pressed={filters.includeDismissed}
                  className={`inline-flex h-7.5 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                    filters.includeDismissed
                      ? 'border-[#131516] bg-[#131516] text-white'
                      : 'border-[#DFE3E6] bg-white text-[#525B63] hover:border-[#131516] hover:text-[#131516]'
                  }`}
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>見送り済み {stats.dismissedCount}件</span>
                </button>
              )}

              {/* Row Density Segmented Control (Desktop/Tablet) */}
              <div
                className="hidden items-center rounded-lg border border-[#DFE3E6] bg-white p-0.5 text-[11.5px] md:inline-flex"
                role="group"
                aria-label="表示密度"
              >
                <button
                  type="button"
                  onClick={() => setDensity('comfortable')}
                  aria-pressed={density === 'comfortable'}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                    density === 'comfortable'
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  標準
                </button>
                <button
                  type="button"
                  onClick={() => setDensity('compact')}
                  aria-pressed={density === 'compact'}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                    density === 'compact'
                      ? 'bg-[#131516] text-white'
                      : 'text-[#525B63] hover:text-[#131516]'
                  }`}
                >
                  コンパクト
                </button>
              </div>

              {/* Layout Mode Toggle: Full Table vs Split Detail (Desktop) */}
              {(onOpenSplitView || onCloseSplitView) && (
                <div
                  className="hidden items-center rounded-lg border border-[#DFE3E6] bg-white p-0.5 text-[11.5px] lg:inline-flex"
                  role="group"
                  aria-label="レイアウト表示切替"
                >
                  <button
                    type="button"
                    onClick={() => onCloseSplitView?.()}
                    aria-pressed={!isSplitOpen}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                      !isSplitOpen
                        ? 'bg-[#131516] text-white'
                        : 'text-[#525B63] hover:text-[#131516]'
                    }`}
                  >
                    <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>テーブル比較</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSplitView?.()}
                    disabled={candidates.length === 0}
                    aria-pressed={isSplitOpen}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors disabled:opacity-40 ${
                      isSplitOpen
                        ? 'bg-[#131516] text-white'
                        : 'text-[#525B63] hover:text-[#131516]'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>分割詳細</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Instant Undo Banner after Fast Triage Dismiss */}
          {lastDismissedUndo && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE3E6] bg-[#131516] px-4 py-2.5 text-[12.5px] text-white sm:px-5"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold">
                  「{lastDismissedUndo.candidate.name}」を見送り（
                  {getDismissReasonLabel(lastDismissedUndo.reason)}）にしました
                </span>
              </div>
              <div className="flex items-center gap-2">
                {onUndoDismiss && (
                  <button
                    type="button"
                    onClick={onUndoDismiss}
                    className="inline-flex items-center gap-1 rounded-md bg-[#2EC492] px-2.5 py-1 text-[12px] font-bold text-[#0E1A16] hover:bg-[#3BD2A0]"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>元に戻す</span>
                  </button>
                )}
                {onClearUndo && (
                  <button
                    type="button"
                    onClick={onClearUndo}
                    aria-label="通知を閉じる"
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-[#A3ACB3] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="divide-y divide-[#ECEFF1]">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-5 py-4 animate-pulse">
                  <div className="h-9 w-9 shrink-0 rounded-lg bg-[#EAECEF]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-48 rounded bg-[#EAECEF]" />
                    <div className="h-3.5 w-80 max-w-full rounded bg-[#F2F4F6]" />
                  </div>
                  <div className="hidden h-4 w-24 rounded bg-[#F2F4F6] md:block" />
                  <div className="hidden h-4 w-24 rounded bg-[#F2F4F6] lg:block" />
                  <div className="h-6 w-14 rounded bg-[#EAECEF]" />
                </div>
              ))}
            </div>
          ) : candidates.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63]">
                <Filter className="h-5 w-5" />
              </div>
              <p className="text-[15px] font-bold text-[#131516]">
                現在の絞り込み条件に一致する候補がありません
              </p>
              <p className="mt-1.5 text-[13px] text-[#525B63]">
                条件を緩めるか、投資テーマ適用・未確認フィルタを解除してください。
              </p>
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#131516] px-4 py-2.5 text-[12.5px] font-semibold text-white hover:bg-[#2A2F33]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>すべての条件をリセット</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop & Tablet Precision Comparison Table */}
              <div className="hidden overflow-x-auto md:block" data-testid="discovery-table-wrap">
                <table className="w-full table-fixed border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#DFE3E6] bg-white">
                      <th
                        scope="col"
                        className="py-3 pl-5 pr-3 text-[12px] font-semibold text-[#525B63]"
                      >
                        候補 / 事業概要
                      </th>
                      {!isSplitOpen && (
                        <>
                          <th
                            scope="col"
                            className="w-[136px] px-3 py-3 text-[12px] font-semibold text-[#525B63] whitespace-nowrap"
                          >
                            調達・発表状態
                          </th>
                          <th
                            scope="col"
                            className="hidden w-[126px] px-3 py-3 text-[12px] font-semibold text-[#525B63] whitespace-nowrap xl:table-cell"
                          >
                            セクター
                          </th>
                        </>
                      )}
                      <th
                        scope="col"
                        className={`${isSplitOpen ? 'w-[100px]' : 'w-[114px]'} px-3 py-3`}
                      >
                        {renderSortHeader('investors', '注目投資家', 'left')}
                      </th>
                      <th
                        scope="col"
                        className={`${isSplitOpen ? 'w-[90px]' : 'w-[98px]'} px-3 py-3 text-right`}
                      >
                        {renderSortHeader('signal_strength', 'シグナル', 'right')}
                      </th>
                      {!isSplitOpen && (
                        <th scope="col" className="w-[94px] px-3 py-3 text-right">
                          {renderSortHeader('thesis_fit', 'テーマ適合', 'right')}
                        </th>
                      )}
                      <th
                        scope="col"
                        className={`${isSplitOpen ? 'w-[104px]' : 'w-[174px]'} pl-2 pr-4 py-3 text-right`}
                      >
                        {!isSplitOpen ? (
                          renderSortHeader('recent', '最終観測 / 操作', 'right')
                        ) : (
                          <span className="text-[12px] font-semibold text-[#525B63]">操作</span>
                        )}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF1]">
                    {candidates.map((c) => {
                      const isSelected = c.id === selectedId;
                      const isSaved = Boolean(c.pipeline);
                      const isDismissed = Boolean(c.dismissed_at);
                      const fundingMeta = getFundingStatusMeta(c.funding_status);
                      const platforms = c.source_platforms?.length
                        ? c.source_platforms
                        : [c.source_platform];

                      return (
                        <tr
                          key={c.id}
                          onClick={() => onSelectCandidate(c)}
                          aria-selected={isSelected}
                          className={`group cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#F0F7F5]' : 'bg-white hover:bg-[#F9FAFB]'
                          } ${isDismissed ? 'opacity-70' : ''}`}
                        >
                          {/* Column 1: Candidate Name, Category & Summary */}
                          <td className={`${rowPadY} pl-5 pr-3 align-middle`}>
                            <div className="flex min-w-0 items-start gap-3">
                              <div className="relative mt-0.5 shrink-0">
                                <EntityAvatar
                                  name={c.name}
                                  category={c.entity_category}
                                  size={density === 'compact' ? 'sm' : 'md'}
                                />
                                {!c.is_viewed && !isDismissed && (
                                  <span
                                    title="未確認"
                                    className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#087B65]"
                                  />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline gap-x-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelectCandidate(c);
                                    }}
                                    className={`truncate text-left font-bold tracking-tight transition-colors focus-visible:outline-none focus-visible:underline ${
                                      density === 'compact' ? 'text-[14px]' : 'text-[15px]'
                                    } ${
                                      isSelected
                                        ? 'text-[#087B65]'
                                        : 'text-[#131516] group-hover:text-[#087B65]'
                                    }`}
                                  >
                                    {c.name}
                                  </button>
                                  <span className="shrink-0 text-[12px] font-medium text-[#6F7880]">
                                    {getEntityCategoryLabel(c.entity_category)}
                                  </span>
                                  {c.delta_follow_count > 0 && (
                                    <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-[#087B65]">
                                      +{c.delta_follow_count}新規
                                    </span>
                                  )}
                                  {isDismissed && (
                                    <span className="shrink-0 text-[11.5px] font-medium text-[#9A580D]">
                                      見送り済: {getDismissReasonLabel(c.dismissed_reason)}
                                    </span>
                                  )}
                                </div>

                                <p className="mt-1 truncate text-[12.5px] leading-relaxed text-[#525B63]">
                                  {cleanSummaryText(c.summary, 110)}
                                </p>

                                {/* In Split Mode, surface compact unboxed status & sector inline so no signal is lost */}
                                {isSplitOpen && (
                                  <div className="mt-1.5 flex items-center gap-x-2 truncate text-[11.5px] text-[#6F7880]">
                                    <span className={`shrink-0 font-medium ${FUNDING_TEXT_TONE[fundingMeta.tone]}`}>
                                      {fundingMeta.label}
                                    </span>
                                    {c.sectors.length > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="truncate">{c.sectors[0]}</span>
                                      </>
                                    )}
                                    <span aria-hidden="true">·</span>
                                    <span className="shrink-0 font-mono tabular-nums">
                                      {formatRelativeTimeJa(c.last_observed_at)}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Column 2: Funding / Announcement Status + Primary Source */}
                          {!isSplitOpen && (
                            <td className={`${rowPadY} px-3 align-middle`}>
                              <div
                                title={fundingMeta.description}
                                className={`truncate text-[12.5px] font-semibold ${FUNDING_TEXT_TONE[fundingMeta.tone]}`}
                              >
                                {fundingMeta.label}
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[#6F7880]">
                                <SourceIconGlyph platform={platforms[0]} size="sm" />
                                <span className="truncate">
                                  {platforms
                                    .slice(0, 2)
                                    .map((p) => getPlatformShortLabel(p))
                                    .join(' / ')}
                                </span>
                              </div>
                            </td>
                          )}

                          {/* Column 3: Sector (Full-Width XL) */}
                          {!isSplitOpen && (
                            <td
                              className={`${rowPadY} hidden px-3 align-middle xl:table-cell`}
                            >
                              {c.sectors.length > 0 ? (
                                <div className="space-y-0.5">
                                  <div className="truncate text-[12.5px] font-medium text-[#2A3138]">
                                    {c.sectors[0]}
                                  </div>
                                  {c.sectors[1] && (
                                    <div className="truncate text-[11.5px] text-[#6F7880]">
                                      {c.sectors[1]}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[12px] text-[#8A939B]">未分類</span>
                              )}
                            </td>
                          )}

                          {/* Column 4: Investor Convergence */}
                          <td className={`${rowPadY} px-3 align-middle`}>
                            <div className="flex flex-col items-start gap-1">
                              <InvestorAvatarStack
                                names={c.investor_names}
                                orgs={c.investor_orgs}
                                maxVisible={3}
                              />
                              <span className="truncate font-mono text-[12px] tabular-nums text-[#323B43]">
                                {formatInvestorCountSummary(
                                  c.independent_org_count,
                                  c.unique_investor_count
                                )}
                              </span>
                            </div>
                          </td>

                          {/* Column 5: Signal Strength */}
                          <td className={`${rowPadY} px-3 align-middle text-right`}>
                            <MetricBarCell score={c.signal_strength} tone="signal" />
                            {isSplitOpen && c.thesis_fit !== null && (
                              <div className="mt-1 font-mono text-[11px] tabular-nums text-[#6F7880]">
                                適合 {Math.round(c.thesis_fit)}
                              </div>
                            )}
                          </td>

                          {/* Column 6: Thesis Fit (Full-Width) */}
                          {!isSplitOpen && (
                            <td className={`${rowPadY} px-3 align-middle text-right`}>
                              <MetricBarCell score={c.thesis_fit} tone="thesis" />
                            </td>
                          )}

                          {/* Column 7: Observed Time & Quick Triage Actions */}
                          <td className={`${rowPadY} pl-2 pr-4 align-middle text-right`}>
                            <div className="flex items-center justify-end gap-1.5">
                              {!isSplitOpen && (
                                <span className="mr-0.5 whitespace-nowrap font-mono text-[12px] tabular-nums text-[#6F7880]">
                                  {formatRelativeTimeJa(c.last_observed_at)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickSavePipeline(c);
                                }}
                                title={isSaved ? 'パイプライン保存済み' : '要調査に追加 (S)'}
                                aria-label={
                                  isSaved
                                    ? `${c.name}はパイプライン保存済み`
                                    : `${c.name}を要調査に追加`
                                }
                                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                                  isSaved
                                    ? 'border-[#131516] bg-[#131516] text-white'
                                    : 'border-[#DFE3E6] bg-white text-[#525B63] hover:border-[#131516] hover:text-[#131516]'
                                }`}
                              >
                                {isSaved ? (
                                  <BookmarkCheck className="h-3.5 w-3.5" />
                                ) : (
                                  <Bookmark className="h-3.5 w-3.5" />
                                )}
                              </button>
                              {isDismissed && onRestoreDismissed ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRestoreDismissed(c);
                                  }}
                                  title="見送りを解除して一覧に戻す"
                                  aria-label={`${c.name}の見送りを解除`}
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#BEE3D8] bg-[#EDF7F4] text-[#087B65] transition-colors hover:bg-[#DFF2EC]"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              ) : onDismissCandidate ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDismissCandidate(c, 'out_of_sector');
                                  }}
                                  title="見送り (X) — 一覧から非表示（元に戻せます）"
                                  aria-label={`${c.name}を見送り`}
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DFE3E6] bg-white text-[#6F7880] transition-colors hover:border-[#9A580D] hover:bg-[#FDF8F2] hover:text-[#9A580D]"
                                >
                                  <EyeOff className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              <ChevronRight
                                className={`h-4 w-4 shrink-0 transition-transform ${
                                  isSelected
                                    ? 'translate-x-0.5 text-[#087B65]'
                                    : 'text-[#C2C8CD] group-hover:text-[#525B63]'
                                }`}
                                aria-hidden="true"
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Hybrid List (< 768px) — Zero Horizontal Overflow */}
              <div className="divide-y divide-[#ECEFF1] md:hidden">
                {candidates.map((c) => {
                  const isSelected = c.id === selectedId;
                  const isSaved = Boolean(c.pipeline);
                  const isDismissed = Boolean(c.dismissed_at);
                  const fundingMeta = getFundingStatusMeta(c.funding_status);

                  return (
                    <div
                      key={c.id}
                      onClick={() => onSelectCandidate(c)}
                      className={`px-4 py-4 transition-colors ${
                        isSelected ? 'bg-[#F0F7F5]' : 'bg-white active:bg-[#F7F8F9]'
                      } ${isDismissed ? 'opacity-70' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <div className="relative mt-0.5 shrink-0">
                            <EntityAvatar name={c.name} category={c.entity_category} size="md" />
                            {!c.is_viewed && !isDismissed && (
                              <span
                                title="未確認"
                                className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#087B65]"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectCandidate(c);
                              }}
                              className="block max-w-full truncate text-left text-[15px] font-bold text-[#131516]"
                            >
                              {c.name}
                            </button>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-[#6F7880]">
                              <span>{getEntityCategoryLabel(c.entity_category)}</span>
                              <span aria-hidden="true">·</span>
                              <span className={`font-medium ${FUNDING_TEXT_TONE[fundingMeta.tone]}`}>
                                {fundingMeta.label}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onQuickSavePipeline(c);
                            }}
                            aria-label={
                              isSaved
                                ? `${c.name}はパイプライン保存済み`
                                : `${c.name}を要調査に追加`
                            }
                            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                              isSaved
                                ? 'border-[#131516] bg-[#131516] text-white'
                                : 'border-[#DFE3E6] bg-white text-[#525B63]'
                            }`}
                          >
                            {isSaved ? (
                              <BookmarkCheck className="h-4 w-4" />
                            ) : (
                              <Bookmark className="h-4 w-4" />
                            )}
                          </button>
                          {isDismissed && onRestoreDismissed ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRestoreDismissed(c);
                              }}
                              aria-label={`${c.name}の見送りを解除`}
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#BEE3D8] bg-[#EDF7F4] text-[#087B65]"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          ) : onDismissCandidate ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDismissCandidate(c, 'out_of_sector');
                              }}
                              aria-label={`${c.name}を見送り`}
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DFE3E6] bg-white text-[#6F7880]"
                            >
                              <EyeOff className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <p className="mt-2.5 line-clamp-2 text-[12.5px] leading-relaxed text-[#525B63]">
                        {cleanSummaryText(c.summary, 110)}
                      </p>

                      {/* Structured Mobile Comparison Strip */}
                      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#F0F2F4] pt-2.5 text-[12px]">
                        <div>
                          <div className="text-[11px] text-[#6F7880]">注目投資家</div>
                          <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#131516]">
                            {formatInvestorCountSummary(
                              c.independent_org_count,
                              c.unique_investor_count
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#6F7880]">シグナル / 適合</div>
                          <div className="mt-0.5 font-mono font-bold tabular-nums text-[#087B65]">
                            {c.signal_strength ?? '—'}
                            <span className="ml-1.5 font-normal text-[#6F7880]">
                              / {c.thesis_fit ?? '—'}
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-[#6F7880]">最終観測</div>
                          <div className="mt-0.5 font-mono tabular-nums text-[#525B63]">
                            {formatRelativeTimeJa(c.last_observed_at)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Right: Persistent Live Briefing Panel (Desktop Split Mode) */}
        {isSplitOpen && (
          <aside className="sticky top-0 overflow-hidden rounded-xl border border-[#DFE3E6] bg-white shadow-xs">
            {detailSlot}
          </aside>
        )}
      </div>
    </div>
  );
}
