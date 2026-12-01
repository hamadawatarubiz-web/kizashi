import React, { useEffect, useState } from 'react';
import {
  Check,
  KeyRound,
  MessageSquare,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type { PlanTier, UserProfile } from '../types';
import { api } from '../lib/api';

interface AccountSettingsProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onOpenAdminConsole: () => void;
}

const PLANS: Array<{
  id: PlanTier;
  name: string;
  price: string;
  target: string;
  features: string[];
}> = [
  {
    id: 'free',
    name: 'Free（検証）',
    price: '¥0 / 月',
    target: '個人エンジェル・評価利用向け',
    features: [
      '公開ソース起点の注目候補閲覧',
      '投資テーマ設定・基本フィルタ',
      'パイプライン管理（標準機能）',
    ],
  },
  {
    id: 'seed_pro',
    name: 'Seed Pro',
    price: '¥29,800 / 月',
    target: 'シードVC・個人投資家向け',
    features: [
      '複数投資家の新規フォロー差分アラート',
      '保存検索・週次ダイジェスト自動集計',
      'アウトリーチ文面生成 & CSVエクスポート',
    ],
  },
  {
    id: 'fund_team',
    name: 'Fund Team',
    price: '¥98,000 / 月',
    target: 'VCファンド・CVC投資チーム向け',
    features: [
      '最大10名のチーム共有パイプライン',
      '独自ウォッチリスト投資家枠の拡張',
      'X公式API専用枠・コンプライアンス監査ログ',
    ],
  },
];

