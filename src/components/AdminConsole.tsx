import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AuditLogEntry,
  ComplianceDeletion,
  ConnectorStatus,
  EconomicsInput,
  EntityCategory,
  IngestionRun,
  SourcePlatform,
  XAcquisitionMethod,
} from '../types';
import { api } from '../lib/api';
import { calculateUnitEconomics } from '../lib/signalEngine';
import {
  formatDateTimeJa,
  getEntityCategoryLabel,
  getPlatformShortLabel,
} from '../lib/displayFormat';
import { ConnectionStatusText } from './VisualPrimitives';
import { AdminOpsQueue } from './AdminOpsQueue';

interface AdminOverviewData {
  connectors: ConnectorStatus[];
  runs: IngestionRun[];
  deletions: ComplianceDeletion[];
  auditLogs: AuditLogEntry[];
  classificationBreakdown: Array<{
    entity_category: EntityCategory;
    is_excluded: number;
    count: number;
  }>;
  recentCandidatesForQc: Array<{
    id: number;
    name: string;
    organization_name: string | null;
    handle: string;
    source_platform: SourcePlatform;
    entity_category: EntityCategory;
    funding_status: string;
    unique_investor_count: number;
    is_excluded: number;
    exclusion_reason: string | null;
    classification_rationale: string;
  }>;
  actualMetrics: {
    monthlyXSpendUsd: number;
    monthlyBudgetUsd: number;
    totalRegisteredUsers: number;
    actualPaidAccounts: number;
    xConnected: boolean;
  };
}

const CATEGORIES: EntityCategory[] = [
  'startup',
  'founder_candidate',
  'growth_company',
  'enterprise',
  'investor_vc',
  'media',
  'individual',
  'unclassified',
];

const METHODS: XAcquisitionMethod[] = [
  'full_diff',
  'top_n',
  'activity_webhook',
  'authorized_provider',
  'hybrid',
];

