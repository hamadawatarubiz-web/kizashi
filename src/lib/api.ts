import type {
  AuditLogEntry,
  Candidate,
  ComplianceDeletion,
  ConnectorStatus,
  DigestReport,
  EntityCategory,
  IngestionRun,
  InvestorTier,
  NotificationFrequency,
  OpsConfig,
  OpsEmailDelivery,
  OpsQueueResponse,
  PipelineItem,
  PipelineStage,
  PlanTier,
  SavedSearch,
  SourcePlatform,
  TrackedInvestor,
  UserProfile,
} from '../types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, { credentials: 'include', ...init, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: string }).error)
        : `通信エラーが発生しました (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const api = {
  login(email: string, password: string) {
    return apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  register(payload: {
    email: string;
    password: string;
    name: string;
    organization: string;
    focusSectors: string[];
  }) {
    return apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  demoLogin() {
    return apiFetch<{ token: string; user: UserProfile }>('/api/auth/demo', {
      method: 'POST',
    });
  },

  resetPassword(payload: { email: string; currentPassword: string; newPassword: string }) {
    return apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me() {
    return apiFetch<{ user: UserProfile }>('/api/auth/me');
  },

  logout() {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  updatePreferences(payload: {
    focusSectors?: string[];
    organization?: string;
    planTier?: PlanTier;
    regions?: string[];
    stages?: string[];
    includeKeywords?: string[];
    excludeKeywords?: string[];
    minSignalStrength?: number;
    investorTiers?: InvestorTier[];
    notificationFrequency?: NotificationFrequency;
    onboardingCompleted?: boolean;
  }) {
    return apiFetch<{ user: UserProfile }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getAdminStatus() {
    return apiFetch<{
      isAdmin: boolean;
      canClaimInitial: boolean;
      envConfigured: boolean;
      claimed: boolean;
    }>('/api/admin/status');
  },

  elevateAdmin(passcode: string) {
    return apiFetch<{ ok: boolean; role: string; mode: string; user: UserProfile }>(
      '/api/admin/elevate',
      {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      }
    );
  },

  getCandidates(params: {
    category?: string;
    q?: string;
    platform?: string;
    sector?: string;
    timeframe?: string;
    fundingStatus?: string;
    minInvestors?: number;
    minOrgs?: number;
    minThesisFit?: number;
    unreadOnly?: boolean;
    applyThesis?: boolean;
    includeDismissed?: boolean;
    showExcluded?: boolean;
    sort?: string;
  }) {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.q) qs.set('q', params.q);
    if (params.platform && params.platform !== 'all') qs.set('platform', params.platform);
    if (params.sector && params.sector !== 'all') qs.set('sector', params.sector);
    if (params.timeframe && params.timeframe !== 'all') qs.set('timeframe', params.timeframe);
    if (params.fundingStatus && params.fundingStatus !== 'all')
      qs.set('fundingStatus', params.fundingStatus);
    if (params.minInvestors && params.minInvestors > 0)
      qs.set('minInvestors', String(params.minInvestors));
    if (params.minOrgs && params.minOrgs > 0) qs.set('minOrgs', String(params.minOrgs));
    if (params.minThesisFit && params.minThesisFit > 0)
      qs.set('minThesisFit', String(params.minThesisFit));
    if (params.unreadOnly) qs.set('unreadOnly', 'true');
    if (params.applyThesis) qs.set('applyThesis', 'true');
    if (params.includeDismissed) qs.set('includeDismissed', 'true');
    if (params.showExcluded) qs.set('showExcluded', 'true');
    if (params.sort) qs.set('sort', params.sort);

    return apiFetch<{
      items: Candidate[];
      stats: {
        startupCount: number;
        founderCount: number;
        convergedCount: number;
        filteredNonStartupCount: number;
        dismissedCount: number;
        trackedXCount: number;
        trackedBlueskyCount: number;
        xConnected: boolean;
        lastObservedAt: string | null;
      };
    }>(`/api/candidates?${qs.toString()}`);
  },

  getCandidateDetail(id: number) {
    return apiFetch<{ candidate: Candidate }>(`/api/candidates/${id}`);
  },

  dismissCandidate(id: number, reason: string, note = '') {
    return apiFetch<{
      ok: boolean;
      dismissed: { candidate_id: number; reason: string; dismissed_at: string };
    }>(`/api/candidates/${id}/dismiss`, {
      method: 'POST',
      body: JSON.stringify({ reason, note }),
    });
  },

  restoreDismissedCandidate(id: number) {
    return apiFetch<{ ok: boolean }>(`/api/candidates/${id}/dismiss`, {
      method: 'DELETE',
    });
  },

  getSavedSearches() {
    return apiFetch<{ searches: SavedSearch[] }>('/api/saved-searches');
  },

  createSavedSearch(name: string, filters: SavedSearch['filters']) {
    return apiFetch<{ ok: boolean; id: number }>('/api/saved-searches', {
      method: 'POST',
      body: JSON.stringify({ name, filters }),
    });
  },

  deleteSavedSearch(id: number) {
    return apiFetch<{ ok: boolean }>(`/api/saved-searches/${id}`, {
      method: 'DELETE',
    });
  },

  getInvestors() {
    return apiFetch<{ investors: TrackedInvestor[] }>('/api/investors');
  },

  getInvestorDetail(id: number) {
    return apiFetch<{
      recent_signals: Array<{
        candidate_id: number;
        candidate_name: string;
        entity_category: EntityCategory;
        event_type: string;
        observed_at: string;
        evidence_url: string;
      }>;
    }>(`/api/investors/${id}`);
  },

  addInvestor(payload: {
    name: string;
    organization: string;
    role_title: string;
    tier: string;
    platform: SourcePlatform;
    handle: string;
    focus_sectors: string[];
  }) {
    return apiFetch<{ ok: boolean; id: number }>('/api/investors', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  toggleInvestor(id: number) {
    return apiFetch<{ ok: boolean; is_active: boolean }>(`/api/investors/${id}/toggle`, {
      method: 'PATCH',
    });
  },

  getPipeline() {
    return apiFetch<{ items: PipelineItem[] }>('/api/pipeline');
  },

  upsertPipeline(
    candidateId: number,
    payload: {
      stage: PipelineStage;
      memo: string;
      next_action: string;
      assignee?: string;
      due_date?: string | null;
    }
  ) {
    return apiFetch<{ ok: boolean; item: PipelineItem }>(`/api/pipeline/${candidateId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  removePipeline(candidateId: number) {
    return apiFetch<{ ok: boolean }>(`/api/pipeline/${candidateId}`, {
      method: 'DELETE',
    });
  },

  async downloadPipelineCsv(): Promise<void> {
    const headers = new Headers();
    if (inMemoryToken) headers.set('Authorization', `Bearer ${inMemoryToken}`);
    const res = await fetch('/api/pipeline/export.csv', { credentials: 'include', headers });
    if (!res.ok) throw new Error('CSVエクスポートに失敗しました。');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kizashi-pipeline.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getDigestReport(days = 7) {
    return apiFetch<DigestReport>(`/api/reports/digest?days=${days}`);
  },

  getDataStatus() {
    return apiFetch<{
      connectors: Array<{
        platform: SourcePlatform;
        label: string;
        roleType: 'primary' | 'auxiliary' | 'verification';
        status: ConnectorStatus['status'];
        updateCadence: string;
        scopeNote: string;
        lastRunAt: string | null;
        lastRunStatus: string | null;
        totalSignals: number;
      }>;
      lastSyncAt: string | null;
      xConnected: boolean;
      cooldownRemainingSec: number;
    }>('/api/data-status');
  },

  syncLiveIngestion() {
    return apiFetch<{
      ok: boolean;
      summary: {
        startedAt: string;
        finishedAt: string;
        results: Array<{
          platform: SourcePlatform;
          status: string;
          recordsFetched: number;
          signalsCreated: number;
          estimatedCostUsd: number;
          errorMessage: string | null;
        }>;
      };
    }>('/api/ingestion/sync', { method: 'POST' });
  },

  // --- Admin-only endpoints ---
  getAdminOverview() {
    return apiFetch<{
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
    }>('/api/admin/overview');
  },

  adminReclassifyCandidate(
    id: number,
    payload: {
      entity_category?: EntityCategory;
      is_excluded?: boolean;
      exclusion_reason?: string;
    }
  ) {
    return apiFetch<{ ok: boolean }>(`/api/admin/candidates/${id}/classify`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  adminPurgeComplianceRecord(payload: {
    platform: SourcePlatform;
    targetHandle: string;
    reason: string;
  }) {
    return apiFetch<{ ok: boolean; purgedRecords: number }>('/api/admin/purge', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // --- Autonomous AI Ops Queue & Watchdog (Admin-only) ---
  getAdminOpsQueue() {
    return apiFetch<OpsQueueResponse>('/api/admin/ops/queue');
  },

  adminRetriageInquiry(id: number) {
    return apiFetch<{ ok: boolean; aiStatus: string }>(`/api/admin/ops/inquiries/${id}/retriage`, {
      method: 'POST',
    });
  },

  adminApproveSendReply(id: number, payload: { subject: string; body: string }) {
    return apiFetch<{
      ok: boolean;
      message: string;
      delivery: {
        deliveryId: number;
        provider: OpsEmailDelivery['provider'];
        status: OpsEmailDelivery['status'];
        errorMessage: string | null;
      };
    }>(`/api/admin/ops/inquiries/${id}/approve-send`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  adminUpdateInquiryStatus(
    id: number,
    status: 'pending_review' | 'replied' | 'auto_archived' | 'dismissed'
  ) {
    return apiFetch<{ ok: boolean }>(`/api/admin/ops/inquiries/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  adminRunHealthCheck() {
    return apiFetch<{
      ok: boolean;
      result: {
        checkedAt: string;
        triggerSource: string;
        anomaliesDetected: number;
        newAlertsCreated: number;
        autoThrottleTriggered: boolean;
        aiNote: string | null;
      };
    }>('/api/admin/ops/health-check', {
      method: 'POST',
    });
  },

  adminUpdateAlert(
    id: number,
    payload: {
      status: 'open' | 'acknowledged' | 'resolved' | 'dismissed';
      releaseAutoThrottle?: boolean;
    }
  ) {
    return apiFetch<{ ok: boolean }>(`/api/admin/ops/alerts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  adminUpdateOpsSettings(payload: {
    ownerEmail?: string;
    budgetAlertPct?: number;
    autoThrottleActive?: boolean;
  }) {
    return apiFetch<{ ok: boolean; config: OpsConfig }>('/api/admin/ops/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  adminSendTestEmail(to?: string) {
    return apiFetch<{
      ok: boolean;
      delivery: {
        deliveryId: number;
        provider: OpsEmailDelivery['provider'];
        status: OpsEmailDelivery['status'];
        errorMessage: string | null;
      };
    }>('/api/admin/ops/test-email', {
      method: 'POST',
      body: JSON.stringify(to ? { to } : {}),
    });
  },

  switchPlan(planTier: PlanTier) {
    return apiFetch<{ ok: boolean; mode: string; notice: string; user: UserProfile }>(
      '/api/billing/plan',
      {
        method: 'POST',
        body: JSON.stringify({ planTier }),
      }
    );
  },

  submitInquiry(payload: {
    name: string;
    email: string;
    organization: string;
    category: string;
    message: string;
  }) {
    return apiFetch<{ ok: boolean; message: string }>('/api/inquiries', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPublicOverview() {
    return apiFetch<{
      stats: {
        startupCount: number;
        founderCount: number;
        filteredCount: number;
        trackedInvestorCount: number;
        activeBlueskyCount: number;
        waitingXCount: number;
        totalSignals: number;
        xConnected: boolean;
        lastObservedAt: string | null;
      };
      samples: Array<{
        id: number;
        name: string;
        entity_category: EntityCategory;
        source_platform: SourcePlatform;
        funding_status: import('../types').FundingStatus;
        summary: string;
        sectors: string[];
        signal_strength: number | null;
        info_confidence: number;
        unique_investor_count: number;
        independent_org_count: number;
        delta_follow_count: number;
        last_observed_at: string;
      }>;
    }>('/api/public/overview');
  },
};
