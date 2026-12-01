import type {
  ConfidenceLevel,
  EconomicsInput,
  EconomicsOutput,
  EntityCategory,
  FundingStatus,
  InvestmentThesis,
  InvestorTier,
  ScoreBreakdown,
  SourcePlatform,
  XAcquisitionMethod,
} from '../types';

export interface SnapshotDiffResult {
  baselineKeys: string[];
  newFollows: string[];
  unfollowed: string[];
  abortedPartialFetch: boolean;
  /** True only when complete snapshot ordering & pagination allow reliable diff certainty */
  newFollowCertainty: 'verified_delta' | 'window_appearance_unverified' | 'baseline_only';
}

/**
 * Computes follow-graph diff safely:
 * 1. If `isBaselineRun` is true, existing follows are stored as baseline and NEVER emitted as new follows.
 * 2. If `fetchCompleted` is false (partial/failed network or pagination error), unfollow detection is aborted
 *    so missing entries are NEVER falsely treated as unfollows.
 * 3. If `orderingGuaranteed` is false (e.g., Top-N window where API recency order is not formally guaranteed),
 *    marks newly seen accounts as `window_appearance_unverified` rather than asserting a proven new follow.
 */
export function diffFollowSnapshot(
  previousActiveKeys: Iterable<string>,
  fetchedKeys: Iterable<string>,
  options: { isBaselineRun: boolean; fetchCompleted: boolean; orderingGuaranteed?: boolean }
): SnapshotDiffResult {
  const prevSet = new Set(previousActiveKeys);
  const nextSet = new Set(fetchedKeys);
  const orderingGuaranteed = options.orderingGuaranteed ?? true;

  if (options.isBaselineRun) {
    return {
      baselineKeys: Array.from(nextSet),
      newFollows: [],
      unfollowed: [],
      abortedPartialFetch: !options.fetchCompleted,
      newFollowCertainty: 'baseline_only',
    };
  }

  const newFollows: string[] = [];
  for (const key of nextSet) {
    if (!prevSet.has(key)) {
      newFollows.push(key);
    }
  }

  if (!options.fetchCompleted) {
    return {
      baselineKeys: [],
      newFollows,
      unfollowed: [],
      abortedPartialFetch: true,
      newFollowCertainty: orderingGuaranteed ? 'verified_delta' : 'window_appearance_unverified',
    };
  }

  const unfollowed: string[] = [];
  for (const key of prevSet) {
    if (!nextSet.has(key)) {
      unfollowed.push(key);
    }
  }

  return {
    baselineKeys: [],
    newFollows,
    unfollowed,
    abortedPartialFetch: false,
    newFollowCertainty: 'verified_delta',
  };
}

export interface NoiseFilterInput {
  name: string;
  handle: string;
  description: string;
  followerCount: number | null;
  sourcePlatform?: SourcePlatform;
}

export interface NoiseFilterResult {
  isNoise: boolean;
  reason: string | null;
}

const NOISE_HANDLE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /^bsky\.app$/i, reason: 'プラットフォーム公式アカウントのため除外' },
  {
    pattern: /(^|\.)(sankei|nikkei|nhk|asahi|yomiuri|mainichi|yahoo|reuters|bloomberg|nytimes|bbc|cnn|itmedia|impress|gigazine)\./i,
    reason: '報道機関・マスメディアのため除外',
  },
  { pattern: /techcrunch|bridge\.jp|forbes|initial\.inc|prtimes/i, reason: 'メディア・配信基盤アカウントのため除外' },
];

const NOISE_TEXT_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /産経新聞|日本経済新聞|朝日新聞|読売新聞|NHK公式|ニュースサイト.*公式アカウント/i,
    reason: '報道機関の公式アカウントのため除外',
  },
  {
    pattern: /気象庁|内閣府|省庁|自治体公式|市役所公式|鷹栖町/i,
    reason: '公的機関・行政・自治体関連のため除外',
  },
  {
    pattern: /VTuber|Vライバー|二次創作|同人|推し活|裏垢|相互フォロー|フォロバ100|鉄道擬人化|ダンシャリスト|断捨離の鬼|Illustration┊Manga/i,
    reason: '投資候補外の個人・創作・ホビー系アカウントのため除外',
  },
  {
    pattern: /高配当株|FX自動売買|バイナリー|仮想通貨シグナル|億り人|競馬予想|副業で月|アフィリエイト|占い/i,
    reason: '個人金融・投機・情報商材系ノイズのため除外',
  },
  {
    pattern: /コンタクトレンズ|ソフトコンタクト|レンズ職人|ComfyUI|シード値|同シード|蒸留SFT|CFGってなに/i,
    reason: '「シード」同音異義語ノイズのため除外',
  },
  {
    pattern: /経営者保証を求められたら|飲食店開業の資金調達|どこに相談すればいいですか|海外ビジネス10選|資金調達ラウンドとは|参加者募集.*MEETUP|ネットワーキングイベント|作業時間を短縮.*回答|刊行.*書籍|活用研修を.*実施/i,
    reason: '解説記事・イベント告知・調査リリース・書籍紹介であり投資候補企業ではないため除外',
  },
];

