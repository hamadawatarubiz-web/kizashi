import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Compass,
  FileBarChart2,
  HelpCircle,
  KanbanSquare,
  Search,
  Settings,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { Candidate } from '../types';
import { getEntityCategoryLabel } from '../lib/displayFormat';
import { EntityAvatar, ScoreRing } from './VisualPrimitives';

export type WorkspaceNavTarget =
  | 'discovery'
  | 'pipeline'
  | 'investors'
  | 'reports'
  | 'thesis'
  | 'data_status'
  | 'account';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  candidates: Candidate[];
  onSelectCandidate: (candidateId: number) => void;
  onNavigate: (view: WorkspaceNavTarget) => void;
  onQuickFilter: (preset: 'all' | 'startup' | 'unread' | 'thesis') => void;
  onToggleGuide: () => void;
}

interface PaletteItem {
  id: string;
  group: '候補へ移動' | '画面を切替' | 'クイック操作';
  label: string;
  sublabel?: string;
  candidate?: Candidate;
  icon?: typeof Compass;
  action: () => void;
}

export function CommandPalette({
  open,
  onClose,
  candidates,
  onSelectCandidate,
  onNavigate,
  onQuickFilter,
  onToggleGuide,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    // 1. Live candidates
    const matchingCandidates = candidates
      .filter((c) => {
        if (!q) return true;
        const hay = `${c.name} ${c.summary} ${c.sectors.join(' ')} ${c.investor_names.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, q ? 6 : 4);

    for (const c of matchingCandidates) {
      list.push({
        id: `cand-${c.id}`,
        group: '候補へ移動',
        label: c.name,
        sublabel: `${getEntityCategoryLabel(c.entity_category)}${c.sectors[0] ? ` · ${c.sectors[0]}` : ''}`,
        candidate: c,
        action: () => {
          onSelectCandidate(c.id);
          onClose();
        },
      });
    }

    // 2. Navigation views
    const views: Array<{ id: WorkspaceNavTarget; label: string; sub: string; icon: typeof Compass }> = [
      { id: 'discovery', label: 'ディスカバリー', sub: '注目候補と根拠ブリーフィング', icon: Compass },
      { id: 'pipeline', label: 'マイパイプライン', sub: '5段階の案件進捗ボード', icon: KanbanSquare },
      { id: 'investors', label: 'ウォッチ投資家', sub: '監視対象のVC・エンジェル管理', icon: Users },
      { id: 'reports', label: 'ダイジェスト', sub: '期間別の注目ハイライト集計', icon: FileBarChart2 },
      { id: 'thesis', label: '投資テーマ設定', sub: '適合度スコアの配点・領域調整', icon: SlidersHorizontal },
      { id: 'data_status', label: 'データ接続状況', sub: '公開ソース稼働状況と手動同期', icon: Activity },
      { id: 'account', label: 'プラン・アカウント', sub: '契約プラン・組織設定・相談', icon: Settings },
    ];

    for (const v of views) {
      if (!q || `${v.label} ${v.sub}`.toLowerCase().includes(q)) {
        list.push({
          id: `nav-${v.id}`,
          group: '画面を切替',
          label: v.label,
          sublabel: v.sub,
          icon: v.icon,
          action: () => {
            onNavigate(v.id);
            onClose();
          },
        });
      }
    }

    // 3. Quick actions
    const actions: Array<{ id: string; label: string; sub: string; icon: typeof Compass; run: () => void }> = [
      {
        id: 'act-startup',
        label: 'スタートアップのみ絞り込む',
        sub: '法人・プロダクト単位の候補だけ表示',
        icon: Compass,
        run: () => onQuickFilter('startup'),
      },
      {
        id: 'act-unread',
        label: '未確認の候補のみ表示',
        sub: 'まだ見ていない新着シグナルを抽出',
        icon: Compass,
        run: () => onQuickFilter('unread'),
      },
      {
        id: 'act-thesis',
        label: '投資テーマ適合で絞り込む',
        sub: '設定した領域・キーワードに合う候補を表示',
        icon: SlidersHorizontal,
        run: () => onQuickFilter('thesis'),
      },
      {
        id: 'act-guide',
        label: '3ステップ操作ガイドを表示 / 非表示',
        sub: '使い方の手順バーを切り替える',
        icon: HelpCircle,
        run: () => onToggleGuide(),
      },
    ];

    for (const a of actions) {
      if (!q || `${a.label} ${a.sub}`.toLowerCase().includes(q)) {
        list.push({
          id: a.id,
          group: 'クイック操作',
          label: a.label,
          sublabel: a.sub,
          icon: a.icon,
          action: () => {
            a.run();
            onClose();
          },
        });
      }
    }

    return list;
  }, [candidates, query, onSelectCandidate, onNavigate, onQuickFilter, onToggleGuide, onClose]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && items[activeIdx]) {
        e.preventDefault();
        items[activeIdx].action();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, activeIdx, onClose]);

  if (!open) return null;

  const groups: Array<PaletteItem['group']> = ['候補へ移動', '画面を切替', 'クイック操作'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0D1113]/55 px-4 pt-[12vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="クイック検索・移動"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-[#DFE3E6] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#ECEFF1] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#6F7880]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="候補名・画面名・操作を検索..."
            className="w-full bg-transparent text-[14px] text-[#131516] placeholder-[#8A939B] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6F7880] hover:bg-[#F2F4F6] hover:text-[#131516]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[#6F7880]">
              一致する候補やメニューがありません。
            </div>
          ) : (
            groups.map((grp) => {
              const groupItems = items.filter((it) => it.group === grp);
              if (groupItems.length === 0) return null;
              return (
                <div key={grp} className="mb-1.5">
                  <div className="px-4 py-1.5 text-[11px] font-semibold text-[#7A838B]">{grp}</div>
                  {groupItems.map((it) => {
                    const globalIdx = items.indexOf(it);
                    const active = globalIdx === activeIdx;
                    const Icon = it.icon;
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onMouseEnter={() => setActiveIdx(globalIdx)}
                        onClick={it.action}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left transition-colors ${
                          active ? 'bg-[#F0F7F5] text-[#131516]' : 'text-[#323B43] hover:bg-[#F7F8F9]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {it.candidate ? (
                            <EntityAvatar
                              name={it.candidate.name}
                              category={it.candidate.entity_category}
                              size="sm"
                            />
                          ) : Icon ? (
                            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E5E9EC] bg-white text-[#525B63]">
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                          ) : null}
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-[#131516]">
                              {it.label}
                            </div>
                            {it.sublabel && (
                              <div className="truncate text-[11px] text-[#6F7880]">{it.sublabel}</div>
                            )}
                          </div>
                        </div>

                        {it.candidate ? (
                          <ScoreRing score={it.candidate.signal_strength} size={30} strokeWidth={2.6} />
                        ) : (
                          <ArrowRight
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active ? 'text-[#087B65]' : 'text-[#C2C8CD]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#ECEFF1] bg-[#FAFBFB] px-4 py-2 text-[11px] text-[#6F7880]">
          <div className="flex items-center gap-3">
            <span>↑↓ 移動</span>
            <span>Enter 決定</span>
            <span>Esc 閉じる</span>
          </div>
          <span className="font-mono">⌘K</span>
        </div>
      </div>
    </div>
  );
}
