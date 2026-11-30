export type RunModel = { id: string; model_id: string; model: string; persona: string; sample_idx: number };

export function modelChoices(rows: RunModel[]) {
  return Array.from(new Map(rows.map((row) => [row.model_id, row])).values());
}

export function preferredModelAnswer(rows: RunModel[], modelId: string, persona: string, sample: number) {
  const choices = rows.filter((row) => row.model_id === modelId);
  return choices.find((row) => row.persona === persona && row.sample_idx === sample)
    ?? choices.find((row) => row.persona === persona) ?? choices[0];
}
