export type SourcePlatform = 'x_api_v2' | 'bluesky' | 'note' | 'prtimes' | 'github';
export type DataOrigin = 'live_api' | 'manual_entry';
export type InvestorTier = 'tier1_vc' | 'seed_vc' | 'angel' | 'ecosystem';

/**
 * P0-3: Strict 8-category entity taxonomy.
 * Only 'startup' and 'founder_candidate' belong in primary investment discovery feeds.
 */
export type EntityCategory =
  | 'startup'
  | 'founder_candidate'
  | 'growth_company'
  | 'enterprise'
  | 'investor_vc'
  | 'media'
  | 'individual'
  | 'unclassified';

/**
 * Legacy alias retained for backward compatibility where needed.
 */
export type EntityType = EntityCategory;

/**
 * P0-4: Strict 6-state funding & announcement status.
 * Replaces misleading binary "PR前" label.
 */
export type FundingStatus =
  | 'funding_announced'
  | 'funding_unconfirmed'
  | 'funding_unknown'
  | 'founding_signal'
  | 'product_announced'
  | 'lead_detected';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type PipelineStage =
  | 'to_research'
  | 'outreach_prep'
  | 'meeting_set'
  | 'in_review'
  | 'passed';

export type PlanTier = 'free' | 'seed_pro' | 'fund_team';
export type NotificationFrequency = 'daily' | 'weekly' | 'off';

export type XAcquisitionMethod =
  | 'full_diff'
  | 'top_n'
  | 'activity_webhook'
  | 'authorized_provider'
  | 'hybrid';

export interface ScoreBreakdown {
  /** Signal strength (0-100) or null when evidence is insufficient */
  signalStrength: number | null;
  /** Live thesis alignment (0-100) computed against user's saved thesis */
  thesisFit: number | null;
  /** Entity / classification / evidence verifiability (0-100) */
  infoConfidence: number;
  /** Recency score (0-100) based on latest observation timestamp */
  freshnessScore: number;
  /** Distinct VC/investor organizations vs total individual investors */
  uniqueInvestorCount: number;
  independentOrgCount: number;
  sameOrgOverlapCount: number;
  deltaFollowCount: number;
  baselineFollowCount: number;
  /** Methodology & explicit limitations shown to the user */
  rationale: string[];
  limitations: string[];
  // Legacy compatibility fields (derived from above, never shown as opaque headline)
  convergencePoints: number;
  investorQualityPoints: number;
  earlyStagePoints: number;
  freshnessPoints: number;
  prePrBonusPoints: number;
  total: number;
}

export interface SignalEvent {
  id: number;
  candidate_id: number;
  investor_id: number | null;
  investor_name: string | null;
  investor_org: string | null;
  investor_tier: InvestorTier | null;
  investor_handle: string | null;
  source_platform: SourcePlatform;
  event_type:
    | 'new_follow'
    | 'baseline_follow'
    | 'unfollow'
    | 'founder_note'
    | 'pr_release'
    | 'funding_release'
    | 'github_builder';
  is_baseline: number;
  observed_at: string;
  source_published_at: string | null;
  evidence_text: string;
  evidence_url: string;
}

export interface FundingEventRecord {
  id: number;
  candidate_id: number;
  round_name: string;
  amount_text: string | null;
  announced_at: string;
  source_url: string;
  is_lead_detected: boolean;
  first_signal_at: string | null;
  lead_days: number | null;
}

