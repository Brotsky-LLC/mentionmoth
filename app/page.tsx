import Link from 'next/link';
import { MothLogo, MothMark } from '../src/components/MothLogo';
import { Reveal } from './_home/Reveal';
import './_home/home.css';

const EARLY_ACCESS = 'mailto:hello@mentionmoth.com?subject=MentionMoth%20early%20access';

const MODELS = ['GPT', 'Claude', 'Gemini', 'Grok', 'Perplexity'] as const;
type Mark = 'c' | 'r' | 'm' | 'n';
const MARK_LABEL: Record<Mark, string> = { c: 'Cited', r: 'Recommended', m: 'Mentioned', n: 'Not mentioned' };
const LEDGER: [string, Mark[]][] = [
  ['Best tool for PRs across many repos?', ['r', 'r', 'm', 'n', 'c']],
  ['Lanternly vs Quayside?', ['r', 'm', 'r', 'm', 'c']],
  ['How do I review PRs written by agents?', ['n', 'm', 'n', 'n', 'm']],
  ['Cheapest CI runners for GitHub?', ['n', 'n', 'n', 'n', 'n']],
];

const STEPS: { title: string; body: string; field?: boolean }[] = [
  { title: 'Create your organization', body: 'Invite your team, then paste your OpenRouter API key. Every model call uses your key, so you see the exact cost of each answer.' },
  { title: 'Type your domain', body: 'MentionMoth reads your homepage and drafts your brand names, competitors and product facts. Fix anything it got wrong.', field: true },
  { title: 'Add the questions buyers ask', body: 'Start with your own, or accept suggestions based on your category. Tag them by stage, like discovery or comparison.' },
  { title: 'Run them across models', body: 'Pick the models to track, with or without web search, and set a weekly schedule and a budget cap.' },
  { title: 'Read the gaps, then act', body: 'See which questions never surface you, which sites the models cite instead, and get a prioritized action plan with briefs for the pages to write.' },
];