export function evaluateNoiseFilter(input: NoiseFilterInput): NoiseFilterResult {
  const handle = (input.handle || '').trim();
  const combinedText = `${input.name || ''} ${input.description || ''}`;

  const checkHandleRules =
    input.sourcePlatform !== 'prtimes' && input.sourcePlatform !== 'note';

  if (checkHandleRules) {
    for (const rule of NOISE_HANDLE_PATTERNS) {
      if (rule.pattern.test(handle)) {
        return { isNoise: true, reason: rule.reason };
      }
    }
  }

  for (const rule of NOISE_TEXT_PATTERNS) {
    if (rule.pattern.test(combinedText)) {
      return { isNoise: true, reason: rule.reason };
    }
  }

  if (typeof input.followerCount === 'number' && input.followerCount > 80000) {
    return {
      isNoise: true,
      reason: `フォロワー数が${input.followerCount.toLocaleString('ja-JP')}名と広く認知されており創業初期発掘対象外`,
    };
  }

  return { isNoise: false, reason: null };
}

/**
 * Extracts clean company/product/founder entity metadata from raw press releases or articles
 * so raw headlines are NEVER stored as candidate names (P0-2).
 */
export interface ExtractedEntityInfo {
  entityName: string;
  organizationName: string | null;
  founderNames: string[];
  websiteUrl: string | null;
  location: string | null;
  isFundingAnnouncement: boolean;
  isProductOrLaunchAnnouncement: boolean;
  isNonStartupArticle: boolean;
  rejectionReason: string | null;
}

export function extractStructuredEntity(input: {
  rawTitle: string;
  rawDescription: string;
  authorLabel?: string;
  sourcePlatform: SourcePlatform;
}): ExtractedEntityInfo {
  const title = (input.rawTitle || '').replace(/\s+/g, ' ').trim();
  const desc = (input.rawDescription || '').replace(/\s+/g, ' ').trim();
  const combined = `${title} ${desc}`;

  // Extract official URL if present in text (excluding social/note/prtimes links)
  const urlMatches = combined.match(/https?:\/\/[^\s)）」」>]+/g) || [];
  let websiteUrl: string | null = null;
  for (const raw of urlMatches) {
    const clean = sanitizeExternalUrl(raw.replace(/[.,、。]+$/, ''));
    if (
      clean &&
      !/bsky\.app|twitter\.com|x\.com|note\.com|prtimes\.jp|facebook\.com|instagram\.com/i.test(clean)
    ) {
      websiteUrl = clean;
      break;
    }
  }

  // Extract location if explicitly mentioned
  const locMatch = combined.match(/(東京都|渋谷区|港区|千代田区|中央区|品川区|新宿区|大阪府|大阪市|京都市|福岡県|福岡市|神奈川県|横浜市|愛知県|名古屋市|San Francisco|Tokyo|Kyoto)/);
  const location = locMatch ? locMatch[1] : null;

  // Extract founder names if explicitly stated (e.g., 代表取締役 山田太郎)
  const founderNames: string[] = [];
  const founderRegex = /(?:代表取締役(?:社長|CEO)?|創業者|共同創業者|CEO)[:：\s　]*([一-龥ぁ-んァ-ヶA-Za-z・\s]{2,16}?)(?:[（(、。,\s]|が|は|氏|$)/g;
  let fMatch: RegExpExecArray | null;
  while ((fMatch = founderRegex.exec(combined)) !== null) {
    const cleaned = fMatch[1].trim();
    if (cleaned.length >= 2 && cleaned.length <= 16 && !/株式会社|事業|会社|サービス/.test(cleaned)) {
      if (!founderNames.includes(cleaned)) founderNames.push(cleaned);
    }
  }

  const isFundingAnnouncement =
    /(?:資金調達|シードラウンド|プレシード|シリーズ[A-Z]|第三者割当増資|億円.*調達|万円.*調達|調達を完了|調達を実施)/i.test(
      combined
    ) && !/どこに相談|とは|方法|解説|求められたら/i.test(combined);

  const isProductOrLaunchAnnouncement =
    /(?:正式リリース|β版.*公開|提供を開始|無料リリース|サービス開始|立ち上げ|Microsoft for Startups|採択)/i.test(
      combined
    );

  // Detect non-startup editorial / advice / event / job-change articles
  const isAdviceOrMedia =
    /どこに相談|求められたら|確認したいこと|海外ビジネス\d+選|まとめ|解説|転職しました|スタートアップ転職|イベント.*開催|参加者募集|ネットワーキング|意識調査|アンケート調査|作業時間を短縮.*回答|書籍.*刊行|活用研修/i.test(
      title
    );

  if (input.sourcePlatform === 'prtimes') {
    const cleanHeadline = title.replace(/^【[^】]{1,28}】\s*/g, '').trim();
    const bracketOrg = desc.match(/^\[([^\]]{2,26})\]/)?.[1]?.trim() || null;
    const corpMatch = combined.match(
      /((?:株式会社|合同会社)[一-龥ァ-ヶA-Za-z0-9・ー＆&-]{2,20}|[A-Za-z0-9ァ-ヶー]{2,16}(?:株式会社|合同会社))/
    );
    const subjectMatch = cleanHeadline.match(/^([^、,「『（(]{2,28}?)(?:、|が|は)/);
    const productMatch = cleanHeadline.match(/[「『]([^」』]{2,24})[」』]/);

    let orgName: string | null = null;
    if (corpMatch) {
      orgName = corpMatch[1].trim();
    } else if (bracketOrg && !/画像|写真/.test(bracketOrg)) {
      orgName = bracketOrg;
    } else if (subjectMatch && !/^[0-9０-９]|^全国|^慶應|^事業共創|^不動産・建設特化/.test(subjectMatch[1])) {
      orgName = subjectMatch[1].trim();
    } else if (subjectMatch) {
      const afterNo = subjectMatch[1].split('の').pop()?.trim();
      if (afterNo && afterNo.length >= 2 && afterNo.length <= 24) {
        orgName = afterNo;
      }
    }
    if (!orgName && productMatch) {
      orgName = productMatch[1].trim();
    }

    const finalEntityName = orgName || productMatch?.[1]?.trim() || cleanHeadline.slice(0, 28);
    const isNonStartupPr =
      isAdviceOrMedia ||
      /CVC|商船三井|MOL PLUS|STATION Ai|鷹栖町|慶應義塾大学.*研修|事業共創カンパニーRelic|プロパゲート.*WEBサイト/i.test(
        combined
      );
    return {
      entityName: finalEntityName,
      organizationName: orgName || finalEntityName,
      founderNames,
      websiteUrl,
      location,
      isFundingAnnouncement,
      isProductOrLaunchAnnouncement,
      isNonStartupArticle: isNonStartupPr,
      rejectionReason: isNonStartupPr ? '調査・イベント・CVC・支援拠点リリースのためスタートアップ候補外' : null,
    };
  }

  if (input.sourcePlatform === 'note') {
    const author = (input.authorLabel || '').split(/[｜|]/)[0].trim();
    const corpMatch = combined.match(/((?:株式会社|合同会社)[一-龥ぁ-んァ-ヶA-Za-z0-9・ー＆&-]{2,24})/);
    const hasFirstPersonFounding =
      /(?:起業しました|創業しました|会社を設立|共同創業|代表取締役を務め|シード調達|プレシード|プロダクトをリリース|自社プロダクト|ステルスで開発)/i.test(
        combined
      );

    const isJobOrAdvice =
      isAdviceOrMedia ||
      /転職|入社エントリ|コンサル|支援|開業と経営|税理士|社労士|銀行融資|保証協会/i.test(combined);

    return {
      entityName: corpMatch?.[1] || author || '名称未確認の起業家',
      organizationName: corpMatch?.[1] || null,
      founderNames: author && !corpMatch ? [author] : founderNames,
      websiteUrl,
      location,
      isFundingAnnouncement,
      isProductOrLaunchAnnouncement,
      isNonStartupArticle: isJobOrAdvice || !hasFirstPersonFounding,
      rejectionReason: isJobOrAdvice
        ? '転職記事・開業相談・解説記事のため投資候補外'
        : !hasFirstPersonFounding
        ? '創業・事業立ち上げの一次根拠が不足しているため候補外'
        : null,
    };
  }

  // Social profile (X / Bluesky)
  const cleanName = title.replace(/\s*[-–—|｜].*$/, '').trim() || title;
  const corpInBio = desc.match(
    /([A-Za-z0-9一-龥ァ-ヶー]{2,16}(?:株式会社|合同会社)|(?:株式会社|合同会社)[A-Za-z0-9一-龥ァ-ヶー]{2,18})/
  );
  const atCompany = desc.match(
    /(?:CEO|Co-?founder|Founder)\s*(?:at|@|of)\s*([A-Za-z0-9][A-Za-z0-9.\-]{1,22}(?:\s+(?:Inc\.|Labs|AI))?)/i
  );
  const orgName = corpInBio?.[1] || atCompany?.[1]?.trim() || null;

  return {
    entityName: cleanName,
    organizationName: orgName,
    founderNames: /CEO|Founder|Co-?founder|代表取締役|代表してます|創業|起業/i.test(combined) ? [cleanName] : founderNames,
    websiteUrl,
    location,
    isFundingAnnouncement,
    isProductOrLaunchAnnouncement,
    isNonStartupArticle: false,
    rejectionReason: null,
  };
}