export interface Candidate {
  id: number;
  canonical_key: string;
  /** Clean entity name (company/product/founder name — never a raw article headline) */
  name: string;
  organization_name: string | null;
  founder_names: string[];
  website_url: string | null;
  location: string | null;
  handle: string;
  entity_category: EntityCategory;
  /** Alias for entity_category */
  entity_type: EntityCategory;
  source_platform: SourcePlatform;
  source_platforms: SourcePlatform[];
  source_url: string;
  data_origin: DataOrigin;
  summary: string;
  sectors: string[];
  follower_count: number | null;
  funding_status: FundingStatus;
  pr_announced: boolean;
  pr_reference_url: string | null;
  signal_strength: number | null;
  thesis_fit: number | null;
  info_confidence: number;
  freshness_score: number;
  signal_score: number;
  score_breakdown: ScoreBreakdown;
  confidence_level: ConfidenceLevel;
  uncertainty_note: string;
  classification_rationale: string;
  first_observed_at: string;
  last_observed_at: string;
  is_excluded: boolean;
  exclusion_reason: string | null;
  unique_investor_count: number;
  independent_org_count: number;
  delta_follow_count: number;
  baseline_follow_count: number;
  signal_count: number;
  investor_names: string[];
  investor_orgs: string[];
  is_viewed?: boolean;
  viewed_at?: string | null;
  dismissed_reason?: string | null;
  dismissed_at?: string | null;
  signals?: SignalEvent[];
  funding_events?: FundingEventRecord[];
  pipeline?: PipelineItem | null;
}

export interface TrackedInvestor {
  id: number;
  name: string;
  organization: string;
  role_title: string;
  tier: InvestorTier;
  platform: SourcePlatform;
  handle: string;
  external_id: string | null;
  profile_url: string;
  focus_sectors: string[];
  is_active: boolean;
  connection_status: 'active' | 'unconnected' | 'paused' | 'error';
  baseline_completed_at: string | null;
  last_synced_at: string | null;
  /** Total active follows observed (baseline + delta) */
  observed_follow_count: number;
  /** Verified delta new follows only (excludes initial baseline) */
  new_follow_count: number;
  /** Valid signals contributing to startup/founder candidates */
  valid_signal_count: number;
  recent_signals?: Array<{
    candidate_id: number;
    candidate_name: string;
    entity_category: EntityCategory;
    event_type: string;
    observed_at: string;
    evidence_url: string;
  }>;
}

export interface PipelineItem {
  id: number;
  user_id: number;
  candidate_id: number;
  stage: PipelineStage;
  memo: string;
  next_action: string;
  assignee: string;
  due_date: string | null;
  updated_at: string;
  candidate?: Candidate;
}

export interface SavedSearch {
  id: number;
  user_id: number;
  name: string;
  filters: {
    category?: string;
    q?: string;
    platform?: string;
    sector?: string;
    timeframe?: string;
    minInvestors?: number;
    minOrgs?: number;
    fundingStatus?: string;
    minThesisFit?: number;
    unreadOnly?: boolean;
    sort?: string;
  };
  created_at: string;
}

export interface IngestionRun {
  id: number;
  source_platform: SourcePlatform;
  status: 'success' | 'partial' | 'skipped' | 'error';
  records_fetched: number;
  signals_created: number;
  estimated_cost_usd: number;
  error_message: string | null;
  started_at: string;
  finished_at: string;
}

export interface ConnectorStatus {
  platform: SourcePlatform;
  label: string;
  roleType: 'primary' | 'auxiliary' | 'verification';
  status: 'active' | 'unconnected' | 'awaiting_approval' | 'rate_limited' | 'error';
  updateCadence: string;
  scopeNote: string;
  legalBasis: string;
  pricingModel: string;
  detail: string;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  totalSignals: number;
}

export interface InvestmentThesis {
  focus_sectors: string[];
  regions: string[];
  stages: string[];
  include_keywords: string[];
  exclude_keywords: string[];
  min_signal_strength: number;
  investor_tiers: InvestorTier[];
  notification_frequency: NotificationFrequency;
}

export interface UserProfile {
  id: number;
  email: string;
  name: string;
  organization: string;
  role: 'investor' | 'admin';
  is_demo: boolean;
  plan_tier: PlanTier;
  onboarding_completed: boolean;
  focus_sectors: string[];
  thesis: InvestmentThesis;
  created_at: string;
}

export interface ComplianceDeletion {
  id: number;
  platform: SourcePlatform;
  target_handle: string;
  reason: string;
  requested_by: string;
  purged_at: string;
}

export interface AuditLogEntry {
  id: number;
  actor_user_id: number | null;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string;
  detail_json: string;
  created_at: string;
}