export function AdminConsole() {
  const [tab, setTab] = useState<'ops' | 'economics' | 'qc' | 'sync' | 'compliance'>('ops');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Simulator assumptions — explicitly labeled as hypothetical simulation
  const [econInput, setEconInput] = useState<EconomicsInput>({
    method: 'full_diff',
    trackedXInvestors: 100,
    avgFollowingPerInvestor: 800,
    topNPerPoll: 30,
    pollsPerMonth: 15,
    avgMonthlyFollowEventsPerInvestor: 45,
    xPricePerUserReadUsd: 0.01,
    xPricePerActivityEventUsd: 0.01,
    providerFixedMonthlyUsd: 1500,
    fxRateJpyPerUsd: 155,
    infraAndAiMonthlyJpy: 120000,
    assumedSeedProCustomers: 20,
    assumedFundTeamCustomers: 5,
  });

  // Compliance 24h purge form
  const [purgePlatform, setPurgePlatform] = useState<SourcePlatform>('x_api_v2');
  const [purgeHandle, setPurgeHandle] = useState('');
  const [purgeReason, setPurgeReason] = useState('本人または権利者からの削除申請');
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [purgeFeedback, setPurgeFeedback] = useState<string | null>(null);
  const [qcBusyId, setQcBusyId] = useState<number | null>(null);

  async function loadOverview() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '運営管理データの取得に失敗しました。');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  const allMethodComparisons = useMemo(
    () => METHODS.map((m) => calculateUnitEconomics({ ...econInput, method: m })),
    [econInput]
  );

  const selectedEcon = useMemo(
    () => calculateUnitEconomics(econInput),
    [econInput]
  );

  async function handleReclassify(
    id: number,
    entity_category: EntityCategory,
    is_excluded: boolean
  ) {
    setQcBusyId(id);
    try {
      await api.adminReclassifyCandidate(id, {
        entity_category,
        is_excluded,
        exclusion_reason: is_excluded ? '管理者QCにより除外設定' : '',
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : '分類更新に失敗しました。');
    } finally {
      setQcBusyId(null);
    }
  }

  async function handlePurge(e: React.FormEvent) {
    e.preventDefault();
    if (!purgeHandle.trim()) return;
    setPurgeBusy(true);
    setPurgeFeedback(null);
    setError(null);
    try {
      const res = await api.adminPurgeComplianceRecord({
        platform: purgePlatform,
        targetHandle: purgeHandle.trim(),
        reason: purgeReason.trim() || 'コンプライアンス削除',
      });
      setPurgeFeedback(
        `削除完了：@${purgeHandle.trim()} に関連する ${res.purgedRecords} 件の候補・観測データを消去し、監査ログへ記録しました。`
      );
      setPurgeHandle('');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除処理に失敗しました。');
    } finally {
      setPurgeBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-white">
      <header className="border-b border-[#DFE3E6] px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#B42318]">
              <ShieldAlert className="h-3.5 w-3.5" />
              運営管理者専用コンソール（一般顧客には非表示・API側RBAC保護済み）
            </div>
            <h1 className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-[#131516]">
              運営管理・X API原価比較・品質監査
            </h1>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#DFE3E6] bg-white px-3 text-[12px] font-medium text-[#131516] hover:bg-[#F7F8F9]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            再読込
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist">
          {[
            { id: 'ops', label: '0. 自律運用・AI承認キュー' },
            { id: 'economics', label: '1. 実測値 & X取得5方式コスト比較' },
            { id: 'qc', label: '2. 分類品質・ノイズ除外QC' },
            { id: 'sync', label: '3. 同期ログ・コネクタ詳細' },
            { id: 'compliance', label: '4. 24h削除対応・監査ログ' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`min-h-[34px] rounded-md px-3 text-[12px] font-medium ${
                tab === t.id
                  ? 'bg-[#131516] text-white'
                  : 'border border-[#DFE3E6] bg-white text-[#525B63] hover:text-[#131516]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        {error && (
          <div className="mb-4 rounded-md border border-[#F5C2C0] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] text-[#B42318]">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="py-12 text-center text-[13px] text-[#525B63]">運営データを読み込み中…</div>
        ) : data ? (
          <div className="mx-auto max-w-6xl space-y-5">
            {/* Actual DB Metrics vs Hypothetical Simulator separation */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-3.5">
                <div className="text-[11px] font-medium text-[#525B63]">【実測】当月X API実消費額</div>
                <div className="mt-1 font-mono text-[20px] font-semibold text-[#131516] tabular-nums">
                  ${data.actualMetrics.monthlyXSpendUsd.toFixed(2)}
                </div>
                <div className="mt-0.5 text-[11px] text-[#525B63]">
                  上限予算 ${data.actualMetrics.monthlyBudgetUsd}/月
                </div>
              </div>
              <div className="rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-3.5">
                <div className="text-[11px] font-medium text-[#525B63]">【実測】登録ユーザー数</div>
                <div className="mt-1 font-mono text-[20px] font-semibold text-[#131516] tabular-nums">
                  {data.actualMetrics.totalRegisteredUsers}
                </div>
                <div className="mt-0.5 text-[11px] text-[#525B63]">デモ除く実登録者</div>
              </div>
              <div className="rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-3.5">
                <div className="text-[11px] font-medium text-[#525B63]">【実測】実課金MRR</div>
                <div className="mt-1 font-mono text-[20px] font-semibold text-[#131516] tabular-nums">
                  ¥0
                </div>
                <div className="mt-0.5 text-[11px] text-[#9A580D]">
                  課金未接続（評価切替 {data.actualMetrics.actualPaidAccounts}件）
                </div>
              </div>
              <div className="rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-3.5">
                <div className="text-[11px] font-medium text-[#525B63]">【実測】X API接続状態</div>
                <div className="mt-2">
                  <ConnectionStatusText
                    status={data.actualMetrics.xConnected ? 'active' : 'unconnected'}
                  />
                </div>
              </div>
            </div>

            {tab === 'ops' && <AdminOpsQueue />}

            {tab === 'economics' && (
              <div className="space-y-5">
                <div className="rounded-md border border-[#E6C9A2] bg-[#FDF8F2] px-4 py-3 text-[12px] text-[#7A4409]">
                  <span className="font-semibold">【仮定に基づく試算エリア】</span>
                  以下のコスト・売上試算は入力された仮定値（投資家数・取得方式・想定契約数）に基づくシミュレーションです。現在の実課金MRR（¥0）とは厳密に区別しています。
                  また、Top-Nウィンドウ取得はX API側で時系列降順が保証されていない未検証仮説であり、商用推奨方式としては採用できません。
                </div>

                {/* Simulator Controls */}
                <section className="grid grid-cols-2 gap-3 rounded-lg border border-[#DFE3E6] bg-white p-4 sm:grid-cols-4">
                  <label className="text-[12px] text-[#525B63]">
                    監視X投資家数（名）
                    <input
                      type="number"
                      min={1}
                      max={2000}
                      value={econInput.trackedXInvestors}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          trackedXInvestors: Number(e.target.value) || 0,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    平均フォロー数/人
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      value={econInput.avgFollowingPerInvestor}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          avgFollowingPerInvestor: Number(e.target.value) || 100,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    月間巡回回数
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={econInput.pollsPerMonth}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          pollsPerMonth: Number(e.target.value) || 1,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    月間フォロー発生数/人
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={econInput.avgMonthlyFollowEventsPerInvestor}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          avgMonthlyFollowEventsPerInvestor: Number(e.target.value) || 1,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    【仮定】Pro想定契約数
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={econInput.assumedSeedProCustomers}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          assumedSeedProCustomers: Number(e.target.value) || 0,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    【仮定】Team想定契約数
                    <input
                      type="number"
                      min={0}
                      max={500}
                      value={econInput.assumedFundTeamCustomers}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          assumedFundTeamCustomers: Number(e.target.value) || 0,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    為替レート（円/$）
                    <input
                      type="number"
                      min={100}
                      max={250}
                      value={econInput.fxRateJpyPerUsd}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          fxRateJpyPerUsd: Number(e.target.value) || 155,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] px-2 font-mono text-[13px] text-[#131516]"
                    />
                  </label>
                  <label className="text-[12px] text-[#525B63]">
                    選択中方式の詳細確認
                    <select
                      value={econInput.method}
                      onChange={(e) =>
                        setEconInput((p) => ({
                          ...p,
                          method: e.target.value as XAcquisitionMethod,
                        }))
                      }
                      className="mt-1 h-8 w-full rounded border border-[#DFE3E6] bg-white px-2 text-[12px] text-[#131516]"
                    >
                      {allMethodComparisons.map((m) => (
                        <option key={m.method} value={m.method}>
                          {m.methodLabel}
                        </option>
                      ))}
                    </select>
                  </label>
                </section>

                {/* 5-Way Comparison Matrix */}
                <section className="overflow-x-auto rounded-lg border border-[#DFE3E6]">
                  <table className="w-full min-w-[880px] border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63]">
                        <th className="px-3.5 py-2.5">Xデータ取得方式（5方式比較）</th>
                        <th className="px-3 py-2.5">検証ステータス</th>
                        <th className="px-3 py-2.5 text-right">月間課金単位</th>
                        <th className="px-3 py-2.5 text-right">X API月額試算</th>
                        <th className="px-3 py-2.5 text-right">総月額原価（円）</th>
                        <th className="px-3 py-2.5 text-right">損益分岐（Pro換算）</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DFE3E6]">
                      {allMethodComparisons.map((row) => (
                        <tr
                          key={row.method}
                          className={
                            row.method === econInput.method ? 'bg-[#F0F7F5]/70' : 'bg-white'
                          }
                        >
                          <td className="px-3.5 py-3 align-top">
                            <div className="font-semibold text-[#131516]">{row.methodLabel}</div>
                            <p className="mt-1 max-w-md text-[11px] leading-relaxed text-[#525B63]">
                              {row.riskSummary}
                            </p>
                          </td>
                          <td className="px-3 py-3 align-top whitespace-nowrap">
                            {row.verificationStatus === 'verified_pricing' ? (
                              <span className="font-medium text-[#087B65]">単価検証済み</span>
                            ) : row.verificationStatus === 'unverified_hypothesis' ? (
                              <span className="font-medium text-[#9A580D]">未検証仮説</span>
                            ) : (
                              <span className="font-medium text-[#2458A6]">個別見積・法務審査</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono tabular-nums">
                            {row.monthlyXUnits.toLocaleString('ja-JP')}
                            <div className="text-[10px] text-[#525B63]">{row.unitLabel}</div>
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono font-semibold text-[#131516] tabular-nums">
                            ${row.monthlyXCostUsd.toLocaleString('en-US')}
                            <div className="text-[11px] font-normal text-[#525B63]">
                              ¥{row.monthlyXCostJpy.toLocaleString('ja-JP')}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono font-semibold text-[#131516] tabular-nums">
                            ¥{row.totalMonthlyCostJpy.toLocaleString('ja-JP')}
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono tabular-nums">
                            {row.breakEvenSeedProCount} 契約
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                {selectedEcon.warning && (
                  <div className="flex items-start gap-2 rounded-md border border-[#F5C2C0] bg-[#FEF2F2] px-3.5 py-2.5 text-[12px] text-[#B42318]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{selectedEcon.warning}</span>
                  </div>
                )}
              </div>
            )}

            {tab === 'qc' && (
              <div className="space-y-4">
                {/* Breakdown Strip */}
                <div className="flex flex-wrap gap-2">
                  {data.classificationBreakdown.map((b, idx) => (
                    <div
                      key={idx}
                      className="rounded border border-[#DFE3E6] bg-[#F7F8F9] px-3 py-1.5 text-[12px]"
                    >
                      <span className="font-medium text-[#131516]">
                        {getEntityCategoryLabel(b.entity_category)}
                      </span>
                      <span className="ml-1.5 text-[#525B63]">
                        {b.is_excluded ? '（除外）' : '（公開）'}
                      </span>
                      <span className="ml-2 font-mono font-semibold text-[#131516] tabular-nums">
                        {b.count}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Candidate QC Table */}
                <div className="overflow-x-auto rounded-lg border border-[#DFE3E6]">
                  <table className="w-full min-w-[820px] border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63]">
                        <th className="px-3 py-2.5">候補名称</th>
                        <th className="px-3 py-2.5">ソース</th>
                        <th className="px-3 py-2.5">8分類カテゴリ</th>
                        <th className="px-3 py-2.5">分類根拠</th>
                        <th className="px-3 py-2.5 text-right">ディスカバリー表示</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DFE3E6]">
                      {data.recentCandidatesForQc.map((row) => (
                        <tr key={row.id} className={row.is_excluded ? 'bg-[#F7F8F9]/60' : ''}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-[#131516]">{row.name}</div>
                            <div className="font-mono text-[11px] text-[#525B63]">@{row.handle}</div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {getPlatformShortLabel(row.source_platform)}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              aria-label={`${row.name}のカテゴリ変更`}
                              value={row.entity_category}
                              disabled={qcBusyId === row.id}
                              onChange={(e) =>
                                handleReclassify(
                                  row.id,
                                  e.target.value as EntityCategory,
                                  Boolean(row.is_excluded)
                                )
                              }
                              className="h-8 rounded border border-[#DFE3E6] bg-white px-2 text-[12px]"
                            >
                              {CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {getEntityCategoryLabel(c)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="max-w-xs px-3 py-2.5 text-[#525B63]">
                            {row.exclusion_reason || row.classification_rationale}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              disabled={qcBusyId === row.id}
                              onClick={() =>
                                handleReclassify(row.id, row.entity_category, !row.is_excluded)
                              }
                              className={`h-8 rounded border px-2.5 text-[11px] font-medium ${
                                row.is_excluded
                                  ? 'border-[#DFE3E6] bg-white text-[#525B63]'
                                  : 'border-[#B5DFD6] bg-[#F0F7F5] text-[#087B65]'
                              }`}
                            >
                              {row.is_excluded ? '除外中（解除）' : '公開対象（除外）'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'sync' && (
              <div className="overflow-x-auto rounded-lg border border-[#DFE3E6]">
                <table className="w-full min-w-[760px] border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63]">
                      <th className="px-3.5 py-2.5">実行日時</th>
                      <th className="px-3 py-2.5">プラットフォーム</th>
                      <th className="px-3 py-2.5">結果</th>
                      <th className="px-3 py-2.5 text-right">取得件数</th>
                      <th className="px-3 py-2.5 text-right">新規シグナル</th>
                      <th className="px-3 py-2.5 text-right">推定コスト($)</th>
                      <th className="px-3 py-2.5">備考・エラー</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE3E6]">
                    {data.runs.map((run) => (
                      <tr key={run.id}>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums">
                          {formatDateTimeJa(run.started_at)}
                        </td>
                        <td className="px-3 py-2.5">{getPlatformShortLabel(run.source_platform)}</td>
                        <td className="px-3 py-2.5 font-mono">{run.status}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {run.records_fetched}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {run.signals_created}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          ${run.estimated_cost_usd.toFixed(3)}
                        </td>
                        <td className="max-w-xs px-3 py-2.5 text-[#525B63]">
                          {run.error_message || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'compliance' && (
              <div className="space-y-5">
                <section className="rounded-lg border border-[#DFE3E6] bg-white p-4">
                  <h2 className="text-[14px] font-semibold text-[#131516]">
                    24時間コンプライアンス削除実行（候補・観測・フォロー履歴の完全消去）
                  </h2>
                  <form onSubmit={handlePurge} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <select
                      value={purgePlatform}
                      onChange={(e) => setPurgePlatform(e.target.value as SourcePlatform)}
                      className="h-9 rounded border border-[#DFE3E6] bg-white px-2.5 text-[12px]"
                    >
                      <option value="x_api_v2">X</option>
                      <option value="bluesky">Bluesky</option>
                      <option value="note">note</option>
                      <option value="prtimes">PR TIMES</option>
                    </select>
                    <input
                      type="text"
                      value={purgeHandle}
                      onChange={(e) => setPurgeHandle(e.target.value)}
                      placeholder="対象ハンドル（@不要）"
                      className="h-9 rounded border border-[#DFE3E6] px-3 font-mono text-[12px]"
                      required
                    />
                    <input
                      type="text"
                      value={purgeReason}
                      onChange={(e) => setPurgeReason(e.target.value)}
                      placeholder="削除理由"
                      className="h-9 rounded border border-[#DFE3E6] px-3 text-[12px]"
                    />
                    <button
                      type="submit"
                      disabled={purgeBusy}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded bg-[#B42318] px-3 text-[12px] font-medium text-white hover:bg-[#911B13] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {purgeBusy ? '削除中…' : '完全削除を実行'}
                    </button>
                  </form>
                  {purgeFeedback && (
                    <div className="mt-3 flex items-center gap-2 rounded bg-[#F0F7F5] px-3 py-2 text-[12px] text-[#087B65]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      {purgeFeedback}
                    </div>
                  )}
                </section>

                <section className="rounded-lg border border-[#DFE3E6] bg-white">
                  <div className="border-b border-[#DFE3E6] px-4 py-2.5 text-[13px] font-semibold text-[#131516]">
                    監査ログ（管理者操作履歴）
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[#DFE3E6] bg-[#F7F8F9] text-[#525B63]">
                          <th className="px-3.5 py-2">日時</th>
                          <th className="px-3 py-2">実行者</th>
                          <th className="px-3 py-2">アクション</th>
                          <th className="px-3 py-2">対象</th>
                          <th className="px-3 py-2">詳細</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DFE3E6]">
                        {data.auditLogs.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-6 text-center text-[#525B63]">
                              監査ログはまだ記録されていません。
                            </td>
                          </tr>
                        ) : (
                          data.auditLogs.map((log) => (
                            <tr key={log.id}>
                              <td className="px-3.5 py-2 font-mono tabular-nums">
                                {formatDateTimeJa(log.created_at)}
                              </td>
                              <td className="px-3 py-2 font-mono">{log.actor_email}</td>
                              <td className="px-3 py-2 font-mono">{log.action}</td>
                              <td className="px-3 py-2 font-mono">
                                {log.target_type}:{log.target_id}
                              </td>
                              <td className="max-w-xs truncate px-3 py-2 font-mono text-[11px] text-[#525B63]">
                                {log.detail_json}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
