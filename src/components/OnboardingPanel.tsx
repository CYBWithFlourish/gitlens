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
    <div className="flex h-full flex-col overflow-y-auto px-4 sm:px-5 py-5 space-y-6">
      {aiWarning && (
        <div
          role="status"
          className="border border-[var(--color-hairline-strong)] bg-[var(--color-warning-fill)] px-3.5 py-2.5 rounded-[8px] text-xs font-medium text-[var(--color-on-warning)] leading-relaxed"
        >
          {aiWarning}
        </div>
      )}

      {/* Architecture Overview */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[16px] leading-[20px] font-medium tracking-[-0.01em] text-[var(--color-ink-strong)]">
            Architecture overview
          </h2>
          <span className="inline-flex h-5 items-center rounded-[6px] bg-[var(--color-surface-2)] px-2 text-xs font-medium text-[var(--color-ink)] tabular-nums">
            {subsystems.length} subsystems
          </span>
        </div>
        <p className="text-[14px] leading-[20px] text-[var(--color-ink)]">{architectureOverview}</p>
      </section>

      {/* Core Subsystems */}
      {subsystems.length > 0 && (
        <section className="space-y-3 border-t border-[var(--color-hairline)] pt-5">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--color-ink-subtle)]">
            <Layers className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
            <span>Core subsystems</span>
          </div>
          <div className="divide-y divide-[var(--color-hairline)]">
            {subsystems.map((sub) => (
              <div key={sub.name} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                <div className="text-[13px] leading-[16px] font-medium text-[var(--color-ink-strong)]">
                  {sub.name}
                </div>
                <p className="text-[13px] leading-[18px] text-[var(--color-ink-subtle)]">
                  {sub.description}
                </p>
                {sub.keyPaths.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs font-mono">
                    {sub.keyPaths.map((kp, i) => (
                      <span key={kp} className="inline-flex items-center gap-2">
                        {i > 0 && (
                          <span className="text-[var(--color-hairline-strong)]" aria-hidden="true">
                            ·
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onFocusFilePath(kp)}
                          className={`ui-surface-link text-left hover:underline ${
                            selectedFilePath === kp
                              ? 'text-[var(--color-primary-hover)] font-semibold'
                              : 'text-[var(--color-link)]'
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
      <section className="space-y-4 border-t border-[var(--color-hairline)] pt-5">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
          <h2 className="text-[16px] leading-[20px] font-medium tracking-[-0.01em] text-[var(--color-ink-strong)]">
            Personalized onboarding paths
          </h2>
        </div>

        {onboardingPaths.length === 0 ? (
          <p className="text-[14px] leading-[20px] text-[var(--color-ink-subtle)]">
            No onboarding paths available for this repository. Select any node in the graph to inspect its source directly.
          </p>
        ) : (
          <>
            {/* Persona Segmented Selector */}
            <div
              role="tablist"
              aria-label="Onboarding persona paths"
              className="flex flex-wrap gap-1 p-1 bg-[var(--color-surface-2)] border border-[var(--color-hairline)] rounded-[10px]"
            >
              {onboardingPaths.map((path) => {
                const isSelected = activePath?.id === path.id;
                return (
                  <button
                    key={path.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onSelectPath(path.id)}
                    className={`ui-control flex-1 min-w-[110px] h-9 sm:h-8 px-2.5 text-[13px] font-medium rounded-[8px] whitespace-nowrap truncate ${
                      isSelected
                        ? 'bg-[var(--color-canvas)] text-[var(--color-ink-strong)] shadow-[var(--shadow-ring)]'
                        : 'text-[var(--color-ink-subtle)] hover:text-[var(--color-ink-strong)]'
                    }`}
                  >
                    {path.persona}
                  </button>
                );
              })}
            </div>

            {activePath && (
              <div className="space-y-4">
                <div className="space-y-2 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-3.5">
                  <div className="flex items-center justify-between text-xs text-[var(--color-ink-subtle)]">
                    <span className="font-medium">
                      {activePath.difficulty} <span aria-hidden="true">·</span>{' '}
                      <span className="tabular-nums">{totalSteps} steps</span>
                    </span>
                    <span className="tabular-nums font-medium text-[var(--color-ink-strong)]">
                      {completedCount} of {totalSteps} completed
                    </span>
                  </div>
                  <p className="text-[13px] leading-[18px] text-[var(--color-ink)]">{activePath.goal}</p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-2)]">
                    <div
                      className="h-full bg-[var(--color-primary)] transition-[width] duration-200 ease-out"
                      style={{ width: `${totalSteps > 0 ? (completedCount / totalSteps) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                {/* Ordered Steps */}
                <div className="divide-y divide-[var(--color-hairline)] border-t border-[var(--color-hairline)]">
                  {activePath.steps.map((step, idx) => {
                    const stepKey = `${activePath.id}:${step.stepNumber}`;
                    const isDone = completedStepKeys.has(stepKey);
                    const isActive = idx === activeStepIndex;

                    return (
                      <div
                        key={stepKey}
                        className={`py-3.5 transition-colors duration-150 ${
                          isActive ? 'bg-[var(--color-surface-2)] -mx-4 sm:-mx-5 px-4 sm:px-5' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            onClick={() => onToggleStepComplete(stepKey)}
                            className="ui-control flex h-7 w-7 -ml-1 items-center justify-center rounded-[8px] text-[var(--color-ink-subtle)] hover:bg-[var(--color-surface)] hover:text-[var(--color-primary)] shrink-0"
                            aria-label={isDone ? `Mark step ${step.stepNumber} incomplete` : `Mark step ${step.stepNumber} complete`}
                          >
                            {isDone ? (
                              <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" strokeWidth={2} />
                            ) : (
                              <Circle className="h-4 w-4" strokeWidth={1.75} />
                            )}
                          </button>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectStep(activePath.id, idx, step.filePath, false)}
                                className="text-left text-[13px] leading-[18px] font-medium text-[var(--color-ink-strong)] hover:text-[var(--color-primary)] transition-colors duration-150"
                              >
                                <span className="font-mono text-xs text-[var(--color-primary)] mr-1.5 tabular-nums">
                                  0{step.stepNumber}.
                                </span>
                                {step.title}
                              </button>
                              <span className="inline-flex h-5 items-center gap-1 rounded-[6px] bg-[var(--color-surface-2)] px-1.5 text-xs text-[var(--color-ink-subtle)] tabular-nums shrink-0">
                                <Clock className="h-3 w-3" strokeWidth={1.75} />
                                {step.estimatedMinutes}m
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => onSelectStep(activePath.id, idx, step.filePath, true)}
                              className="block w-full text-left font-mono text-xs text-[var(--color-link)] hover:underline truncate"
                            >
                              {step.filePath}
                            </button>

                            <p className="text-[13px] leading-[18px] text-[var(--color-ink)]">{step.whyRead}</p>
                            <p className="text-xs leading-[16px] text-[var(--color-ink-subtle)]">
                              <span className="text-[var(--color-ink-strong)] font-medium">Look for:</span>{' '}
                              {step.whatToLookFor}
                            </p>

                            {step.keySymbols.length > 0 && (
                              <div className="text-xs font-mono text-[var(--color-ink-subtle)] pt-0.5 truncate">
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
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--color-hairline)]">
                  <button
                    type="button"
                    disabled={activeStepIndex <= 0}
                    onClick={() => {
                      const prevIdx = Math.max(0, activeStepIndex - 1);
                      const prevStep = activePath.steps[prevIdx];
                      if (prevStep) onSelectStep(activePath.id, prevIdx, prevStep.filePath, false);
                    }}
                    className="ui-control flex h-10 sm:h-8 items-center gap-1.5 px-3 text-[13px] font-medium text-[var(--color-ink-strong)] bg-[var(--color-canvas)] border border-[var(--color-hairline-strong)] rounded-[10px] hover:bg-[var(--color-surface-2)] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap"
                  >
                    <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
                    Previous
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const current = activePath.steps[activeStepIndex];
                      if (current) onSelectStep(activePath.id, activeStepIndex, current.filePath, true);
                    }}
                    className="ui-control flex h-10 sm:h-8 items-center px-3 text-[13px] font-medium text-[var(--color-link)] hover:bg-[var(--color-surface-2)] rounded-[10px] whitespace-nowrap"
                  >
                    Inspect file
                  </button>

                  <button
                    type="button"
                    disabled={activeStepIndex >= activePath.steps.length - 1}
                    onClick={() => {
                      const nextIdx = Math.min(activePath.steps.length - 1, activeStepIndex + 1);
                      const nextStep = activePath.steps[nextIdx];
                      if (nextStep) onSelectStep(activePath.id, nextIdx, nextStep.filePath, false);
                    }}
                    className="ui-control flex h-10 sm:h-8 items-center gap-1.5 px-3 text-[13px] font-medium bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-[10px] hover:bg-[var(--color-primary-hover)] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap"
                  >
                    Next step
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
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
