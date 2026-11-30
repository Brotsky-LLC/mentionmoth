import { fmtDate } from '../lib/format';

type Model = { id: string; name: string };
type Answer = { id: string; content: string | null; resolved_model?: string | null; sample_idx?: number; created_at?: string; run_number?: number | null; web_search?: number };
type Cell = { mentions: number; samples: number; position: number | null; cited: boolean; inaccurate: boolean; competitors: string[]; answers: Answer[] };
export type ReportAppendix = { models: Model[]; questions: { id: string; text: string; cells: (Cell | null)[] }[] };

const modelsPerTable = 4; // Keep enough room for real model identifiers on portrait Letter or A4.

export function ReportAnswers({ data }: { data: ReportAppendix }) {
  const { models, questions } = data;
  return (
    <div className="report-appendix hidden print:block">
      <section aria-labelledby="report-answer-matrix">
        <h2 id="report-answer-matrix">Answer matrix</h2>
        <p>Latest successful run per question and model, using the default persona. All captured samples from each cell are included below.</p>
        {!models.length || !questions.length ? <p>No active questions or tracked models to show.</p> :
          Array.from({ length: Math.ceil(models.length / modelsPerTable) }, (_, i) => {
            const start = i * modelsPerTable;
            const group = models.slice(start, start + modelsPerTable);
            return (
              <table key={start} aria-label={`Answer matrix, models ${start + 1} to ${start + group.length}`}>
                <thead><tr><th scope="col" className="report-question-column">Question</th>{group.map((m) => <th key={m.id} scope="col">{m.name}</th>)}</tr></thead>
                <tbody>{questions.map((q) => (
                  <tr key={q.id}><th scope="row">{q.text}</th>{group.map((m, j) => {
                    const c = q.cells[start + j];
                    return <td key={m.id}>{!c ? 'No answer' : <>
                      {c.mentions ? <strong>Mentioned ({c.mentions}/{c.samples}){c.position ? `, avg. #${c.position.toFixed(1)}` : ''}</strong> :
                        c.competitors.length ? 'Only competitors' : 'Not mentioned'}
                      {c.cited && <><br />Cited</>}
                      {c.inaccurate && <><br />Inaccurate claim</>}
                    </>}</td>;
                  })}</tr>
                ))}</tbody>
              </table>
            );
          })}
      </section>
      <section aria-labelledby="report-full-answers">
        <h2 id="report-full-answers">Full answers</h2>
        {!questions.some((q) => q.cells.some((c) => c?.answers.length)) && <p>No completed answers in this report.</p>}
        {questions.map((q) => q.cells.some((c) => c?.answers.length) && (
          <section key={q.id} className="report-answer-question">
            <h3>{q.text}</h3>
            {q.cells.map((c, i) => c?.answers.map((a) => (
              <section key={a.id} className="report-answer-entry">
                <header>
                  <h4>{models[i].name}</h4>
                  <p>{[
                    a.resolved_model && a.resolved_model !== models[i].name ? a.resolved_model : null,
                    a.run_number != null ? `Run #${a.run_number}` : null,
                    a.sample_idx != null ? `Sample ${a.sample_idx + 1}` : null,
                    a.created_at ? fmtDate(a.created_at) : null,
                    a.web_search != null ? `Web search ${a.web_search ? 'on' : 'off'}` : null,
                  ].filter(Boolean).join(' · ')}</p>
                </header>
                {/* Render verbatim text: no clipped code blocks, or loading external images while printing. */}
                {a.content ? <div className="report-answer-text">{a.content}</div> : <p>{a.content === '' ? 'The model returned an empty response.' : 'Answer text is unavailable.'}</p>}
              </section>
            )))}
          </section>
        ))}
      </section>
    </div>
  );
}
