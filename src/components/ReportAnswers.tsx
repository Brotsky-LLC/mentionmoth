import { Markdown } from './Markdown';
import { fmtDate, hostOf } from '../lib/format';
import { answerMeta, answerVerdicts, evidencePages, type ReportAppendix, type Tone } from '../lib/evidence';

export type { ReportAppendix } from '../lib/evidence';

const modelsPerTable = 4; // Keep enough room for real model identifiers on portrait Letter or A4.
const page = 'report-document mt-6 rounded-lg border border-border p-10 max-sm:p-5';
const toneClass: Record<Tone, string> = { hit: 'text-[color:var(--hit)]', miss: 'text-[color:var(--warning)]', neutral: 'text-muted-foreground' };

/** The pages after the report: an answer matrix, then one evidence page per AI answer. */
export function ReportAnswers({ data, brand, site }: { data: ReportAppendix; brand: string; site: string | null }) {
  const { models, questions } = data;
  const pages = evidencePages(data);
  return (
    <>
      <article className={`report-appendix ${page}`} aria-labelledby="report-answer-matrix">
        <h2 id="report-answer-matrix" className="mb-1 text-xl font-semibold">Answer matrix</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Latest successful run per question and assistant, using the default persona.
          {pages.length ? ` The ${pages.length} evidence page${pages.length === 1 ? '' : 's'} that follow show each answer in full.` : ''}
        </p>
        {!models.length || !questions.length ? <p>No active questions or tracked models to show.</p> :
          Array.from({ length: Math.ceil(models.length / modelsPerTable) }, (_, i) => {
            const start = i * modelsPerTable;
            const group = models.slice(start, start + modelsPerTable);
            return (
              <table key={start} className="report-matrix mb-5 w-full table-fixed border-collapse text-xs" aria-label={`Answer matrix, models ${start + 1} to ${start + group.length}`}>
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
        {models.length > 0 && questions.length > 0 && !pages.length && <p>No completed answers in this report.</p>}
      </article>
      {pages.map(({ key, number, question, model, answer: a }) => (
        <article key={key} className={`report-evidence ${page}`} aria-label={`Evidence ${number} of ${pages.length}`} data-testid="evidence-page">
          <header className="mb-4 border-b border-border pb-3">
            <div className="text-xs uppercase tracking-wider text-muted-foreground">
              Evidence {number} of {pages.length} · {brand}
              {site && <> · <a href={site} className="report-site-link normal-case tracking-normal text-[color:var(--primary)] underline">{site}</a></>}
            </div>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">{question}</h2>
            <p className="text-sm text-muted-foreground"><strong className="font-semibold text-foreground">{model.name}</strong>{(() => { const m = answerMeta(a, model, fmtDate); return m ? ` · ${m}` : ''; })()}</p>
          </header>
          <dl className="mb-4 grid grid-cols-3 gap-4 max-sm:grid-cols-1">
            {answerVerdicts(a).map((v) => (
              <div key={v.label}><dt className="text-xs text-muted-foreground">{v.label}</dt><dd className={`text-base font-semibold ${toneClass[v.tone]}`}>{v.value}</dd></div>
            ))}
          </dl>
          {(a.competitors?.length || a.inaccurate) ? (
            <p className="mb-4 text-sm">
              {a.competitors?.length ? <>Also named: {a.competitors.join(', ')}</> : null}
              {a.competitors?.length && a.inaccurate ? ' · ' : null}
              {a.inaccurate ? <span className={toneClass.miss}>Contains an inaccurate claim about {brand}</span> : null}
            </p>
          ) : null}
          <section className="mb-4">
            <h3 className="mb-2 text-sm font-semibold">Full answer</h3>
            {a.content ? <Markdown md={a.content} variant="report" className="report-answer-text" /> : <p className="text-sm">{a.content === '' ? 'The model returned an empty response.' : 'Answer text is unavailable.'}</p>}
          </section>
          <section className="report-citations">
            <h3 className="mb-2 text-sm font-semibold">Citations</h3>
            {a.citations?.length ? (
              <ol className="list-decimal pl-5 text-sm">
                {a.citations.map((c) => (
                  <li key={c.url} className="mb-1">
                    <a href={c.url} target="_blank" rel="noopener noreferrer nofollow">{c.title || hostOf(c.url)}</a>
                    <span className="text-muted-foreground"> · {c.url}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-sm text-muted-foreground">{a.web_search === 0 ? 'No sources: web search was off for this run.' : 'The assistant cited no sources.'}</p>}
          </section>
        </article>
      ))}
    </>
  );
}
