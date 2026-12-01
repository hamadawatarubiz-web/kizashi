import type { Candidate, InvestorTier } from '../types';
import {
  cleanSummaryText,
  formatDateTimeJa,
  getEntityCategoryLabel,
  getFundingStatusMeta,
  getPlatformLabel,
  getStageLabel,
} from './displayFormat';

export type InvestorRoleId = 'seed_vc' | 'cvc' | 'angel';

export interface InvestorRolePreset {
  id: InvestorRoleId;
  label: string;
  subtitle: string;
  defaultStages: string[];
  defaultTiers: InvestorTier[];
  defaultKeywords: string[];
}

export const INVESTOR_ROLE_PRESETS: InvestorRolePreset[] = [
  {
    id: 'seed_vc',
    label: 'シード・アーリーVC',
    subtitle: '創業前後の起業家・複数VCの初動フォローを最速で捕捉',
    defaultStages: ['プレシード', 'シード'],
    defaultTiers: ['tier1_vc', 'seed_vc', 'angel'],
    defaultKeywords: ['AIエージェント', 'B2B SaaS', '創業'],
  },
  {
    id: 'cvc',
    label: 'CVC・事業会社',
    subtitle: '事業シナジー候補の早期発見と社内定例・稟議への即共有',
    defaultStages: ['シード', 'シリーズA'],
    defaultTiers: ['tier1_vc', 'seed_vc'],
    defaultKeywords: ['生成AI', '業務DX', 'Vertical SaaS'],
  },
  {
    id: 'angel',
    label: 'エンジェル投資家',
    subtitle: '技術系創業者・一次発信から直接コンタクト先を発掘',
    defaultStages: ['プレシード', 'シード'],
    defaultTiers: ['angel', 'seed_vc', 'ecosystem'],
    defaultKeywords: ['開発者ツール', 'OSS', 'AI'],
  },
];

export type DismissReasonId =
  | 'out_of_sector'
  | 'stage_mismatch'
  | 'already_known'
  | 'low_conviction'
  | 'other';

export const DISMISS_REASONS: Array<{ id: DismissReasonId; label: string; shortLabel: string }> = [
  { id: 'out_of_sector', label: '投資領域外', shortLabel: '領域外' },
  { id: 'stage_mismatch', label: 'ステージ不適合', shortLabel: 'ステージ外' },
  { id: 'already_known', label: '既知・接触済み', shortLabel: '接触済み' },
  { id: 'low_conviction', label: '根拠不足で様子見', shortLabel: '様子見' },
  { id: 'other', label: 'その他', shortLabel: 'その他' },
];

export function getDismissReasonLabel(reason: string | null | undefined): string {
  const found = DISMISS_REASONS.find((r) => r.id === reason);
  return found ? found.label : '見送り';
}

export function pickTopOnboardingMatches(candidates: Candidate[], count = 3): Candidate[] {
  return [...candidates]
    .sort((a, b) => {
      const fitDiff = (b.thesis_fit ?? -1) - (a.thesis_fit ?? -1);
      if (fitDiff !== 0) return fitDiff;
      const strengthDiff = (b.signal_strength ?? -1) - (a.signal_strength ?? -1);
      if (strengthDiff !== 0) return strengthDiff;
      return b.unique_investor_count - a.unique_investor_count;
    })
    .slice(0, Math.max(0, count));
}

export function getNextTriageCandidateId(
  candidates: Array<{ id: number }>,
  currentId: number | null
): number | null {
  if (candidates.length === 0) return null;
  if (currentId === null) return candidates[0].id;
  const idx = candidates.findIndex((c) => c.id === currentId);
  if (idx < 0) return candidates[0].id;
  if (idx + 1 < candidates.length) return candidates[idx + 1].id;
  if (idx - 1 >= 0) return candidates[idx - 1].id;
  return null;
}

export type MomentumWindowState =
  | 'pre_pr_window'
  | 'early_traction'
  | 'announced'
  | 'unverified';

export interface MomentumStageNode {
  key: 'observed' | 'investor_signal' | 'primary_signal' | 'announcement';
  label: string;
  detail: string;
  state: 'completed' | 'active' | 'pending';
}

export interface SignalMomentumAnalysis {
  windowState: MomentumWindowState;
  windowLabel: string;
  headline: string;
  stages: MomentumStageNode[];
}

