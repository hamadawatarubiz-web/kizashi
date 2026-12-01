import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSummaryText,
  formatInvestorCountSummary,
  formatRelativeTimeJa,
  getEntityCategoryLabel,
  getFundingStatusMeta,
  getSignalStrengthTier,
  splitRawCandidateTitle,
} from './displayFormat';

test('splitRawCandidateTitle extracts clean author and headline on note.com records', () => {
  const res = splitRawCandidateTitle(
    '三条（スタートアップ） — 建設特化AIエージェントで挑む新規事業',
    'note'
  );
  assert.equal(res.title, '三条（スタートアップ）');
  assert.equal(res.subtitle, '建設特化AIエージェントで挑む新規事業');
});

test('splitRawCandidateTitle strips leading bracket promo tags on PR TIMES titles', () => {
  const res = splitRawCandidateTitle(
    '【シード調達】株式会社ミセサポ、営繕DX SaaSを正式リリース',
    'prtimes'
  );
  assert.equal(res.title, '株式会社ミセサポ、営繕DX SaaSを正式リリース');
  assert.equal(res.subtitle, null);
});

test('cleanSummaryText strips trailing RSS artifacts and truncated image tags', () => {
  assert.equal(cleanSummaryText('概要テキストです。 続きをみる'), '概要テキストです。');
  assert.equal(
    cleanSummaryText('[株式会社テスト] 新製品を公開 [画像1: https://prcdn.example.com/img'),
    '新製品を公開'
  );
});

test('formatRelativeTimeJa formats natural Japanese relative times', () => {
  const now = Date.parse('2026-11-30T12:00:00.000Z');
  assert.equal(formatRelativeTimeJa('2026-11-30T11:45:00.000Z', now), '15分前');
  assert.equal(formatRelativeTimeJa('2026-11-30T09:00:00.000Z', now), '3時間前');
  assert.equal(formatRelativeTimeJa('2026-11-28T12:00:00.000Z', now), '2日前');
});

test('entity category and 6-state funding status labels are explicit and non-misleading', () => {
  assert.equal(getEntityCategoryLabel('founder_candidate'), '創業者候補');
  assert.equal(getEntityCategoryLabel('individual'), '一般個人');
  assert.equal(getFundingStatusMeta('funding_unconfirmed').label, '調達発表未確認');
  assert.equal(getFundingStatusMeta('lead_detected').label, '先行検知実績');
});

test('formatInvestorCountSummary and getSignalStrengthTier format table cell values accurately', () => {
  assert.equal(formatInvestorCountSummary(3, 5), '3社 · 5名');
  assert.equal(formatInvestorCountSummary(0, 2), '2名観測');
  assert.equal(formatInvestorCountSummary(0, 0), '一次発信');
  assert.equal(getSignalStrengthTier(72).level, 'high');
  assert.equal(getSignalStrengthTier(52).level, 'medium');
  assert.equal(getSignalStrengthTier(20).level, 'low');
  assert.equal(getSignalStrengthTier(null).level, 'none');
});
