import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileBarChart2,
  HelpCircle,
  KanbanSquare,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type {
  Candidate,
  InvestorTier,
  NotificationFrequency,
  PipelineItem,
  PipelineStage,
  SavedSearch,
  SourcePlatform,
  TrackedInvestor,
  UserProfile,
} from './types';
import { api, setAuthToken } from './lib/api';
import { AuthGate } from './components/AuthGate';
import { LandingPage } from './components/LandingPage';
import { DiscoveryFeed, type DiscoveryFilters } from './components/DiscoveryFeed';
import { CandidateBriefingPanel } from './components/CandidateBriefingPanel';
import { PipelineBoard } from './components/PipelineBoard';
import { InvestorWatch } from './components/InvestorWatch';
import { ReportsDigest } from './components/ReportsDigest';
import { ThesisSettings } from './components/ThesisSettings';
import { DataStatusView } from './components/DataStatusView';
import { AccountSettings } from './components/AccountSettings';
import { AdminConsole } from './components/AdminConsole';
import { CommandPalette } from './components/CommandPalette';
import { WorkflowGuideBar } from './components/WorkflowGuideBar';
import {
  OnboardingWizard,
  PersonalizedTopMatchesBanner,
} from './components/OnboardingWizard';
import { KizashiMark } from './components/VisualPrimitives';
import {
  getNextTriageCandidateId,
  pickTopOnboardingMatches,
  type DismissReasonId,
} from './lib/sourcingWorkflow';

type NavView =
  | 'discovery'
  | 'pipeline'
  | 'investors'
  | 'reports'
  | 'thesis'
  | 'data_status'
  | 'account'
  | 'admin';

const VIEW_META: Record<NavView, { title: string; subtitle: string }> = {
  discovery: {
    title: 'ディスカバリー',
    subtitle: '投資家のフォローと一次発信から注目候補を精査',
  },
  pipeline: {
    title: 'マイパイプライン',
    subtitle: '候補の検討ステージと次のアクションを管理',
  },
  investors: {
    title: 'ウォッチ投資家',
    subtitle: 'フォロー差分を監視するVC・エンジェルを管理',
  },
  reports: {
    title: 'ダイジェスト',
    subtitle: '期間内の注目候補とテーマ高適合ハイライトを集約',
  },
  thesis: {
    title: '投資テーマ設定',
    subtitle: '重点領域・キーワードから適合度スコアを最適化',
  },
  data_status: {
    title: 'データ接続状況',
    subtitle: '公開ソースの稼働状態と最新データの同期',
  },
  account: {
    title: 'プラン・アカウント',
    subtitle: '契約プラン・組織名・API連携の相談',
  },
  admin: {
    title: '運営管理',
    subtitle: '収集ジョブ・監査ログ・オプトアウト削除',
  },
};

const DEFAULT_FILTERS: DiscoveryFilters = {
  category: 'all_eligible',
  q: '',
  platform: 'all',
  sector: 'all',
  timeframe: 'all',
  fundingStatus: 'all',
  minInvestors: 0,
  minOrgs: 0,
  minThesisFit: 0,
  unreadOnly: false,
  applyThesis: false,
  includeDismissed: false,
  sort: 'investors',
};