export function analyzeSignalMomentum(candidate: Candidate): SignalMomentumAnalysis {
  const signals = candidate.signals ?? [];
  const hasInvestorSignal =
    candidate.unique_investor_count > 0 || signals.some((s) => Boolean(s.investor_id));
  const hasDeltaFollow =
    candidate.delta_follow_count > 0 || signals.some((s) => s.event_type === 'new_follow');
  const hasPrimarySignal =
    Boolean(candidate.website_url) ||
    signals.some((s) =>
      ['founder_note', 'github_builder', 'pr_release'].includes(s.event_type)
    ) ||
    candidate.funding_status === 'product_announced' ||
    candidate.funding_status === 'founding_signal';
  const isFundingAnnounced =
    candidate.funding_status === 'funding_announced' ||
    candidate.funding_status === 'lead_detected';

  let windowState: MomentumWindowState = 'unverified';
  let windowLabel = '初期観測フェーズ';
  let headline = '公開一次情報から初回観測。追加の裏取り確認が推奨されます。';

  if (candidate.funding_status === 'lead_detected') {
    windowState = 'announced';
    windowLabel = '先行検知実績あり';
    headline = '資金調達発表より前にシグナルを捕捉済みの実績候補です。';
  } else if (isFundingAnnounced) {
    windowState = 'announced';
    windowLabel = '調達発表済み';
    headline = '資金調達リリースを確認済み。次ラウンドや事業連携視点での確認対象です。';
  } else if (
    (candidate.independent_org_count >= 2 || hasDeltaFollow) &&
    !isFundingAnnounced
  ) {
    windowState = 'pre_pr_window';
    windowLabel = '発表前・先行ウィンドウ';
    headline =
      candidate.independent_org_count >= 2
        ? `独立${candidate.independent_org_count}機関（投資家${candidate.unique_investor_count}名）が注目中・資金調達発表は未確認です。`
        : `新規フォロー差分（+${candidate.delta_follow_count}）を検知・資金調達発表前の注目タイミングです。`;
  } else if (hasInvestorSignal || hasPrimarySignal) {
    windowState = 'early_traction';
    windowLabel = '初動シグナル形成中';
    headline =
      hasInvestorSignal
        ? `投資家${candidate.unique_investor_count}名の関心を観測。複数機関への波及を追跡する段階です。`
        : '起業家の一次発信・創業準備シグナルを観測中（投資家フォロー波及前）。';
  }

  const stages: MomentumStageNode[] = [
    {
      key: 'observed',
      label: '初回観測',
      detail: formatDateTimeJa(candidate.first_observed_at).slice(5, 10),
      state: 'completed',
    },
    {
      key: 'investor_signal',
      label: '投資家反応',
      detail:
        candidate.unique_investor_count > 0
          ? `${candidate.independent_org_count}機関/${candidate.unique_investor_count}名`
          : '未観測',
      state: hasInvestorSignal
        ? hasDeltaFollow || candidate.independent_org_count >= 2
          ? 'completed'
          : 'active'
        : 'pending',
    },
    {
      key: 'primary_signal',
      label: '一次発信・製品',
      detail: hasPrimarySignal ? '確認済み' : '未確認',
      state: hasPrimarySignal ? 'completed' : hasInvestorSignal ? 'active' : 'pending',
    },
    {
      key: 'announcement',
      label: '調達発表',
      detail: isFundingAnnounced
        ? '発表確認済み'
        : candidate.funding_status === 'funding_unconfirmed' ||
            candidate.funding_status === 'founding_signal'
          ? '未発表（先行枠）'
          : '未確認',
      state: isFundingAnnounced ? 'completed' : windowState === 'pre_pr_window' ? 'active' : 'pending',
    },
  ];

  return {
    windowState,
    windowLabel,
    headline,
    stages,
  };
}

export interface ConnectorInvestorOption {
  label: string;
  name: string;
  organization: string;
}

