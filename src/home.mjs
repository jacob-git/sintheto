const arrow = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const mark = '<svg width="37" height="37" viewBox="0 0 40 40" fill="none" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#123329"/><path d="m9 16 11-6 11 6-11 6-11-6Z" stroke="#D9F89C" stroke-width="1.55" stroke-linejoin="round"/><path d="m10 22 10 5.5L30 22m-20 5 10 5.5L30 27" stroke="#D9F89C" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const icons = {
  content: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M4 9h16M8 14h7"/>',
  workflow: '<path d="M5 4.5v15M5 8h7m-7 8h7"/><rect x="12" y="5" width="7.5" height="6" rx="1.3"/><rect x="12" y="13" width="7.5" height="6" rx="1.3"/>',
  pages: '<rect x="5" y="9" width="13" height="11" rx="2"/><path d="M8 9V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v9"/>',
  data: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M4 14.5h16M10 10v9"/>'
};
const iconsvg = kind => '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">' + icons[kind] + '</svg>';

function categorize(app) {
  if (app.entities?.length) return { label: 'Data app', kind: 'data' };
  if (app.pages?.length) return { label: 'Multi-page app', kind: 'pages' };
  if (app.blocks?.some(block => block.type === 'workflow')) return { label: 'Workflow', kind: 'workflow' };
  return { label: 'Content site', kind: 'content' };
}

const code = [
  '<span class="syn-punctuation">{</span>',
  '  <span class="syn-key">"version"</span>: <span class="syn-number">1</span>,',
  '  <span class="syn-key">"id"</span>: <span class="syn-string">"welcome"</span>,',
  '  <span class="syn-key">"title"</span>: <span class="syn-string">"Welcome"</span>,',
  '  <span class="syn-key">"blocks"</span>: [{',
  '    <span class="syn-key">"type"</span>: <span class="syn-string">"text"</span>,',
  '    <span class="syn-key">"heading"</span>: <span class="syn-string">"Hello."</span>,',
  '    <span class="syn-key">"body"</span>: <span class="syn-string">"Made with Sintheto."</span>',
  '  }]',
  '<span class="syn-punctuation">}</span>'
].join('\n');

const spotlights = [
  { id: 'northline', kind: 'spend', category: 'Procurement', cta: 'Open Northline',
    summary: 'Route a purchase by amount, make a decision, and watch approved spend update.',
    steps: ['Intake', 'Review', 'Register'] },
  { id: 'hospital-facilities', kind: 'facilities', category: 'Equipment operations', cta: 'Open Facilities Desk',
    summary: 'Report a fault and see the equipment board update from the same work order, without syncing a second status field.',
    steps: ['Find asset', 'Report fault', 'Record return'] }
];

