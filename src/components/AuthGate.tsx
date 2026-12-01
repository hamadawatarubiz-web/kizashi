import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import type { UserProfile } from '../types';
import { KizashiMark, SignalConvergenceGraphic } from './VisualPrimitives';

interface Props {
  onAuthenticated: (token: string, user: UserProfile) => void;
  initialMode?: 'login' | 'register';
  onBackToLanding?: () => void;
}

const SECTOR_CHOICES = [
  '生成AI・LLM',
  'B2B SaaS・業務DX',
  'ディープテック・宇宙・ロボ',
  'フィンテック・Web3',
  'ヘルスケア・医療',
  '開発者基盤・OSS',
  'クライメート・地域産業',
];

export function AuthGate({ onAuthenticated, initialMode = 'login', onBackToLanding }: Props) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [selectedSectors, setSelectedSectors] = useState<string[]>([
    '生成AI・LLM',
    'B2B SaaS・業務DX',
  ]);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const toggleSector = (sector: string) => {
    setSelectedSectors((prev) =>
      prev.includes(sector) ? prev.filter((s) => s !== sector) : [...prev, sector]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        if (!email.trim() || !password) {
          setError('メールアドレスとパスワードを入力してください。');
          return;
        }
        const res = await api.login(email.trim(), password);
        onAuthenticated(res.token, res.user);
      } else if (mode === 'register') {
        if (!name.trim() || !email.trim() || password.length < 8) {
          setError('氏名・有効なメールアドレス・8文字以上のパスワードを入力してください。');
          return;
        }
        const res = await api.register({
          email: email.trim(),
          password,
          name: name.trim(),
          organization: organization.trim(),
          focusSectors: selectedSectors,
        });
        onAuthenticated(res.token, res.user);
      } else {
        if (!email.trim() || !currentPassword || newPassword.length < 8) {
          setError('メールアドレス・現在のパスワード・8文字以上の新パスワードを入力してください。');
          return;
        }
        const res = await api.resetPassword({
          email: email.trim(),
          currentPassword,
          newPassword,
        });
        setInfoMsg(res.message);
        setCurrentPassword('');
        setNewPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '認証処理に失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setInfoMsg(null);
    setDemoLoading(true);
    try {
      const res = await api.demoLogin();
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : '体験環境の開始に失敗しました。');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F9] lg:grid lg:grid-cols-12">
      {/* Left Narrative Panel */}
      <div className="flex flex-col justify-between bg-[#131516] px-6 py-8 text-white sm:px-10 lg:col-span-6 lg:px-14 lg:py-12">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <KizashiMark size={26} inverted />
            <span className="text-[16px] font-bold tracking-[0.06em] text-white">KIZASHI</span>
          </div>
          <span className="font-mono text-[11px] text-[#9BA3AB]">
            VENTURE INTELLIGENCE · JP
          </span>
        </div>

        <div className="my-8 space-y-6 lg:my-10">
          <div className="max-w-xl space-y-3">
            <h1 className="text-[24px] font-bold leading-[1.32] tracking-[-0.02em] text-white sm:text-[28px]">
              投資家の公開フォロー変化から、
              <br />
              創業初期の候補企業を発見する。
            </h1>
            <p className="text-[14px] leading-[1.7] text-[#C6CDD4]">
              国内VC・エンジェル投資家の公開された行動シグナルと企業一次情報を構造化し、
              関心集中の根拠・出典・観測日時をひと目で確認できる投資リサーチ基盤です。
            </p>
          </div>

          <SignalConvergenceGraphic />

          <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-5 text-[13px] sm:grid-cols-3">
            <div>
              <div className="font-mono text-[11px] text-[#2EC492]">01</div>
              <div className="mt-0.5 font-semibold text-white">企業・創業者単位で整理</div>
              <div className="mt-0.5 text-[12px] text-[#9BA3AB]">
                記事や一般個人を分離し、根拠ある候補だけを比較
              </div>
            </div>
            <div>
              <div className="font-mono text-[11px] text-[#2EC492]">02</div>
              <div className="mt-0.5 font-semibold text-white">観測根拠と状態を明示</div>
              <div className="mt-0.5 text-[12px] text-[#9BA3AB]">
                誰がいつ関心を示したか、未確認事項も含めて開示
              </div>
            </div>
            <div>
              <div className="font-mono text-[11px] text-[#2EC492]">03</div>
              <div className="mt-0.5 font-semibold text-white">調査から面談管理まで</div>
              <div className="mt-0.5 text-[12px] text-[#9BA3AB]">
                投資テーマ適合・パイプライン保存・CSV出力を一貫管理
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-md border border-white/10 bg-[#1B1E21] px-3.5 py-2.5 text-[12px] text-[#B8C0C8]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2EC492]" aria-hidden="true" />
          <span>
            公開データに基づくリサーチ補助ツールです。未検証の先行検知精度や投資成果を保証するものではなく、
            現在X公式APIは承認待ちのため補助ソース（Bluesky・PR TIMES・note一次発信）の実データで稼働しています。
          </span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex flex-col items-center justify-center px-5 py-10 sm:px-10 lg:col-span-6">
        <div className="w-full max-w-[440px] space-y-5">
          {onBackToLanding && (
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#525B63] transition-colors hover:text-[#131516]"
            >
              <span aria-hidden="true">←</span>
              <span>サービス紹介トップへ戻る</span>
            </button>
          )}
          {/* Demo / Evaluation Workspace Card */}
          <div className="rounded-lg border border-[#DFE3E6] bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[12px] font-semibold text-[#087B65]">評価・体験用ワークスペース</div>
                <h2 className="mt-0.5 text-[16px] font-semibold text-[#131516]">
                  登録不要で動作と実データを体験
                </h2>
                <p className="mt-1 text-[13px] text-[#525B63]">
                  デモ専用アカウント（一般投資家権限）でログインし、公開ソースから取得済みの実データと操作フローを確認できます。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDemo}
              disabled={demoLoading || loading}
              className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-[#131516] px-4 py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#262A2D] disabled:opacity-60"
            >
              <span>{demoLoading ? '体験環境を準備しています...' : '体験用デモ環境を開く'}</span>
              <ArrowRight className="h-4 w-4 text-[#2EC492]" aria-hidden="true" />
            </button>
          </div>

          {/* Production Account Card */}
          <div className="rounded-lg border border-[#DFE3E6] bg-white p-6">
            <div className="mb-4">
              <div className="text-[12px] font-medium text-[#525B63]">個人・ファンド用アカウント</div>
              <h2 className="mt-0.5 text-[18px] font-semibold text-[#131516]">
                {mode === 'login'
                  ? 'アカウントでログイン'
                  : mode === 'register'
                  ? '新規アカウント登録'
                  : 'パスワード変更'}
              </h2>
            </div>

            <div className="mb-5 grid grid-cols-3 rounded-md bg-[#F0F2F4] p-1 text-[12px] font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[36px] rounded px-2 transition ${
                  mode === 'login'
                    ? 'bg-white font-semibold text-[#131516] shadow-xs'
                    : 'text-[#525B63] hover:text-[#131516]'
                }`}
              >
                ログイン
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[36px] rounded px-2 transition ${
                  mode === 'register'
                    ? 'bg-white font-semibold text-[#131516] shadow-xs'
                    : 'text-[#525B63] hover:text-[#131516]'
                }`}
              >
                新規登録
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[36px] rounded px-2 transition ${
                  mode === 'reset'
                    ? 'bg-white font-semibold text-[#131516] shadow-xs'
                    : 'text-[#525B63] hover:text-[#131516]'
                }`}
              >
                パスワード変更
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-md border border-[#B42318]/30 bg-[#FEF3F2] px-3 py-2.5 text-[13px] text-[#B42318]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="mb-4 flex items-start gap-2 rounded-md border border-[#087B65]/30 bg-[#EBF5F2] px-3 py-2.5 text-[13px] text-[#087B65]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-name" className="block text-[13px] font-medium text-[#131516]">
                      氏名 <span className="text-[#B42318]">*</span>
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="山田 太郎"
                      className="mt-1 min-h-[42px] w-full rounded-md border border-[#DFE3E6] bg-white px-3 text-[14px] text-[#131516] placeholder:text-[#7A848E]"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-org" className="block text-[13px] font-medium text-[#131516]">
                      所属ファンド・組織名
                    </label>
                    <input
                      id="auth-org"
                      type="text"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="〇〇ベンチャーズ / 個人エンジェル"
                      className="mt-1 min-h-[42px] w-full rounded-md border border-[#DFE3E6] bg-white px-3 text-[14px] text-[#131516] placeholder:text-[#7A848E]"
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-[13px] font-medium text-[#131516]">
                  メールアドレス <span className="text-[#B42318]">*</span>
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@fund.jp"
                  className="mt-1 min-h-[42px] w-full rounded-md border border-[#DFE3E6] bg-white px-3 text-[14px] text-[#131516] placeholder:text-[#7A848E]"
                />
              </div>

              {mode !== 'reset' ? (
                <div>
                  <label htmlFor="auth-password" className="block text-[13px] font-medium text-[#131516]">
                    パスワード（8文字以上） <span className="text-[#B42318]">*</span>
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="8文字以上の英数字"
                    className="mt-1 min-h-[42px] w-full rounded-md border border-[#DFE3E6] bg-white px-3 text-[14px] text-[#131516] placeholder:text-[#7A848E]"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label htmlFor="auth-current-pw" className="block text-[13px] font-medium text-[#131516]">
                      現在のパスワード <span className="text-[#B42318]">*</span>
                    </label>
                    <input
                      id="auth-current-pw"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-[#DFE3E6] bg-white px-3 text-[14px] text-[#131516]"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-new-pw" className="block text-[13px] font-medium text-[#131516]">
                      新しいパスワード（8文字以上） <span className="text-[#B42318]">*</span>
                    </label>
                    <input
                      id="auth-new-pw"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-md border border-[#DFE3E6] bg-white px-3 text-[14px] text-[#131516]"
                    />
                  </div>
                </>
              )}

              {mode === 'register' && (
                <fieldset className="pt-1">
                  <legend className="text-[13px] font-medium text-[#131516]">
                    初期の重点投資セクター（登録後も詳細設定可）
                  </legend>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {SECTOR_CHOICES.map((sector) => {
                      const active = selectedSectors.includes(sector);
                      return (
                        <button
                          key={sector}
                          type="button"
                          onClick={() => toggleSector(sector)}
                          className={`rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition ${
                            active
                              ? 'border-[#087B65] bg-[#EBF5F2] text-[#087B65]'
                              : 'border-[#DFE3E6] bg-white text-[#525B63] hover:border-[#131516]'
                          }`}
                        >
                          {sector}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <button
                type="submit"
                disabled={loading || demoLoading}
                className="mt-2 min-h-[44px] w-full rounded-md border border-[#131516] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#131516] transition hover:bg-[#F7F8F9] disabled:opacity-60"
              >
                {loading
                  ? '処理中...'
                  : mode === 'login'
                  ? 'ログイン'
                  : mode === 'register'
                  ? 'アカウントを作成して開始'
                  : 'パスワードを更新する'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
