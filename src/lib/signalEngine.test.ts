import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateUnitEconomics,
  classifyEntityAndSectors,
  computeSignalScore,
  computeThesisFit,
  diffFollowSnapshot,
  evaluateNoiseFilter,
  extractStructuredEntity,
  resolveFundingStatus,
  sanitizeExternalUrl,
} from './signalEngine';

test('baseline snapshot never emits false new_follow events', () => {
  const result = diffFollowSnapshot([], ['x:101', 'x:102', 'x:103'], {
    isBaselineRun: true,
    fetchCompleted: true,
  });
  assert.equal(result.baselineKeys.length, 3);
  assert.equal(result.newFollows.length, 0);
  assert.equal(result.unfollowed.length, 0);
  assert.equal(result.newFollowCertainty, 'baseline_only');
});

test('partial fetch aborts unfollow detection and flags unverified ordering on Top-N windows', () => {
  const result = diffFollowSnapshot(['x:101', 'x:102', 'x:103'], ['x:101', 'x:999'], {
    isBaselineRun: false,
    fetchCompleted: false,
    orderingGuaranteed: false,
  });
  assert.equal(result.abortedPartialFetch, true);
  assert.equal(result.unfollowed.length, 0);
  assert.deepEqual(result.newFollows, ['x:999']);
  assert.equal(result.newFollowCertainty, 'window_appearance_unverified');
});

test('completed full diff detects exact new follows and unfollows with verified_delta certainty', () => {
  const result = diffFollowSnapshot(['x:101', 'x:102'], ['x:101', 'x:205'], {
    isBaselineRun: false,
    fetchCompleted: true,
  });
  assert.equal(result.abortedPartialFetch, false);
  assert.equal(result.newFollowCertainty, 'verified_delta');
  assert.deepEqual(result.newFollows, ['x:205']);
  assert.deepEqual(result.unfollowed, ['x:102']);
});

test('noise filter rejects official platforms, major news outlets, advice articles, and mega-accounts', () => {
  assert.equal(
    evaluateNoiseFilter({ name: 'Bluesky', handle: 'bsky.app', description: 'Official', followerCount: 10000 }).isNoise,
    true
  );
  assert.equal(
    evaluateNoiseFilter({
      name: 'ミセツク',
      handle: 'note/@misetsuku',
      description: '飲食店開業の資金調達は、どこに相談すればいいですか',
      followerCount: null,
    }).isNoise,
    true
  );
  assert.equal(
    evaluateNoiseFilter({
      name: 'Large Celebrity',
      handle: 'mega.bsky.social',
      description: 'AI startup founder',
      followerCount: 150000,
    }).isNoise,
    true
  );
});

test('extractStructuredEntity extracts clean organization names and rejects non-startup articles', () => {
  const prStartup = extractStructuredEntity({
    rawTitle: 'ミセサポ、「Microsoft for Startups」に採択。営繕管理サービスの無料体験を実施',
    rawDescription: '株式会社ミセサポ（東京都渋谷区、代表取締役 山田太郎）は営繕SaaSを提供 https://misesapo.jp',
    sourcePlatform: 'prtimes',
  });
  assert.equal(prStartup.organizationName, '株式会社ミセサポ');
  assert.equal(prStartup.websiteUrl, 'https://misesapo.jp/');
  assert.equal(prStartup.location, '東京都');
  assert.equal(prStartup.isNonStartupArticle, false);

  const noteAdvice = extractStructuredEntity({
    rawTitle: '経営者保証を求められたら、確認したいこと',
    rawDescription: '銀行融資や保証協会での確認ポイント解説',
    authorLabel: 'スリライン',
    sourcePlatform: 'note',
  });
  assert.equal(noteAdvice.isNonStartupArticle, true);
});

