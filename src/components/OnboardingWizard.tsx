import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import type { Candidate, InvestorTier, TrackedInvestor, UserProfile } from '../types';
import {
  INVESTOR_ROLE_PRESETS,
  type InvestorRoleId,
} from '../lib/sourcingWorkflow';
import {
  cleanSummaryText,
  formatInvestorCountSummary,
  getFundingStatusMeta,
  getTierLabel,
} from '../lib/displayFormat';
import { EntityAvatar } from './VisualPrimitives';

const SECTOR_CHOICES = [
  '生成AI・LLM',
  'B2B SaaS・業務DX',
  'ディープテック・宇宙・ロボ',
  '開発者基盤・OSS',
  'フィンテック・Web3',
  'ヘルスケア・医療',
  'クライメート・地域産業',
  'セキュリティ',
];

const QUICK_KEYWORDS = [
  'AIエージェント',
  'Vertical SaaS',
  'ロボティクス',
  'B2B決済',
  '開発者ツール',
  '業務自動化',
  '医療DX',
  '脱炭素',
];

interface OnboardingWizardProps {
  open: boolean;
  user: UserProfile;
  investors: TrackedInvestor[];
  onComplete: (payload: {
    roleId: InvestorRoleId;
    organization: string;
    focusSectors: string[];
    includeKeywords: string[];
    stages: string[];
    investorTiers: InvestorTier[];
    selectedInvestorIds: number[];
  }) => Promise<void>;
  onSkip: () => Promise<void>;
}