const EMPTY_STATS = {
  startupCount: 0,
  founderCount: 0,
  convergedCount: 0,
  filteredNonStartupCount: 0,
  trackedXCount: 0,
  trackedBlueskyCount: 0,
  xConnected: false,
  lastObservedAt: null as string | null,
  dismissedCount: 0,
};

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [publicView, setPublicView] = useState<'landing' | 'auth'>('landing');
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [viewingLandingWhileAuthed, setViewingLandingWhileAuthed] = useState(false);
  const [activeView, setActiveView] = useState<NavView>('discovery');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Interactive Workspace Assistance (Command Palette, Workflow Guide, 3-Step Onboarding & Triage Undo)
  const [commandOpen, setCommandOpen] = useState(false);
  const [showWorkflowGuide, setShowWorkflowGuide] = useState(true);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [showTopMatchesBanner, setShowTopMatchesBanner] = useState(false);
  const [lastDismissedUndo, setLastDismissedUndo] = useState<{
    candidate: Candidate;
    reason: DismissReasonId;
  } | null>(null);

  // Discovery state (preserved across detail selection & tab switches)
  const [filters, setFilters] = useState<DiscoveryFilters>(DEFAULT_FILTERS);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [discoveryStats, setDiscoveryStats] = useState(EMPTY_STATS);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);

  // Selected candidate for briefing panel (desktop split / mobile full sheet)
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
  const [userClosedDetail, setUserClosedDetail] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  // Pipeline & Investors
  const [pipelineItems, setPipelineItems] = useState<PipelineItem[]>([]);
  const [investors, setInvestors] = useState<TrackedInvestor[]>([]);

  // Viewport detection for clean mobile sheet vs desktop split
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    if (!user || viewingLandingWhileAuthed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, viewingLandingWhileAuthed]);

  // Restore session via HttpOnly cookie on boot (or honor ?autostart=1)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';

    api
      .me()
      .then((res) => {
        setUser(res.user);
        if (!res.user.onboarding_completed && !autoStart) {
          setOnboardingOpen(true);
        }
      })
      .catch(async () => {
        if (autoStart) {
          try {
            const demo = await api.demoLogin();
            setAuthToken(demo.token);
            setUser(demo.user);
            return;
          } catch {
            // fall through to landing page
          }
        }
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, []);

  const loadCandidates = useCallback(async (f: DiscoveryFilters) => {
    setCandidatesLoading(true);
    try {
      const res = await api.getCandidates({
        category: f.category,
        q: f.q,
        platform: f.platform,
        sector: f.sector,
        timeframe: f.timeframe,
        fundingStatus: f.fundingStatus,
        minInvestors: f.minInvestors,
        minOrgs: f.minOrgs,
        minThesisFit: f.minThesisFit,
        unreadOnly: f.unreadOnly,
        applyThesis: f.applyThesis,
        includeDismissed: f.includeDismissed,
        sort: f.sort,
      });
      setCandidates(res.items || []);
      setDiscoveryStats(res.stats || EMPTY_STATS);
    } catch {
      // keep previous list on transient error
    } finally {
      setCandidatesLoading(false);
    }
  }, []);

  const loadWorkspaceMeta = useCallback(async () => {
    const [pipeRes, invRes, searchRes] = await Promise.allSettled([
      api.getPipeline(),
      api.getInvestors(),
      api.getSavedSearches(),
    ]);
    if (pipeRes.status === 'fulfilled') setPipelineItems(pipeRes.value.items || []);
    if (invRes.status === 'fulfilled') setInvestors(invRes.value.investors || []);
    if (searchRes.status === 'fulfilled') setSavedSearches(searchRes.value.searches || []);
  }, []);

  // Load workspace data once authenticated
  useEffect(() => {
    if (!user) return;
    void loadWorkspaceMeta();
  }, [user, loadWorkspaceMeta]);

  // Reload discovery whenever filters or user changes
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void loadCandidates(filters);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [user, filters, loadCandidates]);

  // Keep selected candidate cleared on initial Discovery load so the full-width comparison table shines first;
  // clicking any row, pressing ↓, or toggling "分割詳細" opens the Hybrid Split Briefing Panel.

  function handleAuthenticated(token: string, nextUser: UserProfile) {
    const autoStart = new URLSearchParams(window.location.search).get('autostart') === '1';
    setAuthToken(token);
    setUser(nextUser);
    setViewingLandingWhileAuthed(false);
    setActiveView('discovery');
    setUserClosedDetail(false);
    if (!nextUser.onboarding_completed && !autoStart) {
      setOnboardingOpen(true);
    }
  }

  async function handleLaunchDemoFromLanding(candidateId?: number) {
    if (user) {
      setViewingLandingWhileAuthed(false);
      setActiveView('discovery');
      setUserClosedDetail(false);
      if (candidateId) setSelectedCandidateId(candidateId);
      return;
    }
    const res = await api.demoLogin();
    setAuthToken(res.token);
    setUser(res.user);
    setViewingLandingWhileAuthed(false);
    setActiveView('discovery');
    setUserClosedDetail(false);
    if (candidateId) setSelectedCandidateId(candidateId);
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setViewingLandingWhileAuthed(false);
    setPublicView('landing');
    setSelectedCandidateId(null);
    setUserClosedDetail(false);
    setOnboardingOpen(false);
    setShowTopMatchesBanner(false);
    setLastDismissedUndo(null);
    setCandidates([]);
    setPipelineItems([]);
    setInvestors([]);
  }

  function handleSelectCandidate(candidate: Candidate) {
    setSelectedCandidateId(candidate.id);
    setUserClosedDetail(false);
    setCandidates((prev) =>
      prev.map((c) => (c.id === candidate.id ? { ...c, is_viewed: true } : c))
    );
  }

  function handleSelectCandidateById(candidateId: number) {
    setSelectedCandidateId(candidateId);
    setUserClosedDetail(false);
    setActiveView('discovery');
  }

  async function handleQuickSavePipeline(candidate: Candidate) {
    if (candidate.pipeline) {
      setSelectedCandidateId(candidate.id);
      setUserClosedDetail(false);
      return;
    }
    await api.upsertPipeline(candidate.id, {
      stage: 'to_research',
      memo: '',
      next_action: '一次情報と創業者プロフィールを確認',
      assignee: user?.name || '',
    });
    await Promise.all([loadWorkspaceMeta(), loadCandidates(filters)]);
  }

  async function handleSaveAndAdvance(candidate: Candidate) {
    const nextId = getNextTriageCandidateId(candidates, candidate.id);
    if (!candidate.pipeline) {
      await api.upsertPipeline(candidate.id, {
        stage: 'to_research',
        memo: '',
        next_action: '一次情報と創業者プロフィールを確認',
        assignee: user?.name || '',
      });
    }
    if (selectedCandidateId !== null && nextId !== null && nextId !== candidate.id) {
      setSelectedCandidateId(nextId);
    }
    await Promise.all([loadWorkspaceMeta(), loadCandidates(filters)]);
  }

  async function handleDismissCandidate(candidate: Candidate, reason: DismissReasonId) {
    const nextId = getNextTriageCandidateId(candidates, candidate.id);
    await api.dismissCandidate(candidate.id, reason);
    setLastDismissedUndo({ candidate, reason });
    if (selectedCandidateId === candidate.id) {
      setSelectedCandidateId(nextId && nextId !== candidate.id ? nextId : null);
    }
    await loadCandidates(filters);
  }

  async function handleRestoreDismissed(candidate: Candidate) {
    await api.restoreDismissedCandidate(candidate.id);
    setLastDismissedUndo((prev) => (prev?.candidate.id === candidate.id ? null : prev));
    await loadCandidates(filters);
  }

  async function handleCompleteOnboarding(payload: {
    organization: string;
    focusSectors: string[];
    includeKeywords: string[];
    stages: string[];
    investorTiers: InvestorTier[];
  }) {
    const res = await api.updatePreferences({
      organization: payload.organization,
      focusSectors: payload.focusSectors,
      includeKeywords: payload.includeKeywords,
      stages: payload.stages,
      investorTiers: payload.investorTiers,
      onboardingCompleted: true,
    });
    setUser(res.user);
    setOnboardingOpen(false);
    setShowTopMatchesBanner(true);
    setActiveView('discovery');
    const nextFilters = { ...filters, sort: 'thesis_fit' };
    setFilters(nextFilters);
    await loadCandidates(nextFilters);
  }

  async function handleSkipOnboarding() {
    const res = await api.updatePreferences({ onboardingCompleted: true });
    setUser(res.user);
    setOnboardingOpen(false);
  }

  async function handleUpdatePipelineStage(item: PipelineItem, nextStage: PipelineStage) {
    await api.upsertPipeline(item.candidate_id, {
      stage: nextStage,
      memo: item.memo,
      next_action: item.next_action,
      assignee: item.assignee,
      due_date: item.due_date,
    });
    await Promise.all([loadWorkspaceMeta(), loadCandidates(filters)]);
  }

  async function handleRemovePipelineItem(candidateId: number) {
    await api.removePipeline(candidateId);
    await Promise.all([loadWorkspaceMeta(), loadCandidates(filters)]);
  }

  async function handleSaveSearch(name: string) {
    await api.createSavedSearch(name, {
      category: filters.category,
      q: filters.q,
      platform: filters.platform,
      sector: filters.sector,
      timeframe: filters.timeframe,
      fundingStatus: filters.fundingStatus,
      minInvestors: filters.minInvestors,
      minOrgs: filters.minOrgs,
      minThesisFit: filters.minThesisFit,
      unreadOnly: filters.unreadOnly,
      sort: filters.sort,
    });
    await loadWorkspaceMeta();
  }

  async function handleDeleteSavedSearch(id: number) {
    await api.deleteSavedSearch(id);
    await loadWorkspaceMeta();
  }

  async function handleAddInvestor(payload: {
    name: string;
    organization: string;
    role_title: string;
    tier: InvestorTier;
    platform: SourcePlatform;
    handle: string;
    focus_sectors: string[];
  }) {
    await api.addInvestor(payload);
    await loadWorkspaceMeta();
  }

  async function handleToggleInvestor(id: number) {
    await api.toggleInvestor(id);
    await loadWorkspaceMeta();
  }

  async function handleSaveThesis(payload: {
    focusSectors: string[];
    regions: string[];
    stages: string[];
    includeKeywords: string[];
    excludeKeywords: string[];
    minSignalStrength: number;
    investorTiers: InvestorTier[];
    notificationFrequency: NotificationFrequency;
  }) {
    const res = await api.updatePreferences(payload);
    setUser(res.user);
    await loadCandidates(filters);
  }

  const isTrueAdmin = Boolean(user && user.role === 'admin' && !user.is_demo);

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-[13px] text-[#525B63]">
        ワークスペースを確認しています…
      </div>
    );
  }

  if (!user || viewingLandingWhileAuthed) {
    if (publicView === 'auth' && !user) {
      return (
        <AuthGate
          initialMode={authInitialMode}
          onAuthenticated={handleAuthenticated}
          onBackToLanding={() => setPublicView('landing')}
        />
      );
    }
    return (
      <LandingPage
        onLaunchDemo={handleLaunchDemoFromLanding}
        onOpenAuth={(mode) => {
          if (user) {
            setViewingLandingWhileAuthed(false);
            return;
          }
          setAuthInitialMode(mode);
          setPublicView('auth');
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        }}
      />
    );
  }

  type NavItem = {
    id: NavView;
    label: string;
    icon: typeof Compass;
    badge?: number;
  };

  const navGroups: Array<{ heading: string; items: NavItem[] }> = [
    {
      heading: 'ソーシング',
      items: [
        {
          id: 'discovery',
          label: 'ディスカバリー',
          icon: Compass,
          badge: candidates.length || undefined,
        },
        {
          id: 'pipeline',
          label: 'マイパイプライン',
          icon: KanbanSquare,
          badge: pipelineItems.length || undefined,
        },
        { id: 'reports', label: 'ダイジェスト', icon: FileBarChart2 },
      ],
    },
    {
      heading: '観測設定',
      items: [
        {
          id: 'investors',
          label: 'ウォッチ投資家',
          icon: Users,
          badge: investors.filter((i) => i.is_active).length || undefined,
        },
        { id: 'thesis', label: '投資テーマ設定', icon: SlidersHorizontal },
        { id: 'data_status', label: 'データ接続状況', icon: Activity },
      ],
    },
    {
      heading: 'アカウント',
      items: [
        { id: 'account', label: 'プラン・アカウント', icon: Settings },
        ...(isTrueAdmin
          ? [{ id: 'admin' as const, label: '運営管理', icon: ShieldAlert }]
          : []),
      ],
    },
  ];

  const renderNavButton = (item: NavItem, compact: boolean) => {
    const Icon = item.icon;
    const active = activeView === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setActiveView(item.id);
          setMobileMenuOpen(false);
        }}
        title={compact ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${
          active
            ? 'bg-[#131516] text-white'
            : item.id === 'admin'
              ? 'text-[#B42318] hover:bg-[#FEF2F2]'
              : 'text-[#454E56] hover:bg-[#EAECEF] hover:text-[#131516]'
        } ${compact ? 'justify-center px-0' : ''}`}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {!compact && <span className="flex-1 truncate text-left">{item.label}</span>}
        {!compact && item.badge !== undefined && (
          <span
            className={`font-mono text-[11px] tabular-nums ${
              active ? 'text-[#2EC492]' : 'text-[#6F7880]'
            }`}
          >
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  const currentMeta = VIEW_META[activeView];

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F7F8F9] text-[#131516]">
      {/* Desktop Left Workflow Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-[#DFE3E6] bg-white transition-[width] duration-150 lg:flex ${
          sidebarCollapsed ? 'w-16' : 'w-[236px]'
        }`}
        aria-label="メインナビゲーション"
      >
        <div className="flex h-14 items-center justify-between border-b border-[#ECEFF1] px-3.5">
          <div className="flex items-center gap-2 overflow-hidden">
            <KizashiMark size={24} />
            {!sidebarCollapsed && (
              <span className="truncate text-[15px] font-bold tracking-[0.05em] text-[#131516]">
                KIZASHI
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            aria-label={sidebarCollapsed ? 'サイドバーを展開' : 'サイドバーを折りたたむ'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6F7880] hover:bg-[#F2F4F6] hover:text-[#131516]"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          {navGroups.map((group) => (
            <div key={group.heading} className="space-y-1">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-0.5 text-[10.5px] font-semibold tracking-wide text-[#8A939B]">
                  {group.heading}
                </div>
              )}
              {group.items.map((item) => renderNavButton(item, sidebarCollapsed))}
            </div>
          ))}
        </nav>

        <div className="border-t border-[#ECEFF1] p-2.5">
          {!sidebarCollapsed && (
            <div className="mb-2 px-2">
              <div className="truncate text-[12px] font-semibold text-[#131516]">{user.name}</div>
              <div className="truncate text-[11px] text-[#6F7880]">
                {user.is_demo ? '評価デモ環境' : user.organization || user.email}
              </div>
            </div>
          )}
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => {
                setViewingLandingWhileAuthed(true);
                window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
              }}
              className="mb-1 flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-[12px] font-medium text-[#525B63] hover:bg-[#F2F4F6] hover:text-[#131516]"
            >
              <span>サービス紹介トップ</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="ログアウト"
            className={`flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-[12px] font-medium text-[#525B63] hover:bg-[#F2F4F6] hover:text-[#131516] ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed && <span>ログアウト</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-over Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#131516]/45"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-[264px] max-w-[82vw] flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-[#ECEFF1] px-4">
              <div className="flex items-center gap-2">
                <KizashiMark size={24} />
                <span className="text-[15px] font-bold tracking-[0.05em] text-[#131516]">
                  KIZASHI
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="メニューを閉じる"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[#525B63]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto p-3">
              {navGroups.map((group) => (
                <div key={group.heading} className="space-y-1">
                  <div className="px-2.5 pb-0.5 text-[10.5px] font-semibold text-[#8A939B]">
                    {group.heading}
                  </div>
                  {group.items.map((item) => renderNavButton(item, false))}
                </div>
              ))}
            </nav>
            <div className="border-t border-[#ECEFF1] p-3">
              <div className="mb-2 px-2">
                <div className="truncate text-[12px] font-semibold text-[#131516]">{user.name}</div>
                <div className="truncate text-[11px] text-[#6F7880]">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[42px] w-full items-center gap-2 rounded-lg px-3 text-[13px] font-medium text-[#525B63] hover:bg-[#F2F4F6]"
              >
                <LogOut className="h-4 w-4" />
                ログアウト
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Unified Workspace Top Bar (Desktop & Mobile) */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#DFE3E6] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="メニューを開く"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#131516] hover:bg-[#F2F4F6] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-[15px] font-bold tracking-tight text-[#131516]">
              {currentMeta.title}
            </h1>
            <span className="hidden text-[#D4D9DD] md:inline">/</span>
            <p className="hidden truncate text-[12.5px] text-[#6F7880] md:block">
              {currentMeta.subtitle}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="inline-flex h-8.5 items-center gap-2 whitespace-nowrap rounded-lg border border-[#DFE3E6] bg-[#F7F8F9] px-3 text-[12px] font-medium text-[#525B63] transition-colors hover:border-[#131516] hover:bg-white hover:text-[#131516]"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">検索・移動</span>
              <kbd className="hidden rounded border border-[#D4D9DD] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#6F7880] sm:inline">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeView !== 'discovery') {
                  setActiveView('discovery');
                  setShowWorkflowGuide(true);
                } else {
                  setShowWorkflowGuide((v) => !v);
                }
              }}
              aria-pressed={activeView === 'discovery' && showWorkflowGuide}
              className={`inline-flex h-8.5 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
                activeView === 'discovery' && showWorkflowGuide
                  ? 'border-[#087B65] bg-[#EDF7F4] text-[#087B65]'
                  : 'border-[#DFE3E6] bg-white text-[#525B63] hover:border-[#131516] hover:text-[#131516]'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>使い方</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Canvas */}
        <main className="min-h-0 flex-1 overflow-y-auto bg-[#F7F8F9]">
          <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-7 sm:py-7 lg:px-8">
            {activeView === 'discovery' && (
              <DiscoveryFeed
                candidates={candidates}
                loading={candidatesLoading}
                stats={discoveryStats}
                filters={filters}
                onChangeFilters={setFilters}
                onResetFilters={() => setFilters(DEFAULT_FILTERS)}
                selectedId={selectedCandidateId}
                onSelectCandidate={handleSelectCandidate}
                onOpenSplitView={() => {
                  if (selectedCandidateId !== null) return;
                  if (candidates[0]) handleSelectCandidate(candidates[0]);
                }}
                onCloseSplitView={() => {
                  setSelectedCandidateId(null);
                  setUserClosedDetail(true);
                }}
                onQuickSavePipeline={handleQuickSavePipeline}
                onSaveAndAdvance={(c) => void handleSaveAndAdvance(c)}
                onDismissCandidate={(c, reason) => void handleDismissCandidate(c, reason)}
                onRestoreDismissed={(c) => void handleRestoreDismissed(c)}
                lastDismissedUndo={lastDismissedUndo}
                onUndoDismiss={() => {
                  if (lastDismissedUndo) {
                    void handleRestoreDismissed(lastDismissedUndo.candidate);
                  }
                }}
                onClearUndo={() => setLastDismissedUndo(null)}
                savedSearches={savedSearches}
                onSaveSearch={handleSaveSearch}
                onDeleteSavedSearch={handleDeleteSavedSearch}
                onNavigateDataStatus={() => setActiveView('data_status')}
                topGuideSlot={
                  showWorkflowGuide ? (
                    <WorkflowGuideBar
                      hasSelectedCandidate={selectedCandidateId !== null}
                      pipelineCount={pipelineItems.length}
                      onboardingCompleted={Boolean(user.onboarding_completed)}
                      onSelectFirstCandidate={() => {
                        if (candidates[0]) handleSelectCandidate(candidates[0]);
                      }}
                      onGoToPipeline={() => setActiveView('pipeline')}
                      onOpenOnboarding={() => setOnboardingOpen(true)}
                      onDismiss={() => setShowWorkflowGuide(false)}
                    />
                  ) : undefined
                }
                topSpotlightSlot={
                  showTopMatchesBanner ? (
                    <PersonalizedTopMatchesBanner
                      matches={pickTopOnboardingMatches(candidates, 3)}
                      focusSectors={user.thesis.focus_sectors}
                      onSelectCandidate={(c) => {
                        handleSelectCandidate(c);
                      }}
                      onDismiss={() => setShowTopMatchesBanner(false)}
                    />
                  ) : undefined
                }
                detailSlot={
                  !isMobileViewport && selectedCandidateId !== null ? (
                    <CandidateBriefingPanel
                      candidateId={selectedCandidateId}
                      user={user}
                      onClose={() => {
                        setSelectedCandidateId(null);
                        setUserClosedDetail(true);
                      }}
                      onSaved={() => {
                        void loadWorkspaceMeta();
                        void loadCandidates(filters);
                      }}
                      onDismiss={handleDismissCandidate}
                      onRestoreDismissed={handleRestoreDismissed}
                    />
                  ) : undefined
                }
              />
            )}

            {activeView === 'pipeline' && (
              <PipelineBoard
                items={pipelineItems}
                onSelectCandidate={handleSelectCandidateById}
                onUpdateStage={handleUpdatePipelineStage}
                onRemoveItem={handleRemovePipelineItem}
                onExportCsv={() => api.downloadPipelineCsv()}
                onGoToDiscovery={() => setActiveView('discovery')}
              />
            )}

            {activeView === 'investors' && (
              <InvestorWatch
                investors={investors}
                xConnected={discoveryStats.xConnected}
                onAddInvestor={handleAddInvestor}
                onToggleInvestor={handleToggleInvestor}
                onSelectCandidate={handleSelectCandidateById}
              />
            )}

            {activeView === 'reports' && (
              <ReportsDigest
                onSelectCandidate={handleSelectCandidateById}
                onOpenThesisSettings={() => setActiveView('thesis')}
              />
            )}

            {activeView === 'thesis' && (
              <ThesisSettings user={user} onSaveThesis={handleSaveThesis} />
            )}

            {activeView === 'data_status' && (
              <DataStatusView
                onSynced={async () => {
                  await Promise.all([loadWorkspaceMeta(), loadCandidates(filters)]);
                }}
              />
            )}

            {activeView === 'account' && (
              <AccountSettings
                user={user}
                onUserUpdated={setUser}
                onOpenAdminConsole={() => setActiveView('admin')}
              />
            )}

            {activeView === 'admin' && isTrueAdmin && <AdminConsole />}
          </div>
        </main>
      </div>

      {/* Command Palette (Cmd+K / Ctrl+K) */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        candidates={candidates}
        onSelectCandidate={handleSelectCandidateById}
        onNavigate={(view) => setActiveView(view)}
        onQuickFilter={(preset) => {
          setActiveView('discovery');
          if (preset === 'all') setFilters(DEFAULT_FILTERS);
          else if (preset === 'startup')
            setFilters({ ...DEFAULT_FILTERS, category: 'startup' });
          else if (preset === 'unread')
            setFilters({ ...DEFAULT_FILTERS, unreadOnly: true });
          else if (preset === 'thesis')
            setFilters({ ...DEFAULT_FILTERS, applyThesis: true });
        }}
        onToggleGuide={() => {
          setActiveView('discovery');
          setShowWorkflowGuide((v) => !v);
        }}
      />

      {/* 3-Step First-Time Personalization Wizard */}
      <OnboardingWizard
        open={onboardingOpen}
        user={user}
        investors={investors}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
      />

      {/* Mobile Full-Screen Detail Sheet */}
      {isMobileViewport && selectedCandidateId !== null && (
        <div
          className="fixed inset-0 z-50 bg-white"
          role="dialog"
          aria-modal="true"
          aria-label="候補詳細ブリーフィング"
        >
          <CandidateBriefingPanel
            candidateId={selectedCandidateId}
            user={user}
            isSheet
            onClose={() => {
              setSelectedCandidateId(null);
              setUserClosedDetail(true);
            }}
            onSaved={() => {
              void loadWorkspaceMeta();
              void loadCandidates(filters);
            }}
            onDismiss={handleDismissCandidate}
            onRestoreDismissed={handleRestoreDismissed}
          />
        </div>
      )}
    </div>
  );
}
