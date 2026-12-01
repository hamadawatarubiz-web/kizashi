import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Inbox,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type {
  InquiryClassification,
  InquiryPriority,
  OpsAlertItem,
  OpsInquiryItem,
  OpsQueueResponse,
} from '../types';
import { api } from '../lib/api';
import { formatDateTimeJa, formatRelativeTimeJa } from '../lib/displayFormat';

const CLASSIFICATION_LABEL: Record<InquiryClassification, string> = {
  sales_enterprise: '導入・商談相談',
  x_api_consultation: 'X API連携相談',
  bug_report: '不具合報告',
  compliance_deletion: '24h削除申請',
  feature_request: '機能要望',
  spam: '自動除外（スパム）',
  general: '一般問い合わせ',
};

const PRIORITY_META: Record<InquiryPriority, { label: string; textClass: string }> = {
  critical: { label: '最優先', textClass: 'text-[#B42318]' },
  high: { label: '優先高', textClass: 'text-[#9A580D]' },
  medium: { label: '通常', textClass: 'text-[#087B65]' },
  low: { label: '低', textClass: 'text-[#6F7880]' },
};

const INQUIRY_STATUS_LABEL: Record<OpsInquiryItem['status'], string> = {
  pending_review: '承認待ち',
  replied: '返信済み',
  auto_archived: '自動アーカイブ',
  dismissed: '対応不要',
};