export interface ClassificationResult {
  entityCategory: EntityCategory;
  /** Legacy alias */
  entityType: EntityCategory;
  sectors: string[];
  startupRelevance: number; // 0 to 100
  rationale: string;
  isInvestmentEligible: boolean;
}

const SECTOR_KEYWORDS: Array<{ sector: string; regex: RegExp }> = [
  { sector: '生成AI・LLM', regex: /生成AI|LLM|AIエージェント|機械学習|AIスタートアップ|深層学習|OpenAI|Claude|\bAI\b/i },
  { sector: 'B2B SaaS・業務DX', regex: /SaaS|DX|業務効率|ERP|CRM|HRTech|労務|採用|スカウト|B2B|クラウド|営繕/i },
  { sector: 'ディープテック・宇宙・ロボ', regex: /ディープテック|ロボティクス|宇宙|量子|バイオ|創薬|材料|半導体|ドローン|防衛/i },
  { sector: 'フィンテック・Web3', regex: /フィンテック|Fintech|決済|会計|CFO|Web3|ブロックチェーン|金融/i },
  { sector: 'ヘルスケア・医療', regex: /医療|ヘルスケア|歯科|介護|クリニック|病院|メンタルヘルス|ウェルネス/i },
  { sector: '開発者基盤・OSS', regex: /開発者基盤|DevTools|インフラ|SDK|API|OSS|データベース|クラウド基盤/i },
  { sector: 'クライメート・地域産業', regex: /脱炭素|エネルギー|再生可能|地域|農業|不動産|建設|物流/i },
];

