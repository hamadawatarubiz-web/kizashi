import React from 'react';
import { ArrowRight, Check, X } from 'lucide-react';

interface WorkflowGuideBarProps {
  hasSelectedCandidate: boolean;
  pipelineCount: number;
  onboardingCompleted: boolean;
  onSelectFirstCandidate: () => void;
  onGoToPipeline: () => void;
  onOpenOnboarding: () => void;
  onDismiss: () => void;
}

export function WorkflowGuideBar({
  hasSelectedCandidate,
  pipelineCount,
  onboardingCompleted,
  onSelectFirstCandidate,
  onGoToPipeline,
  onOpenOnboarding,
  onDismiss,
}: WorkflowGuideBarProps) {
  const steps = [
    {
      num: '01',
      title: '兆しを高速トリアージ',
      desc: '行クリックまたは J/K で精査し、Sで要調査保存・Xで見送りして朝5分で整理',
      done: hasSelectedCandidate,
      actionLabel: hasSelectedCandidate ? '選択中' : '先頭を見る',
      onClick: onSelectFirstCandidate,
    },
    {
      num: '02',
      title: '社内共有・温紹介へ',
      desc: '詳細パネルから1クリックでICブリーフを共有し、直接DM・投資家経由の紹介文面を作成',
      done: pipelineCount > 0,
      actionLabel: pipelineCount > 0 ? `進行中 ${pipelineCount}件` : 'パイプラインへ',
      onClick: onGoToPipeline,
    },
    {
      num: '03',
      title: '3ステップ・パーソナライズ',
      desc: '立場・重点領域・お手本投資家を選ぶと、あなた向け注目TOP3を即座に抽出',
      done: onboardingCompleted,
      actionLabel: '30秒で設定する',
      onClick: onOpenOnboarding,
    },
  ];

  return (
    <section
      aria-label="KIZASHIの使い方ガイド"
      className="overflow-hidden rounded-xl border border-[#DFE3E6] bg-white"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF1] bg-[#FAFBFB] px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[12.5px] font-bold text-[#131516]">基本の3ステップ</span>
          <span className="hidden text-[12px] text-[#6F7880] sm:inline">
            右上の「使い方」からいつでも開閉できます
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="操作ガイドを閉じる"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6F7880] transition-colors hover:bg-[#EAECEF] hover:text-[#131516]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 divide-y divide-[#ECEFF1] md:grid-cols-3 md:divide-x md:divide-y-0">
        {steps.map((step) => (
          <button
            key={step.num}
            type="button"
            onClick={step.onClick}
            className={`group flex flex-col justify-between px-5 py-4 text-left transition-colors ${
              step.done ? 'bg-[#F5FAF8] hover:bg-[#ECF6F3]' : 'bg-white hover:bg-[#FAFBFB]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-bold ${
                    step.done ? 'bg-[#087B65] text-white' : 'bg-[#131516] text-white'
                  }`}
                >
                  {step.done ? <Check className="h-3 w-3" /> : step.num}
                </span>
                <span className="text-[13.5px] font-bold text-[#131516]">{step.title}</span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#087B65] group-hover:underline">
                <span>{step.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-[#525B63]">{step.desc}</p>
          </button>
        ))}
      </div>
    </section>
  );
}
