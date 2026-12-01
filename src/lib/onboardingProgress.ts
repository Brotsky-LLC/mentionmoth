type SetupQuestion = { active: boolean | number; ignored?: boolean | number };
type SetupRun = { id: string; status: string; completed: number; failed: number };

export function onboardingProgress(questions: SetupQuestion[], models: unknown[], runs: SetupRun[]) {
  const hasQuestions = questions.some((q) => Boolean(q.active) && !q.ignored);
  const hasModels = models.length > 0;
  const report = runs.find((run) => run.status === 'done' && run.completed > run.failed);
  const running = runs.find((run) => run.status === 'running');
  const failed = runs.find((run) => !['pending', 'running'].includes(run.status) && run.failed > 0);
  return { hasQuestions, hasModels, report, running, failed, completed: report ? 5 : 1 + Number(hasQuestions) + Number(hasModels) };
}