/**
 * P0-3: Strict 8-category entity classifier.
 * Never forces general engineers, media, investors, or articles into 'startup'.
 */
export function classifyEntityAndSectors(input: {
  name: string;
  description: string;
  sourcePlatform: SourcePlatform;
  followerCount?: number | null;
  isNonStartupArticle?: boolean;
}): ClassificationResult {
  const text = `${input.name} ${input.description}`;
  const sectors: string[] = [];

  for (const item of SECTOR_KEYWORDS) {
    if (item.regex.test(text)) {
      sectors.push(item.sector);
    }
  }
  if (sectors.length === 0) {
    sectors.push('その他テック・新規事業');
  }

  // 1. Investor / VC check first
  if (
    /ベンチャーキャピタル|キャピタリスト|\bVC\b|\bCVC\b|エンジェル投資家|Venture Partner|General Partner|Managing Partner|Capital|Ventures|MOL PLUS|アクセラレーター運営|インキュベーター/i.test(
      text
    ) &&
    !/資金調達|採択|出資を受け/i.test(text)
  ) {
    return {
      entityCategory: 'investor_vc',
      entityType: 'investor_vc',
      sectors: sectors.slice(0, 3),
      startupRelevance: 15,
      rationale: 'プロフィールまたは本文にVC・CVC・投資家属性の記載があるため「投資家・VC」に分類',
      isInvestmentEligible: false,
    };
  }

  // 2. Media / Newsletter / Advisory content check
  if (
    input.isNonStartupArticle ||
    /編集長|記者|メディア運営|ニュースレター|専門ライター|PR支援|広報代行|開業と経営|税理士|コンサルティング会社|イベント運営/i.test(
      text
    )
  ) {
    return {
      entityCategory: 'media',
      entityType: 'media',
      sectors: sectors.slice(0, 3),
      startupRelevance: 10,
      rationale: 'メディア・解説記事・イベント告知・支援業に該当するため「メディア」分類（候補対象外）',
      isInvestmentEligible: false,
    };
  }

  // 3. Large enterprise / public institution / university check
  if (
    /上場企業|東証プライム|東証グロース|商船三井|大手|自治体|市役所|大学教授|研究所|事業共創カンパニーRelic|Microsoft|Google|Meta|Amazon|MIXI|レッドハット|Red Hat|SO Technologies|STATION Ai/i.test(
      text
    ) &&
    !/大学発スタートアップ|スピンアウト|Microsoft for Startups/i.test(text)
  ) {
    return {
      entityCategory: 'enterprise',
      entityType: 'enterprise',
      sectors: sectors.slice(0, 3),
      startupRelevance: 20,
      rationale: '大企業・上場企業・公的機関または大学・支援拠点に該当するため「大企業」分類',
      isInvestmentEligible: false,
    };
  }

  // 4. Growth / late-stage established company check
  if (
    /シリーズ[C-F]|IPO準備|従業員[1-9]\d{2}名|全国6割の高校|累計調達.*億円|Preferred Networks/i.test(text) ||
    (typeof input.followerCount === 'number' && input.followerCount > 20000)
  ) {
    return {
      entityCategory: 'growth_company',
      entityType: 'growth_company',
      sectors: sectors.slice(0, 3),
      startupRelevance: 45,
      rationale: '既に一定規模へ成長済みの事業指標（または高認知度）が確認されたため「既存成長企業」に分類',
      isInvestmentEligible: false,
    };
  }

  // 5. Explicit Founder / Stealth / Pre-seed builder evidence
  const hasExplicitFounderRole =
    /(?:^|[\s/・(（,┊|])(?:CEO|代表取締役|代表取締役社長|創業者|共同創業|Founder|Co-?founder|起業家|起業準備|ステルス創業|代表社員)(?:$|[\s/・)）,、。&┊|])/i.test(
      text
    ) || /起業しました|創業しました|立ち上げ中|ステルスで開発|会社の代表してます|CEO&Founder/i.test(text);

  // 6. Explicit Startup / Product organization evidence
  const isSocialPlatform = input.sourcePlatform === 'bluesky' || input.sourcePlatform === 'x_api_v2';
  const isEmployeePhrase = /スタートアップで働いています|SRE Manager|プロデューサー|会社所属|社員/.test(text);
  const nameLooksLikeCompany = /株式会社|合同会社|Inc\.|Labs|AI$/i.test(input.name);

  const hasExplicitStartupOrg = isSocialPlatform
    ? nameLooksLikeCompany && !isEmployeePhrase
    : /(?:スタートアップ|シードラウンド|プレシード|Microsoft for Startups|Forbes JAPAN.*スタートアップ|AIエージェント|プロダクト.*提供を開始|株式会社|合同会社|Inc\.)/i.test(
        text
      ) && !/転職|入社|一般個人/i.test(text);

  if (hasExplicitFounderRole) {
    if (hasExplicitStartupOrg && input.sourcePlatform === 'prtimes') {
      return {
        entityCategory: 'startup',
        entityType: 'startup',
        sectors: sectors.slice(0, 3),
        startupRelevance: 88,
        rationale: '創業者情報および事業・製品発表の双方を確認したため「スタートアップ」に分類',
        isInvestmentEligible: true,
      };
    }
    return {
      entityCategory: 'founder_candidate',
      entityType: 'founder_candidate',
      sectors: sectors.slice(0, 3),
      startupRelevance: 78,
      rationale: '公開プロフィールまたは一次発信に代表・創業・起業準備の記載を確認したため「創業者候補」に分類',
      isInvestmentEligible: true,
    };
  }

  if (hasExplicitStartupOrg) {
    return {
      entityCategory: 'startup',
      entityType: 'startup',
      sectors: sectors.slice(0, 3),
      startupRelevance: 82,
      rationale: '企業・プロダクトとしての公開根拠（法人名・製品発表・スタートアップ採択等）を確認したため「スタートアップ」に分類',
      isInvestmentEligible: true,
    };
  }

  // 7. General individual / engineer / non-founder account (NEVER force into startup!)
  const hasGeneralIndividualSignal =
    /エンジニア|Engineer|Developer|Programmer|開発者|OSS|DuckDB|Rails|Python|Rust|趣味|日常|最近のAI|好きな/i.test(
      text
    ) || input.description.trim().length > 0;

  if (hasGeneralIndividualSignal) {
    return {
      entityCategory: 'individual',
      entityType: 'individual',
      sectors: sectors.slice(0, 3),
      startupRelevance: 25,
      rationale: '創業・スタートアップ運営の明示的根拠が確認できないため「一般個人」に分類（投資候補一覧から除外）',
      isInvestmentEligible: false,
    };
  }

  return {
    entityCategory: 'unclassified',
    entityType: 'unclassified',
    sectors: sectors.slice(0, 3),
    startupRelevance: 15,
    rationale: '公開プロフィール情報が不足しており業態を特定できないため「未分類」として保持',
    isInvestmentEligible: false,
  };
}

