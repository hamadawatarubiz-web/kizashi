import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInquiryTriagePrompt,
  evaluateSystemHealthMetrics,
  formatOwnerAlertEmail,
  formatOwnerInquiryBriefEmail,
  isValidEmail,
  sanitizeEmailHeader,
} from './opsRules';

test('sanitizeEmailHeader strips CRLF injection sequences and validates emails strictly', () => {
  assert.equal(sanitizeEmailHeader('Hello\r\nBcc: evil@attacker.com'), 'Hello Bcc: evil@attacker.com');
  assert.equal(isValidEmail('owner@kizashi.jp'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(isValidEmail('a@b'), false);
});

test('evaluateSystemHealthMetrics returns zero anomalies when system is healthy (zero-noise principle)', () => {
  const now = '2026-11-30T12:00:00.000Z';
  const anomalies = evaluateSystemHealthMetrics({
    nowIso: now,
    recentRuns: [
      { source_platform: 'bluesky', status: 'success', error_message: null, finished_at: '2026-11-30T10:00:00.000Z' },
      { source_platform: 'prtimes', status: 'success', error_message: null, finished_at: '2026-11-30T10:01:00.000Z' },
    ],
    monthlyXSpendUsd: 12.5,
    monthlyBudgetUsd: 50,
    budgetAlertPct: 80,
    totalCandidates: 40,
    excludedCandidates: 15,
    unresolvedDeletionInquiries: [],
  });
  assert.equal(anomalies.length, 0);
});

test('evaluateSystemHealthMetrics detects budget threshold auto-throttle, ingestion failures, stale data, and compliance SLA', () => {
  const now = '2026-11-30T12:00:00.000Z';
  const anomalies = evaluateSystemHealthMetrics({
    nowIso: now,
    recentRuns: [
      { source_platform: 'bluesky', status: 'error', error_message: 'HTTP 429 rate limit', finished_at: '2026-11-30T11:00:00.000Z' },
      { source_platform: 'bluesky', status: 'error', error_message: 'HTTP 429 rate limit', finished_at: '2026-11-30T10:00:00.000Z' },
      { source_platform: 'prtimes', status: 'success', error_message: null, finished_at: '2026-11-28T08:00:00.000Z' },
    ],
    monthlyXSpendUsd: 43,
    monthlyBudgetUsd: 50,
    budgetAlertPct: 80,
    totalCandidates: 30,
    excludedCandidates: 26,
    unresolvedDeletionInquiries: [
      { id: 7, email: 'founder@example.jp', created_at: '2026-11-29T20:00:00.000Z' },
    ],
  });

  const types = new Set(anomalies.map((a) => a.alertType));
  assert.equal(types.has('ingestion_failure'), true);
  assert.equal(types.has('x_budget_threshold'), true);
  assert.equal(types.has('stale_data'), true);
  assert.equal(types.has('noise_spike'), true);
  assert.equal(types.has('compliance_sla'), true);

  const budgetAlert = anomalies.find((a) => a.alertType === 'x_budget_threshold');
  assert.equal(budgetAlert?.triggerAutoThrottle, true);
});

test('buildInquiryTriagePrompt wraps untrusted input safely and includes past history context', () => {
  const prompt = buildInquiryTriagePrompt({
    inquiry: {
      id: 42,
      name: '佐藤 健',
      email: 'sato@cvc.co.jp',
      organization: 'テストCVC',
      category: '導入相談',
      message: '前回ご案内いただいたX連携プランについて見積をお願いします。',
      created_at: '2026-11-30T09:00:00.000Z',
    },
    pastInteractions: [
      {
        direction: 'outbound',
        subject: 'Re: 資料請求',
        body: 'Fund Teamプランの概要をお送りしました。',
        created_at: '2026-11-25T09:00:00.000Z',
      },
    ],
    systemContext: {
      xConnected: false,
      startupCount: 4,
      founderCount: 8,
      activeConnectorLabels: ['Bluesky', 'PR TIMES'],
    },
  });

  assert.equal(prompt.includes('<untrusted_inquiry>'), true);
  assert.equal(prompt.includes('Fund Teamプランの概要をお送りしました。'), true);
  assert.equal(prompt.includes('未接続'), true);
});

test('owner brief and alert email formatters escape HTML safely', () => {
  const brief = formatOwnerInquiryBriefEmail({
    inquiryId: 10,
    senderName: '<script>alert(1)</script>',
    senderOrg: 'Acme CVC',
    senderEmail: 'test@acme.jp',
    priority: 'high',
    classification: 'sales_enterprise',
    summary: 'CVC導入の相談',
    guidance: '15分デモを提案',
    draftSubject: 'Re: ご相談',
    draftReply: 'ご連絡ありがとうございます。',
    pastThreadCount: 2,
    appUrl: 'https://example.com',
  });
  assert.equal(brief.html.includes('<script>'), false);
  assert.equal(brief.html.includes('&lt;script&gt;'), true);

  const alert = formatOwnerAlertEmail({
    alertId: 3,
    severity: 'critical',
    title: 'X API予算到達',
    diagnosis: '85%超過',
    recommendedAction: '予算確認',
    autoActionTaken: '自動ブレーキ発動',
    appUrl: 'https://example.com',
  });
  assert.equal(alert.subject.includes('緊急'), true);
  assert.equal(alert.text.includes('自動ブレーキ発動'), true);
});
