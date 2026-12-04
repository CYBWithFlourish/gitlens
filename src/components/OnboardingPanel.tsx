import { ArrowLeft, ArrowRight, CheckCircle2, Circle, Clock, Compass, Layers } from 'lucide-react';
import type { OnboardingPath, SubsystemSummary } from '../types/repo';

interface OnboardingPanelProps {
  architectureOverview: string;
  subsystems: SubsystemSummary[];
  onboardingPaths: OnboardingPath[];
  activePathId: string | null;
  activeStepIndex: number;
  completedStepKeys: Set<string>;
  selectedFilePath: string | null;
  aiWarning?: string;
  onSelectPath: (pathId: string) => void;
  onSelectStep: (pathId: string, stepIndex: number, filePath: string, openBreakdown?: boolean) => void;
  onToggleStepComplete: (stepKey: string) => void;
  onFocusFilePath: (filePath: string) => void;
}

export function OnboardingPanel({
  architectureOverview,
  subsystems,
  onboardingPaths,
  activePathId,
  activeStepIndex,
  completedStepKeys,
  selectedFilePath,
  aiWarning,
  onSelectPath,
  onSelectStep,
  onToggleStepComplete,
  onFocusFilePath,
}: OnboardingPanelProps) {
  const activePath =
    onboardingPaths.find((p) => p.id === activePathId) ?? onboardingPaths[0] ?? null;

  const totalSteps = activePath?.steps.length ?? 0;
  const completedCount = activePath
    ? activePath.steps.filter((s) => completedStepKeys.has(`${activePath.id}:${s.stepNumber}`)).length
    : 0;

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 py-5 space-y-6">
      {aiWarning && (
        <div className="border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 rounded-lg text-xs text-amber-200 leading-relaxed">
          {aiWarning}
        </div>
      )}

      {/* Architecture Overview */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Architecture Overview</h2>
          <span className="text-xs text-slate-400 tabular-nums">{subsystems.length} subsystems</span>
        </div>
        <p className="text-[13.5px] leading-relaxed text-slate-300">{architectureOverview}</p>
      </section>

      {/* Core Subsystems */}
      {subsystems.length > 0 && (
        <section className="space-y-3 border-t border-white/10 pt-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <Layers className="h-3.5 w-3.5 text-sky-400" />
            <span>Core Subsystems</span>
          </div>
          <div className="divide-y divide-white/8">
            {subsystems.map((sub) => (
              <div key={sub.name} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                <div className="text-[13px] font-semibold text-slate-100">{sub.name}</div>
                <p className="text-xs text-slate-400 leading-relaxed">{sub.description}</p>
                {sub.keyPaths.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11px] font-mono">
                    {sub.keyPaths.map((kp, i) => (
                      <span key={kp} className="inline-flex items-center gap-2">
                        {i > 0 && <span className="text-slate-600" aria-hidden="true">·</span>}
                        <button
                          type="button"
                          onClick={() => onFocusFilePath(kp)}
                          className={`hover:underline text-left transition-colors ${
                            selectedFilePath === kp ? 'text-sky-300 font-medium' : 'text-sky-400/90 hover:text-sky-300'
                          }`}
                        >
                          {kp}
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Personalized Onboarding Paths */}
      <section className="space-y-4 border-t border-white/10 pt-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">Personalized Onboarding Paths</h2>
          </div>
        </div>

        {onboardingPaths.length === 0 ? (
          <p className="text-xs text-slate-400">
            No onboarding paths available for this repository. Click any node in the graph to inspect its code directly.
          </p>
        ) : (
          <>
            {/* Persona Segmented Selector */}
            <div className="flex flex-wrap gap-1.5 p-1 bg-slate-900/90 border border-white/10 rounded-lg">
              {onboardingPaths.map((path) => {
                const isSelected = activePath?.id === path.id;
                return (
                  <button
                    key={path.id}
                    type="button"
                    onClick={() => onSelectPath(path.id)}
                    className={`flex-1 min-w-[110px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                      isSelected
                        ? 'bg-slate-800 text-amber-300 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {path.persona}
                  </button>
                );
              })}
            </div>

            {activePath && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {activePath.difficulty} <span aria-hidden="true">·</span>{' '}
                      <span className="tabular-nums">{totalSteps} steps</span>
                    </span>
                    <span className="tabular-nums text-slate-300">
                      {completedCount} of {totalSteps} completed
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{activePath.goal}</p>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-amber-400 transition-all duration-200"
                      style={{ width: `${totalSteps > 0 ? (completedCount / totalSteps) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                {/* Ordered Steps */}
                <div className="divide-y divide-white/8 border-t border-white/8">
                  {activePath.steps.map((step, idx) => {
                    const stepKey = `${activePath.id}:${step.stepNumber}`;
                    const isDone = completedStepKeys.has(stepKey);
                    const isActive = idx === activeStepIndex;

                    return (
                      <div
                        key={stepKey}
                        className={`py-3.5 transition-colors ${
                          isActive ? 'bg-amber-500/[0.05] -mx-5 px-5' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            onClick={() => onToggleStepComplete(stepKey)}
                            className="mt-0.5 shrink-0 text-slate-400 hover:text-amber-300 transition-colors"
                            aria-label={isDone ? 'Mark step incomplete' : 'Mark step complete'}
                          >
                            {isDone ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectStep(activePath.id, idx, step.filePath, false)}
                                className="text-left text-[13px] font-semibold text-slate-100 hover:text-amber-300 transition-colors"
                              >
                                <span className="font-mono text-xs text-amber-400 mr-1.5 tabular-nums">
                                  0{step.stepNumber}.
                                </span>
                                {step.title}
                              </button>
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums shrink-0">
                                <Clock className="h-3 w-3" />
                                {step.estimatedMinutes}m
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => onSelectStep(activePath.id, idx, step.filePath, true)}
                              className="block w-full text-left font-mono text-[11.5px] text-sky-400 hover:text-sky-300 hover:underline truncate"
                            >
                              {step.filePath}
                            </button>

                            <p className="text-xs text-slate-300 leading-relaxed">{step.whyRead}</p>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              <span className="text-slate-300 font-medium">Look for:</span>{' '}
                              {step.whatToLookFor}
                            </p>

                            {step.keySymbols.length > 0 && (
                              <div className="text-[11px] font-mono text-slate-400 pt-0.5">
                                {step.keySymbols.join(' · ')}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Guided Tour Navigation */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    disabled={activeStepIndex <= 0}
                    onClick={() => {
                      const prevIdx = Math.max(0, activeStepIndex - 1);
                      const prevStep = activePath.steps[prevIdx];
                      if (prevStep) onSelectStep(activePath.id, prevIdx, prevStep.filePath, false);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 border border-white/10 rounded-md hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Previous
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const current = activePath.steps[activeStepIndex];
                      if (current) onSelectStep(activePath.id, activeStepIndex, current.filePath, true);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap"
                  >
                    Inspect Step File
                  </button>

                  <button
                    type="button"
                    disabled={activeStepIndex >= activePath.steps.length - 1}
                    onClick={() => {
                      const nextIdx = Math.min(activePath.steps.length - 1, activeStepIndex + 1);
                      const nextStep = activePath.steps[nextIdx];
                      if (nextStep) onSelectStep(activePath.id, nextIdx, nextStep.filePath, false);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                  >
                    Next Step
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