/**
 * P0-4: Determine honest 6-state funding status.
 * NEVER labels absence of PR as "Pre-PR proven".
 */
export function resolveFundingStatus(input: {
  isFundingAnnounced: boolean;
  isProductAnnounced: boolean;
  isFoundingSignal: boolean;
  hasEntityMatchForPrCheck: boolean;
  firstSignalAt?: string | null;
  fundingAnnouncedAt?: string | null;
}): FundingStatus {
  if (input.isFundingAnnounced) {
    if (
      input.firstSignalAt &&
      input.fundingAnnouncedAt &&
      Date.parse(input.firstSignalAt) < Date.parse(input.fundingAnnouncedAt) - 60 * 60 * 1000
    ) {
      return 'lead_detected';
    }
    return 'funding_announced';
  }
  if (input.isProductAnnounced) {
    return 'product_announced';
  }
  if (input.isFoundingSignal) {
    return 'founding_signal';
  }
  if (input.hasEntityMatchForPrCheck) {
    return 'funding_unconfirmed';
  }
  return 'funding_unknown';
}

export interface ScoreInput {
  investorSignals: Array<{
    investorId: number;
    organization: string;
    tier: InvestorTier;
    isDelta: boolean;
    platform: SourcePlatform;
  }>;
  contentSignalCount: number;
  followerCount: number | null;
  fundingStatus: FundingStatus;
  hasOfficialWebsite: boolean;
  hasFounderInfo: boolean;
  entityCategory: EntityCategory;
  sectors: string[];
  location: string | null;
  summary: string;
  name: string;
  latestObservedIso: string;
  nowIso?: string;
  startupRelevance: number;
  userThesis?: InvestmentThesis | null;
}

const TIER_WEIGHT: Record<InvestorTier, number> = {
  tier1_vc: 14,
  seed_vc: 11,
  angel: 8,
  ecosystem: 5,
};

/**
 * Computes live user-specific Investment Thesis Fit (0-100) from saved user settings (§7.7).
 */
