import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candidate } from '../types';
import {
  analyzeSignalMomentum,
  buildInternalShareBrief,
  buildWarmIntroDraft,
  extractConnectorInvestors,
  getDismissReasonLabel,
  getNextTriageCandidateId,
  pickTopOnboardingMatches,
} from './sourcingWorkflow';

function makeCandidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: 1,
    canonical_key: 'bsky:did:example',
    name: 'Aether Robotics',
    organization_name: '株式会社Aether Robotics',
    founder_names: ['田中 翼'],
    website_url: 'https://aether-robotics.jp',
    location: '東京都渋谷区',
    handle: '@aether_robo',
    entity_category: 'startup',
    entity_type: 'startup',
    source_platform: 'bluesky',
    source_platforms: ['bluesky', 'note'],
    source_url: 'https://bsky.app/profile/aether_robo',
    data_origin: 'live_api',
    summary: '自律制御AIと産業用ロボット向けOSを開発するシード期スタートアップ。',
    sectors: ['AI / LLM', 'Robotics'],
    follower_count: 420,
    funding_status: 'funding_unconfirmed',
    pr_announced: false,
    pr_reference_url: null,
    signal_strength: 76,
    thesis_fit: 88,
    info_confidence: 80,
    freshness_score: 92,
    signal_score: 76,
    score_breakdown: {
      signalStrength: 76,
      thesisFit: 88,
      infoConfidence: 80,
      freshnessScore: 92,
      uniqueInvestorCount: 2,
      independentOrgCount: 2,
      sameOrgOverlapCount: 0,
      deltaFollowCount: 1,
      baselineFollowCount: 1,
      rationale: ['独立した2機関の投資家がフォロー観測', '直近の新規フォロー差分あり'],
      limitations: ['資金調達発表の未確認は未調達を断定するものではありません。'],
      convergencePoints: 30,
      investorQualityPoints: 20,
      earlyStagePoints: 12,
      freshnessPoints: 14,
      prePrBonusPoints: 0,
      total: 76,
    },
    confidence_level: 'high',
    uncertainty_note: '資金調達発表の未確認は未調達を断定するものではありません。',
    classification_rationale: '法人名と製品概要を確認',
    first_observed_at: '2026-11-25T02:00:00.000Z',
    last_observed_at: '2026-11-30T10:00:00.000Z',
    is_excluded: false,
    exclusion_reason: null,
    unique_investor_count: 2,
    independent_org_count: 2,
    delta_follow_count: 1,
    baseline_follow_count: 1,
    signal_count: 2,
    investor_names: ['西村 賢（Coral Capital）', '村田 祐介（Incubate Fund）'],
    investor_orgs: ['Coral Capital', 'Incubate Fund'],
    signals: [
      {
        id: 10,
        candidate_id: 1,
        investor_id: 13,
        investor_name: '西村 賢',
        investor_org: 'Coral Capital',
        investor_tier: 'tier1_vc',
        investor_handle: 'ken-nishimura.bsky.social',
        source_platform: 'bluesky',
        event_type: 'new_follow',
        is_baseline: 0,
        observed_at: '2026-11-30T09:00:00.000Z',
        source_published_at: null,
        evidence_text: '新規フォローを差分検知',
        evidence_url: 'https://bsky.app/profile/aether_robo',
      },
    ],
    ...overrides,
  };
}

test('pickTopOnboardingMatches prioritizes thesis_fit then signal_strength', () => {
  const c1 = makeCandidate({ id: 1, thesis_fit: 55, signal_strength: 90 });
  const c2 = makeCandidate({ id: 2, thesis_fit: 92, signal_strength: 60 });
  const c3 = makeCandidate({ id: 3, thesis_fit: 92, signal_strength: 82 });
  const c4 = makeCandidate({ id: 4, thesis_fit: 40, signal_strength: 40 });

  const top = pickTopOnboardingMatches([c1, c2, c3, c4], 3);
  assert.deepEqual(
    top.map((c) => c.id),
    [3, 2, 1]
  );
});

test('getNextTriageCandidateId advances forward and falls back cleanly at end of list', () => {
  const list = [{ id: 10 }, { id: 20 }, { id: 30 }];
  assert.equal(getNextTriageCandidateId(list, 10), 20);
  assert.equal(getNextTriageCandidateId(list, 20), 30);
  assert.equal(getNextTriageCandidateId(list, 30), 20);
  assert.equal(getNextTriageCandidateId([{ id: 10 }], 10), null);
  assert.equal(getNextTriageCandidateId([], 10), null);
});

test('analyzeSignalMomentum identifies pre-PR window when multi-org/delta signals exist before funding announcement', () => {
  const prePr = analyzeSignalMomentum(makeCandidate());
  assert.equal(prePr.windowState, 'pre_pr_window');
  assert.match(prePr.windowLabel, /先行ウィンドウ/);
  assert.equal(prePr.stages.length, 4);
  assert.equal(prePr.stages[1].state, 'completed');

  const announced = analyzeSignalMomentum(
    makeCandidate({ funding_status: 'funding_announced', pr_announced: true })
  );
  assert.equal(announced.windowState, 'announced');
  assert.equal(announced.stages[3].state, 'completed');
});

test('extractConnectorInvestors and buildWarmIntroDraft produce specific connector outreach', () => {
  const candidate = makeCandidate();
  const connectors = extractConnectorInvestors(candidate);
  assert.equal(connectors.length, 1);
  assert.equal(connectors[0].name, '西村 賢');
  assert.equal(connectors[0].organization, 'Coral Capital');

  const draft = buildWarmIntroDraft(candidate, '山田 太郎', 'Horizon CVC', connectors[0]);
  assert.match(draft, /Coral Capital 西村 賢 様/);
  assert.match(draft, /株式会社Aether Robotics/);
  assert.match(draft, /田中 翼/);
  assert.match(draft, /Horizon CVC/);
});

test('buildInternalShareBrief generates both Slack and Markdown briefs with evidence and caution', () => {
  const candidate = makeCandidate();
  const slack = buildInternalShareBrief(candidate, 'slack', '山田 太郎', 'Horizon CVC');
  assert.match(slack, /【注目候補共有】Aether Robotics/);
  assert.match(slack, /シグナル 76/);
  assert.match(slack, /要確認:/);
  assert.match(slack, /https:\/\/aether-robotics\.jp/);

  const md = buildInternalShareBrief(candidate, 'markdown', '山田 太郎', 'Horizon CVC');
  assert.match(md, /## 【KIZASHI 候補ブリーフ】Aether Robotics/);
  assert.match(md, /### 注目ポイント・根拠/);
  assert.match(md, /### 未確認事項・留意点/);
  assert.equal(getDismissReasonLabel('out_of_sector'), '投資領域外');
});