export default function Home() {
  return (
    <div className="mm-site">
      <a className="skip" href="#main">Skip to content</a>

      <header className="hero" id="top">
        <nav className="nav wrap" aria-label="Main">
          <Link href="/" className="nav-logo mm-flap-host" aria-label="MentionMoth home"><MothLogo tone="dark" height={40} title={null} /></Link>
          <ul className="nav-links">
            <li><a href="#measures">What it measures</a></li>
            <li><a href="#setup">Getting started</a></li>
            <li><a href="#key">Your key</a></li>
          </ul>
          <a className="btn btn-ghost" href={EARLY_ACCESS}>Get early access</a>
        </nav>

        <div className="wrap hero-grid">
          <Reveal className="hero-copy">
            <h1>
              <span className="t-stagger-line t-stagger-line--1">Know when AI</span>
              <span className="t-stagger-line t-stagger-line--2 hero-second">recommends you.</span>
            </h1>
            <p className="lede t-stagger-line t-stagger-line--3">Buyers now ask AI assistants which tool to use. MentionMoth asks those questions for you, across the models people use, and shows when the answer names your brand, recommends it, or cites your site.</p>
            <div className="hero-ctas t-stagger-line t-stagger-line--4">
              <a className="btn btn-primary" href={EARLY_ACCESS}>Get early access</a>
              <a className="btn btn-quiet" href="#setup">See how setup works</a>
            </div>
          </Reveal>

          <figure className="specimen" aria-label="Example: an AI answer, scored by MentionMoth">
            <div className="specimen-q">
              <span className="who">Buyer asks</span>
              <p>What&apos;s the best way to manage pull requests across a lot of repos?</p>
            </div>
            <Reveal className="specimen-a">
              <span className="who">Model answers</span>
              <p className="line t-stagger-line t-stagger-line--1">A few tools are built for this. <strong>Quayside</strong> gives large teams a merge queue with strict policies.</p>
              <p className="line t-stagger-line t-stagger-line--2"><mark className="mention"><strong>Lanternly</strong></mark> puts every open PR from every repo in one view, and is a good fit if agents open many of them.</p>
              <p className="line t-stagger-line t-stagger-line--3">For simple setups, your code host&apos;s built-in queue may be enough.</p>
              <p className="line source t-stagger-line t-stagger-line--4">Source: lanternly.dev/compare</p>
            </Reveal>
            <figcaption className="tally">
              <span className="tally-brand"><MothMark tone="dark" size={22} title={null} flap={false} /> Lanternly in this answer</span>
              <ul>
                <li className="yes">Mentioned <span>2nd of 3</span></li>
                <li className="yes">Recommended</li>
                <li className="yes">Site cited</li>
              </ul>
            </figcaption>
          </figure>
        </div>
        <p className="wrap example-note">Example answer with fictional brands.</p>
      </header>

      <main id="main">
        <section className="section" id="measures" aria-labelledby="measures-h">
          <div className="wrap two-col">
            <div>
              <h2 id="measures-h">One question, every model, every week.</h2>
              <p>Each answer is read and scored the same way, so you can compare models and watch the trend instead of guessing from one chat.</p>
              <dl className="defs">
                <div><dt>Mentioned</dt><dd>The answer names your brand, under any of its spellings or domains.</dd></div>
                <div><dt>Recommended</dt><dd>It tells the reader to use or consider you, and where you rank against the others it names.</dd></div>
                <div><dt>Cited</dt><dd>It links to a page on your site as a source.</dd></div>
              </dl>
            </div>

            <figure className="ledger" aria-label="Example ledger of questions by model">
              <table>
                <caption>Example data for a fictional brand</caption>
                <thead>
                  <tr><th scope="col">Question</th>{MODELS.map((m) => <th scope="col" key={m}>{m}</th>)}</tr>
                </thead>
                <tbody>
                  {LEDGER.map(([q, marks]) => (
                    <tr key={q}>
                      <th scope="row">{q}</th>
                      {marks.map((k, i) => <td key={i}><i className={k} title={MARK_LABEL[k]}>{MARK_LABEL[k]}</i></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              <figcaption>
                {(['c', 'r', 'm', 'n'] as Mark[]).map((k) => <span key={k}><i className={k} /> {MARK_LABEL[k]}</span>)}
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="section section-tint" id="setup" aria-labelledby="setup-h">
          <div className="wrap">
            <h2 id="setup-h">Set up in about ten minutes.</h2>
            <p className="section-lede">You need your website and an OpenRouter key. Everything else, MentionMoth drafts for you to check.</p>
            <ol className="steps">
              {STEPS.map((s) => (
                <li key={s.title}>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                  {s.field && <div className="mini-field" aria-hidden="true"><span>lanternly.dev</span><b>Auto-fill</b></div>}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section" aria-labelledby="reports-h">
          <div className="wrap two-col reports">
            <h2 id="reports-h">What you get from each run.</h2>
            <div className="report-lists">
              <div>
                <h3>See where you stand</h3>
                <ul>
                  <li>Visibility by model, question and tag</li>
                  <li>Gaps: questions where competitors appear and you don&apos;t</li>
                  <li>Citations: the exact pages models rely on</li>
                  <li>How each model describes you, and claims that contradict your facts</li>
                  <li>Changes between runs, with the model version behind every answer</li>
                </ul>
              </div>
              <div>
                <h3>Decide what to do</h3>
                <ul>
                  <li>An action plan you can assign, track and annotate</li>
                  <li>Content briefs for the pages most likely to change an answer</li>
                  <li>Outreach targets from the sites cited without you</li>
                  <li>Alerts when visibility drops or a new competitor shows up</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="section section-ink" id="key" aria-labelledby="key-h">
          <div className="wrap two-col">
            <h2 id="key-h">Your key, your costs.</h2>
            <div>
              <p>MentionMoth runs every question through OpenRouter with your own API key. You pay OpenRouter directly for the tokens you use, and every run shows its cost before and after it runs.</p>
              <p>Every number in a report shows the model, the question set and the date range it came from, so a result can always be traced back to the answers behind it.</p>
            </div>
          </div>
        </section>

        <section className="section cta" aria-labelledby="cta-h">
          <div className="wrap cta-inner">
            <a href={EARLY_ACCESS} className="cta-badge mm-flap-host" aria-label="Get early access"><MothMark tone="mono-dark" size={44} title={null} /></a>
            <h2 id="cta-h">See which questions surface your brand.</h2>
            <p>MentionMoth is opening to teams in early access.</p>
            <a className="btn btn-primary" href={EARLY_ACCESS}>Get early access</a>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <span className="mm-flap-host"><MothLogo tone="dark" height={30} title="MentionMoth" flap={false} /></span>
          <p>Know when AI recommends you.</p>
          <p className="small">© 2026 Brotsky, LLC</p>
        </div>
      </footer>
    </div>
  );
}
