import React from 'react';
import { Check, Lock, ArrowRight } from 'lucide-react';
import type { JourneyStage, StageId } from '../types';

interface JourneyRailProps {
  journey: JourneyStage[];
  activeStage: StageId;
  onSelectStage: (stage: StageId) => void;
}

export const JourneyRail: React.FC<JourneyRailProps> = ({
  journey,
  activeStage,
  onSelectStage,
}) => {
  const groups = [
    'Foundation & Resume Gate',
    'Skill Gaps & Preparation',
    'Interview & Improvement Loop',
  ];

  const doneCount = journey.filter((j) => j.status === 'done').length;
  const pct = Math.round((doneCount / 12) * 100);

  return (
    <aside className="w-full lg:w-[272px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white">
      <div className="p-5 space-y-5">
        <div className="space-y-2.5 border-b border-slate-100 pb-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              12-Stage Progression
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {doneCount} / 12
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall 12-stage journey completion"
          >
            <div
              className="h-full rounded-full bg-blue-700 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="space-y-5">
          {groups.map((group) => {
            const items = journey.filter((j) => j.group === group);
            return (
              <div key={group} className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {group}
                </div>
                <ul className="space-y-1">
                  {items.map((item) => {
                    const isLocked = item.status === 'locked';
                    const isDone = item.status === 'done';
                    const isActive = activeStage === item.stage;
                    const isGate = item.stage === 'S5';

                    return (
                      <li key={item.stage}>
                        <button
                          type="button"
                          onClick={() => onSelectStage(item.stage)}
                          className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-blue-700 ${
                            isActive
                              ? 'bg-blue-50 text-blue-900 font-semibold border border-blue-200'
                              : isLocked
                              ? 'border border-transparent text-slate-400 hover:bg-slate-50'
                              : 'border border-transparent text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                isActive ? 'text-blue-700 font-semibold' : 'text-slate-500'
                              }`}
                            >
                              {item.stage}
                            </span>
                            <span className="truncate">{item.name}</span>
                            {isGate && (
                              <span className="font-mono text-[10px] text-amber-700 shrink-0">
                                Gate
                              </span>
                            )}
                          </span>
                          <span className="shrink-0">
                            {isDone ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Completed" />
                            ) : isLocked ? (
                              <Lock className="h-3.5 w-3.5 text-slate-400" aria-label="Locked" />
                            ) : (
                              <ArrowRight className="h-3.5 w-3.5 text-blue-700" aria-label="Available" />
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>

        <div className="border-t border-slate-100 pt-3 text-[11px] text-slate-500 leading-relaxed">
          Stage S5 is a hard evidence gate: reach 70/100 with zero open blockers before skill-gap or interview rooms unlock.
        </div>
      </div>
    </aside>
  );
};
