import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, RefreshCw } from 'lucide-react';
import type { ConnectorStatus, SourcePlatform } from '../types';
import { api } from '../lib/api';
import { formatDateTimeJa } from '../lib/displayFormat';
import { ConnectionStatusText, SourceIconGlyph } from './VisualPrimitives';

interface Props {
  onSynced: () => Promise<void>;
}

interface CustomerConnector {
  platform: SourcePlatform;
  label: string;
  roleType: 'primary' | 'auxiliary' | 'verification';
  status: ConnectorStatus['status'];
  updateCadence: string;
  scopeNote: string;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  totalSignals: number;
}

export function DataStatusView({ onSynced }: Props) {
  const [connectors, setConnectors] = useState<CustomerConnector[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [xConnected, setXConnected] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDataStatus();
      setConnectors(res.connectors || []);
      setLastSyncAt(res.lastSyncAt);
      setXConnected(res.xConnected);
      setCooldownSec(res.cooldownRemainingSec || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'データ接続状況の取得に失敗しました。');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  async function handleManualRefresh() {
    setSyncing(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.syncLiveIngestion();
      const totalNew = res.summary.results.reduce((acc, r) => acc + r.signalsCreated, 0);
      setNotice(`公開ソースの最新同期が完了しました（新規シグナル ${totalNew}件）。`);
      await loadStatus();
      await onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新処理に失敗しました。');
    } finally {
      setSyncing(false);
    }
  }

  const activeCount = connectors.filter((c) => c.status === 'active').length;
  const totalSignals = connectors.reduce((sum, c) => sum + (c.totalSignals || 0), 0);

  const roleLabel = (role: CustomerConnector['roleType']) => {
    if (role === 'primary') return '主軸ソース';
    if (role === 'auxiliary') return '補助ソース';
    return '発表照合';
  };

  return (
    <div className="space-y-4">
      {/* Obsidian Source Coverage Strip */}
      <section className="rounded-xl bg-[#131516] px-5 py-4 text-white">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-3 gap-5 sm:flex sm:items-center sm:gap-8">
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">稼働ソース</div>
              <div className="mt-0.5 font-mono text-[22px] font-bold leading-none tabular-nums text-[#2EC492]">
                {activeCount}
                <span className="ml-1 text-[12px] font-normal text-[#8A939B]">
                  / {connectors.length}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">累積シグナル</div>
              <div className="mt-0.5 font-mono text-[22px] font-bold leading-none tabular-nums">
                {totalSignals.toLocaleString('ja-JP')}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#9BA3AA]">X 公式API</div>
              <div
                className={`mt-1 text-[13px] font-semibold ${
                  xConnected ? 'text-[#2EC492]' : 'text-[#F0B469]'
                }`}
              >
                {xConnected ? '接続中' : '認証待機中'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[11px] text-[#8A939B]">
              最終確認 {lastSyncAt ? formatDateTimeJa(lastSyncAt) : '未記録'}
            </span>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={syncing || cooldownSec > 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2EC492] px-4 text-[12.5px] font-semibold text-[#131516] hover:bg-[#3BD4A2] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>
                {syncing
                  ? '同期中...'
                  : cooldownSec > 0
                    ? `再実行まで ${cooldownSec}秒`
                    : '最新データを同期'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F5C2C0] bg-[#FEF2F2] px-4 py-3 text-[12.5px] text-[#B42318]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#B5DFD6] bg-[#F0F7F5] px-4 py-3 text-[12.5px] font-medium text-[#087B65]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Connectors Ledger */}
      <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
        <div className="flex items-center justify-between border-b border-[#ECEFF1] bg-[#FAFBFB] px-4 py-2.5">
          <h2 className="text-[12.5px] font-bold text-[#131516]">接続データソース一覧</h2>
          {!xConnected && (
            <span className="text-[11px] text-[#9A580D]">
              X未接続時はBluesky・note・PR TIMES・GitHubの実データのみを表示
            </span>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-center text-[13px] text-[#525B63]">読み込み中...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[#ECEFF1] bg-white text-[11px] font-semibold text-[#6F7880]">
                  <th className="px-4 py-2.5">ソース</th>
                  <th className="px-3 py-2.5">区分</th>
                  <th className="px-3 py-2.5">状態</th>
                  <th className="px-3 py-2.5">更新頻度</th>
                  <th className="px-3 py-2.5 text-right">観測件数</th>
                  <th className="px-3 py-2.5">最終確認</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF1]">
                {connectors.map((c) => (
                  <tr key={c.platform} className="hover:bg-[#FAFBFB]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <SourceIconGlyph platform={c.platform} size="md" />
                        <div className="min-w-0">
                          <div className="font-bold text-[#131516]">{c.label}</div>
                          <div className="max-w-md truncate text-[11px] text-[#6F7880]">
                            {c.scopeNote}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-[11.5px] text-[#525B63]">
                      {roleLabel(c.roleType)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <ConnectionStatusText status={c.status} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-[11.5px] text-[#525B63]">
                      {c.updateCadence}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-[#131516] tabular-nums">
                      {c.totalSignals.toLocaleString('ja-JP')}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap font-mono text-[11.5px] text-[#525B63] tabular-nums">
                      {c.lastRunAt ? formatDateTimeJa(c.lastRunAt) : '未取得'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Progressive Disclosure Methodology Details */}
      <details className="group rounded-xl border border-[#DFE3E6] bg-white px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[12.5px] font-semibold text-[#131516]">
          <span>データ解釈・ノイズ除外の基準を確認する</span>
          <ChevronDown className="h-4 w-4 text-[#6F7880] transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 grid gap-3 border-t border-[#ECEFF1] pt-3 text-[12px] text-[#525B63] md:grid-cols-3">
          <div>
            <div className="font-semibold text-[#131516]">ベースラインと新規差分</div>
            <p className="mt-1 leading-relaxed">
              初回登録時の既存フォローはベースライン扱いとし、監視開始後の追加分のみ「新規差分」に計上します。
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#131516]">調達状態の厳密表記</div>
            <p className="mt-1 leading-relaxed">
              公開プレスリリースで確認できない場合は未調達と断定せず、「調達発表未確認」と明示します。
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#131516]">非対象ノイズの自動除外</div>
            <p className="mt-1 leading-relaxed">
              メディア・ノウハウ記事・一般個人アカウントは投資候補フィードから自動分離します。
            </p>
          </div>
        </div>
      </details>
    </div>
  );
}