export interface EconomicsInput {
  method: XAcquisitionMethod;
  trackedXInvestors: number;
  avgFollowingPerInvestor: number;
  topNPerPoll: number;
  pollsPerMonth: number;
  avgMonthlyFollowEventsPerInvestor: number;
  xPricePerUserReadUsd: number;
  xPricePerActivityEventUsd: number;
  providerFixedMonthlyUsd: number;
  fxRateJpyPerUsd: number;
  infraAndAiMonthlyJpy: number;
  assumedSeedProCustomers: number;
  assumedFundTeamCustomers: number;
}

export interface EconomicsOutput {
  method: XAcquisitionMethod;
  methodLabel: string;
  verificationStatus: 'verified_pricing' | 'unverified_hypothesis' | 'requires_vendor_quote';
  riskSummary: string;
  monthlyXUnits: number;
  unitLabel: string;
  monthlyXCostUsd: number;
  monthlyXCostJpy: number;
  totalMonthlyCostJpy: number;
  projectedMonthlyRevenueJpy: number;
  projectedGrossProfitJpy: number;
  projectedGrossMarginPct: number;
  breakEvenSeedProCount: number;
  warning: string | null;
}

export interface DigestReport {
  generatedAt: string;
  periodDays: number;
  xConnected: boolean;
  summary: {
    newCandidatesCount: number;
    convergedCandidatesCount: number;
    unreadHighFitCount: number;
    trackedXWaitingCount: number;
    trackedBlueskyActiveCount: number;
  };
  highlights: Candidate[];
  thesisApplied: InvestmentThesis;
}

export type InquiryClassification =
  | 'sales_enterprise'
  | 'x_api_consultation'
  | 'bug_report'
  | 'compliance_deletion'
  | 'feature_request'
  | 'spam'
  | 'general';

export type InquiryPriority = 'critical' | 'high' | 'medium' | 'low';

export interface InquiryMessageItem {
  id: number;
  inquiry_id: number;
  sender_email: string;
  direction: 'inbound' | 'outbound';
  subject: string;
  body: string;
  sent_via: string;
  external_message_id: string | null;
  created_at: string;
}

export interface OpsInquiryItem {
  id: number;
  user_id: number | null;
  name: string;
  email: string;
  organization: string;
  category: string;
  message: string;
  status: 'pending_review' | 'replied' | 'auto_archived' | 'dismissed';
  ai_status: 'pending' | 'ready' | 'error';
  ai_classification: InquiryClassification;
  ai_priority: InquiryPriority;
  ai_summary: string;
  ai_guidance: string;
  ai_draft_subject: string;
  ai_draft_reply: string;
  ai_error: string | null;
  past_thread_count: number;
  owner_notified_at: string | null;
  replied_at: string | null;
  replied_by: string | null;
  created_at: string;
  messages: InquiryMessageItem[];
}

export interface OpsAlertItem {
  id: number;
  alert_key: string;
  alert_type: string;
  severity: 'critical' | 'warning' | 'info';
  status: 'open' | 'acknowledged' | 'resolved' | 'dismissed';
  title: string;
  metrics: Record<string, string | number | boolean>;
  ai_diagnosis: string;
  ai_recommended_action: string;
  auto_action_taken: string | null;
  owner_notified_at: string | null;
  resolved_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface OpsEmailDelivery {
  id: number;
  recipient_email: string;
  email_type: string;
  subject: string;
  body_preview: string;
  provider: 'resend' | 'unconfigured';
  status: 'sent' | 'queued_unconfigured' | 'failed';
  external_id: string | null;
  error_message: string | null;
  related_type: string | null;
  related_id: number | null;
  created_at: string;
}

export interface OpsConfig {
  ownerEmail: string;
  budgetAlertPct: number;
  autoThrottleActive: boolean;
  lastHealthCheckAt: string | null;
  geminiConfigured: boolean;
  resendConfigured: boolean;
  cronSecretConfigured: boolean;
  resendFromEmail: string | null;
}

export interface OpsQueueResponse {
  config: OpsConfig;
  inquiries: OpsInquiryItem[];
  alerts: OpsAlertItem[];
  deliveries: OpsEmailDelivery[];
  counts: {
    pendingInquiries: number;
    openAlerts: number;
    sentEmails24h: number;
  };
}