test('8-category classifier separates startup, founder_candidate, investor_vc, media, enterprise, and general individual', () => {
  const founder = classifyEntityAndSectors({
    name: 'Kenji Sato',
    description: 'Co-founder & CEO building LLM agent workflow in stealth',
    sourcePlatform: 'bluesky',
  });
  assert.equal(founder.entityCategory, 'founder_candidate');
  assert.equal(founder.isInvestmentEligible, true);

  const generalEngineer = classifyEntityAndSectors({
    name: '草野貴之',
    description: 'Software Engineer. Rust / DuckDB / Kubernetes好き',
    sourcePlatform: 'bluesky',
  });
  assert.equal(generalEngineer.entityCategory, 'individual');
  assert.equal(generalEngineer.isInvestmentEligible, false);

  const vc = classifyEntityAndSectors({
    name: '商船三井CVC (MOL PLUS)',
    description: 'CVCとして海事スタートアップへ出資',
    sourcePlatform: 'prtimes',
  });
  assert.equal(vc.entityCategory, 'investor_vc');
  assert.equal(vc.isInvestmentEligible, false);
});

test('resolveFundingStatus grants lead_detected ONLY when first signal predates funding announcement', () => {
  assert.equal(
    resolveFundingStatus({
      isFundingAnnounced: true,
      isProductAnnounced: false,
      isFoundingSignal: false,
      hasEntityMatchForPrCheck: true,
      firstSignalAt: '2026-11-01T00:00:00.000Z',
      fundingAnnouncedAt: '2026-11-15T00:00:00.000Z',
    }),
    'lead_detected'
  );
  assert.equal(
    resolveFundingStatus({
      isFundingAnnounced: true,
      isProductAnnounced: false,
      isFoundingSignal: false,
      hasEntityMatchForPrCheck: true,
      firstSignalAt: '2026-11-15T00:00:00.000Z',
      fundingAnnouncedAt: '2026-11-10T00:00:00.000Z',
    }),
    'funding_announced'
  );
  assert.equal(
    resolveFundingStatus({
      isFundingAnnounced: false,
      isProductAnnounced: false,
      isFoundingSignal: false,
      hasEntityMatchForPrCheck: true,
    }),
    'funding_unconfirmed'
  );
});

test('decomposed scoring distinguishes independent VCs vs same-org overlap and returns null strength when evidence is empty', () => {
  const empty = computeSignalScore({
    investorSignals: [],
    contentSignalCount: 0,
    followerCount: null,
    fundingStatus: 'funding_unknown',
    hasOfficialWebsite: false,
    hasFounderInfo: false,
    entityCategory: 'unclassified',
    sectors: ['その他テック・新規事業'],
    location: null,
    summary: '',
    name: 'Unknown',
    latestObservedIso: '2026-11-30T10:00:00.000Z',
    nowIso: '2026-11-30T12:00:00.000Z',
    startupRelevance: 15,
  });
  assert.equal(empty.breakdown.signalStrength, null);

  const sameOrg = computeSignalScore({
    investorSignals: [
      { investorId: 1, organization: 'Coral Capital', tier: 'tier1_vc', isDelta: true, platform: 'x_api_v2' },
      { investorId: 2, organization: 'Coral Capital', tier: 'tier1_vc', isDelta: true, platform: 'x_api_v2' },
    ],
    contentSignalCount: 0,
    followerCount: 200,
    fundingStatus: 'founding_signal',
    hasOfficialWebsite: true,
    hasFounderInfo: true,
    entityCategory: 'founder_candidate',
    sectors: ['生成AI・LLM'],
    location: '東京都',
    summary: 'AI agent startup',
    name: 'Stealth AI',
    latestObservedIso: '2026-11-30T10:00:00.000Z',
    nowIso: '2026-11-30T12:00:00.000Z',
    startupRelevance: 85,
  });

  const independentOrgs = computeSignalScore({
    investorSignals: [
      { investorId: 1, organization: 'Coral Capital', tier: 'tier1_vc', isDelta: true, platform: 'x_api_v2' },
      { investorId: 3, organization: 'ANRI', tier: 'tier1_vc', isDelta: true, platform: 'x_api_v2' },
    ],
    contentSignalCount: 0,
    followerCount: 200,
    fundingStatus: 'founding_signal',
    hasOfficialWebsite: true,
    hasFounderInfo: true,
    entityCategory: 'founder_candidate',
    sectors: ['生成AI・LLM'],
    location: '東京都',
    summary: 'AI agent startup',
    name: 'Stealth AI',
    latestObservedIso: '2026-11-30T10:00:00.000Z',
    nowIso: '2026-11-30T12:00:00.000Z',
    startupRelevance: 85,
  });

  assert.equal(sameOrg.breakdown.independentOrgCount, 1);
  assert.equal(sameOrg.breakdown.sameOrgOverlapCount, 1);
  assert.equal(independentOrgs.breakdown.independentOrgCount, 2);
  assert.ok((independentOrgs.breakdown.signalStrength ?? 0) > (sameOrg.breakdown.signalStrength ?? 0));
});