export function homeContent({ apps, errors }, escape) {
  const count = apps.size;
  const featured = spotlights.filter(({ id }) => apps.has(id));
  const featureCards = featured.map(({ id, kind, category, cta, summary, steps }) =>
    '<article class="featured-app featured-' + kind + '"><div class="featured-copy"><p class="eyebrow">FLAGSHIP · ' +
    category + '</p><h3>' + escape(apps.get(id).title) + '</h3><p>' + summary + '</p></div>' +
    '<ol class="featured-proof" aria-label="Workflow steps">' + steps.map((step, i) =>
      '<li><span aria-hidden="true">0' + (i + 1) + '</span>' + step + '</li>').join('') +
    '</ol><a href="/' + id + '">' + cta + ' ' + arrow + '</a></article>').join('');
  const cards = [...apps.values()].filter(app => !featured.some(({ id }) => id === app.id)).map(app => {
    const { label, kind } = categorize(app);
    return '<li><a class="app-card" href="/' + escape(app.id) + '"><span class="card-top"><span class="card-icon card-' + kind + '">' +
      iconsvg(kind) + '</span><span class="card-type">' + label + '</span></span><span class="card-title">' +
      escape(app.title) + '</span><span class="card-base"><code>/' + escape(app.id) +
      '</code><span class="card-arrow">' + arrow + '</span></span></a></li>';
  }).join('');
  const warnings = errors.length ?
    '<details class="home-warning"><summary>Skipped definitions <span class="warning-count">' + errors.length +
      '</span></summary><p>Valid apps are still available. Fix the following definitions and refresh.</p><pre>' +
      escape(errors.join('\n')) + '</pre></details>' : '';
  return `
    <a class="skip-link" href="#apps">Skip to apps</a>
    <header class="home-header">
      <a class="brand" href="/" aria-label="Sintheto home">${mark}<span>Sintheto</span></a>
      <nav aria-label="Workspace"><a href="#apps">Apps</a><a href="#how-it-works">How it works</a></nav>
      <span class="runtime-badge"><span></span>Local runtime</span>
    </header>
    <main class="home-shell">
      <section class="home-hero" aria-labelledby="home-title">
        <div class="hero-copy">
          <p class="eyebrow"><span></span> THE DECLARATIVE APP RUNTIME</p>
          <h1 id="home-title">The blueprint<br>is the <em>app.</em></h1>
          <p class="hero-summary">Describe an app in JSON. Compose pages, data, and workflows from reusable capabilities. Run it as-is, without a codebase for every app.</p>
          <div class="hero-actions"><a class="primary-action" href="${featured.length === 1 ? '/' + featured[0].id : '#apps'}">${featured.length > 1 ? 'Explore flagship demos' : featured.length ? 'Open the flagship demo' : 'Explore your apps'} ${arrow}</a><a class="secondary-action" href="#how-it-works">See how it works</a></div>
        </div>
        <figure class="blueprint">
          <figcaption><span class="code-file"><span>{ }</span> welcome.json</span><span>APP DEFINITION</span></figcaption>
          <pre><code>${code}</code></pre>
          <div class="code-foot"><span class="code-dot"></span><span>JSON in.</span><span> No build step.</span></div>
        </figure>
      </section>
      <section id="apps" class="home-section" aria-labelledby="apps-title">
        <div class="section-heading"><div><p class="eyebrow section-kicker">01 / WORKSPACE</p><h2 id="apps-title">Your apps</h2><p>Open an app served by this Sintheto instance.</p></div><span class="count-pill">${count} ${count === 1 ? 'app' : 'apps'}</span></div>
        ${warnings}
        ${featureCards ? '<div class="featured-grid">' + featureCards + '</div>' +
          (cards ? '<details class="reference-apps"><summary>Browse the smaller reference apps</summary><ul class="app-grid">' +
            cards + '</ul></details>' : '') : cards ? '<ul class="app-grid">' + cards + '</ul>' :
          '<div class="home-empty"><span class="card-icon card-content">' + iconsvg('content') + '</span><div><h3>No apps yet</h3><p>Add a <code>.json</code> definition to your apps directory and refresh. No restart needed.</p></div></div>'}
      </section>
      <section id="how-it-works" class="home-section home-how" aria-labelledby="how-title">
        <div class="section-heading"><div><p class="eyebrow section-kicker">02 / THE MODEL</p><h2 id="how-title">Define it. Run it.</h2><p>One runtime can host many different apps.</p></div></div>
        <ol class="how-grid">
          <li><span>01</span><h3>Describe the app</h3><p>Write one JSON definition for the experience you need.</p></li>
          <li><span>02</span><h3>Compose capabilities</h3><p>Use registered blocks for layouts, data, and workflows.</p></li>
          <li><span>03</span><h3>Open it in the browser</h3><p>Save the definition and refresh. No new app repo or build required.</p></li>
        </ol>
      </section>
    </main>
    <footer class="home-footer"><span>Sintheto <small>by Pallattu</small></span><span>Running locally · Definitions stay on this instance</span></footer>
  `;
}

