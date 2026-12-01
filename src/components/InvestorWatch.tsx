import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  EntityCategory,
  InvestorTier,
  SourcePlatform,
  TrackedInvestor,
} from '../types';
import { api } from '../lib/api';
import {
  formatRelativeTimeJa,
  getEntityCategoryLabel,
  getTierLabel,
} from '../lib/displayFormat';
import {
  ConnectionStatusText,
  MiniMetricBar,
  SegmentedRatioBar,
  SourceIconGlyph,
} from './VisualPrimitives';

interface InvestorWatchProps {
  investors: TrackedInvestor[];
  xConnected: boolean;
  onAddInvestor: (payload: {
    name: string;
    organization: string;
    role_title: string;
    tier: InvestorTier;
    platform: SourcePlatform;
    handle: string;
    focus_sectors: string[];
  }) => Promise<void>;
  onToggleInvestor: (id: number) => Promise<void>;
  onSelectCandidate: (candidateId: number) => void;
}

interface RecentInvestorSignal {
  candidate_id: number;
  candidate_name: string;
  entity_category: EntityCategory;
  event_type: string;
  observed_at: string;
  evidence_url: string;
}

export function InvestorWatch({
  investors,
  xConnected,
  onAddInvestor,
  onToggleInvestor,
  onSelectCandidate,
}: InvestorWatchProps) {
  const [query, setQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | SourcePlatform>('all');
  const [tierFilter, setTierFilter] = useState<'all' | InvestorTier>('all');
  const [sortBy, setSortBy] = useState<'follows' | 'delta' | 'name'>('follows');

  // Add form drawer
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [tier, setTier] = useState<InvestorTier>('seed_vc');
  const [platform, setPlatform] = useState<SourcePlatform>('bluesky');
  const [handle, setHandle] = useState('');
  const [sectorsInput, setSectorsInput] = useState('AI / LLM, B2B SaaS');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Expanded investor detail signals
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [signalsByInvestor, setSignalsByInvestor] = useState<
    Record<number, RecentInvestorSignal[]>
  >({});
  const [loadingSignalsId, setLoadingSignalsId] = useState<number | null>(null);

  const metrics = useMemo(() => {
    const activeCount = investors.filter((i) => i.is_active).length;
    const blueskyCount = investors.filter((i) => i.platform === 'bluesky').length;
    const xCount = investors.filter((i) => i.platform === 'x_api_v2').length;
    const totalFollows = investors.reduce((sum, i) => sum + (i.observed_follow_count || 0), 0);
    const totalDelta = investors.reduce((sum, i) => sum + (i.new_follow_count || 0), 0);
    const maxFollows = Math.max(1, ...investors.map((i) => i.observed_follow_count || 0));
    return { activeCount, blueskyCount, xCount, totalFollows, totalDelta, maxFollows };
  }, [investors]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return investors
      .filter((inv) => {
        if (platformFilter !== 'all' && inv.platform !== platformFilter) return false;
        if (tierFilter !== 'all' && inv.tier !== tierFilter) return false;
        if (q) {
          const hay =
            `${inv.name} ${inv.organization} ${inv.handle} ${inv.focus_sectors.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'delta') return (b.new_follow_count || 0) - (a.new_follow_count || 0);
        if (sortBy === 'name') return a.name.localeCompare(b.name, 'ja');
        return (b.observed_follow_count || 0) - (a.observed_follow_count || 0);
      });
  }, [investors, query, platformFilter, tierFilter, sortBy]);

  const handleToggleExpand = async (inv: TrackedInvestor) => {
    if (expandedId === inv.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(inv.id);
    if (signalsByInvestor[inv.id]) return;

    setLoadingSignalsId(inv.id);
    try {
      const res = await api.getInvestorDetail(inv.id);
      setSignalsByInvestor((prev) => ({ ...prev, [inv.id]: res.recent_signals || [] }));
    } catch {
      setSignalsByInvestor((prev) => ({ ...prev, [inv.id]: [] }));
    } finally {
      setLoadingSignalsId(null);
    }
  };

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim() || !organization.trim() || !handle.trim()) {
      setFormError('氏名・所属組織・ハンドルを入力してください。');
      return;
    }
    setSubmitting(true);
    try {
      await onAddInvestor({
        name: name.trim(),
        organization: organization.trim(),
        role_title: roleTitle.trim() || 'Partner',
        tier,
        platform,
        handle: handle.trim().replace(/^@/, ''),
        focus_sectors: sectorsInput
          .split(/[,、/]/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setName('');
      setOrganization('');
      setRoleTitle('');
      setHandle('');
      setShowAddForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '追加に失敗しました。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Obsidian Situational Coverage Strip */}
      <section className="rounded-xl bg-[#131516] px-5 py-4 text-white">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">追跡投資家</div>
              <div className="mt-0.5 font-mono text-[20px] font-bold leading-none tabular-nums">
                {metrics.activeCount}
                <span className="ml-1 text-[11px] font-normal text-[#7F8890]">
                  / {investors.length}名
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">Bluesky / X登録</div>
              <div className="mt-0.5 font-mono text-[20px] font-bold leading-none tabular-nums">
                <span className="text-[#2EC492]">{metrics.blueskyCount}</span>
                <span className="mx-1 text-[13px] text-[#7F8890]">/</span>
                <span className={xConnected ? 'text-white' : 'text-[#F0B469]'}>
                  {metrics.xCount}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">累計観測フォロー</div>
              <div className="mt-0.5 font-mono text-[20px] font-bold leading-none tabular-nums">
                {metrics.totalFollows.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">検証済み新規差分</div>
              <div className="mt-0.5 font-mono text-[20px] font-bold leading-none tabular-nums text-[#2EC492]">
                +{metrics.totalDelta}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 lg:w-[300px]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#9BA3AA]">ソース別カバレッジ</span>
              <span className={xConnected ? 'text-[#2EC492]' : 'text-[#F0B469]'}>
                {xConnected ? 'X公式API 接続中' : 'X未接続（承認待機中）'}
              </span>
            </div>
            <SegmentedRatioBar
              onDark
              height={6}
              segments={[
                {
                  key: 'bluesky',
                  label: 'Bluesky 稼働中',
                  value: metrics.blueskyCount,
                  color: '#2EC492',
                },
                {
                  key: 'x',
                  label: xConnected ? 'X 稼働中' : 'X 待機中',
                  value: metrics.xCount,
                  color: xConnected ? '#62A3E8' : '#E3A04F',
                },
              ]}
            />
          </div>
        </div>
      </section>

      {/* Filter & Add Toolbar */}
      <section className="rounded-xl border border-[#DFE3E6] bg-white">
        <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7880]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="投資家名・所属VC・ハンドル・領域で検索..."
              className="h-8.5 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] pl-8.5 pr-8 text-[12.5px] text-[#131516] placeholder-[#8A939B] focus:border-[#131516] focus:bg-white focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6F7880] hover:text-[#131516]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-0.5 text-[11.5px]">
            {[
              { id: 'all', label: 'すべて' },
              { id: 'bluesky', label: 'Bluesky' },
              { id: 'x_api_v2', label: 'X' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPlatformFilter(p.id as 'all' | SourcePlatform)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  platformFilter === p.id
                    ? 'bg-[#131516] text-white'
                    : 'text-[#525B63] hover:text-[#131516]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <select
            aria-label="投資家区分"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as 'all' | InvestorTier)}
            className="h-8.5 rounded-lg border border-[#DFE3E6] bg-white px-2.5 text-[11.5px] font-medium text-[#131516]"
          >
            <option value="all">全カテゴリ</option>
            <option value="tier1_vc">主要VC</option>
            <option value="seed_vc">シードVC</option>
            <option value="angel">エンジェル</option>
            <option value="ecosystem">エコシステム</option>
          </select>

          <select
            aria-label="並び替え"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'follows' | 'delta' | 'name')}
            className="h-8.5 rounded-lg border border-[#DFE3E6] bg-white px-2.5 text-[11.5px] font-medium text-[#131516]"
          >
            <option value="follows">観測フォロー数順</option>
            <option value="delta">新規差分順</option>
            <option value="name">氏名順</option>
          </select>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#131516] px-3 text-[12px] font-semibold text-white hover:bg-[#2A2F33]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>投資家を追加</span>
          </button>
        </div>

        {/* Collapsible Add Investor Drawer */}
        {showAddForm && (
          <form
            onSubmit={handleSubmitAdd}
            className="border-t border-[#ECEFF1] bg-[#FAFBFB] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="投資家名 *"
                className="h-8.5 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
              />
              <input
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="所属VC / ファンド名 *"
                className="h-8.5 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
              />
              <input
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="役職（例: General Partner）"
                className="h-8.5 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
              />
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="公開ハンドル（@不要） *"
                className="h-8.5 rounded-md border border-[#DFE3E6] bg-white px-2.5 font-mono text-[12px]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as SourcePlatform)}
                  className="h-8 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
                >
                  <option value="bluesky">Bluesky（即時観測可）</option>
                  <option value="x_api_v2">X（公式API接続後に稼働）</option>
                </select>
                <select
                  value={tier}
                  onChange={(e) => setTier(e.target.value as InvestorTier)}
                  className="h-8 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
                >
                  <option value="tier1_vc">主要VC</option>
                  <option value="seed_vc">シードVC</option>
                  <option value="angel">エンジェル</option>
                  <option value="ecosystem">エコシステム</option>
                </select>
                <input
                  type="text"
                  value={sectorsInput}
                  onChange={(e) => setSectorsInput(e.target.value)}
                  placeholder="注目領域（カンマ区切り）"
                  className="h-8 w-52 rounded-md border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
                />
              </div>
              <div className="flex items-center gap-2">
                {formError && <span className="text-[11.5px] text-[#B42318]">{formError}</span>}
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="h-8 rounded-md border border-[#DFE3E6] bg-white px-3 text-[12px] text-[#525B63]"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-8 rounded-md bg-[#131516] px-3.5 text-[12px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-50"
                >
                  {submitting ? '登録中...' : 'リストに登録'}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Tracked Investors Ledger */}
      <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
        <div className="hidden md:grid md:grid-cols-[minmax(0,1.4fr)_140px_160px_110px_90px] items-center gap-3 border-b border-[#ECEFF1] bg-[#FAFBFB] px-4 py-2 text-[10.5px] font-semibold text-[#6F7880]">
          <span>投資家 / 所属・ハンドル</span>
          <span>接続ステータス</span>
          <span>観測フォロー / 差分</span>
          <span>有効候補</span>
          <span className="text-right">監視</span>
        </div>

        <div className="divide-y divide-[#ECEFF1]">
          {filtered.map((inv) => {
            const isExpanded = expandedId === inv.id;
            const recentSignals = signalsByInvestor[inv.id] ?? [];

            return (
              <div key={inv.id} className="bg-white">
                <div className="grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_140px_160px_110px_90px] md:items-center hover:bg-[#FAFBFB] transition-colors">
                  {/* Investor Identity */}
                  <div className="flex items-start gap-3 min-w-0">
                    <SourceIconGlyph platform={inv.platform} size="md" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[13.5px] font-bold text-[#131516] truncate">
                          {inv.name}
                        </span>
                        <span className="text-[11px] font-medium text-[#525B63]">
                          {inv.organization}
                        </span>
                        <span className="text-[10.5px] text-[#7D868E]">
                          · {getTierLabel(inv.tier)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-[#6F7880]">
                        <a
                          href={inv.profile_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono hover:text-[#087B65]"
                        >
                          @{inv.handle}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                        {inv.focus_sectors.length > 0 && (
                          <span className="truncate max-w-[200px]">
                            {inv.focus_sectors.slice(0, 3).join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Connection Status */}
                  <div>
                    <ConnectionStatusText status={inv.connection_status} />
                    <div className="mt-0.5 font-mono text-[10px] text-[#7D868E]">
                      {inv.last_synced_at
                        ? `同期 ${formatRelativeTimeJa(inv.last_synced_at)}`
                        : '同期待機中'}
                    </div>
                  </div>

                  {/* Observed Follow Volume Bar */}
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between font-mono text-[11.5px] tabular-nums">
                      <span className="font-semibold text-[#131516]">
                        {inv.observed_follow_count}
                      </span>
                      <span
                        className={`text-[10.5px] font-semibold ${
                          inv.new_follow_count > 0 ? 'text-[#087B65]' : 'text-[#8A939B]'
                        }`}
                      >
                        +{inv.new_follow_count}新規
                      </span>
                    </div>
                    <MiniMetricBar
                      value={inv.observed_follow_count}
                      max={metrics.maxFollows}
                      tone={inv.connection_status === 'active' ? 'signal' : 'muted'}
                    />
                  </div>

                  {/* Valid Candidate Drilldown Button */}
                  <div>
                    <button
                      type="button"
                      onClick={() => void handleToggleExpand(inv)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DFE3E6] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#131516] hover:border-[#131516]"
                    >
                      <span className="font-mono tabular-nums">{inv.valid_signal_count}件</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3 w-3 text-[#6F7880]" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-[#6F7880]" />
                      )}
                    </button>
                  </div>

                  {/* Tactile Active Switch */}
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={inv.is_active}
                      aria-label={`${inv.name}の監視を切替`}
                      onClick={() => void onToggleInvestor(inv.id)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        inv.is_active ? 'bg-[#087B65]' : 'bg-[#CFD5DA]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          inv.is_active ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Expanded Followed Candidates Drawer */}
                {isExpanded && (
                  <div className="border-t border-[#ECEFF1] bg-[#FAFBFB] px-4 py-3">
                    {loadingSignalsId === inv.id ? (
                      <p className="text-[11.5px] text-[#6F7880]">観測候補を読み込み中...</p>
                    ) : recentSignals.length === 0 ? (
                      <p className="text-[11.5px] text-[#6F7880]">
                        現在この投資家から抽出されたスタートアップ・創業者候補はありません。
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] font-semibold text-[#525B63]">
                          この投資家の観測シグナルから抽出された候補（クリックで詳細ブリーフィングへ）
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                          {recentSignals.map((sig, idx) => (
                            <button
                              key={`${sig.candidate_id}-${idx}`}
                              type="button"
                              onClick={() => onSelectCandidate(sig.candidate_id)}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[#DFE3E6] bg-white px-3 py-2 text-left hover:border-[#087B65] transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-[12px] font-bold text-[#131516]">
                                  {sig.candidate_name}
                                </div>
                                <div className="text-[10.5px] text-[#6F7880]">
                                  {getEntityCategoryLabel(sig.entity_category)} ·{' '}
                                  {formatRelativeTimeJa(sig.observed_at)}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 text-[10px] font-semibold ${
                                  sig.event_type === 'new_follow'
                                    ? 'text-[#087B65]'
                                    : 'text-[#6F7880]'
                                }`}
                              >
                                {sig.event_type === 'new_follow' ? '新規差分' : 'ベースライン'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