export function AccountSettings({
  user,
  onUserUpdated,
  onOpenAdminConsole,
}: AccountSettingsProps) {
  const [activeTab, setActiveTab] = useState<'plans' | 'profile' | 'inquiry'>('plans');
  const [switchingPlan, setSwitchingPlan] = useState<PlanTier | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  // Profile / Org update
  const [organization, setOrganization] = useState(user.organization || '');
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgNotice, setOrgNotice] = useState<string | null>(null);

  // Admin status & elevation
  const [adminStatus, setAdminStatus] = useState<{
    isAdmin: boolean;
    canClaimInitial: boolean;
    envConfigured: boolean;
    claimed: boolean;
  } | null>(null);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminMsg, setAdminMsg] = useState<string | null>(null);

  // Inquiry form
  const [inqCategory, setInqCategory] = useState('導入・X公式API連携の相談');
  const [inqMessage, setInqMessage] = useState('');
  const [inqSending, setInqSending] = useState(false);
  const [inqFeedback, setInqFeedback] = useState<string | null>(null);

  useEffect(() => {
    setOrganization(user.organization || '');
  }, [user.organization]);

  useEffect(() => {
    api
      .getAdminStatus()
      .then((res) => setAdminStatus(res))
      .catch(() => setAdminStatus(null));
  }, [user.role]);

  const handleSelectPlan = async (planTier: PlanTier) => {
    if (planTier === user.plan_tier) return;
    setSwitchingPlan(planTier);
    setPlanNotice(null);
    try {
      const res = await api.switchPlan(planTier);
      onUserUpdated(res.user);
      setPlanNotice(res.notice || 'プラン設定を更新しました。');
    } catch (err) {
      setPlanNotice(err instanceof Error ? err.message : 'プラン変更に失敗しました。');
    } finally {
      setSwitchingPlan(null);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOrg(true);
    setOrgNotice(null);
    try {
      const res = await api.updatePreferences({ organization: organization.trim() });
      onUserUpdated(res.user);
      setOrgNotice('所属組織を保存しました。');
    } catch (err) {
      setOrgNotice(err instanceof Error ? err.message : '更新に失敗しました。');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleElevateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminMsg(null);
    try {
      const res = await api.elevateAdmin(adminPasscode.trim());
      onUserUpdated(res.user);
      setAdminPasscode('');
      setAdminMsg('管理者権限が有効化されました。運用管理コンソールへ移動できます。');
    } catch (err) {
      setAdminMsg(err instanceof Error ? err.message : '認証に失敗しました。');
    }
  };

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inqMessage.trim()) return;
    setInqSending(true);
    setInqFeedback(null);
    try {
      const res = await api.submitInquiry({
        name: user.name,
        email: user.email,
        organization: user.organization || '未設定',
        category: inqCategory,
        message: inqMessage.trim(),
      });
      setInqMessage('');
      setInqFeedback(res.message || 'お問い合わせを受け付けました。');
    } catch (err) {
      setInqFeedback(err instanceof Error ? err.message : '送信に失敗しました。');
    } finally {
      setInqSending(false);
    }
  };

  const isTrueAdmin = user.role === 'admin' && !user.is_demo;

  return (
    <div className="space-y-4">
      {/* Top Obsidian Account Header */}
      <section className="rounded-xl bg-[#131516] px-5 py-4 text-white">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[16px] font-bold tracking-tight">アカウント & 契約プラン</h1>
              {user.is_demo && (
                <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] text-[#2EC492]">
                  DEMO WORKSPACE
                </span>
              )}
            </div>
            <p className="mt-1 text-[12px] text-[#9BA3AA]">
              {user.name} · {user.organization || '組織未設定'} ({user.email})
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isTrueAdmin && (
              <button
                type="button"
                onClick={onOpenAdminConsole}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#2EC492] px-3 text-[12px] font-semibold text-[#131516] hover:bg-[#3BD4A2]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>運用管理コンソールを開く</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-white/10 pt-3 text-[12px]">
          {[
            { id: 'plans', label: '料金プラン', icon: Sliders },
            { id: 'profile', label: 'プロフィール・管理者権限', icon: KeyRound },
            { id: 'inquiry', label: '導入相談・データ方針', icon: MessageSquare },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as 'plans' | 'profile' | 'inquiry')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  active
                    ? 'bg-white text-[#131516]'
                    : 'text-[#B6BEC4] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {activeTab === 'plans' && (
        <div className="space-y-3">
          {planNotice && (
            <div className="rounded-lg border border-[#BEE3D8] bg-[#EDF7F4] px-4 py-2.5 text-[12px] font-medium text-[#087B65]">
              {planNotice}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {PLANS.map((plan) => {
              const isCurrent = user.plan_tier === plan.id;
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-xl border p-5 ${
                    isCurrent
                      ? 'border-[#131516] bg-[#131516] text-white'
                      : 'border-[#DFE3E6] bg-white text-[#131516]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-bold">{plan.name}</span>
                      {isCurrent && (
                        <span className="font-mono text-[10px] font-semibold text-[#2EC492]">
                          現在のプラン
                        </span>
                      )}
                    </div>
                    <div className="mt-2 font-mono text-[22px] font-bold tracking-tight tabular-nums">
                      {plan.price}
                    </div>
                    <p
                      className={`mt-1 text-[11.5px] ${
                        isCurrent ? 'text-[#9BA3AA]' : 'text-[#525B63]'
                      }`}
                    >
                      {plan.target}
                    </p>

                    <ul className="mt-4 space-y-2 border-t border-current/10 pt-4 text-[12px]">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              isCurrent ? 'text-[#2EC492]' : 'text-[#087B65]'
                            }`}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent || switchingPlan !== null}
                    onClick={() => void handleSelectPlan(plan.id)}
                    className={`mt-5 w-full rounded-lg py-2 text-[12px] font-semibold transition-colors ${
                      isCurrent
                        ? 'bg-white/10 text-white/70 cursor-default'
                        : 'bg-[#131516] text-white hover:bg-[#2A2F33] disabled:opacity-40'
                    }`}
                  >
                    {isCurrent
                      ? '利用中'
                      : switchingPlan === plan.id
                        ? '切替中...'
                        : 'このプランへ切替'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 space-y-3">
            <h2 className="text-[13.5px] font-bold text-[#131516]">所属組織情報</h2>
            <p className="text-[11.5px] text-[#525B63]">
              アウトリーチ文面の自動署名およびレポート出力に使用されます。
            </p>
            <form onSubmit={handleSaveOrg} className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#525B63]">
                  所属ファンド・組織名
                </label>
                <input
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-3 text-[12.5px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] text-[#087B65]">{orgNotice}</span>
                <button
                  type="submit"
                  disabled={savingOrg}
                  className="rounded-lg bg-[#131516] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-50"
                >
                  {savingOrg ? '保存中...' : '保存する'}
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 space-y-3">
            <h2 className="text-[13.5px] font-bold text-[#131516]">運用管理者アクセス</h2>
            {isTrueAdmin ? (
              <div className="space-y-3">
                <p className="text-[12px] text-[#087B65] font-medium">
                  このアカウントには運用管理者権限が付与されています。
                </p>
                <button
                  type="button"
                  onClick={onOpenAdminConsole}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#131516] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#2A2F33]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>運用管理コンソールへ移動</span>
                </button>
              </div>
            ) : user.is_demo ? (
              <p className="text-[12px] text-[#525B63]">
                デモアカウントでは運用管理コンソールへの昇格は制限されています。新規登録アカウントでログインのうえ管理者権限を有効化してください。
              </p>
            ) : (
              <form onSubmit={handleElevateAdmin} className="space-y-3">
                <p className="text-[11.5px] text-[#525B63]">
                  {adminStatus?.canClaimInitial
                    ? '初回セットアップ用管理者枠が利用可能です。'
                    : '管理者パスコードを入力して運用管理機能を有効化できます。'}
                </p>
                <input
                  type="password"
                  value={adminPasscode}
                  onChange={(e) => setAdminPasscode(e.target.value)}
                  placeholder="管理者パスコード"
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-3 text-[12.5px]"
                />
                {adminMsg && <p className="text-[11.5px] text-[#525B63]">{adminMsg}</p>}
                <button
                  type="submit"
                  className="rounded-lg bg-[#131516] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#2A2F33]"
                >
                  管理者権限を有効化
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {activeTab === 'inquiry' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 space-y-3">
            <h2 className="text-[13.5px] font-bold text-[#131516]">導入・API連携のご相談</h2>
            <form onSubmit={handleSubmitInquiry} className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#525B63]">
                  ご相談区分
                </label>
                <select
                  value={inqCategory}
                  onChange={(e) => setInqCategory(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
                >
                  <option value="導入・X公式API連携の相談">導入・X公式API連携の相談</option>
                  <option value="チームプラン見積もり">チームプラン見積もり</option>
                  <option value="データ削除・オプトアウト依頼">データ削除・オプトアウト依頼</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#525B63]">
                  内容
                </label>
                <textarea
                  rows={4}
                  value={inqMessage}
                  onChange={(e) => setInqMessage(e.target.value)}
                  placeholder="ご希望の監視対象投資家数や導入時期などをご記入ください..."
                  className="w-full rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-2.5 text-[12px] focus:border-[#131516] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] text-[#087B65]">{inqFeedback}</span>
                <button
                  type="submit"
                  disabled={inqSending || !inqMessage.trim()}
                  className="rounded-lg bg-[#131516] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-40"
                >
                  {inqSending ? '送信中...' : '相談を送信'}
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-[#DFE3E6] bg-white p-5 space-y-2.5 text-[12px] text-[#454E56]">
            <h2 className="text-[13.5px] font-bold text-[#131516]">データ取得・透明性方針</h2>
            <p>
              KIZASHIは公式APIおよび公開一次情報（Bluesky公開グラフ・note・PR TIMES・GitHub等）のみを対象とし、無許可スクレイピングは一切行いません。
            </p>
            <p>
              資金調達状況については公開発表との照合結果のみを記載し、確認できていない場合は「調達発表未確認」または「調達状況不明」と明示します。
            </p>
            <p>
              掲載対象からの削除・オプトアウト依頼を受け付けた場合、運用管理コンソールより対象データを即時パージし監査ログへ記録します。
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
