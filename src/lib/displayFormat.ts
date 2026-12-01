import type {
  Candidate,
  EntityCategory,
  FundingStatus,
  InvestorTier,
  PipelineStage,
  SourcePlatform,
} from '../types';

export function splitRawCandidateTitle(
  rawName: string,
  platform: SourcePlatform
): { title: string; subtitle: string | null } {
  const clean = (rawName || '').trim();
  if (!clean) return { title: '名称未確認', subtitle: null };

  if (platform === 'note' && clean.includes(' — ')) {
    const [author, ...rest] = clean.split(' — ');
    const headline = rest.join(' — ').trim();
    const cleanAuthor = author.split('｜')[0].trim();
    return {
      title: cleanAuthor || headline || clean,
      subtitle: headline || null,
    };
  }

  if (platform === 'prtimes') {
    const stripped = clean.replace(/^【[^】]{1,28}】\s*/g, '').trim();
    return { title: stripped || clean, subtitle: null };
  }

  return { title: clean, subtitle: null };
}

export function cleanSummaryText(rawSummary: string, maxLen = 140): string {
  const cleaned = (rawSummary || '')
    .replace(/^\[[^\]]{2,30}\]\s*/u, '')
    .replace(/\[画像\d+:\s*https?:\/\/[^\]]*\]?/gu, '')
    .replace(/\s*続きをみる\s*$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '公式プレスリリース・公開一次情報から自動抽出（詳細パネルで全文を確認）';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

export function formatRelativeTimeJa(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '未観測';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '未観測';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'たった今';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}時間前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay}日前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatDateTimeJa(iso: string | null | undefined): string {
  if (!iso) return '未記録';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '未記録';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}/${mm}/${dd} ${hh}:${mi}`;
}

export function getPlatformLabel(platform: SourcePlatform): string {
  switch (platform) {
    case 'x_api_v2':
      return 'X（公式API）';
    case 'bluesky':
      return 'Bluesky（補助）';
    case 'note':
      return 'note一次発信';
    case 'prtimes':
      return 'PR TIMES';
    case 'github':
      return 'GitHub';
  }
}

export function getPlatformShortLabel(platform: SourcePlatform): string {
  switch (platform) {
    case 'x_api_v2':
      return 'X';
    case 'bluesky':
      return 'Bluesky';
    case 'note':
      return 'note';
    case 'prtimes':
      return 'PR TIMES';
    case 'github':
      return 'GitHub';
  }
}

export function getEntityCategoryLabel(category: EntityCategory): string {
  switch (category) {
    case 'startup':
      return 'スタートアップ';
    case 'founder_candidate':
      return '創業者候補';
    case 'growth_company':
      return '既存成長企業';
    case 'enterprise':
      return '大企業';
    case 'investor_vc':
      return '投資家・VC';
    case 'media':
      return 'メディア';
    case 'individual':
      return '一般個人';
    case 'unclassified':
      return '未分類';
  }
}

export function getFundingStatusMeta(status: FundingStatus): {
  label: string;
  tone: 'signal' | 'info' | 'warning' | 'neutral';
  description: string;
} {
  switch (status) {
    case 'lead_detected':
      return {
        label: '先行検知実績',
        tone: 'signal',
        description: '資金調達発表日時より前にシグナル観測日時が記録されています。',
      };
    case 'founding_signal':
      return {
        label: '創業準備シグナル',
        tone: 'signal',
        description: '創業準備・代表就任・ステルス開発等に関する公開記載を観測しています（調達状況は未確認）。',
      };
    case 'funding_unconfirmed':
      return {
        label: '調達発表未確認',
        tone: 'warning',
        description: '公開プレスリリース照合で資金調達発表が確認されていません（未調達を断定するものではありません）。',
      };
    case 'product_announced':
      return {
        label: '創業・製品発表済み',
        tone: 'info',
        description: '企業・製品の公開発表を確認しています（資金調達発表は未確認）。',
      };
    case 'funding_announced':
      return {
        label: '資金調達発表済み',
        tone: 'neutral',
        description: '公開プレスリリース等で資金調達発表が確認されています。',
      };
    case 'funding_unknown':
    default:
      return {
        label: '調達状況不明',
        tone: 'neutral',
        description: '企業名・法人情報が未確定のため、調達発表の有無を照合できていません。',
      };
  }
}

export function getStageLabel(stage: PipelineStage): string {
  switch (stage) {
    case 'to_research':
      return '要調査';
    case 'outreach_prep':
      return 'コンタクト準備';
    case 'meeting_set':
      return '面談予定';
    case 'in_review':
      return '検討中';
    case 'passed':
      return '見送り';
  }
}

export function getTierLabel(tier: InvestorTier): string {
  switch (tier) {
    case 'tier1_vc':
      return '主要VC';
    case 'seed_vc':
      return 'シードVC';
    case 'angel':
      return 'エンジェル';
    case 'ecosystem':
      return 'エコシステム';
  }
}

export function getConfidenceLabel(level: 'high' | 'medium' | 'low'): string {
  switch (level) {
    case 'high':
      return '高';
    case 'medium':
      return '中';
    case 'low':
      return '低';
  }
}

export function buildOutreachDraft(
  candidate: Candidate,
  senderName: string,
  senderOrg: string
): string {
  const targetName = candidate.founder_names[0] || candidate.name;
  const orgMention = candidate.organization_name ? `${candidate.organization_name}の` : '';
  const sectorMention = candidate.sectors[0] ? `${candidate.sectors[0]}領域における` : '';

  return [
    `${targetName} 様`,
    '',
    `突然のご連絡失礼いたします。${senderOrg || '投資チーム'}の${senderName}と申します。`,
    `${orgMention}${sectorMention}お取り組みを拝見し、ぜひ一度情報交換のお時間をいただけないかと思いご連絡いたしました。`,
    '',
    `弊社では創業初期の起業家の皆さまを中心に、プロダクト立ち上げ・初期顧客開拓・シード調達のご支援を行っております。`,
    `もし差し支えなければ、オンラインにて15〜30分ほどカジュアルにお話しさせていただけますと幸いです。`,
    '',
    `ご都合のよい候補日時をいくつかご教示いただけますでしょうか。`,
    `何卒よろしくお願いいたします。`,
  ].join('\n');
}

export function formatInvestorCountSummary(
  independentOrgCount: number,
  uniqueInvestorCount: number
): string {
  if (independentOrgCount > 0) {
    return `${independentOrgCount}社 · ${uniqueInvestorCount}名`;
  }
  if (uniqueInvestorCount > 0) {
    return `${uniqueInvestorCount}名観測`;
  }
  return '一次発信';
}

export function getSignalStrengthTier(score: number | null): {
  level: 'high' | 'medium' | 'low' | 'none';
  label: string;
} {
  if (score === null || !Number.isFinite(score)) {
    return { level: 'none', label: '対象外' };
  }
  if (score >= 65) return { level: 'high', label: '強' };
  if (score >= 40) return { level: 'medium', label: '中' };
  return { level: 'low', label: '初期' };
}
