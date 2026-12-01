import React from 'react';
import type {
  ConnectorStatus,
  EntityCategory,
  FundingStatus,
  SourcePlatform,
} from '../types';
import { getFundingStatusMeta, getPlatformShortLabel } from '../lib/displayFormat';

export function KizashiMark({
  size = 24,
  inverted = false,
  dark = false,
}: {
  size?: number;
  inverted?: boolean;
  dark?: boolean;
}) {
  const isLightOnDark = inverted || dark;
  const primary = isLightOnDark ? '#FFFFFF' : '#131516';
  const accent = isLightOnDark ? '#2EC492' : '#087B65';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="26"
        height="26"
        rx="5"
        fill={isLightOnDark ? '#1D2124' : '#131516'}
        stroke={isLightOnDark ? 'rgba(255,255,255,0.16)' : '#131516'}
        strokeWidth="1"
      />
      <path
        d="M7.5 8.5L14 14L7.5 19.5"
        stroke={isLightOnDark ? '#FFFFFF' : '#FFFFFF'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14.5 14H20.5"
        stroke={accent}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="20.5" cy="14" r="2.2" fill={accent} />
      <circle cx="7.5" cy="8.5" r="1.4" fill={primary === '#FFFFFF' ? '#9BA3AA' : '#8A939B'} />
      <circle cx="7.5" cy="19.5" r="1.4" fill={primary === '#FFFFFF' ? '#9BA3AA' : '#8A939B'} />
    </svg>
  );
}

export function SignalConvergenceGraphic() {
  return (
    <div className="rounded-xl border border-white/10 bg-[#181B1D] p-5 text-white">
      <div className="mb-3 flex items-center justify-between text-[11px] font-medium tracking-wide text-[#9BA3AA]">
        <span>SIGNAL CONVERGENCE GRAPH</span>
        <span className="font-mono text-[#2EC492]">LIVE DIFF ARCHITECTURE</span>
      </div>
      <svg
        viewBox="0 0 460 156"
        fill="none"
        className="w-full h-auto"
        role="img"
        aria-label="複数の独立した投資家のフォロー行動が有望スタートアップ候補に収束する模式図"
      >
        {/* Left investor nodes */}
        <g>
          <rect x="6" y="12" width="142" height="32" rx="6" fill="#202528" stroke="rgba(255,255,255,0.12)" />
          <circle cx="20" cy="28" r="3.8" fill="#2EC492" />
          <text x="31" y="25" fill="#FFFFFF" fontSize="9.8" fontWeight="600">Seed VC Partner</text>
          <text x="31" y="37" fill="#9BA3AA" fontSize="8.2" fontFamily="IBM Plex Mono, monospace">new_follow · T-14d</text>

          <rect x="6" y="62" width="142" height="32" rx="6" fill="#202528" stroke="rgba(255,255,255,0.12)" />
          <circle cx="20" cy="78" r="3.8" fill="#2EC492" />
          <text x="31" y="75" fill="#FFFFFF" fontSize="9.8" fontWeight="600">Tier1 Principal</text>
          <text x="31" y="87" fill="#9BA3AA" fontSize="8.2" fontFamily="IBM Plex Mono, monospace">new_follow · T-9d</text>

          <rect x="6" y="112" width="142" height="32" rx="6" fill="#202528" stroke="rgba(255,255,255,0.12)" />
          <circle cx="20" cy="128" r="3.8" fill="#8A939B" />
          <text x="31" y="125" fill="#E3E6E8" fontSize="9.8" fontWeight="600">note / GitHub</text>
          <text x="31" y="137" fill="#9BA3AA" fontSize="8.2" fontFamily="IBM Plex Mono, monospace">founding_signal</text>
        </g>

        {/* Converging curves */}
        <path d="M148 28 C196 28, 202 78, 250 78" stroke="#2EC492" strokeWidth="1.6" strokeOpacity="0.85" />
        <path d="M148 78 L250 78" stroke="#2EC492" strokeWidth="1.8" />
        <path d="M148 128 C196 128, 202 78, 250 78" stroke="#9BA3AA" strokeWidth="1.3" strokeDasharray="3 3" />

        {/* Central convergence node */}
        <circle cx="250" cy="78" r="18" fill="#122B24" stroke="#2EC492" strokeWidth="1.5" />
        <text x="250" y="75" textAnchor="middle" fill="#2EC492" fontSize="10" fontWeight="700" fontFamily="IBM Plex Mono, monospace">2社+</text>
        <text x="250" y="86" textAnchor="middle" fill="#C4ECE0" fontSize="7.5">収束検知</text>

        {/* Arrow to dossier card */}
        <path d="M268 78 L302 78" stroke="#2EC492" strokeWidth="1.6" />
        <path d="M297 73.5 L303 78 L297 82.5" stroke="#2EC492" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

        {/* Right candidate dossier card */}
        <rect x="306" y="24" width="148" height="108" rx="8" fill="#131516" stroke="#2EC492" strokeWidth="1.2" strokeOpacity="0.7" />
        <text x="320" y="45" fill="#2EC492" fontSize="8.5" fontWeight="600" fontFamily="IBM Plex Mono, monospace">STARTUP CANDIDATE</text>
        <text x="320" y="63" fill="#FFFFFF" fontSize="11.5" fontWeight="700">構造化ブリーフィング</text>
        <line x1="320" y1="74" x2="440" y2="74" stroke="rgba(255,255,255,0.1)" />
        <text x="320" y="90" fill="#B6BEC4" fontSize="9">・シグナル強度 / テーマ適合</text>
        <text x="320" y="105" fill="#B6BEC4" fontSize="9">・新規差分 vs ベースライン</text>
        <text x="320" y="120" fill="#B6BEC4" fontSize="9">・一次ソース根拠リンク</text>
      </svg>
    </div>
  );
}