export function OnboardingWizard({
  open,
  user,
  investors,
  onComplete,
  onSkip,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [roleId, setRoleId] = useState<InvestorRoleId>('seed_vc');
  const [organization, setOrganization] = useState(
    user.is_demo ? '' : user.organization || ''
  );
  const [selectedSectors, setSelectedSectors] = useState<string[]>(
    user.thesis.focus_sectors.length > 0
      ? user.thesis.focus_sectors.slice(0, 4)
      : ['生成AI・LLM', 'B2B SaaS・業務DX']
  );
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>(
    user.thesis.include_keywords.length > 0
      ? user.thesis.include_keywords.slice(0, 4)
      : ['AIエージェント', 'Vertical SaaS']
  );

  // Recommend active investors (prioritize active live Bluesky + top Tier1 X investors)
  const featuredInvestors = useMemo(() => {
    const active = investors.filter((i) => i.is_active);
    const list = active.length > 0 ? active : investors;
    return [...list]
      .sort((a, b) => {
        if (a.connection_status === 'active' && b.connection_status !== 'active') return -1;
        if (a.connection_status !== 'active' && b.connection_status === 'active') return 1;
        return b.valid_signal_count - a.valid_signal_count;
      })
      .slice(0, 9);
  }, [investors]);

  const [selectedInvestorIds, setSelectedInvestorIds] = useState<number[]>(() =>
    featuredInvestors.slice(0, 3).map((i) => i.id)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(1);
    }
  }, [open]);

  useEffect(() => {
    if (featuredInvestors.length > 0 && selectedInvestorIds.length === 0) {
      setSelectedInvestorIds(featuredInvestors.slice(0, 3).map((i) => i.id));
    }
  }, [featuredInvestors, selectedInvestorIds.length]);

  if (!open) return null;

  const activePreset =
    INVESTOR_ROLE_PRESETS.find((r) => r.id === roleId) ?? INVESTOR_ROLE_PRESETS[0];

  const handleSelectRole = (nextRole: InvestorRoleId) => {
    setRoleId(nextRole);
    const preset = INVESTOR_ROLE_PRESETS.find((r) => r.id === nextRole);
    if (preset) {
      setSelectedKeywords(preset.defaultKeywords);
    }
  };

  const toggleSector = (sector: string) => {
    setSelectedSectors((prev) =>
      prev.includes(sector)
        ? prev.length > 1
          ? prev.filter((s) => s !== sector)
          : prev
        : [...prev, sector].slice(0, 6)
    );
  };

  const toggleKeyword = (kw: string) => {
    setSelectedKeywords((prev) =>
      prev.includes(kw) ? prev.filter((k) => k !== kw) : [...prev, kw].slice(0, 8)
    );
  };

  const toggleInvestor = (id: number) => {
    setSelectedInvestorIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const pickedTiers = new Set<InvestorTier>(activePreset.defaultTiers);
      for (const inv of featuredInvestors) {
        if (selectedInvestorIds.includes(inv.id)) {
          pickedTiers.add(inv.tier);
        }
      }
      await onComplete({
        roleId,
        organization: organization.trim() || user.organization,
        focusSectors: selectedSectors,
        includeKeywords: selectedKeywords,
        stages: activePreset.defaultStages,
        investorTiers: Array.from(pickedTiers),
        selectedInvestorIds,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSkipClick = async () => {
    setSaving(true);
    try {
      await onSkip();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#131516]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-[#DFE3E6] bg-white shadow-2xl">
        {/* Header + 3-step Progress */}
        <div className="border-b border-[#ECEFF1] bg-[#131516] px-6 py-5 text-white">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-[11.5px] font-medium text-[#2EC492]">
                初回パーソナライズ設定（約30秒）
              </div>
              <h2 id="onboarding-title" className="mt-1 text-[19px] font-bold tracking-tight">
                あなたの投資テーマに合わせてKIZASHIを最適化
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void handleSkipClick()}
              disabled={saving}
              aria-label="オンボーディングをスキップ"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A3ACB3] transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { n: 1 as const, label: '01. 立場・ファンド' },
              { n: 2 as const, label: '02. 重点領域' },
              { n: 3 as const, label: '03. お手本投資家' },
            ].map((item) => {
              const active = step === item.n;
              const done = step > item.n;
              return (
                <button
                  key={item.n}
                  type="button"
                  onClick={() => setStep(item.n)}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-[12px] font-medium transition-colors ${
                    active
                      ? 'border-[#2EC492] bg-[#192924] text-white'
                      : done
                        ? 'border-white/15 bg-white/[0.06] text-[#2EC492]'
                        : 'border-white/10 bg-transparent text-[#8A939B] hover:text-white'
                  }`}
                >
                  <span
                    className={`inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                      done
                        ? 'bg-[#2EC492] text-[#0E1A16]'
                        : active
                          ? 'bg-white text-[#131516]'
                          : 'bg-white/15 text-[#A3ACB3]'
                    }`}
                  >
                    {done ? <Check className="h-3 w-3" /> : item.n}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-[15px] font-bold text-[#131516]">
                  1. ご自身の投資・ソーシングの立場を選んでください
                </h3>
                <p className="mt-1 text-[12.5px] text-[#525B63]">
                  立場に応じて、狙うステージ・推奨キーワード・社内共有フォーマットを自動で最適化します。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {INVESTOR_ROLE_PRESETS.map((preset) => {
                  const selected = roleId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectRole(preset.id)}
                      aria-pressed={selected}
                      className={`flex items-start justify-between gap-4 rounded-xl border p-4 text-left transition-colors ${
                        selected
                          ? 'border-[#131516] bg-[#F4F8F7]'
                          : 'border-[#DFE3E6] bg-white hover:border-[#8A939B]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold text-[#131516]">{preset.label}</div>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#525B63]">
                          {preset.subtitle}
                        </p>
                        <div className="mt-2 text-[11.5px] text-[#6F7880]">
                          推奨ステージ: {preset.defaultStages.join(' / ')}
                        </div>
                      </div>
                      <span
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#087B65] bg-[#087B65] text-white'
                            : 'border-[#CBD2D6] bg-white'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="onboarding-org"
                  className="mb-1.5 block text-[12px] font-semibold text-[#323B43]"
                >
                  所属ファンド・組織名（任意・社内共有ブリーフや文面署名に反映）
                </label>
                <input
                  id="onboarding-org"
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder="例：ホライズンCVC / 東京シードファンド"
                  className="h-10 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-3 text-[13px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-[15px] font-bold text-[#131516]">
                  2. いま発掘したい重点領域とキーワードを選んでください
                </h3>
                <p className="mt-1 text-[12.5px] text-[#525B63]">
                  ここで選んだ条件から全候補の「テーマ適合度（0〜100）」が即座に再計算されます。
                </p>
              </div>

              <div>
                <div className="mb-2.5 flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-[#131516]">重点セクター（1〜6個）</span>
                  <span className="font-mono text-[#087B65] tabular-nums">
                    {selectedSectors.length}件選択中
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
                  {SECTOR_CHOICES.map((sector) => {
                    const active = selectedSectors.includes(sector);
                    return (
                      <button
                        key={sector}
                        type="button"
                        onClick={() => toggleSector(sector)}
                        aria-pressed={active}
                        className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-[#087B65] bg-[#EDF7F4] text-[#087B65]'
                            : 'border-[#DFE3E6] bg-white text-[#323B43] hover:border-[#8A939B]'
                        }`}
                      >
                        <span className="truncate">{sector}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2.5 text-[12px] font-semibold text-[#131516]">
                  注目キーワード（複数選択可）
                </div>
                <div className="flex flex-wrap gap-2">
                  {QUICK_KEYWORDS.map((kw) => {
                    const active = selectedKeywords.includes(kw);
                    return (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => toggleKeyword(kw)}
                        aria-pressed={active}
                        className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                          active
                            ? 'border-[#131516] bg-[#131516] text-white'
                            : 'border-[#DFE3E6] bg-[#F7F8F9] text-[#454E56] hover:border-[#131516] hover:text-[#131516]'
                        }`}
                      >
                        {kw}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[15px] font-bold text-[#131516]">
                  3. 動きを追いかけたい「お手本投資家」を確認してください
                </h3>
                <p className="mt-1 text-[12.5px] text-[#525B63]">
                  選んだ投資家層のシグナルを重視してランキングします（後から「ウォッチ投資家」で自由に追加・切替可能）。
                </p>
              </div>

              <div className="divide-y divide-[#ECEFF1] overflow-hidden rounded-xl border border-[#DFE3E6]">
                {featuredInvestors.map((inv) => {
                  const selected = selectedInvestorIds.includes(inv.id);
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => toggleInvestor(inv.id)}
                      aria-pressed={selected}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                        selected ? 'bg-[#F4F8F7]' : 'bg-white hover:bg-[#FAFBFB]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-[13.5px] font-bold text-[#131516]">{inv.name}</span>
                          <span className="text-[12px] text-[#525B63]">{inv.organization}</span>
                          <span className="text-[11px] text-[#6F7880]">
                            · {getTierLabel(inv.tier)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-[#6F7880]">
                          <span>
                            {inv.connection_status === 'active'
                              ? '稼働中（Bluesky）'
                              : 'X API待機中'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{inv.focus_sectors.slice(0, 2).join(' / ') || '総合'}</span>
                        </div>
                      </div>
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          selected
                            ? 'border-[#087B65] bg-[#087B65] text-white'
                            : 'border-[#CBD2D6] bg-white'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-3 border-t border-[#ECEFF1] bg-[#FAFBFB] px-6 py-4">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DFE3E6] bg-white px-3.5 text-[12.5px] font-medium text-[#323B43] hover:border-[#131516]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>戻る</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSkipClick()}
                disabled={saving}
                className="inline-flex h-9 items-center rounded-lg px-2.5 text-[12.5px] font-medium text-[#6F7880] hover:text-[#131516]"
              >
                あとで設定する
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#131516] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2A2F33]"
              >
                <span>次へ進む</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleFinish()}
                disabled={saving}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#087B65] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#066351] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                <span>{saving ? '反映中…' : 'この条件で注目TOP3を見る'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PersonalizedTopMatchesBannerProps {
  matches: Candidate[];
  focusSectors: string[];
  onSelectCandidate: (candidate: Candidate) => void;
  onDismiss: () => void;
}

export function PersonalizedTopMatchesBanner({
  matches,
  focusSectors,
  onSelectCandidate,
  onDismiss,
}: PersonalizedTopMatchesBannerProps) {
  if (matches.length === 0) return null;

  return (
    <section
      aria-label="投資テーマに適合した注目TOP3"
      className="overflow-hidden rounded-xl border border-[#BEE3D8] bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFF2EC] bg-[#F2FAF7] px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[13px] font-bold text-[#087B65]">
            設定完了：あなたのテーマに適合した注目TOP3
          </span>
          {focusSectors.length > 0 && (
            <span className="text-[12px] text-[#454E56]">
              対象領域：{focusSectors.slice(0, 3).join(' · ')}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="注目TOP3バナーを閉じる"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#525B63] hover:bg-[#DFF2EC] hover:text-[#131516]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 divide-y divide-[#ECEFF1] md:grid-cols-3 md:divide-x md:divide-y-0">
        {matches.map((c, idx) => {
          const funding = getFundingStatusMeta(c.funding_status);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCandidate(c)}
              className="group flex flex-col justify-between px-5 py-4 text-left transition-colors hover:bg-[#F7FBF9]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-[#087B65]">
                    TOP 0{idx + 1}
                  </span>
                  <span className="font-mono text-[12px] font-bold tabular-nums text-[#2458A6]">
                    適合 {c.thesis_fit ?? '—'}
                    <span className="ml-1.5 font-normal text-[#6F7880]">
                      / 強度 {c.signal_strength ?? '—'}
                    </span>
                  </span>
                </div>

                <div className="mt-2.5 flex items-center gap-2.5">
                  <EntityAvatar name={c.name} category={c.entity_category} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-bold text-[#131516] group-hover:text-[#087B65]">
                      {c.name}
                    </div>
                    <div className="truncate text-[11.5px] text-[#6F7880]">
                      {funding.label} ·{' '}
                      {formatInvestorCountSummary(c.independent_org_count, c.unique_investor_count)}
                    </div>
                  </div>
                </div>

                <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-[#525B63]">
                  {cleanSummaryText(c.summary, 88)}
                </p>
              </div>

              <div className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-[#087B65] group-hover:underline">
                <span>詳細と兆しを見る</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