export const homeCss = `
  :root{color-scheme:light;--ink:#142d24;--muted:#52665b;--paper:#f8f8f2;--line:#dfe5da}
  *{box-sizing:border-box}
  body.home{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
  .home a{color:inherit;text-decoration:none}
  .home a:focus-visible,.home summary:focus-visible{outline:3px solid #318363;outline-offset:5px}
  .home .home-header,.home-shell,.home-footer{width:min(1168px,calc(100% - 80px));margin-inline:auto}
  .home .home-header{height:78px;display:flex;align-items:center;justify-content:space-between;gap:22px}
  .brand{display:inline-flex;align-items:center;gap:10px;font-size:22px;letter-spacing:-.05em;font-weight:780}
  .brand svg{flex:none}
  .home-header nav{display:flex;align-items:center;gap:28px;font-size:14px;font-weight:650;color:#365046}
  .home-header nav a:hover,.secondary-action:hover{text-decoration:underline;text-underline-offset:5px}
  .runtime-badge{display:inline-flex;align-items:center;gap:7px;border:1px solid #dbe5d9;border-radius:20px;padding:5px 11px;background:#eff4ea;white-space:nowrap;color:#304b3a;font-size:12px;font-weight:700}
  .runtime-badge span,.code-dot,.hero-copy .eyebrow span{width:7px;height:7px;border-radius:50%;background:#4c9062;flex:none}
  .home main{max-width:none;padding:0}
  .skip-link{position:absolute;left:20px;top:-80px;z-index:5;display:block;padding:10px 18px;border-radius:8px;background:white}
  .skip-link:focus{top:12px}
  .home .home-hero{position:relative;isolation:isolate;overflow:hidden;display:grid;grid-template-columns:minmax(0,1.04fr) minmax(0,.88fr);gap:clamp(25px,5vw,64px);align-items:center;min-height:480px;margin:0;border:1px solid #15362b;border-radius:28px;padding:clamp(27px,5.2vw,68px);color:#f5f8ee;background:radial-gradient(ellipse at 98% 12%,#214a39 0%,#102a22 63%)}
  .home-hero::before{content:"";position:absolute;inset:0 0 0 41%;z-index:-1;pointer-events:none;background:linear-gradient(#d0ecae14 1px,transparent 1px),linear-gradient(90deg,#d0ecae14 1px,transparent 1px);background-size:31px 31px;mask-image:linear-gradient(90deg,transparent,#000)}
  .eyebrow{font:700 11px/1.3 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.15em}
  .hero-copy .eyebrow{margin:0 0 24px;display:flex;align-items:center;gap:9px;color:#c5d9bd}
  .hero-copy .eyebrow span{background:#d6f69a;box-shadow:0 0 0 4px #d6f69a19}
  .home h1,.home h2,.home h3{line-height:1.06}
  .home h1{margin:0;font-size:clamp(55px,6.2vw,89px);font-weight:760;letter-spacing:-.075em}
  .home h1 em{font-style:normal;color:#d9f89c}
  .hero-summary{max-width:42ch;color:#c9d8cb;margin:23px 0 0;font-size:clamp(15px,1.5vw,18px);line-height:1.65}
  .hero-actions{display:flex;align-items:center;flex-wrap:wrap;gap:14px 21px;margin-top:28px}
  .home .primary-action{display:inline-flex;align-items:center;gap:14px;padding:12px 16px;border-radius:10px;background:#d9f89c;color:#163127;font-weight:770;font-size:14px}
  .home .primary-action:hover{background:#edffbd}
  .home .secondary-action{color:#e0eae0;font-size:14px;font-weight:650}
  .blueprint{min-width:0;overflow:hidden;margin:0;border:1px solid #446154;border-radius:17px;background:#10251e;box-shadow:0 24px 54px #060e0866}
  .blueprint figcaption{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid #294338;background:#1b382d;color:#bfd0c2;font:650 9px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.11em}
  .code-file{display:inline-flex;align-items:center;gap:9px;color:#f1f5ed;font-size:12px;letter-spacing:0}
  .code-file span{color:#d9f89c}
  .blueprint pre{margin:0;padding:20px 19px;color:#dce9e1;font:12px/1.75 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre;overflow-x:auto}
  .syn-key{color:#a7dbed}.syn-string{color:#d9f89c}.syn-number{color:#ffce9a}.syn-punctuation{color:#b1c1b8}
  .code-foot{display:flex;align-items:center;gap:7px;border-top:1px solid #294338;padding:10px 17px;color:#dceade;font:650 10px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace}
  .code-foot span:last-child{color:#9eb6a6;font-weight:500}
  .home .home-section{scroll-margin-top:20px;margin:57px 0 0;padding:0;border:0;background:none}
  .section-heading{display:flex;justify-content:space-between;align-items:end;gap:15px;margin-bottom:20px}
  .section-kicker{margin:0 0 10px;color:#38604e}
  .section-heading h2{margin:0;font-size:clamp(34px,4vw,49px);letter-spacing:-.065em}
  .section-heading p:last-child{margin:8px 0 0;color:var(--muted)}
  .count-pill{padding:5px 11px;background:#edf1e7;border:1px solid var(--line);border-radius:20px;color:#3d5949;font:650 12px/1.3 system-ui,sans-serif;white-space:nowrap}
  .featured-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,25rem),1fr));gap:14px}
  .featured-app{--accent:#f3c78b;--back:#142941;--edge:#50657d;display:grid;grid-template-rows:1fr auto auto;justify-items:start;gap:1rem;padding:clamp(1.2rem,3vw,2.2rem);background:var(--back);color:#f6f8fb;border:1px solid var(--edge);border-radius:20px;min-width:0}
  .featured-facilities{--accent:#abebd1;--back:#18332f;--edge:#52756c}
  .featured-app .eyebrow{color:var(--accent);margin:0 0 .6rem;text-transform:uppercase}
  .featured-app h3{font-size:clamp(1.7rem,4vw,2.55rem);letter-spacing:-.05em;line-height:1.12;margin:.25rem 0 .6rem}
  .featured-app p{color:#e0e9ee;max-width:44ch;margin:.5rem 0 0}
  .featured-app a{display:inline-flex;align-items:center;gap:.45rem;padding:.55rem .85rem;border-radius:9px;background:var(--accent);color:#16253a;font-weight:750}
  .featured-proof{list-style:none;display:flex;flex-wrap:wrap;gap:.4rem;padding:0;margin:0}
  .featured-proof li{display:flex;align-items:center;gap:.45rem;border:1px solid var(--edge);padding:.35rem .55rem;border-radius:7px;color:#edf5f7;font-size:.8rem}
  .featured-proof span{color:var(--accent);font-weight:750}
  .reference-apps{margin-top:1rem;padding:.8rem 1rem;background:#fff;border:1px solid var(--line);border-radius:12px}
  .reference-apps summary{font-weight:700;cursor:pointer}.reference-apps .app-grid{margin-top:.85rem}
  .app-grid,.how-grid{padding:0;margin:0;list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}
  .app-grid li,.how-grid li{margin:0;min-width:0}
  .app-card{display:flex;flex-direction:column;gap:12px;min-height:148px;height:100%;padding:16px 18px;border:1px solid var(--line);border-radius:15px;background:#fff;transition:border-color .16s ease,background .16s ease,transform .16s ease}
  .app-card:hover{border-color:#87a18b;background:#fdfff9;transform:translateY(-2px)}
  .card-top,.card-base{display:flex;align-items:center;justify-content:space-between;gap:8px}
  .card-icon{display:inline-grid;place-items:center;width:39px;height:39px;flex:none;border-radius:10px;background:#eaf2e8;color:#315c45}
  .card-data{background:#eef0ff;color:#484d81}.card-workflow{background:#f6ecdc;color:#7a542a}.card-pages{background:#e5f1f4;color:#345f6b}
  .card-type{color:#51645b;background:#f3f5ef;padding:3px 8px;border-radius:16px;font-size:11px;font-weight:700;white-space:nowrap}
  .card-title{font-size:19px;font-weight:750;letter-spacing:-.035em;overflow-wrap:anywhere}
  .card-base{margin-top:auto;color:#596b61;min-width:0}
  .card-base code{font-size:12px;overflow-wrap:anywhere}
  .card-arrow{display:inline-grid;place-items:center;color:#37624b}
  .home-warning,.home-empty{border:1px solid var(--line);border-radius:14px;background:#fff;padding:16px}
  .home-warning{margin-bottom:16px;background:#fff8e3;border-color:#e8d5a5;color:#61471e}
  .home-warning summary{font-weight:730;cursor:pointer}.warning-count{margin-left:8px}
  .home-warning p,.home-warning pre{margin:8px 0 0}
  .home-empty{display:flex;gap:14px;align-items:flex-start}
  .home-empty h3{margin:0 0 4px}.home-empty p{margin:0;color:var(--muted)}
  .how-grid{gap:0;border:1px solid var(--line);border-radius:16px;background:#eef2e9}
  .how-grid li{padding:18px 20px}
  .how-grid li+li{border-left:1px solid var(--line)}
  .how-grid li>span{color:#48705a;font:700 11px/1 ui-monospace,monospace}
  .how-grid h3{margin:8px 0 4px;font-size:17px;letter-spacing:-.025em}
  .how-grid p{margin:0;color:#52685a;font-size:14px}
  .home-footer{display:flex;justify-content:space-between;gap:12px;border-top:1px solid var(--line);margin-top:51px;padding:17px 0 22px;color:#52685a;font-size:12px}
  .home-footer>span:first-child{font-weight:760;color:#234034}.home-footer small{margin-left:5px;font:inherit;font-weight:550;color:#52685a}
  @media(max-width:920px){
    .home .home-header,.home-shell,.home-footer{width:calc(100% - 48px)}
    .home .home-hero{min-height:410px;gap:24px;padding:34px}
    .home h1{font-size:clamp(47px,7.4vw,66px)}
    .blueprint pre{padding:15px 13px;font-size:11px}
  }
  @media(max-width:720px){
    .home .home-hero{grid-template-columns:minmax(0,1fr);gap:27px;border-radius:22px}
    .hero-summary{margin-top:17px}
    .hero-actions{margin-top:21px}
    .blueprint{max-width:520px;width:100%}
    .app-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
    .home .home-section{margin-top:43px}
  }
  @media(max-width:500px){
    .home .home-header,.home-shell,.home-footer{width:calc(100% - 32px)}
    .home .home-header{height:66px;gap:10px}.home-header nav{display:none}
    .brand{font-size:20px}.brand svg{width:33px;height:33px}
    .home .home-hero{padding:23px 20px;gap:24px}
    .hero-copy .eyebrow{margin-bottom:17px;font-size:9px}
    .home h1{font-size:clamp(36px,11.1vw,55px)}
    .hero-actions{gap:12px 14px}.primary-action,.home .secondary-action{font-size:13px}
  .app-grid,.how-grid{grid-template-columns:minmax(0,1fr)}
    .app-card{min-height:130px}
    .section-heading{align-items:start}
    .how-grid li+li{border-top:1px solid var(--line);border-left:0}
    .home-footer{flex-direction:column}
    .blueprint figcaption{padding-inline:9px;font-size:8px}
    .blueprint pre{padding-inline:10px;font-size:10px}
  }
  @media(prefers-reduced-motion:reduce){.app-card{transition:none}}
`;