test('computeThesisFit honors include/exclude keywords and sectors', () => {
  const res = computeThesisFit(
    {
      name: 'Acme AI',
      summary: '建設向け生成AIエージェントSaaS',
      sectors: ['生成AI・LLM'],
      location: '東京都',
      fundingStatus: 'founding_signal',
      investorTiers: ['seed_vc'],
    },
    {
      focus_sectors: ['生成AI・LLM'],
      regions: ['東京都'],
      stages: ['シード'],
      include_keywords: ['エージェント'],
      exclude_keywords: ['暗号資産'],
      min_signal_strength: 30,
      investor_tiers: ['seed_vc'],
      notification_frequency: 'daily',
    }
  );
  assert.equal(res.excludedByKeyword, false);
  assert.equal(res.score, 100);

  const excluded = computeThesisFit(
    {
      name: 'Crypto Bot',
      summary: '暗号資産トレードツール',
      sectors: ['フィンテック・Web3'],
      location: '東京都',
      fundingStatus: 'founding_signal',
      investorTiers: [],
    },
    {
      focus_sectors: ['フィンテック・Web3'],
      regions: ['東京都'],
      stages: ['シード'],
      include_keywords: [],
      exclude_keywords: ['暗号資産'],
      min_signal_strength: 0,
      investor_tiers: [],
      notification_frequency: 'off',
    }
  );
  assert.equal(excluded.excludedByKeyword, true);
  assert.equal(excluded.score, 0);
});

test('5-way X acquisition unit economics flags Top-N hypothesis risk and compares Activity API vs Full Diff', () => {
  const base = {
    trackedXInvestors: 100,
    avgFollowingPerInvestor: 800,
    topNPerPoll: 30,
    pollsPerMonth: 15,
    avgMonthlyFollowEventsPerInvestor: 40,
    xPricePerUserReadUsd: 0.01,
    xPricePerActivityEventUsd: 0.01,
    providerFixedMonthlyUsd: 1500,
    fxRateJpyPerUsd: 150,
    infraAndAiMonthlyJpy: 35000,
    assumedSeedProCustomers: 15,
    assumedFundTeamCustomers: 3,
  };

  const fullDiff = calculateUnitEconomics({ ...base, method: 'full_diff' });
  const topN = calculateUnitEconomics({ ...base, method: 'top_n' });
  const activity = calculateUnitEconomics({ ...base, method: 'activity_webhook' });

  assert.ok(fullDiff.monthlyXCostJpy > activity.monthlyXCostJpy);
  assert.equal(topN.verificationStatus, 'unverified_hypothesis');
  assert.ok(topN.warning?.includes('未検証'));
  assert.equal(activity.monthlyXUnits, 4000);
});

test('sanitizeExternalUrl blocks javascript and data URLs', () => {
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeExternalUrl('data:text/html,<h1>x</h1>'), '');
  assert.equal(sanitizeExternalUrl('https://bsky.app/profile/test.bsky.social'), 'https://bsky.app/profile/test.bsky.social');
});
