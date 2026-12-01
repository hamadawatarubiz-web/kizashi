import { useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import type { InvestorTier, NotificationFrequency, UserProfile } from '../types';
import { getTierLabel } from '../lib/displayFormat';
import { SegmentedRatioBar } from './VisualPrimitives';

interface Props {
  user: UserProfile;
  onSaveThesis: (payload: {
    focusSectors: string[];
    regions: string[];
    stages: string[];
    includeKeywords: string[];
    excludeKeywords: string[];
    minSignalStrength: number;
    investorTiers: InvestorTier[];
    notificationFrequency: NotificationFrequency;
  }) => Promise<void>;
}

const ALL_SECTORS = [
  '生成AI・LLM',
  'B2B SaaS・業務DX',
  'ディープテック・宇宙・ロボ',
  'フィンテック・Web3',
  'ヘルスケア・医療',
  '開発者基盤・OSS',
  'クライメート・地域産業',
  'その他テック・新規事業',
];

const ALL_REGIONS = ['東京・関東', '関西', '福岡・九州', 'その他国内', '全国・海外含む'];
const ALL_STAGES = ['プレシード', 'シード', 'シリーズA以降'];
const ALL_TIERS: InvestorTier[] = ['tier1_vc', 'seed_vc', 'angel', 'ecosystem'];

export function ThesisSettings({ user, onSaveThesis }: Props) {
  const initial = user.thesis;
  const [focusSectors, setFocusSectors] = useState<string[]>(
    initial?.focus_sectors?.length ? initial.focus_sectors : user.focus_sectors || []
  );
  const [regions, setRegions] = useState<string[]>(
    initial?.regions?.length ? initial.regions : ['全国・海外含む']
  );
  const [stages, setStages] = useState<string[]>(
    initial?.stages?.length ? initial.stages : ['プレシード', 'シード']
  );
  const [includeText, setIncludeText] = useState((initial?.include_keywords || []).join(', '));
  const [excludeText, setExcludeText] = useState((initial?.exclude_keywords || []).join(', '));
  const [minSignalStrength, setMinSignalStrength] = useState<number>(
    initial?.min_signal_strength ?? 20
  );
  const [investorTiers, setInvestorTiers] = useState<InvestorTier[]>(
    initial?.investor_tiers?.length ? initial.investor_tiers : ['tier1_vc', 'seed_vc', 'angel']
  );
  const [notificationFrequency, setNotificationFrequency] = useState<NotificationFrequency>(
    initial?.notification_frequency || 'weekly'
  );

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function toggleItem<T extends string>(list: T[], value: T, setter: (next: T[]) => void) {
    if (list.includes(value)) {
      setter(list.filter((i) => i !== value));
    } else {
      setter([...list, value]);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    setErrorMsg(null);
    try {
      const includeKeywords = includeText
        .split(/[,、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const excludeKeywords = excludeText
        .split(/[,、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);

      await onSaveThesis({
        focusSectors,
        regions,
        stages,
        includeKeywords,
        excludeKeywords,
        minSignalStrength,
        investorTiers,
        notificationFrequency,
      });
      setSavedNotice(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '投資テーマの保存に失敗しました。');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Obsidian Live Scoring Weight Strip */}
      <section className="rounded-xl bg-[#131516] px-5 py-4 text-white">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-[14px] font-bold">テーマ適合度の配点モデル</span>
              <span className="font-mono text-[11px] text-[#2EC492]">
                選択領域 {focusSectors.length}件 · 対象ステージ {stages.length}件
              </span>
            </div>
            <p className="mt-1 text-[11.5px] text-[#9BA3AA]">
              保存するとディスカバリーの「テーマ適合度（0〜100）」へ即時反映されます。
            </p>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#2EC492] px-4 text-[12.5px] font-semibold text-[#131516] hover:bg-[#3BD4A2] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? '保存中...' : '設定を保存して反映'}</span>
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <SegmentedRatioBar
            onDark
            height={7}
            segments={[
              { key: 'sector', label: '重点領域 45%', value: 45, color: '#2EC492' },
              { key: 'kw', label: 'キーワード 20%', value: 20, color: '#62A3E8' },
              { key: 'stage', label: 'ステージ 15%', value: 15, color: '#9BA3AA' },
              { key: 'region', label: '地域 10%', value: 10, color: '#E3A04F' },
              { key: 'tier', label: '投資家属性 10%', value: 10, color: '#5A636C' },
            ]}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-[#9BA3AA]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#2EC492]" />
              重点領域 45%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#62A3E8]" />
              キーワード 20%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#9BA3AA]" />
              ステージ 15%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#E3A04F]" />
              地域 10%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#5A636C]" />
              投資家属性 10%
            </span>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-[#F5C2C0] bg-[#FEF2F2] px-4 py-3 text-[12.5px] text-[#B42318]">
          {errorMsg}
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#B5DFD6] bg-[#F0F7F5] px-4 py-3 text-[12.5px] font-medium text-[#087B65]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>投資テーマを保存しました。ディスカバリーの適合度へ反映済みです。</span>
        </div>
      )}

      {/* Clean 2-Column Visual Config Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Sectors */}
        <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[13.5px] font-bold text-[#131516]">重点領域</h2>
            <span className="font-mono text-[11px] font-semibold text-[#087B65]">配点 45%</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {ALL_SECTORS.map((sec) => {
              const active = focusSectors.includes(sec);
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => toggleItem(focusSectors, sec, setFocusSectors)}
                  className={`min-h-[36px] rounded-lg border px-3 text-[12px] font-medium transition-colors ${
                    active
                      ? 'border-[#131516] bg-[#131516] text-white'
                      : 'border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63] hover:border-[#9BA3AA] hover:text-[#131516]'
                  }`}
                >
                  {sec}
                </button>
              );
            })}
          </div>
        </section>

        {/* Stages & Regions */}
        <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-[13.5px] font-bold text-[#131516]">対象ステージ</h2>
              <span className="font-mono text-[11px] text-[#6F7880]">配点 15%</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {ALL_STAGES.map((st) => {
                const active = stages.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => toggleItem(stages, st, setStages)}
                    className={`min-h-[34px] rounded-lg border px-3 text-[12px] font-medium transition-colors ${
                      active
                        ? 'border-[#131516] bg-[#131516] text-white'
                        : 'border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63] hover:text-[#131516]'
                    }`}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[#ECEFF1] pt-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13.5px] font-bold text-[#131516]">対象地域</h2>
              <span className="font-mono text-[11px] text-[#6F7880]">配点 10%</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {ALL_REGIONS.map((reg) => {
                const active = regions.includes(reg);
                return (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => toggleItem(regions, reg, setRegions)}
                    className={`min-h-[34px] rounded-lg border px-3 text-[12px] font-medium transition-colors ${
                      active
                        ? 'border-[#131516] bg-[#131516] text-white'
                        : 'border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63] hover:text-[#131516]'
                    }`}
                  >
                    {reg}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Keywords */}
        <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="include-keywords" className="text-[13.5px] font-bold text-[#131516]">
                関心キーワード
              </label>
              <span className="font-mono text-[11px] text-[#6F7880]">配点 20%</span>
            </div>
            <input
              id="include-keywords"
              type="text"
              value={includeText}
              onChange={(e) => setIncludeText(e.target.value)}
              placeholder="カンマ区切り（例：AIエージェント, 製造業DX, 決済）"
              className="mt-2 h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-3 text-[12.5px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="border-t border-[#ECEFF1] pt-4">
            <label htmlFor="exclude-keywords" className="block text-[13.5px] font-bold text-[#131516]">
              除外キーワード
            </label>
            <input
              id="exclude-keywords"
              type="text"
              value={excludeText}
              onChange={(e) => setExcludeText(e.target.value)}
              placeholder="一致する候補を除外（例：受託開発, NFT, 店舗開業）"
              className="mt-2 h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-3 text-[12.5px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
            />
          </div>
        </section>

        {/* Investor Tiers + Threshold + Digest */}
        <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 lg:col-span-2">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-bold text-[#131516]">重視する投資家属性</h2>
                <span className="font-mono text-[11px] text-[#6F7880]">10%</span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {ALL_TIERS.map((t) => {
                  const active = investorTiers.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleItem(investorTiers, t, setInvestorTiers)}
                      className={`min-h-[32px] rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                        active
                          ? 'border-[#131516] bg-[#131516] text-white'
                          : 'border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63]'
                      }`}
                    >
                      {getTierLabel(t)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[13px]">
                <label htmlFor="min-signal" className="font-bold text-[#131516]">
                  最低シグナル強度
                </label>
                <span className="font-mono font-bold text-[#087B65] tabular-nums">
                  {minSignalStrength}
                </span>
              </div>
              <input
                id="min-signal"
                type="range"
                min={0}
                max={80}
                step={5}
                value={minSignalStrength}
                onChange={(e) => setMinSignalStrength(Number(e.target.value))}
                className="mt-3 w-full accent-[#087B65]"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-[#8A939B]">
                <span>0 (全件)</span>
                <span>40</span>
                <span>80 (厳格)</span>
              </div>
            </div>

            <div>
              <label htmlFor="digest-freq" className="block text-[13px] font-bold text-[#131516]">
                ダイジェスト集計サイクル
              </label>
              <select
                id="digest-freq"
                value={notificationFrequency}
                onChange={(e) =>
                  setNotificationFrequency(e.target.value as NotificationFrequency)
                }
                className="mt-2.5 h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-2.5 text-[12.5px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
              >
                <option value="daily">日次（アプリ内集計）</option>
                <option value="weekly">週次（アプリ内集計）</option>
                <option value="off">自動集計オフ</option>
              </select>
            </div>
          </div>
        </section>
      </div>
    </form>
  );
}