export function extractConnectorInvestors(candidate: Candidate): ConnectorInvestorOption[] {
  const seen = new Set<string>();
  const results: ConnectorInvestorOption[] = [];

  for (const sig of candidate.signals ?? []) {
    if (!sig.investor_name) continue;
    const key = `${sig.investor_name}::${sig.investor_org || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      label: sig.investor_org ? `${sig.investor_name}（${sig.investor_org}）` : sig.investor_name,
      name: sig.investor_name,
      organization: sig.investor_org || '',
    });
  }

  if (results.length === 0) {
    for (const raw of candidate.investor_names ?? []) {
      const trimmed = raw.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      const match = trimmed.match(/^(.+?)（(.+?)）$/);
      results.push({
        label: trimmed,
        name: match ? match[1].trim() : trimmed,
        organization: match ? match[2].trim() : '',
      });
    }
  }

  return results;
}

export function buildWarmIntroDraft(
  candidate: Candidate,
  senderName: string,
  senderOrg: string,
  connector?: ConnectorInvestorOption | null
): string {
  const connectorName = connector?.name || '〇〇';
  const connectorOrgPrefix = connector?.organization ? `${connector.organization} ` : '';
  const targetLabel = candidate.organization_name || candidate.name;
  const founderNote =
    candidate.founder_names.length > 0 ? `（代表: ${candidate.founder_names[0]}氏）` : '';
  const sectorLabel = candidate.sectors[0] ? `${candidate.sectors[0]}領域の` : '';

  return [
    `${connectorOrgPrefix}${connectorName} 様`,
    '',
    `いつもお世話になっております。${senderOrg || '投資チーム'}の${senderName}です。`,
    `${sectorLabel}「${targetLabel}」${founderNote}の公開情報を拝見し、弊社の投資・協業テーマと非常に親和性が高いと感じております。`,
    '',
    `差し支えなければ、もしご面識がおありでしたら、15〜20分ほどカジュアルに情報交換させていただける形でお繋ぎいただくことは可能でしょうか。`,
    `先方へご転送いただける簡単な自己紹介メモもすぐにお送りできます。`,
    '',
    `お忙しいところ恐れ入りますが、ご検討のほどよろしくお願いいたします。`,
  ].join('\n');
}

export type BriefFormat = 'slack' | 'markdown';

export function buildInternalShareBrief(
  candidate: Candidate,
  format: BriefFormat,
  authorName: string,
  authorOrg: string
): string {
  const fundingMeta = getFundingStatusMeta(candidate.funding_status);
  const momentum = analyzeSignalMomentum(candidate);
  const categoryLabel = getEntityCategoryLabel(candidate.entity_category);
  const connectors = extractConnectorInvestors(candidate);
  const summary = cleanSummaryText(candidate.summary, 180);
  const sectors = candidate.sectors.length > 0 ? candidate.sectors.join(' / ') : '未分類';
  const rationales = candidate.score_breakdown.rationale.slice(0, 3);
  const caution = candidate.uncertainty_note || candidate.score_breakdown.limitations[0] || '';
  const pipelineNote = candidate.pipeline
    ? `${getStageLabel(candidate.pipeline.stage)}${
        candidate.pipeline.next_action ? ` / 次アクション: ${candidate.pipeline.next_action}` : ''
      }`
    : '未登録（要調査候補）';

  if (format === 'markdown') {
    const lines = [
      `## 【KIZASHI 候補ブリーフ】${candidate.name}`,
      `- **分類 / ステータス**: ${categoryLabel} / ${fundingMeta.label}（${momentum.windowLabel}）`,
      `- **セクター**: ${sectors}`,
      `- **3軸評価**: シグナル強度 ${candidate.signal_strength ?? '—'} / テーマ適合 ${candidate.thesis_fit ?? '—'} / 情報確度 ${candidate.info_confidence}`,
      `- **観測投資家**: 独立${candidate.independent_org_count}機関・計${candidate.unique_investor_count}名（新規差分 +${candidate.delta_follow_count}）${
        connectors.length > 0 ? ` — ${connectors.slice(0, 4).map((c) => c.label).join('、')}` : ''
      }`,
      `- **進行ステータス**: ${pipelineNote}`,
      '',
      `### 概要`,
      summary,
      '',
      `### 注目ポイント・根拠`,
      `- ${momentum.headline}`,
      ...rationales.map((r) => `- ${r}`),
    ];

    if (caution) {
      lines.push('', `### 未確認事項・留意点`, `- ${caution}`);
    }

    lines.push('', `### 一次ソース`);
    if (candidate.source_url) {
      lines.push(`- ${getPlatformLabel(candidate.source_platform)}: ${candidate.source_url}`);
    }
    if (candidate.website_url) {
      lines.push(`- 公式サイト: ${candidate.website_url}`);
    }
    if (candidate.pr_reference_url) {
      lines.push(`- 関連リリース: ${candidate.pr_reference_url}`);
    }

    if (candidate.pipeline?.memo) {
      lines.push('', `### 担当者メモ`, candidate.pipeline.memo);
    }

    lines.push('', `---`, `作成: ${authorName}（${authorOrg || '投資チーム'}）`);
    return lines.join('\n');
  }

  // Slack / Chat compact readable format
  const lines = [
    `【注目候補共有】${candidate.name}（${categoryLabel} / ${fundingMeta.label}）`,
    `■ タイミング: ${momentum.windowLabel} — ${momentum.headline}`,
    `■ 評価: シグナル ${candidate.signal_strength ?? '—'} / テーマ適合 ${candidate.thesis_fit ?? '—'} / 確度 ${candidate.info_confidence}（領域: ${sectors}）`,
    `■ 投資家動向: 独立${candidate.independent_org_count}機関・${candidate.unique_investor_count}名（新規+${candidate.delta_follow_count}）${
      connectors.length > 0 ? `\n  └ ${connectors.slice(0, 3).map((c) => c.label).join(' / ')}` : ''
    }`,
    `■ 概要: ${summary}`,
  ];

  if (rationales.length > 0) {
    lines.push(`■ 根拠:\n${rationales.map((r) => `  ・${r}`).join('\n')}`);
  }
  if (caution) {
    lines.push(`■ 要確認: ${caution}`);
  }
  lines.push(`■ 進行: ${pipelineNote}`);
  if (candidate.source_url) {
    lines.push(`■ 一次ソース: ${candidate.source_url}`);
  }
  if (candidate.website_url) {
    lines.push(`■ 公式URL: ${candidate.website_url}`);
  }
  lines.push(`（共有: ${authorName}${authorOrg ? ` / ${authorOrg}` : ''}）`);
  return lines.join('\n');
}