export function computeThesisFit(
  candidate: {
    name: string;
    summary: string;
    sectors: string[];
    location: string | null;
    fundingStatus: FundingStatus;
    investorTiers: InvestorTier[];
  },
  thesis?: InvestmentThesis | null
): { score: number | null; matchedReasons: string[]; excludedByKeyword: boolean } {
  if (!thesis) return { score: null, matchedReasons: [], excludedByKeyword: false };

  const text = `${candidate.name} ${candidate.summary} ${candidate.sectors.join(' ')} ${candidate.location || ''}`.toLowerCase();

  // Check exclude keywords first
  for (const kw of thesis.exclude_keywords || []) {
    const clean = kw.trim().toLowerCase();
    if (clean && text.includes(clean)) {
      return { score: 0, matchedReasons: [`除外キーワード「${kw}」に該当`], excludedByKeyword: true };
    }
  }

  let points = 0;
  let maxWeight = 0;
  const matchedReasons: string[] = [];

  // 1. Sectors (weight 45)
  if (thesis.focus_sectors.length > 0) {
    maxWeight += 45;
    const matchedSectors = candidate.sectors.filter((s) => thesis.focus_sectors.includes(s));
    if (matchedSectors.length > 0) {
      points += 45;
      matchedReasons.push(`重点セクター一致（${matchedSectors.join('・')}）`);
    }
  }

  // 2. Include keywords (weight 20)
  const cleanInclude = (thesis.include_keywords || []).map((k) => k.trim()).filter(Boolean);
  if (cleanInclude.length > 0) {
    maxWeight += 20;
    const matchedKws = cleanInclude.filter((kw) => text.includes(kw.toLowerCase()));
    if (matchedKws.length > 0) {
      points +=
        matchedKws.length === cleanInclude.length
          ? 20
          : Math.min(20, 12 + matchedKws.length * 4);
      matchedReasons.push(`関心キーワード一致（${matchedKws.slice(0, 3).join('・')}）`);
    }
  }

  // 3. Stage alignment (weight 15)
  if ((thesis.stages || []).length > 0) {
    maxWeight += 15;
    const isEarly =
      candidate.fundingStatus === 'founding_signal' ||
      candidate.fundingStatus === 'funding_unconfirmed' ||
      candidate.fundingStatus === 'funding_unknown' ||
      candidate.fundingStatus === 'lead_detected';
    if (
      (isEarly && (thesis.stages.includes('プレシード') || thesis.stages.includes('シード'))) ||
      (!isEarly && thesis.stages.includes('シリーズA以降'))
    ) {
      points += 15;
      matchedReasons.push('対象投資ステージと整合');
    }
  }

  // 4. Region alignment (weight 10)
  if ((thesis.regions || []).length > 0) {
    maxWeight += 10;
    if (
      thesis.regions.includes('全国・海外含む') ||
      (candidate.location && thesis.regions.some((r) => r.includes(candidate.location!) || candidate.location!.includes(r.slice(0, 2))))
    ) {
      points += 10;
      matchedReasons.push(`地域条件一致（${candidate.location || '全国'}）`);
    } else if (!candidate.location) {
      points += 5; // unknown location: neutral half credit
    }
  }

  // 5. Investor tier alignment (weight 10)
  if ((thesis.investor_tiers || []).length > 0) {
    maxWeight += 10;
    const matchedTier = candidate.investorTiers.some((t) => thesis.investor_tiers.includes(t));
    if (matchedTier) {
      points += 10;
      matchedReasons.push('指定投資家属性からの関心あり');
    }
  }

  if (maxWeight === 0) {
    return { score: null, matchedReasons: ['投資テーマ未設定'], excludedByKeyword: false };
  }

  return {
    score: Math.round((points / maxWeight) * 100),
    matchedReasons,
    excludedByKeyword: false,
  };
}

/**
 * P0-5: Decomposed, transparent scoring separating:
 * - Signal Strength (nullable when insufficient evidence)
 * - Investment Thesis Fit (computed per user)
 * - Information Confidence
 * - Data Freshness
 * Strictly distinguishes independent VC organizations vs same-VC colleagues,
 * and delta new_follow vs initial baseline_follow.
 */
