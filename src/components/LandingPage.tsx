import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
} from 'lucide-react';
import type { EntityCategory, FundingStatus, SourcePlatform } from '../types';
import { api } from '../lib/api';
import {
  cleanSummaryText,
  formatRelativeTimeJa,
  getEntityCategoryLabel,
} from '../lib/displayFormat';
import {
  EntityAvatar,
  FundingStatusText,
  KizashiMark,
  ScoreRing,
  SegmentedRatioBar,
  SourceIconGlyph,
} from './VisualPrimitives';
import heroMistUrl from '../assets/images/kizashi_hero_obsidian_mist_1796099615006.jpg';
import officePhotoUrl from '../assets/images/kizashi_tokyo_research_office_1796098824534.jpg';

interface PublicOverviewData {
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
    funding_status: FundingStatus;
    summary: string;
    sectors: string[];
    signal_strength: number | null;
    info_confidence: number;
    unique_investor_count: number;
    independent_org_count: number;
    delta_follow_count: number;
    last_observed_at: string;
  }>;
}

interface LandingPageProps {
  onLaunchDemo: (candidateId?: number) => Promise<void>;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const PRICING_TIERS = [
  {
    id: 'free' as const,
    name: 'Free',
    price: '¥0',
    target: '個人・評価向け',
    ctaLabel: '無料で始める',
    featured: false,
    features: ['公開ソース候補の閲覧', '投資テーマ設定', 'パイプライン管理'],
  },
  {
    id: 'seed_pro' as const,
    name: 'Seed Pro',
    price: '¥29,800',
    target: 'シードVC・エンジェル',
    ctaLabel: 'デモで試す',
    featured: true,
    features: ['新規フォロー差分検知', '保存検索・週次ダイジェスト', 'アウトリーチ生成・CSV'],
  },
  {
    id: 'fund_team' as const,
    name: 'Fund Team',
    price: '¥98,000',
    target: 'VC・CVCチーム',
    ctaLabel: '導入を相談する',
    featured: false,
    features: ['最大10名の共有管理', '独自ウォッチリスト拡張', 'X公式API専用枠・監査'],
  },
];

const INVESTOR_NODES = [
  { label: 'Seed VC', x: '10%', y: '18%', active: true },
  { label: 'Angel', x: '12%', y: '50%', active: false },
  { label: 'Tier1 VC', x: '10%', y: '82%', active: true },
  { label: 'CVC', x: '90%', y: '18%', active: true },
  { label: 'Founder', x: '88%', y: '50%', active: false },
  { label: 'note / PR', x: '90%', y: '82%', active: true },
];

export function LandingPage({ onLaunchDemo, onOpenAuth }: LandingPageProps) {
  const [overview, setOverview] = useState<PublicOverviewData | null>(null);
  const [heroIdx, setHeroIdx] = useState(0);
  const [activeStep, setActiveStep] = useState<0 | 1 | 2>(0);
  const [launchingDemo, setLaunchingDemo] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [heroBgFailed, setHeroBgFailed] = useState(false);
  const [officeImgFailed, setOfficeImgFailed] = useState(false);

  // Compact Inquiry Form State
  const [showInquiry, setShowInquiry] = useState(false);
  const [inqName, setInqName] = useState('');
  const [inqOrg, setInqOrg] = useState('');
  const [inqEmail, setInqEmail] = useState('');
  const [inqCategory, setInqCategory] = useState('導入・X公式API連携の相談');
  const [inqMessage, setInqMessage] = useState('');
  const [inqSubmitting, setInqSubmitting] = useState(false);
  const [inqError, setInqError] = useState<string | null>(null);
  const [inqSuccess, setInqSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPublicOverview()
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch(() => {
        // graceful fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const samples = overview?.samples ?? [];
  const heroSample = samples[heroIdx % Math.max(1, samples.length)] ?? null;
  const totalEligible =
    (overview?.stats.startupCount ?? 0) + (overview?.stats.founderCount ?? 0);

  const handleDemoClick = async (candidateId?: number) => {
    setDemoError(null);
    setLaunchingDemo(true);
    try {
      await onLaunchDemo(candidateId);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'デモ環境の起動に失敗しました。');
    } finally {
      setLaunchingDemo(false);
    }
  };

  const openInquiry = (category?: string) => {
    if (category) setInqCategory(category);
    setShowInquiry(true);
    window.setTimeout(() => {
      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInqError(null);
    setInqSuccess(null);

    if (!inqName.trim()) {
      setInqError('お名前を入力してください。');
      return;
    }
    if (!inqEmail.trim() || !inqEmail.includes('@')) {
      setInqError('有効なメールアドレスを入力してください。');
      return;
    }
    if (inqMessage.trim().length < 5) {
      setInqError('ご相談内容を5文字以上で入力してください。');
      return;
    }

    setInqSubmitting(true);
    try {
      const res = await api.submitInquiry({
        name: inqName.trim(),
        email: inqEmail.trim(),
        organization: inqOrg.trim() || '未記入',
        category: inqCategory,
        message: inqMessage.trim(),
      });
      setInqSuccess(res.message);
      setInqMessage('');
    } catch (err) {
      setInqError(err instanceof Error ? err.message : '送信に失敗しました。');
    } finally {
      setInqSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#131516]">
      {/* Strict 3-Zone Top Bar (56px height) */}
      <header className="sticky top-0 z-40 h-14 border-b border-[#ECEFF1] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between gap-8 px-5 sm:px-8">
          <a
            href="#top"
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[15px] font-bold tracking-[0.06em] text-[#131516]"
          >
            <KizashiMark size={24} />
            <span>KIZASHI</span>
          </a>

          <nav
            aria-label="ページ内ナビゲーション"
            className="hidden items-center gap-8 text-[13px] font-medium text-[#525B63] md:flex"
          >
            <a href="#signals" className="whitespace-nowrap shrink-0 hover:text-[#131516]">
              観測例
            </a>
            <a href="#mechanism" className="whitespace-nowrap shrink-0 hover:text-[#131516]">
              仕組み
            </a>
            <a href="#pricing" className="whitespace-nowrap shrink-0 hover:text-[#131516]">
              料金
            </a>
            <a
              href="#contact"
              onClick={() => setShowInquiry(true)}
              className="whitespace-nowrap shrink-0 hover:text-[#131516]"
            >
              導入相談
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void handleDemoClick()}
              disabled={launchingDemo}
              className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-lg bg-[#131516] px-4 py-1.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#262B2E] disabled:opacity-60"
            >
              {launchingDemo ? '起動中...' : 'デモを開く'}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* SECTION 1: ATMOSPHERIC MINIMAL HERO (Frontrun-inspired clarity, ultra-low copy) */}
        <section className="px-3 pt-3 sm:px-6 sm:pt-5">
          <div className="relative mx-auto max-w-[1360px] overflow-hidden rounded-2xl bg-[#0D1113] text-white">
            {/* Atmospheric Sumi-Obsidian Mist Texture */}
            {!heroBgFailed && (
              <img
                src={heroMistUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                onError={() => setHeroBgFailed(true)}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-80"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0D1113]/55 via-[#0D1113]/35 to-[#0D1113]/85" />

            <div className="relative z-10 mx-auto flex max-w-[980px] flex-col items-center px-5 py-16 text-center sm:px-8 sm:py-22 lg:py-24">
              {/* Ultra-sharp 10-char headline */}
              <h1
                className="font-bold leading-[1.15] tracking-[-0.03em] text-white"
                style={{ fontSize: 'clamp(2.2rem, 5vw, 4rem)' }}
              >
                発表前に、見つける。
              </h1>

              {/* 2 crisp contrasting lines (zero paragraph wall) */}
              <p className="mt-5 max-w-lg text-[15px] leading-[1.75] text-[#A9B4BC] sm:text-[17px]">
                既存のDBは、<strong className="font-semibold text-white">調達後</strong>に載る。
                <br />
                KIZASHIは、投資家のフォローから
                <strong className="font-semibold text-white">先に見つける。</strong>
              </p>

              {/* Centerpiece: Floating Interactive Signal Graph + Real Live Card */}
              <div className="relative mt-11 w-full max-w-[920px] py-6 md:py-11">
                {/* Crisp orthogonal circuit lines connecting outer investor nodes to center card */}
                <svg
                  viewBox="0 0 920 220"
                  preserveAspectRatio="none"
                  fill="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 hidden h-full w-full md:block"
                >
                  <path
                    d="M140 40 H218 V110 H260"
                    stroke="rgba(46,196,146,0.45)"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M142 180 H218 V110"
                    stroke="rgba(46,196,146,0.36)"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M156 110 H260"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle cx="218" cy="110" r="2.5" fill="#2EC492" fillOpacity="0.85" />

                  <path
                    d="M784 40 H702 V110 H660"
                    stroke="rgba(46,196,146,0.45)"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M760 110 H660"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <path
                    d="M776 180 H702 V110"
                    stroke="rgba(46,196,146,0.36)"
                    strokeWidth="1.2"
                  />
                  <circle cx="702" cy="110" r="2.5" fill="#2EC492" fillOpacity="0.85" />
                </svg>

                {/* Ambient Investor Nodes (Desktop) */}
                {INVESTOR_NODES.map((node) => (
                  <div
                    key={node.label}
                    style={{ left: node.x, top: node.y }}
                    className={`pointer-events-none absolute hidden -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium md:inline-flex ${
                      node.active
                        ? 'border-[#2EC492]/40 bg-[#131C1B]/95 text-[#DDF5EC]'
                        : 'border-white/12 bg-[#14181B]/85 text-[#8A959E]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        node.active ? 'bg-[#2EC492]' : 'bg-[#64707A]'
                      }`}
                    />
                    <span>{node.label}</span>
                  </div>
                ))}

                {/* Single Crisp Central Live Candidate Card */}
                <div className="relative z-10 mx-auto max-w-[400px]">
                  <button
                    type="button"
                    onClick={() => void handleDemoClick(heroSample?.id)}
                    disabled={launchingDemo}
                    className="group w-full rounded-xl border border-white/18 bg-[#14191C]/90 p-4 text-left backdrop-blur-md transition-colors hover:border-[#2EC492]/60 hover:bg-[#171E21]"
                  >
                    {heroSample ? (
                      <div className="flex items-center gap-3.5">
                        <EntityAvatar
                          name={heroSample.name}
                          category={heroSample.entity_category}
                          size="lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[15px] font-bold text-white">
                              {heroSample.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-[#9BA6AE]">
                              {getEntityCategoryLabel(heroSample.entity_category)}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[12px] text-[#B5C0C8]">
                            {cleanSummaryText(heroSample.summary, 46)}
                          </p>
                          <div className="mt-2 flex items-center gap-2.5 font-mono text-[11px] text-[#2EC492]">
                            <span>観測 {formatRelativeTimeJa(heroSample.last_observed_at)}</span>
                            <span className="text-white/25">·</span>
                            <span className="text-[#CBD4DA]">
                              強度 {heroSample.signal_strength ?? '—'}
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#7F8B94] transition-transform group-hover:translate-x-0.5 group-hover:text-[#2EC492]" />
                      </div>
                    ) : (
                      <div className="flex items-center gap-3.5 animate-pulse">
                        <div className="h-11 w-11 rounded-lg bg-white/10" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-36 rounded bg-white/15" />
                          <div className="h-3 w-52 rounded bg-white/10" />
                        </div>
                      </div>
                    )}
                  </button>

                  {/* Minimal candidate switcher dots */}
                  {samples.length > 1 && (
                    <div className="mt-3 flex items-center justify-center gap-1.5">
                      {samples.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setHeroIdx(idx)}
                          aria-label={`候補 ${s.name} を表示`}
                          className={`h-1.5 rounded-full transition-all ${
                            idx === heroIdx % samples.length
                              ? 'w-6 bg-[#2EC492]'
                              : 'w-1.5 bg-white/25 hover:bg-white/50'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Clean Primary & Secondary CTAs */}
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleDemoClick()}
                  disabled={launchingDemo}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-white px-6 py-2.5 text-[14px] font-semibold text-[#131516] transition-colors hover:bg-[#EBF5F2] disabled:opacity-60"
                >
                  <span>{launchingDemo ? '起動中...' : 'デモ環境を開く'}</span>
                  <ArrowRight className="h-4 w-4 text-[#087B65]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="inline-flex min-h-[46px] items-center justify-center whitespace-nowrap rounded-lg border border-white/20 bg-white/[0.04] px-6 py-2.5 text-[14px] font-medium text-white transition-colors hover:border-white/40 hover:bg-white/[0.1]"
                >
                  ログイン / 新規登録
                </button>
              </div>

              {demoError && (
                <p role="alert" className="mt-3 text-[12.5px] text-[#FCA5A5]">
                  {demoError}
                </p>
              )}

              {/* 3 Whisper-Quiet Micro Proof Points */}
              <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12px] text-[#98A4AD]">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#2EC492]" />
                  登録不要で体験
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#2EC492]" />
                  公式API・公開情報のみ
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#2EC492]" />
                  無料プランあり
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: LIVE OBSERVED SIGNALS (Visual Proof Cards, Minimal Copy) */}
        <section id="signals" className="mx-auto max-w-[1120px] px-5 py-20 sm:px-8 lg:py-28">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#131516] sm:text-[36px]">
                いま観測中の候補。
              </h2>
              <p className="mt-2 text-[14.5px] text-[#525B63]">
                実データから自動抽出した最新シグナル。クリックで詳細を開きます。
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleDemoClick()}
              className="inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-[#087B65] hover:underline underline-offset-4"
            >
              <span>全{totalEligible || 12}件をワークスペースで見る</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {samples.length > 0
              ? samples.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleDemoClick(item.id)}
                    className="group flex items-center justify-between gap-4 rounded-xl border border-[#E5E9EC] bg-white p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[#131516]"
                  >
                    <div className="flex min-w-0 items-start gap-3.5">
                      <EntityAvatar
                        name={item.name}
                        category={item.entity_category}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-bold text-[#131516] group-hover:text-[#087B65]">
                            {item.name}
                          </span>
                          <span className="shrink-0 text-[11px] text-[#6F7880]">
                            {getEntityCategoryLabel(item.entity_category)}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[12.5px] text-[#525B63]">
                          {cleanSummaryText(item.summary, 52)}
                        </p>
                        <div className="mt-2.5 flex items-center gap-2.5 text-[11px] text-[#6F7880]">
                          <SourceIconGlyph platform={item.source_platform} size="sm" />
                          <FundingStatusText status={item.funding_status} />
                          <span className="font-mono">
                            {formatRelativeTimeJa(item.last_observed_at)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <ScoreRing score={item.signal_strength} size={42} />
                      <ChevronRight className="h-4 w-4 text-[#C2C8CD] transition-transform group-hover:translate-x-0.5 group-hover:text-[#131516]" />
                    </div>
                  </button>
                ))
              : [0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-[108px] rounded-xl border border-[#ECEFF1] bg-[#FAFBFB] animate-pulse"
                  />
                ))}
          </div>
        </section>

        {/* SECTION 3: 3-STEP INTERACTIVE VISUAL WORKFLOW (Show, Don't Tell) */}
        <section id="mechanism" className="border-y border-[#ECEFF1] bg-[#F7F8F9]">
          <div className="mx-auto max-w-[1120px] px-5 py-20 sm:px-8 lg:py-28">
            <div className="max-w-xl">
              <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#131516] sm:text-[36px]">
                フォローから、面談まで。
              </h2>
            </div>

            {/* 3 Minimal Interactive Tabs */}
            <div
              role="tablist"
              aria-label="KIZASHIのワークフロー"
              className="mt-10 grid gap-3 sm:grid-cols-3"
            >
              {[
                {
                  idx: 0 as const,
                  num: '01',
                  title: '投資家の動きを監視',
                  sub: 'ベースラインと新規差分を分離',
                },
                {
                  idx: 1 as const,
                  num: '02',
                  title: '3軸と根拠で精査',
                  sub: 'ノイズを除外し未確認事項も明示',
                },
                {
                  idx: 2 as const,
                  num: '03',
                  title: '即座にアプローチ',
                  sub: '文面生成から5段階パイプライン管理',
                },
              ].map((tab) => {
                const active = activeStep === tab.idx;
                return (
                  <button
                    key={tab.num}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveStep(tab.idx)}
                    className={`rounded-xl border p-5 text-left transition-colors ${
                      active
                        ? 'border-[#131516] bg-[#131516] text-white'
                        : 'border-[#DFE3E6] bg-white text-[#131516] hover:border-[#9BA3AA]'
                    }`}
                  >
                    <div
                      className={`font-mono text-[11px] font-semibold ${
                        active ? 'text-[#2EC492]' : 'text-[#087B65]'
                      }`}
                    >
                      {tab.num}
                    </div>
                    <div className="mt-1.5 text-[16px] font-bold">{tab.title}</div>
                    <div
                      className={`mt-1 text-[12.5px] ${
                        active ? 'text-[#A8B2BA]' : 'text-[#525B63]'
                      }`}
                    >
                      {tab.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Single Clean Interactive Visual Stage */}
            <div className="mt-6 overflow-hidden rounded-2xl border border-[#DFE3E6] bg-white p-6 sm:p-10">
              {activeStep === 0 && (
                <div className="grid items-center gap-8 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-5">
                    <div className="font-mono text-[12px] font-semibold text-[#087B65]">
                      WATCHLIST & DIFF
                    </div>
                    <h3 className="text-[22px] font-bold leading-snug text-[#131516]">
                      国内VC・エンジェルの
                      <br />
                      公開フォローを自動追跡。
                    </h3>
                    <div className="pt-2 space-y-2 text-[13px] text-[#525B63]">
                      <div className="flex items-center justify-between border-b border-[#ECEFF1] pb-2">
                        <span>Bluesky・note・PR TIMES・GitHub</span>
                        <span className="font-mono font-semibold text-[#087B65]">稼働中</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>X 公式API v2</span>
                        <span className="font-mono font-semibold text-[#9A580D]">
                          {overview?.stats.xConnected ? '接続中' : '認証待機'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#131516] p-6 text-white lg:col-span-7">
                    <div className="flex items-center justify-between text-[12px] text-[#9BA3AA]">
                      <span>監視投資家カバレッジ</span>
                      <span className="font-mono text-[#2EC492]">
                        {overview?.stats.trackedInvestorCount ?? 26}名 登録済
                      </span>
                    </div>
                    <div className="mt-4">
                      <SegmentedRatioBar
                        onDark
                        height={8}
                        segments={[
                          {
                            key: 'bsky',
                            label: 'Bluesky稼働',
                            value: overview?.stats.activeBlueskyCount ?? 14,
                            color: '#2EC492',
                          },
                          {
                            key: 'x',
                            label: 'X待機',
                            value: overview?.stats.waitingXCount ?? 12,
                            color: '#E3A04F',
                          },
                        ]}
                      />
                    </div>
                    <div className="mt-6 grid grid-cols-3 gap-3 text-center">
                      <div className="rounded-lg bg-white/[0.05] p-3">
                        <div className="font-mono text-[20px] font-bold tabular-nums">
                          {overview?.stats.activeBlueskyCount ?? 14}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#9BA3AA]">Bluesky稼働</div>
                      </div>
                      <div className="rounded-lg bg-white/[0.05] p-3">
                        <div className="font-mono text-[20px] font-bold tabular-nums text-[#F0B469]">
                          {overview?.stats.waitingXCount ?? 12}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#9BA3AA]">X 認証待機</div>
                      </div>
                      <div className="rounded-lg bg-white/[0.05] p-3">
                        <div className="font-mono text-[20px] font-bold tabular-nums text-[#2EC492]">
                          {overview?.stats.totalSignals ?? 43}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#9BA3AA]">観測シグナル</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeStep === 1 && (
                <div className="grid items-center gap-8 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-5">
                    <div className="font-mono text-[12px] font-semibold text-[#087B65]">
                      TRANSPARENT SCORING
                    </div>
                    <h3 className="text-[22px] font-bold leading-snug text-[#131516]">
                      根拠のわからないスコアは、
                      <br />
                      表示しない。
                    </h3>
                    <p className="text-[13.5px] text-[#525B63]">
                      3軸分解・6段階の調達状態・ノイズ除外件数まで開示。
                    </p>
                  </div>

                  <div className="space-y-4 rounded-xl border border-[#DFE3E6] bg-[#FAFBFB] p-6 lg:col-span-7">
                    <div className="flex items-center justify-around py-2">
                      <ScoreRing score={78} size={58} label="シグナル強度" tone="signal" />
                      <ScoreRing score={88} size={58} label="テーマ適合度" tone="info" />
                      <ScoreRing score={72} size={58} label="情報確度" tone="ink" />
                    </div>
                    <div className="border-t border-[#E5E9EC] pt-4">
                      <div className="mb-2 flex items-center justify-between text-[11.5px] text-[#525B63]">
                        <span>8カテゴリ自動分類</span>
                        <span className="font-mono text-[#087B65]">
                          非対象 {overview?.stats.filteredCount ?? 26}件を除外
                        </span>
                      </div>
                      <SegmentedRatioBar
                        height={8}
                        segments={[
                          {
                            key: 'startup',
                            label: 'スタートアップ',
                            value: overview?.stats.startupCount ?? 4,
                            color: '#087B65',
                          },
                          {
                            key: 'founder',
                            label: '創業者候補',
                            value: overview?.stats.founderCount ?? 8,
                            color: '#2458A6',
                          },
                          {
                            key: 'noise',
                            label: 'メディア・個人等除外',
                            value: overview?.stats.filteredCount ?? 26,
                            color: '#D4D9DD',
                          },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeStep === 2 && (
                <div className="grid items-center gap-8 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-5">
                    <div className="font-mono text-[12px] font-semibold text-[#087B65]">
                      PIPELINE & OUTREACH
                    </div>
                    <h3 className="text-[22px] font-bold leading-snug text-[#131516]">
                      見つけたその場で、
                      <br />
                      初回コンタクトまで完結。
                    </h3>
                    <p className="text-[13.5px] text-[#525B63]">
                      5段階カンバン、文面下書き生成、CSV出力に対応。
                    </p>
                  </div>

                  <div className="space-y-4 rounded-xl border border-[#DFE3E6] bg-[#FAFBFB] p-6 lg:col-span-7">
                    <div className="grid grid-cols-5 gap-1.5 text-center text-[11px] font-semibold">
                      {['要調査', '準備中', '面談予定', '検討中', '見送り'].map((st, idx) => (
                        <div
                          key={st}
                          className={`rounded-md py-2 ${
                            idx === 1
                              ? 'bg-[#131516] text-white'
                              : 'border border-[#DFE3E6] bg-white text-[#525B63]'
                          }`}
                        >
                          {st}
                        </div>
                      ))}
                    </div>
                    <div className="rounded-lg border border-[#DFE3E6] bg-white p-4">
                      <div className="flex items-center justify-between text-[11.5px] font-semibold text-[#131516]">
                        <span>アウトリーチ文面（自動生成）</span>
                        <span className="inline-flex items-center gap-1 text-[#087B65]">
                          <Copy className="h-3 w-3" />
                          コピー
                        </span>
                      </div>
                      <p className="mt-2 text-[12px] leading-relaxed text-[#525B63]">
                        「お取り組みを拝見し、ぜひ一度15分ほどカジュアルに情報交換させていただけますと幸いです…」
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 4: ARCHITECTURAL TRUST FRAME (Photo + 3 Stark Metrics, Almost Zero Prose) */}
        <section className="mx-auto max-w-[1120px] px-5 pt-20 sm:px-8 lg:pt-28">
          <div className="relative overflow-hidden rounded-2xl bg-[#131516] text-white">
            {!officeImgFailed && (
              <img
                src={officePhotoUrl}
                alt="朝の光が差し込む東京の投資リサーチオフィス"
                referrerPolicy="no-referrer"
                onError={() => setOfficeImgFailed(true)}
                className="h-[340px] w-full object-cover sm:h-[400px]"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0D1113]/92 via-[#0D1113]/50 to-[#0D1113]/15" />

            <div className="absolute inset-x-0 bottom-0 flex flex-col justify-between gap-6 p-6 sm:p-10 md:flex-row md:items-end">
              <div>
                <h2 className="text-[24px] font-bold tracking-[-0.02em] text-white sm:text-[30px]">
                  出典のない予測は、出さない。
                </h2>
                <p className="mt-1.5 text-[13.5px] text-[#C8D1D8]">
                  公式APIと公開一次情報のみで運用。オプトアウト削除に即時対応。
                </p>
              </div>

              <div className="flex shrink-0 items-end gap-7 font-mono tabular-nums">
                <div>
                  <div className="text-[28px] font-bold leading-none text-white">
                    {totalEligible || 12}
                  </div>
                  <div className="mt-1 font-sans text-[11px] text-[#B5C0C8]">抽出候補</div>
                </div>
                <div>
                  <div className="text-[28px] font-bold leading-none text-white">
                    {overview?.stats.trackedInvestorCount ?? 26}
                  </div>
                  <div className="mt-1 font-sans text-[11px] text-[#B5C0C8]">監視投資家</div>
                </div>
                <div>
                  <div className="text-[28px] font-bold leading-none text-[#2EC492]">0</div>
                  <div className="mt-1 font-sans text-[11px] text-[#B5C0C8]">無許可取得</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: MINIMAL PRICING */}
        <section id="pricing" className="mx-auto max-w-[1120px] px-5 py-20 sm:px-8 lg:py-28">
          <div className="text-center">
            <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#131516] sm:text-[36px]">
              シンプルな料金。
            </h2>
            <p className="mt-2 text-[14.5px] text-[#525B63]">
              現在は評価環境のため、デモ・無料アカウントとも課金は発生しません。
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {PRICING_TIERS.map((tier) => (
              <div
                key={tier.id}
                className={`flex flex-col justify-between rounded-2xl border p-7 ${
                  tier.featured
                    ? 'border-[#131516] bg-[#131516] text-white'
                    : 'border-[#DFE3E6] bg-white text-[#131516]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-[15px] font-bold">{tier.name}</h3>
                    <span
                      className={`text-[11.5px] ${
                        tier.featured ? 'text-[#2EC492]' : 'text-[#6F7880]'
                      }`}
                    >
                      {tier.target}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1 font-mono tabular-nums">
                    <span className="text-[32px] font-bold tracking-tight">{tier.price}</span>
                    <span
                      className={`text-[12.5px] ${
                        tier.featured ? 'text-[#9BA3AA]' : 'text-[#6F7880]'
                      }`}
                    >
                      / 月
                    </span>
                  </div>

                  <ul className="mt-6 space-y-2.5 border-t border-current/10 pt-5 text-[13px]">
                    {tier.features.map((feat) => (
                      <li key={feat} className="flex items-center gap-2">
                        <Check
                          className={`h-4 w-4 shrink-0 ${
                            tier.featured ? 'text-[#2EC492]' : 'text-[#087B65]'
                          }`}
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (tier.id === 'free') onOpenAuth('register');
                    else if (tier.id === 'seed_pro') void handleDemoClick();
                    else openInquiry('チームプラン見積もり');
                  }}
                  className={`mt-7 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg px-4 py-2 text-[13.5px] font-semibold transition-colors ${
                    tier.featured
                      ? 'bg-[#2EC492] text-[#131516] hover:bg-[#3AD19F]'
                      : 'border border-[#131516] bg-white text-[#131516] hover:bg-[#131516] hover:text-white'
                  }`}
                >
                  {tier.ctaLabel}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 6: CLEAN CONVERSION BAND + ON-DEMAND CONSULTATION FORM */}
        <section id="contact" className="px-3 pb-16 sm:px-6 lg:pb-24">
          <div className="mx-auto max-w-[1120px] overflow-hidden rounded-2xl bg-[#131516] px-6 py-14 text-center text-white sm:px-12 sm:py-16">
            <h2 className="text-[28px] font-bold tracking-[-0.025em] sm:text-[38px]">
              まず、実データで試す。
            </h2>
            <p className="mt-2.5 text-[14.5px] text-[#A8B2BA]">
              登録不要で、いま動いているKIZASHIをそのまま操作できます。
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void handleDemoClick()}
                disabled={launchingDemo}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-white px-6 py-2.5 text-[14px] font-semibold text-[#131516] transition-colors hover:bg-[#EBF5F2]"
              >
                <span>{launchingDemo ? '起動中...' : 'デモ環境を開く'}</span>
                <ArrowRight className="h-4 w-4 text-[#087B65]" />
              </button>
              <button
                type="button"
                onClick={() => setShowInquiry((v) => !v)}
                aria-expanded={showInquiry}
                className="inline-flex min-h-[46px] items-center justify-center rounded-lg border border-white/20 bg-white/[0.04] px-6 py-2.5 text-[14px] font-medium text-white transition-colors hover:border-white/40 hover:bg-white/[0.1]"
              >
                {showInquiry ? '相談フォームを閉じる' : '導入・API連携を相談する'}
              </button>
            </div>

            {/* Compact Real Backend Inquiry Form (Revealed cleanly on click) */}
            {showInquiry && (
              <form
                onSubmit={handleInquirySubmit}
                noValidate
                className="mx-auto mt-10 max-w-2xl rounded-xl border border-white/12 bg-[#1B1F22] p-6 text-left"
              >
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="lp-name" className="block text-[12px] font-medium text-[#CBD3DA]">
                      お名前 *
                    </label>
                    <input
                      id="lp-name"
                      type="text"
                      required
                      value={inqName}
                      onChange={(e) => setInqName(e.target.value)}
                      placeholder="山田 太郎"
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-[#131516] px-3 text-[13px] text-white placeholder:text-[#6F7A84] focus:border-[#2EC492] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="lp-org" className="block text-[12px] font-medium text-[#CBD3DA]">
                      所属ファンド・企業名
                    </label>
                    <input
                      id="lp-org"
                      type="text"
                      value={inqOrg}
                      onChange={(e) => setInqOrg(e.target.value)}
                      placeholder="〇〇キャピタル"
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-[#131516] px-3 text-[13px] text-white placeholder:text-[#6F7A84] focus:border-[#2EC492] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="lp-email" className="block text-[12px] font-medium text-[#CBD3DA]">
                      メールアドレス *
                    </label>
                    <input
                      id="lp-email"
                      type="email"
                      required
                      value={inqEmail}
                      onChange={(e) => setInqEmail(e.target.value)}
                      placeholder="name@fund.jp"
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-[#131516] px-3 text-[13px] text-white placeholder:text-[#6F7A84] focus:border-[#2EC492] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="lp-category"
                      className="block text-[12px] font-medium text-[#CBD3DA]"
                    >
                      ご相談区分
                    </label>
                    <select
                      id="lp-category"
                      value={inqCategory}
                      onChange={(e) => setInqCategory(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-[#131516] px-3 text-[13px] text-white focus:border-[#2EC492] focus:outline-none"
                    >
                      <option value="導入・X公式API連携の相談">導入・X公式API連携の相談</option>
                      <option value="チームプラン見積もり">チームプラン見積もり</option>
                      <option value="データ削除・オプトアウト依頼">
                        データ削除・オプトアウト依頼
                      </option>
                    </select>
                  </div>
                </div>

                <div className="mt-3.5">
                  <label htmlFor="lp-message" className="block text-[12px] font-medium text-[#CBD3DA]">
                    内容 *
                  </label>
                  <textarea
                    id="lp-message"
                    rows={3}
                    required
                    value={inqMessage}
                    onChange={(e) => setInqMessage(e.target.value)}
                    placeholder="監視したい投資家数や導入時期をご記入ください。"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#131516] p-3 text-[13px] text-white placeholder:text-[#6F7A84] focus:border-[#2EC492] focus:outline-none"
                  />
                </div>

                {inqError && (
                  <div
                    role="alert"
                    className="mt-3 flex items-center gap-2 rounded-lg border border-[#F87171]/30 bg-[#7F1D1D]/30 px-3 py-2 text-[12px] text-[#FCA5A5]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{inqError}</span>
                  </div>
                )}

                {inqSuccess && (
                  <div
                    role="status"
                    className="mt-3 flex items-center gap-2 rounded-lg border border-[#2EC492]/30 bg-[#087B65]/25 px-3 py-2 text-[12px] text-[#A7F3D0]"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{inqSuccess}</span>
                  </div>
                )}

                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    disabled={inqSubmitting}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#2EC492] px-5 py-2 text-[13px] font-semibold text-[#131516] hover:bg-[#3AD19F] disabled:opacity-50"
                  >
                    {inqSubmitting ? '送信中...' : '送信する'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      </main>

      {/* Quiet Single-Row Footer */}
      <footer className="border-t border-[#ECEFF1] bg-white">
        <div className="mx-auto flex max-w-[1120px] flex-col items-start justify-between gap-4 px-5 py-8 text-[12.5px] text-[#6F7880] sm:flex-row sm:items-center sm:px-8">
          <div className="inline-flex items-center gap-2 font-bold tracking-[0.06em] text-[#131516]">
            <KizashiMark size={18} />
            <span>KIZASHI</span>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <a href="#signals" className="hover:text-[#131516]">
              観測例
            </a>
            <a href="#mechanism" className="hover:text-[#131516]">
              仕組み
            </a>
            <a href="#pricing" className="hover:text-[#131516]">
              料金
            </a>
            <button type="button" onClick={() => onOpenAuth('login')} className="hover:text-[#131516]">
              ログイン
            </button>
            <button
              type="button"
              onClick={() => void handleDemoClick()}
              className="font-semibold text-[#087B65] hover:underline"
            >
              デモを開く
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