export function SourceIconGlyph({
  platform,
  size = 'sm',
}: {
  platform: SourcePlatform;
  size?: 'sm' | 'md';
}) {
  const box = size === 'md' ? 'h-6 w-6 text-[10px]' : 'h-4.5 w-4.5 text-[9px]';
  const label = getPlatformShortLabel(platform);

  if (platform === 'x_api_v2') {
    return (
      <span
        title="X（公式API）"
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded border border-[#D4D9DD] bg-[#131516] font-mono font-semibold text-white`}
      >
        𝕏
      </span>
    );
  }
  if (platform === 'bluesky') {
    return (
      <span
        title="Bluesky"
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded border border-[#C6DAF7] bg-[#EFF5FD] font-mono font-bold text-[#1D5EB8]`}
      >
        BS
      </span>
    );
  }
  if (platform === 'note') {
    return (
      <span
        title="note一次発信"
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded border border-[#BEE3D8] bg-[#EDF7F4] font-mono font-bold text-[#087B65]`}
      >
        nt
      </span>
    );
  }
  if (platform === 'prtimes') {
    return (
      <span
        title="PR TIMES"
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded border border-[#D6DCE0] bg-[#F3F5F7] font-mono font-bold text-[#323B43]`}
      >
        PR
      </span>
    );
  }
  return (
    <span
      title={label}
      className={`inline-flex ${box} shrink-0 items-center justify-center rounded border border-[#D6DCE0] bg-[#F3F5F7] font-mono font-bold text-[#131516]`}
    >
      GH
    </span>
  );
}

export function ConnectionStatusText({
  status,
}: {
  status: ConnectorStatus['status'] | 'paused';
}) {
  const map: Record<
    ConnectorStatus['status'] | 'paused',
    { label: string; dot: string; text: string }
  > = {
    active: { label: '稼働中', dot: 'bg-[#087B65]', text: 'text-[#087B65]' },
    unconnected: { label: '未接続（待機）', dot: 'bg-[#9A580D]', text: 'text-[#9A580D]' },
    awaiting_approval: { label: '承認待ち', dot: 'bg-[#9A580D]', text: 'text-[#9A580D]' },
    rate_limited: { label: 'レート制限中', dot: 'bg-[#9A580D]', text: 'text-[#9A580D]' },
    error: { label: '取得エラー', dot: 'bg-[#B42318]', text: 'text-[#B42318]' },
    paused: { label: '一時停止', dot: 'bg-[#8A939B]', text: 'text-[#525B63]' },
  };
  const cfg = map[status] ?? map.unconnected;

  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${cfg.text}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} />
      <span>{cfg.label}</span>
    </span>
  );
}

export function EntityAvatar({
  name,
  category,
  size = 'md',
}: {
  name: string;
  category: EntityCategory;
  size?: 'sm' | 'md' | 'lg';
}) {
  const clean = (name || '?').replace(/^(株式会社|合同会社|一般社団法人)\s*/u, '').trim();
  const initial = (clean[0] || '?').toUpperCase();

  const palette =
    category === 'startup'
      ? 'bg-[#131516] text-white border-[#131516]'
      : category === 'founder_candidate'
        ? 'bg-[#EBF5F2] text-[#087B65] border-[#BFE2D7]'
        : 'bg-[#F0F2F4] text-[#454E56] border-[#D7DCE0]';

  const dims =
    size === 'sm'
      ? 'h-7 w-7 text-[11px] rounded-md'
      : size === 'lg'
        ? 'h-11 w-11 text-[16px] rounded-lg'
        : 'h-9 w-9 text-[13px] rounded-lg';

  return (
    <div
      className={`inline-flex ${dims} shrink-0 items-center justify-center border font-bold tracking-tight select-none ${palette}`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export function FundingStatusText({ status }: { status: FundingStatus }) {
  const meta = getFundingStatusMeta(status);
  const styleByTone = {
    signal: { dot: 'bg-[#087B65]', text: 'text-[#087B65]' },
    info: { dot: 'bg-[#2458A6]', text: 'text-[#2458A6]' },
    warning: { dot: 'bg-[#9A580D]', text: 'text-[#9A580D]' },
    neutral: { dot: 'bg-[#8A939B]', text: 'text-[#525B63]' },
  }[meta.tone];

  return (
    <span
      title={meta.description}
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap ${styleByTone.text}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${styleByTone.dot}`} />
      <span>{meta.label}</span>
    </span>
  );
}

export function ScoreRing({
  score,
  size = 42,
  label,
  tone = 'signal',
  strokeWidth = 3.2,
  onDark = false,
}: {
  score: number | null;
  size?: number;
  label?: string;
  tone?: 'signal' | 'ink' | 'info';
  strokeWidth?: number;
  onDark?: boolean;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = score === null ? 0 : Math.max(0, Math.min(100, Math.round(score)));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    score === null
      ? onDark
        ? 'rgba(255,255,255,0.22)'
        : '#CBD2D6'
      : tone === 'signal'
        ? clamped >= 65
          ? onDark
            ? '#2EC492'
            : '#087B65'
          : clamped >= 40
            ? '#2458A6'
            : '#6E7780'
        : tone === 'info'
          ? '#2458A6'
          : onDark
            ? '#FFFFFF'
            : '#131516';

  const trackColor = onDark ? 'rgba(255,255,255,0.12)' : '#E7EBEE';

  return (
    <div className="inline-flex flex-col items-center gap-1 shrink-0">
      <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={trackColor}
            strokeWidth={strokeWidth}
            strokeDasharray={score === null ? '3 3' : undefined}
          />
          {score !== null && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              strokeLinecap="round"
            />
          )}
        </svg>
        <span
          className={`absolute font-mono font-semibold tabular-nums ${
            size >= 48 ? 'text-[13px]' : 'text-[11px]'
          } ${
            score === null
              ? onDark
                ? 'text-[#8A939B]'
                : 'text-[#8A939B]'
              : onDark
                ? 'text-white'
                : 'text-[#131516]'
          }`}
        >
          {score === null ? '—' : clamped}
        </span>
      </div>
      {label && (
        <span className={`text-[10px] font-medium whitespace-nowrap ${onDark ? 'text-[#9BA3AA]' : 'text-[#525B63]'}`}>
          {label}
        </span>
      )}
    </div>
  );
}

export function InvestorAvatarStack({
  names,
  orgs,
  maxVisible = 3,
}: {
  names: string[];
  orgs?: string[];
  maxVisible?: number;
}) {
  if (!names || names.length === 0) {
    return <span className="text-[11px] text-[#8A939B]">投資家未紐付</span>;
  }

  const visible = names.slice(0, maxVisible);
  const overflow = names.length - visible.length;
  const tooltip = names
    .map((n, idx) => (orgs?.[idx] ? `${n} (${orgs[idx]})` : n))
    .join(' / ');

  return (
    <div className="inline-flex items-center" title={tooltip}>
      <div className="flex -space-x-1.5">
        {visible.map((name, i) => {
          const initial = (name.trim()[0] || '?').toUpperCase();
          return (
            <span
              key={`${name}-${i}`}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white bg-[#131516] text-[9px] font-semibold text-white"
            >
              {initial}
            </span>
          );
        })}
        {overflow > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-white bg-[#EBF5F2] px-1 font-mono text-[9px] font-bold text-[#087B65]">
            +{overflow}
          </span>
        )}
      </div>
    </div>
  );
}

export interface RatioSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function SegmentedRatioBar({
  segments,
  height = 6,
  onDark = false,
}: {
  segments: RatioSegment[];
  height?: number;
  onDark?: boolean;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);

  return (
    <div
      className={`flex w-full overflow-hidden rounded-full ${
        onDark ? 'bg-white/10' : 'bg-[#EAECEF]'
      }`}
      style={{ height }}
      role="img"
      aria-label={segments.map((s) => `${s.label} ${s.value}`).join(' / ')}
    >
      {total > 0 &&
        segments.map((seg) => {
          if (seg.value <= 0) return null;
          const pct = (seg.value / total) * 100;
          return (
            <div
              key={seg.key}
              title={`${seg.label}: ${seg.value}`}
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
              className="h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full border-r border-black/15 last:border-r-0"
            />
          );
        })}
    </div>
  );
}

export function MiniMetricBar({
  value,
  max = 100,
  tone = 'signal',
}: {
  value: number;
  max?: number;
  tone?: 'signal' | 'ink' | 'muted';
}) {
  const pct = max <= 0 ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  const fill =
    tone === 'signal'
      ? 'bg-[#087B65]'
      : tone === 'ink'
        ? 'bg-[#131516]'
        : 'bg-[#8A939B]';

  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EAECEF]">
      <div className={`h-full rounded-full transition-all duration-300 ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