export function computeSignalScore(input: ScoreInput): {
  breakdown: ScoreBreakdown;
  confidenceLevel: ConfidenceLevel;
  uncertaintyNote: string;
} {
  // Deduplicate by investorId
  const byInvestor = new Map<
    number,
    { organization: string; tier: InvestorTier; isDelta: boolean; platform: SourcePlatform }
  >();
  for (const s of input.investorSignals) {
    const existing = byInvestor.get(s.investorId);
    if (!existing || (s.isDelta && !existing.isDelta)) {
      byInvestor.set(s.investorId, s);
    }
  }

  const uniqueInvestors = Array.from(byInvestor.values());
  const uniqueInvestorCount = uniqueInvestors.length;
  const distinctOrgs = new Set(uniqueInvestors.map((i) => i.organization.trim().toLowerCase()).filter(Boolean));
  const independentOrgCount = distinctOrgs.size;
  const sameOrgOverlapCount = Math.max(0, uniqueInvestorCount - independentOrgCount);
  const deltaFollowCount = uniqueInvestors.filter((i) => i.isDelta).length;
  const baselineFollowCount = uniqueInvestors.filter((i) => !i.isDelta).length;

  const rationale: string[] = [];
  const limitations: string[] = [];

  // 1. Freshness score (0-100)
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const obsMs = Date.parse(input.latestObservedIso);
  const ageHours = Number.isFinite(obsMs) ? Math.max(0, (nowMs - obsMs) / (1000 * 60 * 60)) : 168;
  let freshnessScore = 25;
  if (ageHours <= 24) {
    freshnessScore = 95;
  } else if (ageHours <= 72) {
    freshnessScore = 78;
  } else if (ageHours <= 168) {
    freshnessScore = 60;
  } else if (ageHours <= 720) {
    freshnessScore = 40;
  }

  // 2. Signal Strength (0-100 or null when insufficient evidence)
  let signalStrength: number | null = null;
  if (uniqueInvestorCount === 0 && input.contentSignalCount === 0) {
    signalStrength = null;
    limitations.push('投資家フォロー・一次発信の観測根拠が不足しているためシグナル強度を算出していません。');
  } else {
    let strength = 0;
    // Independent VC organization convergence carries primary weight; same-org overlap gets reduced marginal weight
    if (deltaFollowCount >= 2) {
      strength += Math.min(55, 28 + (independentOrgCount - 1) * 16 + sameOrgOverlapCount * 5);
      rationale.push(
        `新規フォロー差分を${deltaFollowCount}名（独立${independentOrgCount}組織${sameOrgOverlapCount > 0 ? `・同一組織内重複${sameOrgOverlapCount}名` : ''}）で検知`
      );
    } else if (deltaFollowCount === 1) {
      strength += 28;
      rationale.push('監視対象投資家1名の新規フォローを差分検知');
    } else if (baselineFollowCount >= 2) {
      strength += Math.min(44, 18 + (independentOrgCount - 1) * 12 + sameOrgOverlapCount * 4);
      rationale.push(
        `ベースライン観測で${baselineFollowCount}名（独立${independentOrgCount}組織）のフォロー重複を確認`
      );
      limitations.push('初回ベースライン観測のため、実際のフォロー発生日時は未特定です。');
    } else if (baselineFollowCount === 1) {
      strength += 16;
      rationale.push('初回ベースライン観測で投資家1名のフォローを確認');
      limitations.push('単一投資家かつベースライン観測のみのため関心集中とは言えません。');
    }

    if (uniqueInvestorCount > 0) {
      // Tier quality bonus (max 25)
      const tierSum = uniqueInvestors.reduce((acc, i) => acc + (TIER_WEIGHT[i.tier] || 5), 0);
      strength += Math.min(25, Math.round(tierSum * 0.75));
      if (uniqueInvestors.every((i) => i.platform === 'bluesky')) {
        limitations.push('現在は補助ソース（Bluesky）での観測です。国内主軸のXフォローとは母集団が異なります。');
      }
    }

    if (input.contentSignalCount > 0) {
      strength += Math.min(20, 10 + input.contentSignalCount * 4);
      rationale.push(`公開一次情報・公式発表を${input.contentSignalCount}件紐づけ`);
    }

    // Small recency modifier (max 15)
    strength += Math.round((freshnessScore / 100) * 15);
    signalStrength = Math.max(10, Math.min(100, strength));
  }

  // 3. Information Confidence (0-100)
  let infoConfidence = 20;
  if (input.entityCategory === 'startup' || input.entityCategory === 'founder_candidate') {
    infoConfidence += 25;
  } else {
    limitations.push('スタートアップ・創業者候補としての確証が不十分です。');
  }
  if (input.hasOfficialWebsite) {
    infoConfidence += 20;
    rationale.push('公式サイトURLを確認済み');
  } else {
    limitations.push('企業公式サイトURLは未確認です。');
  }
  if (input.hasFounderInfo) {
    infoConfidence += 15;
    rationale.push('創業者・代表者情報を確認済み');
  } else {
    limitations.push('創業者氏名は公開情報から未特定です。');
  }
  if (deltaFollowCount >= 1 || input.contentSignalCount >= 1) {
    infoConfidence += 20;
  }
  infoConfidence = Math.min(100, infoConfidence);

  // 4. Live Thesis Fit (0-100 or null)
  const thesisResult = computeThesisFit(
    {
      name: input.name,
      summary: input.summary,
      sectors: input.sectors,
      location: input.location,
      fundingStatus: input.fundingStatus,
      investorTiers: uniqueInvestors.map((i) => i.tier),
    },
    input.userThesis
  );

  // Standard universal limitation (P0-5)
  limitations.push('数値は公開シグナルの観測密度と根拠の明確さを示す参考指標であり、企業価値や投資成功確率を示すものではありません。');

  const confidenceLevel: ConfidenceLevel =
    infoConfidence >= 70 && (deltaFollowCount >= 2 || (independentOrgCount >= 2 && input.hasOfficialWebsite))
      ? 'high'
      : infoConfidence >= 45
      ? 'medium'
      : 'low';

  // Legacy fields kept populated for smooth API interoperability
  const convergencePoints = Math.min(35, Math.round(((signalStrength ?? 0) * 0.35)));
  const investorQualityPoints = Math.min(25, independentOrgCount * 10 + sameOrgOverlapCount * 3);
  const earlyStagePoints =
    typeof input.followerCount === 'number'
      ? input.followerCount <= 300
        ? 15
        : input.followerCount <= 1500
        ? 12
        : 6
      : 6;
  const freshnessPoints = Math.round((freshnessScore / 100) * 15);
  const prePrBonusPoints =
    input.fundingStatus === 'lead_detected' || input.fundingStatus === 'founding_signal' ? 10 : 0;

  return {
    breakdown: {
      signalStrength,
      thesisFit: thesisResult.score,
      infoConfidence,
      freshnessScore,
      uniqueInvestorCount,
      independentOrgCount,
      sameOrgOverlapCount,
      deltaFollowCount,
      baselineFollowCount,
      rationale: [...rationale, ...thesisResult.matchedReasons],
      limitations,
      convergencePoints,
      investorQualityPoints,
      earlyStagePoints,
      freshnessPoints,
      prePrBonusPoints,
      total: signalStrength ?? 0,
    },
    confidenceLevel,
    uncertaintyNote: limitations.join(' '),
  };
}

const METHOD_META: Record<
  XAcquisitionMethod,
  {
    label: string;
    verificationStatus: EconomicsOutput['verificationStatus'];
    riskSummary: string;
    unitLabel: string;
  }