export function AdminOpsQueue() {
  const [queue, setQueue] = useState<OpsQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [subView, setSubView] = useState<'inquiries' | 'alerts' | 'settings'>('inquiries');
  const [selectedInquiryId, setSelectedInquiryId] = useState<number | null>(null);
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');

  // Busy states
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [retriagingId, setRetriagingId] = useState<number | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingAlertId, setUpdatingAlertId] = useState<number | null>(null);

  // Settings form state
  const [ownerEmail, setOwnerEmail] = useState('');
  const [budgetAlertPct, setBudgetAlertPct] = useState(80);
  const [autoThrottleActive, setAutoThrottleActive] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminOpsQueue();
      setQueue(res);
      setOwnerEmail(res.config.ownerEmail || '');
      setBudgetAlertPct(res.config.budgetAlertPct || 80);
      setAutoThrottleActive(res.config.autoThrottleActive);
      setSelectedInquiryId((prev) => {
        if (prev && res.inquiries.some((i) => i.id === prev)) return prev;
        return res.inquiries[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '自律運用キューの取得に失敗しました。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  // Auto-refresh quietly while any inquiry is still being triaged by Gemini
  useEffect(() => {
    if (!queue) return;
    const hasPending = queue.inquiries.some((i) => i.ai_status === 'pending');
    if (!hasPending) return;
    const timer = window.setTimeout(() => {
      void loadQueue();
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [queue, loadQueue]);

  const selectedInquiry = useMemo(
    () => queue?.inquiries.find((i) => i.id === selectedInquiryId) ?? null,
    [queue, selectedInquiryId]
  );

  useEffect(() => {
    if (!selectedInquiry) {
      setDraftSubject('');
      setDraftBody('');
      return;
    }
    setDraftSubject(
      selectedInquiry.ai_draft_subject || `Re: ${selectedInquiry.category || 'お問い合わせの件'}`
    );
    setDraftBody(selectedInquiry.ai_draft_reply || '');
  }, [selectedInquiry]);

  async function handleRunHealthCheck() {
    setCheckingHealth(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminRunHealthCheck();
      const r = res.result;
      setNotice(
        r.anomaliesDetected === 0
          ? '異常検知チェック完了：現在すべての収集・予算・SLAは正常範囲です（通知送信なし）。'
          : `異常検知チェック完了：${r.anomaliesDetected}件を検知し、新規アラート${r.newAlertsCreated}件を起票しました。${r.aiNote ? `（${r.aiNote}）` : ''}`
      );
      await loadQueue();
      if (r.newAlertsCreated > 0) setSubView('alerts');
    } catch (err) {
      setError(err instanceof Error ? err.message : '異常検知チェックに失敗しました。');
    } finally {
      setCheckingHealth(false);
    }
  }

  async function handleRetriage(id: number) {
    setRetriagingId(id);
    setError(null);
    setNotice(null);
    try {
      await api.adminRetriageInquiry(id);
      setNotice('Gemini AIによる過去履歴照合と返信指針・ドラフトの再起案が完了しました。');
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI再起案に失敗しました。');
      await loadQueue();
    } finally {
      setRetriagingId(null);
    }
  }

  async function handleApproveSend() {
    if (!selectedInquiry || !draftBody.trim()) return;
    setSendingReply(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminApproveSendReply(selectedInquiry.id, {
        subject: draftSubject.trim(),
        body: draftBody.trim(),
      });
      setNotice(res.message);
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : '承認送信に失敗しました。');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleChangeInquiryStatus(
    id: number,
    status: OpsInquiryItem['status']
  ) {
    setError(null);
    setNotice(null);
    try {
      await api.adminUpdateInquiryStatus(id, status);
      setNotice(`問い合わせ #${id} を「${INQUIRY_STATUS_LABEL[status]}」へ更新しました。`);
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ステータス更新に失敗しました。');
    }
  }

  async function handleAlertAction(
    alert: OpsAlertItem,
    status: OpsAlertItem['status'],
    releaseAutoThrottle = false
  ) {
    setUpdatingAlertId(alert.id);
    setError(null);
    setNotice(null);
    try {
      await api.adminUpdateAlert(alert.id, { status, releaseAutoThrottle });
      setNotice(
        releaseAutoThrottle
          ? `アラート #${alert.id} を解決済みにし、X API自動ブレーキを解除しました。`
          : `アラート #${alert.id} のステータスを更新しました。`
      );
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'アラート更新に失敗しました。');
    } finally {
      setUpdatingAlertId(null);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      await api.adminUpdateOpsSettings({
        ownerEmail: ownerEmail.trim(),
        budgetAlertPct,
        autoThrottleActive,
      });
      setNotice('自律運用ルールとオーナー通知先メールアドレスを保存しました。');
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : '設定の保存に失敗しました。');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTestEmail() {
    setTestingEmail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.adminSendTestEmail(ownerEmail.trim() || undefined);
      setNotice(
        res.delivery.status === 'sent'
          ? `テスト通知メールを ${ownerEmail.trim() || queue?.config.ownerEmail} へ送信しました。`
          : res.delivery.errorMessage || 'テスト通知を送信保留ログに記録しました。'
      );
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'テスト通知に失敗しました。');
    } finally {
      setTestingEmail(false);
    }
  }

  if (loading && !queue) {
    return (
      <div className="py-12 text-center text-[13px] text-[#525B63]">
        自律運用・承認キューを読み込み中…
      </div>
    );
  }

  if (!queue) {
    return (
      <div className="rounded-xl border border-[#F5C2C0] bg-[#FEF2F2] p-4 text-[13px] text-[#B42318]">
        {error || '自律運用データの読み込みに失敗しました。'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Obsidian Autonomous Ops Situational Strip (Single-Elevation) */}
      <section className="overflow-hidden rounded-xl bg-[#131516] text-white">
        <div className="flex flex-col xl:flex-row xl:items-stretch xl:justify-between">
          <div className="grid shrink-0 grid-cols-3 divide-x divide-white/10">
            <button
              type="button"
              onClick={() => setSubView('inquiries')}
              className={`min-w-[148px] px-5 py-4 text-left transition-colors ${
                subView === 'inquiries' ? 'bg-[#192924]' : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="whitespace-nowrap text-[12px] text-[#A3ACB3]">承認待ち問い合わせ</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-[24px] font-bold leading-none tabular-nums text-[#2EC492]">
                  {queue.counts.pendingInquiries}
                </span>
                <span className="text-[12px] text-[#8A939B]">件</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSubView('alerts')}
              className={`min-w-[148px] px-5 py-4 text-left transition-colors ${
                subView === 'alerts' ? 'bg-[#192924]' : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="whitespace-nowrap text-[12px] text-[#A3ACB3]">未解決の異常アラート</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span
                  className={`font-mono text-[24px] font-bold leading-none tabular-nums ${
                    queue.counts.openAlerts > 0 ? 'text-[#F0B469]' : 'text-white'
                  }`}
                >
                  {queue.counts.openAlerts}
                </span>
                <span className="text-[12px] text-[#8A939B]">件</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSubView('settings')}
              className={`min-w-[140px] px-5 py-4 text-left transition-colors ${
                subView === 'settings' ? 'bg-[#192924]' : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="whitespace-nowrap text-[12px] text-[#A3ACB3]">24h実送信メール</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-[24px] font-bold leading-none tabular-nums text-white">
                  {queue.counts.sentEmails24h}
                </span>
                <span className="text-[12px] text-[#8A939B]">通</span>
              </div>
            </button>
          </div>

          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-4 xl:flex-nowrap xl:border-l xl:border-t-0">
            <div className="min-w-0 space-y-1 text-[12px]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 whitespace-nowrap">
                <span className={queue.config.geminiConfigured ? 'text-[#2EC492]' : 'text-[#F0B469]'}>
                  Gemini AI: {queue.config.geminiConfigured ? '接続済み' : '未設定'}
                </span>
                <span className="text-white/20">/</span>
                <span className={queue.config.resendConfigured ? 'text-[#2EC492]' : 'text-[#F0B469]'}>
                  メール送信: {queue.config.resendConfigured ? 'Resend稼働中' : '保留モード'}
                </span>
                {queue.config.autoThrottleActive && (
                  <>
                    <span className="text-white/20">/</span>
                    <span className="font-semibold text-[#F0B469]">予算自動ブレーキ発動中</span>
                  </>
                )}
              </div>
              <div
                className="truncate font-mono text-[11.5px] text-[#9BA3AA]"
                title={queue.config.ownerEmail || '通知先メール未設定'}
              >
                最終監視: {formatRelativeTimeJa(queue.config.lastHealthCheckAt)}
                {queue.config.ownerEmail ? ` · 通知先 ${queue.config.ownerEmail}` : ' · 通知先メール未設定'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunHealthCheck()}
              disabled={checkingHealth}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2EC492] px-3.5 text-[12.5px] font-semibold text-[#0E1A16] transition-colors hover:bg-[#3DD6A4] disabled:opacity-50"
            >
              <Activity className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
              <span>{checkingHealth ? '異常検知中…' : '今すぐ異常検知を実行'}</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#F5C2C0] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B42318]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-[#C5E5DC] bg-[#F0F7F5] px-4 py-3 text-[13px] text-[#087B65]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Sub-navigation Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] p-1 text-[12.5px]">
          {[
            { id: 'inquiries' as const, label: `問い合わせ承認キュー (${queue.inquiries.length})`, icon: Inbox },
            { id: 'alerts' as const, label: `異常監視アラート (${queue.alerts.length})`, icon: AlertTriangle },
            { id: 'settings' as const, label: `通知先・自律ルール & 送信ログ (${queue.deliveries.length})`, icon: Sliders },
          ].map((item) => {
            const Icon = item.icon;
            const active = subView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubView(item.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors ${
                  active ? 'bg-[#131516] text-white' : 'text-[#525B63] hover:text-[#131516]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12.5px] font-medium text-[#131516] hover:bg-[#F7F8F9]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>最新状態に更新</span>
        </button>
      </div>

      {/* VIEW 1: Inquiry AI Triage & 1-Click Approve-Send Queue */}
      {subView === 'inquiries' && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          {/* Left Queue List */}
          <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
            <div className="border-b border-[#ECEFF1] bg-[#FAFBFB] px-4 py-3 text-[12px] font-semibold text-[#525B63]">
              受信問い合わせ一覧（AI自動仕分け済み）
            </div>
            {queue.inquiries.length === 0 ? (
              <div className="px-5 py-12 text-center text-[13px] text-[#6F7880]">
                受信した問い合わせはまだありません。LPやアカウント設定からの問い合わせが届くと、AIが自動で分類・返信指針を起案します。
              </div>
            ) : (
              <div className="divide-y divide-[#ECEFF1]">
                {queue.inquiries.map((inq) => {
                  const active = inq.id === selectedInquiryId;
                  const prio = PRIORITY_META[inq.ai_priority] || PRIORITY_META.medium;
                  return (
                    <button
                      key={inq.id}
                      type="button"
                      onClick={() => setSelectedInquiryId(inq.id)}
                      className={`block w-full px-4 py-3.5 text-left transition-colors ${
                        active ? 'bg-[#F0F7F5]' : 'bg-white hover:bg-[#FAFBFB]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className={`font-bold ${prio.textClass}`}>
                          {prio.label} · {CLASSIFICATION_LABEL[inq.ai_classification] || inq.ai_classification}
                        </span>
                        <span className="font-mono text-[#6F7880]">
                          {formatRelativeTimeJa(inq.created_at)}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[14px] font-bold text-[#131516]">
                        {inq.name}
                        {inq.organization ? (
                          <span className="ml-1.5 font-normal text-[#525B63]">({inq.organization})</span>
                        ) : null}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[#525B63]">
                        {inq.ai_summary || inq.message}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11.5px] text-[#6F7880]">
                        <span>{INQUIRY_STATUS_LABEL[inq.status]}</span>
                        <span className="font-mono">
                          {inq.past_thread_count > 0 ? `過去履歴 ${inq.past_thread_count}件参照` : '初回接触'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Decision Workspace */}
          <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
            {!selectedInquiry ? (
              <div className="px-6 py-16 text-center text-[13px] text-[#6F7880]">
                左の一覧から問い合わせを選択すると、AIの返信指針と承認用ドラフトが表示されます。
              </div>
            ) : (
              <div className="divide-y divide-[#ECEFF1]">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#525B63]">
                      <span className="font-mono font-semibold text-[#131516]">
                        #{selectedInquiry.id}
                      </span>
                      <span>·</span>
                      <span
                        className={`font-bold ${
                          (PRIORITY_META[selectedInquiry.ai_priority] || PRIORITY_META.medium).textClass
                        }`}
                      >
                        {(PRIORITY_META[selectedInquiry.ai_priority] || PRIORITY_META.medium).label}
                      </span>
                      <span>·</span>
                      <span>
                        {CLASSIFICATION_LABEL[selectedInquiry.ai_classification] ||
                          selectedInquiry.ai_classification}
                      </span>
                      <span>·</span>
                      <span>{INQUIRY_STATUS_LABEL[selectedInquiry.status]}</span>
                    </div>
                    <h2 className="mt-1 text-[17px] font-bold text-[#131516]">
                      {selectedInquiry.name}{' '}
                      <span className="text-[13.5px] font-normal text-[#525B63]">
                        {selectedInquiry.organization} / {selectedInquiry.email}
                      </span>
                    </h2>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={retriagingId === selectedInquiry.id}
                      onClick={() => void handleRetriage(selectedInquiry.id)}
                      className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12px] font-medium text-[#131516] hover:bg-[#F7F8F9] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          retriagingId === selectedInquiry.id ? 'animate-spin' : ''
                        }`}
                      />
                      <span>AIで再起案</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleChangeInquiryStatus(selectedInquiry.id, 'dismissed')}
                      className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12px] font-medium text-[#525B63] hover:text-[#131516]"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>アーカイブ</span>
                    </button>
                  </div>
                </div>

                {/* AI Executive Guidance Box */}
                <div className="bg-[#F5FAF8] px-6 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12.5px] font-bold text-[#087B65]">
                      AI返信指針・意思決定ポイント
                    </div>
                    <div className="font-mono text-[11.5px] text-[#525B63]">
                      {selectedInquiry.owner_notified_at
                        ? `オーナー通知済み (${formatRelativeTimeJa(selectedInquiry.owner_notified_at)})`
                        : 'オーナー未通知'}
                    </div>
                  </div>

                  {selectedInquiry.ai_status === 'error' ? (
                    <div className="mt-2 rounded-lg border border-[#F5C2C0] bg-white p-3 text-[12.5px] text-[#B42318]">
                      {selectedInquiry.ai_error || 'AIトリアージでエラーが発生しました。「AIで再起案」をお試しください。'}
                    </div>
                  ) : selectedInquiry.ai_status === 'pending' ? (
                    <p className="mt-2 text-[12.5px] text-[#525B63]">
                      AIが過去履歴と稼働状況を照合して起案中です。数秒後に「最新状態に更新」または「AIで再起案」をクリックしてください。
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-[#131516]">
                      <p className="font-medium">{selectedInquiry.ai_summary}</p>
                      <p className="whitespace-pre-wrap text-[#323B43]">{selectedInquiry.ai_guidance}</p>
                    </div>
                  )}
                </div>

                {/* Conversation Thread (Inbound + Past Outbound Replies) */}
                <div className="px-6 py-4">
                  <div className="mb-2.5 text-[12px] font-bold text-[#525B63]">
                    やり取り履歴（{selectedInquiry.messages.length}件）
                  </div>
                  <div className="space-y-2.5">
                    {selectedInquiry.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg border px-4 py-3 text-[12.5px] ${
                          m.direction === 'outbound'
                            ? 'border-[#C5E5DC] bg-[#F8FCFA]'
                            : 'border-[#ECEFF1] bg-[#FAFBFB]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#6F7880]">
                          <span className="font-semibold text-[#131516]">
                            {m.direction === 'outbound' ? '運営返信（承認済み）' : '顧客からの受信'}
                            {m.subject ? ` · ${m.subject}` : ''}
                          </span>
                          <span className="font-mono">{formatDateTimeJa(m.created_at)}</span>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#2A3138]">
                          {m.body}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Editable 1-Click Approve & Send Form */}
                <div className="space-y-3.5 px-6 py-5">
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-bold text-[#131516]">
                      返信ドラフト（内容を確認・微調整して1クリック承認送信）
                    </div>
                    <span className="text-[11.5px] text-[#6F7880]">
                      {queue.config.resendConfigured
                        ? 'Resend経由で実メール送信'
                        : 'メールAPI未設定時は承認履歴として記録'}
                    </span>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-[#525B63]">
                      返信件名
                    </label>
                    <input
                      type="text"
                      value={draftSubject}
                      onChange={(e) => setDraftSubject(e.target.value)}
                      className="h-9.5 w-full rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] px-3 text-[13px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-[#525B63]">
                      返信本文
                    </label>
                    <textarea
                      rows={8}
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      placeholder="AIが生成した返信案が表示されます。必要に応じて編集してから送信してください。"
                      className="w-full rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] p-3.5 text-[13px] leading-relaxed text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[12px] text-[#6F7880]">
                      送信した返信は会話履歴に自動保存され、次回のAI返信指針に引き継がれます。
                    </span>
                    <button
                      type="button"
                      disabled={sendingReply || draftBody.trim().length < 5}
                      onClick={() => void handleApproveSend()}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#131516] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2A2F33] disabled:opacity-40"
                    >
                      <Send className="h-4 w-4" />
                      <span>{sendingReply ? '送信処理中…' : '承認して返信を送信'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* VIEW 2: Autonomous Watchdog Alerts */}
      {subView === 'alerts' && (
        <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
          <div className="flex items-center justify-between border-b border-[#ECEFF1] bg-[#FAFBFB] px-5 py-3.5">
            <div>
              <div className="text-[13.5px] font-bold text-[#131516]">
                自律監視エージェント・異常検知アラート
              </div>
              <p className="mt-0.5 text-[12px] text-[#6F7880]">
                正常時は通知せず、収集失敗・X予算閾値到達・更新停止・24h削除SLA接近時のみ自動起票します。
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunHealthCheck()}
              disabled={checkingHealth}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#131516] px-3.5 text-[12px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-50"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>チェック実行</span>
            </button>
          </div>

          {queue.alerts.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <ShieldCheck className="mx-auto h-9 w-9 text-[#087B65]" />
              <p className="mt-3 text-[15px] font-bold text-[#131516]">
                現在、検知されている異常はありません
              </p>
              <p className="mt-1 text-[12.5px] text-[#525B63]">
                データ収集・コスト予算・コンプライアンス対応は正常範囲で稼働しています。
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#ECEFF1]">
              {queue.alerts.map((al) => (
                <div key={al.id} className="px-6 py-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-[12px]">
                        <span
                          className={`font-bold ${
                            al.severity === 'critical'
                              ? 'text-[#B42318]'
                              : al.severity === 'warning'
                                ? 'text-[#9A580D]'
                                : 'text-[#2458A6]'
                          }`}
                        >
                          {al.severity === 'critical'
                            ? '緊急'
                            : al.severity === 'warning'
                              ? '警戒'
                              : '情報'}
                        </span>
                        <span className="text-[#CBD2D6]">·</span>
                        <span className="font-mono text-[#6F7880]">{al.alert_type}</span>
                        <span className="text-[#CBD2D6]">·</span>
                        <span className="font-mono text-[#6F7880]">
                          {formatDateTimeJa(al.created_at)}
                        </span>
                      </div>
                      <h3 className="mt-1 text-[15px] font-bold text-[#131516]">{al.title}</h3>
                    </div>

                    <div className="flex items-center gap-2">
                      {al.status === 'open' && (
                        <>
                          <button
                            type="button"
                            disabled={updatingAlertId === al.id}
                            onClick={() => void handleAlertAction(al, 'acknowledged')}
                            className="h-8.5 rounded-lg border border-[#DFE3E6] bg-white px-3 text-[12px] font-medium text-[#131516] hover:bg-[#F7F8F9]"
                          >
                            確認済み
                          </button>
                          <button
                            type="button"
                            disabled={updatingAlertId === al.id}
                            onClick={() =>
                              void handleAlertAction(
                                al,
                                'resolved',
                                al.alert_type === 'x_budget_threshold'
                              )
                            }
                            className="h-8.5 rounded-lg bg-[#087B65] px-3.5 text-[12px] font-semibold text-white hover:bg-[#066351]"
                          >
                            {al.alert_type === 'x_budget_threshold'
                              ? '解決＆ブレーキ解除'
                              : '解決済みにする'}
                          </button>
                        </>
                      )}
                      {al.status !== 'open' && (
                        <span className="font-mono text-[12px] font-medium text-[#6F7880]">
                          {al.status === 'resolved'
                            ? `解決済み (${al.resolved_by || ''})`
                            : al.status}
                        </span>
                      )}
                    </div>
                  </div>

                  {al.auto_action_taken && (
                    <div className="mt-3 rounded-lg border border-[#E6C9A2] bg-[#FDF8F2] px-3.5 py-2 text-[12.5px] text-[#7A4409]">
                      <strong>自動実行済み防御措置：</strong>
                      {al.auto_action_taken}
                    </div>
                  )}

                  <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-[#ECEFF1] bg-[#FAFBFB] p-3.5">
                      <div className="text-[11.5px] font-bold text-[#525B63]">AI原因診断</div>
                      <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#131516]">
                        {al.ai_diagnosis}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#C5E5DC] bg-[#F5FAF8] p-3.5">
                      <div className="text-[11.5px] font-bold text-[#087B65]">
                        オーナー判断ポイント・推奨アクション
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#131516]">
                        {al.ai_recommended_action}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* VIEW 3: Notification Settings, Guardrails & Email Delivery Audit Log */}
      {subView === 'settings' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-[#DFE3E6] bg-white p-6">
            <h3 className="text-[15px] font-bold text-[#131516]">
              オーナー通知先・自律ガードレール設定
            </h3>
            <p className="mt-1 text-[12.5px] text-[#525B63]">
              新規問い合わせのAI返信指針ブリーフや異常検知アラートを受け取るメールアドレスと、X API自動ブレーキの発動閾値を設定します。
            </p>

            <form onSubmit={handleSaveSettings} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#131516]">
                  オーナー通知先メールアドレス
                </label>
                <input
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@example.com"
                  className="h-10 w-full rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] px-3 text-[13px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#131516]">
                  X API予算 自動ブレーキ閾値（%）
                </label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={budgetAlertPct}
                  onChange={(e) => setBudgetAlertPct(Number(e.target.value) || 80)}
                  className="h-10 w-full rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] px-3 font-mono text-[13px] text-[#131516] focus:border-[#131516] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-col justify-end">
                <label className="inline-flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-[#DFE3E6] bg-[#FAFBFB] px-3.5 text-[12.5px] font-medium text-[#131516]">
                  <input
                    type="checkbox"
                    checked={autoThrottleActive}
                    onChange={(e) => setAutoThrottleActive(e.target.checked)}
                    className="h-4 w-4 accent-[#131516]"
                  />
                  <span>X自動巡回ブレーキを有効化</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF1] pt-4 md:col-span-3">
                <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#525B63]">
                  <span>
                    送信元設定：
                    <strong className="ml-1 font-mono text-[#131516]">
                      {queue.config.resendFromEmail || 'RESEND_FROM_EMAIL未設定'}
                    </strong>
                  </span>
                  <span>
                    定期Cron保護：
                    <strong className="ml-1 text-[#131516]">
                      {queue.config.cronSecretConfigured ? '有効' : 'OPS_CRON_SECRET未設定'}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={testingEmail || !ownerEmail.trim()}
                    onClick={() => void handleTestEmail()}
                    className="inline-flex h-9.5 items-center gap-1.5 rounded-lg border border-[#DFE3E6] bg-white px-3.5 text-[12.5px] font-semibold text-[#131516] hover:bg-[#F7F8F9] disabled:opacity-40"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>{testingEmail ? '送信中…' : 'テスト通知を送信'}</span>
                  </button>
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="inline-flex h-9.5 items-center gap-1.5 rounded-lg bg-[#131516] px-4 text-[12.5px] font-semibold text-white hover:bg-[#2A2F33] disabled:opacity-40"
                  >
                    <span>{savingSettings ? '保存中…' : '運用設定を保存'}</span>
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* Email Delivery Audit Log */}
          <section className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white">
            <div className="flex items-center justify-between border-b border-[#ECEFF1] bg-[#FAFBFB] px-5 py-3">
              <span className="text-[13px] font-bold text-[#131516]">
                メール通知・顧客返信 送信ログ（直近{queue.deliveries.length}件）
              </span>
              <span className="inline-flex items-center gap-1 text-[11.5px] text-[#6F7880]">
                <Clock className="h-3.5 w-3.5" />
                <span>サーバー側で全件監査記録</span>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[#ECEFF1] bg-white text-[11.5px] text-[#525B63]">
                    <th className="px-4 py-2.5">日時</th>
                    <th className="px-3 py-2.5">種別</th>
                    <th className="px-3 py-2.5">宛先</th>
                    <th className="px-3 py-2.5">件名</th>
                    <th className="px-4 py-2.5 text-right">ステータス</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF1]">
                  {queue.deliveries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-[#6F7880]">
                        メール送信ログはまだありません。
                      </td>
                    </tr>
                  ) : (
                    queue.deliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[12px] text-[#525B63]">
                          {formatDateTimeJa(d.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-[#323B43]">
                          {d.email_type === 'owner_inquiry_brief'
                            ? 'オーナー承認依頼'
                            : d.email_type === 'owner_alert'
                              ? '異常検知アラート'
                              : d.email_type === 'customer_reply'
                                ? '顧客返信'
                                : 'テスト通知'}
                        </td>
                        <td className="px-3 py-3 font-mono text-[12px] text-[#131516]">
                          {d.recipient_email}
                        </td>
                        <td className="max-w-xs truncate px-3 py-3 text-[#131516]" title={d.error_message || d.subject}>
                          <div>{d.subject}</div>
                          {d.error_message && (
                            <div className="truncate text-[11px] text-[#9A580D]">{d.error_message}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">
                          <span
                            className={
                              d.status === 'sent'
                                ? 'text-[#087B65]'
                                : d.status === 'queued_unconfigured'
                                  ? 'text-[#9A580D]'
                                  : 'text-[#B42318]'
                            }
                          >
                            {d.status === 'sent'
                              ? '送信完了'
                              : d.status === 'queued_unconfigured'
                                ? '送信保留（API未接続）'
                                : '送信失敗'}
                          </span>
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
  );
}