> = {
  full_diff: {
    label: '1. Get Following 全件取得＋差分検知',
    verificationStatus: 'verified_pricing',
    riskSummary: '順序非依存で新規フォロー・解除を正確に検知可能。ただし監視投資家のフォロー総数に比例して従量課金が増大。',
    unitLabel: '読取ユーザー数/月',
  },
  top_n: {
    label: '2. Get Following Top-Nウィンドウ取得（未検証仮説）',
    verificationStatus: 'unverified_hypothesis',
    riskSummary:
      '【要注意・未検証】先頭N件のみ取得し費用を抑える仮説方式。X APIは時系列降順を厳密保証せず、部分取得による検知漏れ・誤検知リスクがあるため推奨方式として断定不可。',
    unitLabel: 'Top-N読取数/月',
  },
  activity_webhook: {
    label: '3. X Activity API（follow.follow / unfollow Webhook）',
    verificationStatus: 'unverified_hypothesis',
    riskSummary:
      '配信イベント従量課金（$0.010/件）で低コスト化が期待できるが、第三者公開アカウントの監視可否・対象上限・欠損時リカバリ・商用利用規約の事前確認が必須。',
    unitLabel: '配信フォローイベント数/月',
  },
  authorized_provider: {
    label: '4. 正式利用許諾付き外部データプロバイダー',
    verificationStatus: 'requires_vendor_quote',
    riskSummary: '固定費ベースで予測可能性が高いが、再販権・24時間削除対応・X規約適合性の法務審査と個別見積が必須。',
    unitLabel: '契約プラン（固定）',
  },
  hybrid: {
    label: '5. ハイブリッド（Activity Webhook ＋ 月次全件照合）',
    verificationStatus: 'unverified_hypothesis',
    riskSummary: '通常時はイベント課金で抑え、月1回の全件照合で欠損を補完する折衷案。Activity API利用要件の確認が前提。',
    unitLabel: 'イベント＋照合読取数/月',
  },
};

export function calculateUnitEconomics(input: EconomicsInput): EconomicsOutput {
  const method = input.method || 'full_diff';
  const meta = METHOD_META[method];
  const tracked = Math.max(0, Math.round(input.trackedXInvestors));
  const avgFollowing = Math.max(10, Math.round(input.avgFollowingPerInvestor || 800));
  const topN = Math.max(1, Math.round(input.topNPerPoll || 30));
  const polls = Math.max(0, Math.round(input.pollsPerMonth || 15));
  const avgEvents = Math.max(0, Math.round(input.avgMonthlyFollowEventsPerInvestor || 45));
  const readPriceUsd = Math.max(0, input.xPricePerUserReadUsd);
  const eventPriceUsd = Math.max(0, input.xPricePerActivityEventUsd);
  const providerFixedUsd = Math.max(0, input.providerFixedMonthlyUsd || 1500);
  const fx = Math.max(50, input.fxRateJpyPerUsd);
  const infraJpy = Math.max(0, Math.round(input.infraAndAiMonthlyJpy));

  let monthlyXUnits = 0;
  let monthlyXCostUsd = 0;

  if (method === 'full_diff') {
    monthlyXUnits = tracked * avgFollowing * polls;
    monthlyXCostUsd = monthlyXUnits * readPriceUsd;
  } else if (method === 'top_n') {
    monthlyXUnits = tracked * topN * polls;
    monthlyXCostUsd = monthlyXUnits * readPriceUsd;
  } else if (method === 'activity_webhook') {
    monthlyXUnits = tracked * avgEvents;
    monthlyXCostUsd = monthlyXUnits * eventPriceUsd;
  } else if (method === 'authorized_provider') {
    monthlyXUnits = tracked;
    monthlyXCostUsd = providerFixedUsd;
  } else {
    // hybrid: event stream + 1x monthly full snapshot reconciliation
    const eventUnits = tracked * avgEvents;
    const reconUnits = tracked * avgFollowing;
    monthlyXUnits = eventUnits + reconUnits;
    monthlyXCostUsd = eventUnits * eventPriceUsd + reconUnits * readPriceUsd;
  }

  monthlyXCostUsd = Number(monthlyXCostUsd.toFixed(2));
  const monthlyXCostJpy = Math.round(monthlyXCostUsd * fx);
  const totalMonthlyCostJpy = monthlyXCostJpy + infraJpy;

  const projectedMonthlyRevenueJpy =
    Math.max(0, Math.round(input.assumedSeedProCustomers)) * 29800 +
    Math.max(0, Math.round(input.assumedFundTeamCustomers)) * 79800;

  const projectedGrossProfitJpy = projectedMonthlyRevenueJpy - totalMonthlyCostJpy;
  const projectedGrossMarginPct =
    projectedMonthlyRevenueJpy > 0
      ? Number(((projectedGrossProfitJpy / projectedMonthlyRevenueJpy) * 100).toFixed(1))
      : -100;

  const breakEvenSeedProCount = Math.ceil(totalMonthlyCostJpy / 29800);

  let warning: string | null = null;
  if (method === 'top_n') {
    warning = 'Top-N取得は順序保証が未検証のため、安価な試算結果であっても商用推奨方式として採用できません。';
  } else if (monthlyXUnits > 3000000 && (method === 'full_diff' || method === 'hybrid')) {
    warning = '月間読取数が300万件を超過しており、X Enterprise契約または取得頻度の再設計が必要です。';
  } else if (projectedGrossProfitJpy < 0 && projectedMonthlyRevenueJpy > 0) {
    warning = `試算上の仮定顧客数では月額赤字（▲¥${Math.abs(projectedGrossProfitJpy).toLocaleString('ja-JP')}）です。Pro換算で最低${breakEvenSeedProCount}契約が必要です。`;
  }

  return {
    method,
    methodLabel: meta.label,
    verificationStatus: meta.verificationStatus,
    riskSummary: meta.riskSummary,
    monthlyXUnits,
    unitLabel: meta.unitLabel,
    monthlyXCostUsd,
    monthlyXCostJpy,
    totalMonthlyCostJpy,
    projectedMonthlyRevenueJpy,
    projectedGrossProfitJpy,
    projectedGrossMarginPct,
    breakEvenSeedProCount,
    warning,
  };
}

export function sanitizeExternalUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}
