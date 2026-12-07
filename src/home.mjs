import northlineFixtures from '../examples/northline-fixtures.json' with { type: 'json' };
import { appPages, getStartedPath } from './application.mjs';
import { featuredStarterCard } from './starter-templates.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';

const arrow = '<span class="arrow" aria-hidden="true">→</span>';

function appType(app) {
  if (app.entities?.length || app.blocks?.some(block => block.type === 'connector-table')) return 'Data app';
  if (app.pages?.length) return 'Multi-page app';
  if (app.blocks?.some(block => block.type === 'workflow')) return 'Workflow';
  return 'Content site';
}

const code = [
  '<span class="syn-punctuation">{</span>',
  '  <span class="syn-key">"version"</span>: <span class="syn-number">1</span>,',
  '  <span class="syn-key">"id"</span>: <span class="syn-string">"welcome"</span>,',
  '  <span class="syn-key">"title"</span>: <span class="syn-string">"Welcome"</span>,',
  '  <span class="syn-key">"blocks"</span>: [{',
  '    <span class="syn-key">"type"</span>: <span class="syn-string">"text"</span>,',
  '    <span class="syn-key">"heading"</span>: <span class="syn-string">"Welcome"</span>,',
  '    <span class="syn-key">"body"</span>: <span class="syn-string">"Your first Sintheto app is running."</span>',
  '  }]',
  '<span class="syn-punctuation">}</span>'
].join('\n');

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const escalated = northlineFixtures.find(record => record.state === 'escalated-review');
const approved = northlineFixtures.filter(record => record.state === 'approved');
const approvedSpend = approved.reduce((total, record) => total + record.values.amount, 0);
const pendingCount = northlineFixtures.filter(record => ['standard-review', 'escalated-review'].includes(record.state)).length;

function northlinePreview(featured, escape) {
  const rows = [escalated, approved[0]].map(record => `
    <li>
      <span class="preview-request"><strong>${escape(record.text)}</strong><small>${escape(record.values.team)}</small></span>
      <span class="preview-state ${record.state === 'approved' ? 'preview-approved' : 'preview-escalated'}">${record.state === 'approved' ? 'Approved' : 'Escalated'}</span>
    </li>`).join('');
  return `
    <figure class="app-preview" aria-label="Sample purchase approval workspace">
      <div class="preview-window">
        <aside class="preview-rail" aria-hidden="true">
          <span class="preview-identity"><span class="preview-monogram">N</span><span>Northline</span></span>
          <span class="preview-current">Overview</span><span>Requests</span><span>Register</span>
        </aside>
        <div class="preview-main">
          <div class="preview-heading"><p>Procurement workspace</p><h2>Spend overview</h2></div>
          <dl class="preview-metrics">
            <div><dt>Approved spend</dt><dd>${money.format(approvedSpend)}</dd></div>
            <div><dt>Awaiting review</dt><dd>${pendingCount}</dd></div>
          </dl>
          <div class="preview-activity"><h3>Sample requests</h3><ul>${rows}</ul></div>
        </div>
        <div class="preview-detail">
          <div class="preview-detail-top"><p>Purchase request</p><span class="preview-state preview-escalated">Escalated</span></div>
          <h3>${escape(escalated.text)}</h3>
          <dl><div><dt>Estimated cost</dt><dd class="preview-price">${money.format(escalated.values.amount)}</dd></div>
            <div><dt>Department</dt><dd>${escape(escalated.values.team)}</dd></div></dl>
        </div>
      </div>
      <figcaption><span>${escape(featured.title)}</span><span>Sample data</span></figcaption>
    </figure>`;
}

export function homeContent({ apps, errors, blueprints = new Map(), studioHref }, escape) {
  const count = apps.size;
  const featured = apps.get('northline');
  const facilities = apps.get('hospital-facilities');
  const bothFlagships = featured && facilities;
  const demo = featured ?? facilities;
  const demoHref = demo && !bothFlagships ? '/' + escape(demo.id) : '#apps';
  const demoLabel = bothFlagships ? 'Explore demos' : demo ? 'Explore the demo' : 'Browse apps';
  const cards = [...apps.values()].map(app => {
    const overview = studioHref && appPages(app).find(page => page.id === 'home')?.blocks.find(block => block.type === 'operations-overview');
    const starter = studioHref && blueprints.has(app.id) && featuredStarterCard(app);
    const type = overview?.eyebrow ?? (app === featured ? 'Procurement workflow' : app === facilities ? 'Equipment operations' : appType(app));
    const starterInfo = starter ? '<span class="card-description">' + escape(starter.detail) +
      '</span><span class="card-audience"><strong>For:</strong> ' + escape(starter.audience) + '</span>' +
      '<span class="card-screens"><strong>Screens</strong><span>' +
      starter.pages.map(title => '<span>' + escape(title) + '</span>').join('') + '</span></span>' :
      overview ? '<span class="card-description">' + escape(overview.body) + '</span>' : '';
    const viewer = blueprints.has(app.id) ? '<a class="app-blueprint" href="' + escape(blueprints.get(app.id)) +
      '" aria-label="View blueprint for ' + escape(app.title) + '">View blueprint</a>' : '';
    const actions = starter ? '<div class="demo-actions">' + viewer + '<a class="demo-setup" href="' +
      escape(studioHref) + '/starters/' + starter.id + '#starter-setup" aria-label="Start from ' +
      escape(app.title) + ' in Studio">Start from this template ' + arrow + '</a></div>' : viewer;
    return `
    <li${blueprints.has(app.id) ? ' class="with-blueprint"' : ''}><a class="app-card" href="/${escape(app.id)}"${starter ?
      ' aria-label="Open ' + escape(app.title) + ' demo"' : ''}>
      <span class="card-title">${escape(app.title)}</span>
      <span class="card-type">${escape(type)}</span>
      ${starterInfo}
      ${arrow}
    </a>${actions}</li>`;
  }).join('');
  const warnings = errors.length ?
    '<details class="home-warning"><summary>Skipped definitions <span class="warning-count">' + errors.length +
    '</span></summary><p>Valid apps are still available. Fix the following definitions and refresh.</p><pre>' +
    escape(errors.join('\n')) + '</pre></details>' : '';
  return `
    <a class="skip-link" href="#apps">Skip to apps</a>
    <header class="home-header">
      <div class="header-inner">
        <a class="brand" href="/" aria-label="Sintheto home">${sinthetoMark}<span>Sintheto</span></a>
        <nav aria-label="Workspace"><a href="#apps">Apps</a>${studioHref ? '<a href="' + escape(studioHref) + '">Open Studio</a>' : ''}<a href="#how-it-works">How it works</a></nav>
        <span class="runtime-label"><span></span>Local workspace</span>
      </div>
    </header>
    <main class="home-main">
      <section class="home-hero${featured ? '' : ' home-hero-compact'}" aria-labelledby="home-title">
        <div class="hero-copy">
          <h1 id="home-title">Build apps from blueprints. <em>Maintain one shared runtime.</em></h1>
          <p class="hero-summary">Define your app’s screens, data, and behavior in a blueprint. Sintheto runs it on infrastructure you control.</p>
          <div class="hero-actions">
            <a class="primary-action" href="${getStartedPath}">Run it yourself ${arrow}</a>
            <a class="outline-action" href="${getStartedPath}?path=embed">Embed in Node.js ${arrow}</a>
            <a class="secondary-action" href="${demoHref}">${demoLabel} ${arrow}</a>
          </div>
        </div>
        ${featured ? northlinePreview(featured, escape) : ''}
      </section>
      <section class="home-section benefits-section" aria-labelledby="why-sintheto">
        <div class="section-heading"><h2 id="why-sintheto">Why Sintheto</h2></div>
        <div class="benefit-grid">
          <div>
            <h3>Compose the app you need</h3>
            <p>Bring together pages, forms, records, and actions. Add a capability once and reuse it across apps.</p>
          </div>
          <div>
            <h3>See and test what the app does</h3>
            <p>Inspect the rules behind an app. Try changes with sample data in Studio before putting them into use.</p>
          </div>
          <div>
            <h3>Take on less code to maintain</h3>
            <p>AI can help write a blueprint. Apps built with shared capabilities run on the same runtime your team can update in one place.</p>
          </div>
        </div>
      </section>
      <section class="home-section${studioHref ? ' showcase-demos' : ''}" aria-labelledby="apps">
        <div class="section-heading"><h2 id="apps" tabindex="-1">${studioHref ? 'Explore the demos' : 'Your apps'}</h2>${studioHref ? '' : `<span class="app-count">${count} ${count === 1 ? 'app' : 'apps'}</span>`}</div>
        ${studioHref ? '<p class="demo-intro">Try a working app with fictional records. Inspect its blueprint or start your own copy in Studio.</p>' : ''}
        ${studioHref ? '<a class="demo-catalog-link" href="' + escape(studioHref) + '#starter-title">Browse all Studio templates ' + arrow + '</a>' : ''}
        ${warnings}
        ${bothFlagships && !studioHref ? `<nav class="flagship-links" aria-label="Flagship demos"><a href="/northline">Open Northline ${arrow}</a>
          <a href="/hospital-facilities">Open Facilities Desk ${arrow}</a></nav>` : ''}
        ${cards ? '<ul class="app-grid">' + cards + '</ul>' :
          '<div class="home-empty"><h3>No apps yet</h3><p>Add a <code>.json</code> definition to your apps directory and refresh.</p></div>'}
      </section>
      <section id="how-it-works" class="home-section how-section" aria-labelledby="how-title">
        <div>
          ${studioHref ? '<p class="reference-label">Developer reference</p>' : ''}
          <h2 id="how-title">From definition<br>to working app.</h2>
          <p>This blueprint defines a complete one-page app. Save it in your apps directory and refresh to open it.</p>
          ${studioHref ? '<p><a class="reference-link" href="' + getStartedPath + '">Setup and example blueprint ' + arrow +
            '</a> <a class="reference-link" href="/__sintheto/catalog">Browse capability definitions ' + arrow + '</a></p>' : ''}
        </div>
        <figure class="blueprint">
          <figcaption>welcome.json</figcaption>
          <pre><code>${code}</code></pre>
        </figure>
      </section>
    </main>
    <footer class="home-footer"><span>Sintheto <small>by Pallattu</small></span><span>Running locally</span></footer>
  `;
}

export const homeCss = `
  :root{color-scheme:light;--ink:${lightPalette.text};--muted:${lightPalette.muted};--paper:#fcfbfe;--line:${lightPalette.border};--accent:${lightPalette.accent};--accent-dark:${lightPalette.accentText};--gutter:clamp(1rem,4.5vw,4rem)}
  *{box-sizing:border-box}
  body.home{margin:0;background:var(--paper);color:var(--ink);font:1rem/1.55 ${uiFont}}
  .home a{color:inherit;text-decoration:none}
  .home :focus-visible{outline:3px solid var(--accent);outline-offset:4px}
  .home .skip-link{display:block;position:absolute;top:.625rem;left:var(--gutter);z-index:2;padding:.6rem 1rem;border-radius:.5rem;background:white}
  .home .skip-link:not(:focus){clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
  .header-inner,.home-section,.home-footer{width:min(69rem,calc(100% - var(--gutter) * 2));margin-inline:auto}
  .home-header{background:#fcfbfe;border-bottom:1px solid #eae7f0}
  .header-inner{min-height:4.5rem;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:1.25rem}
  .brand{display:inline-flex;align-items:center;justify-self:start;gap:.65rem;font-size:1.32rem;letter-spacing:-.055em;font-weight:780}
  .brand svg{flex:none}
  .home-header nav{display:flex;gap:1.65rem;color:#474056;font-size:.9rem;font-weight:620}
  .home-header nav a:hover,.secondary-action:hover{text-decoration:underline;text-underline-offset:4px}
  .runtime-label{justify-self:end;display:inline-flex;align-items:center;gap:.5rem;color:#575061;font-size:.79rem;font-weight:600}
  .runtime-label>span{width:.45rem;height:.45rem;flex:none;border-radius:50%;background:#428260}
  .home .home-main{max-width:none;margin:0;padding:0}
  .home .home-hero{border:0;border-radius:0;margin:0;padding:clamp(3.25rem,5.6vw,5.25rem) var(--gutter) 2.2rem;text-align:center;background:radial-gradient(ellipse 70% 78% at 50% 87%,#e3dcff 0%,#f4efff 48%,var(--paper) 100%)}
  .home .home-hero-compact{padding-bottom:clamp(3.5rem,7.5vw,7rem)}
  .hero-copy{max-width:67rem;margin-inline:auto}
  .home h1,.home h2,.home h3{line-height:1.08}
  .home h1{margin:0;font-size:clamp(2.65rem,5.5vw,5.35rem);font-weight:730;letter-spacing:-.055em;text-wrap:balance}
  .home h1 em{display:block;color:var(--accent);font-style:normal}
  .hero-summary{max-width:36rem;margin:1.25rem auto 0;color:var(--muted);font-size:clamp(1.05rem,1.8vw,1.32rem);line-height:1.5;text-wrap:pretty}
  .hero-actions{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:.5rem 1.4rem;margin-top:1.6rem}
  .home .primary-action,.home .outline-action,.home .secondary-action{display:inline-flex;justify-content:center;align-items:center;gap:.65rem;min-height:2.85rem;font-size:.95rem;font-weight:680}
  .home .primary-action{padding:.65rem 1.15rem;border-radius:999px;background:var(--accent);color:white;box-shadow:0 5px 14px #4829a62b}
  .home .primary-action:hover{background:var(--accent-dark)}
  .home .outline-action{padding:.6rem 1rem;border:1px solid #c7bae2;border-radius:999px;background:#fcfbfe;color:var(--accent-dark)}
  .home .outline-action:hover{border-color:var(--accent)}
  .home .secondary-action{color:var(--accent-dark)}
  .arrow{font-size:1.12em;line-height:1;flex:none}
  .app-preview{max-width:63rem;margin:clamp(2.5rem,4vw,3.4rem) auto 0;text-align:left}
  .preview-window{display:grid;grid-template-columns:8.2rem minmax(0,1fr) minmax(12rem,.56fr);gap:1px;align-items:stretch;border:1px solid #d8cfea;border-radius:1.2rem;background:#e9e3f3;box-shadow:0 2rem 4rem -1.5rem #3c286a52,0 .4rem 1.2rem #44316b1a;overflow:hidden}
  .preview-rail{display:flex;flex-direction:column;gap:.3rem;padding:1.25rem .8rem;background:#f5f2fa;color:#645976;font-size:.79rem;font-weight:570}
  .preview-rail>span{padding:.48rem .55rem;border-radius:.45rem}
  .preview-rail .preview-identity{display:flex;align-items:center;gap:.45rem;margin-bottom:1rem;padding:.1rem .4rem;color:#292143;font-size:.85rem;font-weight:750}
  .preview-monogram{display:grid;place-items:center;width:1.55rem;height:1.55rem;border-radius:.4rem;background:#3d2a70;color:white;font-size:.76rem}
  .preview-rail .preview-current{color:#452881;background:#e8defa;font-weight:690}
  .preview-main{min-width:0;padding:clamp(1rem,2.75vw,2.1rem);background:#fff}
  .preview-heading p,.preview-detail-top p{margin:0 0 .45rem;color:#685a7a;font-size:.75rem;font-weight:650}
  .preview-heading h2{margin:0;font-size:clamp(1.5rem,3.4vw,2.65rem);letter-spacing:-.045em}
  .preview-metrics{display:grid;grid-template-columns:1fr 1fr;gap:.65rem;margin:1.1rem 0 1.25rem}
  .preview-metrics>div{min-width:0;padding:.71rem .8rem;border:1px solid #eee9f6;border-radius:.6rem;background:#f9f7fd}
  .preview-metrics dt,.preview-detail dt{color:#605773;font-size:.75rem;font-weight:600}
  .preview-metrics dd{margin:.12rem 0 0;font-size:clamp(1.35rem,2.7vw,1.95rem);font-weight:740;letter-spacing:-.055em;line-height:1.16}
  .preview-activity h3{margin:0 0 .5rem;font-size:.95rem;letter-spacing:-.015em}
  .preview-activity ul{margin:0;padding:0;list-style:none}
  .preview-activity li{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin:0;padding:.48rem 0;border-top:1px solid #eee9f6}
  .preview-request{min-width:0}
  .preview-request strong,.preview-request small{display:block}
  .preview-request strong{font-size:.78rem;font-weight:660;line-height:1.3}
  .preview-request small{margin-top:.08rem;color:#62586e;font-size:.7rem}
  .preview-state{display:inline-block;flex:none;border-radius:999px;padding:.22rem .52rem;font-size:.68rem;font-weight:700;line-height:1.4}
  .preview-approved{background:#e6f5eb;color:#286242}
  .preview-escalated{background:#f0e8fc;color:#593090}
  .preview-detail{min-width:0;padding:clamp(1rem,2.7vw,1.8rem);background:#f9f7fd}
  .preview-detail-top{display:flex;justify-content:space-between;align-items:center;gap:.35rem}
  .preview-detail-top p{margin:0}
  .preview-detail h3{margin:1.12rem 0 1.45rem;font-size:clamp(1.05rem,2.16vw,1.48rem);letter-spacing:-.036em;text-wrap:balance}
  .preview-detail dl{margin:0}
  .preview-detail dl>div+div{margin-top:.8rem;padding-top:.75rem;border-top:1px solid #e9e1f4}
  .preview-detail dd{margin:.1rem 0 0;font-size:.88rem;font-weight:630}
  .preview-detail .preview-price{font-size:1.6rem;letter-spacing:-.065em;line-height:1.1}
  .app-preview figcaption{display:flex;justify-content:space-between;align-items:center;gap:1rem;margin-top:.95rem;padding-inline:.15rem;color:#57506a;font-size:.81rem}
  .app-preview figcaption span:first-child{font-weight:680}
  .home .home-section{margin-top:clamp(3rem,6.5vw,6rem);margin-bottom:0;padding:0;border:0;border-radius:0;background:none;scroll-margin-top:1.5rem}
  .section-heading{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;margin-bottom:1.2rem}
  .section-heading h2,.how-section h2{margin:0;letter-spacing:-.047em}
  .section-heading h2{font-size:clamp(1.9rem,4vw,2.75rem);scroll-margin-top:1.75rem;border-radius:.1em}
  .section-heading h2:focus-visible{outline-width:2px}
  .how-section h2{font-size:clamp(2.2rem,5vw,3.8rem)}
  .home .benefits-section{margin-top:clamp(2.2rem,4.5vw,4rem)}
  .benefit-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1.1rem clamp(1rem,2.5vw,2.25rem)}
  .benefit-grid>div{border-top:1px solid var(--line);padding-top:.95rem}
  .benefit-grid h3{margin:0 0 .45rem;font-size:clamp(1.08rem,1.6vw,1.27rem);letter-spacing:-.025em}
  .benefit-grid p{margin:0;max-width:36ch;color:var(--muted);font-size:.94rem;text-wrap:pretty}
  .app-count{color:var(--muted);font-size:.88rem;white-space:nowrap}
  .flagship-links{display:flex;flex-wrap:wrap;gap:.55rem;margin:0 0 .9rem}
  .home .flagship-links a{display:inline-flex;align-items:center;gap:.5rem;padding:.44rem .7rem;border:1px solid var(--line);border-radius:.6rem;background:#f1ebfc;color:var(--accent-dark);font-size:.87rem;font-weight:650}
  .app-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17.5rem),1fr));gap:.75rem;margin:0;padding:0;list-style:none}
  .app-grid li{min-width:0;margin:0}
  .app-card{display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:center;gap:.2rem 1rem;height:100%;min-height:5.3rem;padding:.9rem 1.15rem;border:1px solid var(--line);border-radius:.75rem;background:#fff}
  .app-card:hover{background:#f9f6ff;border-color:#b9a8e3}
  .with-blueprint{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:.75rem;background:#fff}
  .with-blueprint .app-card{flex:1;border:0;border-radius:.75rem .75rem 0 0}
  .home .app-blueprint{display:flex;align-items:center;min-height:2.5rem;border-top:1px solid var(--line);border-radius:0 0 .75rem .75rem;padding:.4rem 1.15rem;color:var(--accent-dark);font-size:.85rem;font-weight:650}
  .home .app-blueprint:hover{background:#f9f6ff;text-decoration:underline;text-underline-offset:3px}
  .card-type{grid-column:1;color:#605578;font-size:.8rem}
  .card-title{grid-column:1;grid-row:1;font-size:1.04rem;font-weight:670;letter-spacing:-.025em;overflow-wrap:anywhere}
  .app-card .arrow{grid-column:2;grid-row:1 / 3;align-self:center;color:var(--accent)}
  .demo-intro{max-width:63ch;margin:-.35rem 0 1.3rem;color:var(--muted);text-wrap:pretty}
  .showcase-demos .app-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
  .showcase-demos .with-blueprint{border-radius:1rem}
  .showcase-demos .app-card{align-content:start;gap:.45rem .85rem;padding:clamp(1rem,2.6vw,1.65rem);border-radius:1rem 1rem 0 0}
  .showcase-demos .card-type{grid-row:1;font-size:.72rem;font-weight:730;letter-spacing:.075em}
  .showcase-demos .card-title{grid-row:2;font-size:clamp(1.3rem,2.5vw,1.8rem);line-height:1.15}
  .showcase-demos .card-description{grid-column:1/-1;color:var(--muted);max-width:47ch;font-size:.94rem;text-wrap:pretty}
  .showcase-demos .app-card .arrow{grid-row:2}
  .card-audience,.card-screens{grid-column:1/-1;color:var(--muted);font-size:.8rem}
  .card-audience strong,.card-screens strong{color:var(--ink)}
  .card-screens{display:flex;align-items:baseline;flex-wrap:wrap;gap:.35rem;margin-top:.3rem}
  .card-screens>span{display:flex;flex-wrap:wrap;gap:.25rem .35rem}
  .card-screens>span>span{padding:.12rem .36rem;border-radius:.3rem;background:#f3edf9;color:#51376d}
  .demo-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.15rem .8rem;border-top:1px solid var(--line);padding:.35rem clamp(1rem,2.6vw,1.65rem)}
  .showcase-demos .demo-actions .app-blueprint,.home .demo-setup{display:inline-flex;align-items:center;gap:.35rem;min-height:2.5rem;border:none;border-radius:.35rem;padding:.2rem 0;font-size:.86rem;font-weight:660;color:var(--accent-dark)}
  .home .demo-setup:hover,.home .demo-catalog-link:hover,.home .reference-link:hover{text-decoration:underline;text-underline-offset:.2em}
  .home .demo-catalog-link{display:inline-flex;align-items:center;gap:.45rem;margin:0 0 1rem;color:var(--accent-dark);font-size:.9rem;font-weight:660}
  .how-section .reference-label{margin:0 0 .6rem;font-size:.79rem;font-weight:680}
  .home .reference-link{display:block;color:#eadcff;font-size:.88rem;font-weight:650;margin-top:.4rem}

  .showcase-demos .app-blueprint{padding:.55rem clamp(1rem,2.6vw,1.65rem);border-radius:0 0 1rem 1rem}
  @media(max-width:600px){.showcase-demos .app-grid{grid-template-columns:minmax(0,1fr)}}
  .home-warning,.home-empty{padding:1rem 1.2rem;border:1px solid var(--line);border-radius:.8rem;background:white}
  .home-warning{margin-bottom:1rem;background:#fff8e8;border-color:#eadbb7;color:#65481d}
  .home-warning summary{cursor:pointer;font-weight:700}.warning-count{margin-left:.4rem}
  .home-warning p,.home-warning pre{margin:.5rem 0 0}.home-warning pre{white-space:pre-wrap;overflow-wrap:anywhere}
  .home-empty h3{margin:0 0 .3rem}.home-empty p{margin:0;color:var(--muted)}
  .home .how-section{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1fr);align-items:center;gap:clamp(1.8rem,7vw,6rem);padding:clamp(1.3rem,5.5vw,4rem);background:#231b38;color:#f7f2ff;border-radius:1.15rem}
  .how-section p{max-width:27rem;margin:1rem 0 0;color:#d7cde7;font-size:1.03rem;text-wrap:pretty}
  .blueprint{min-width:0;overflow:hidden;margin:0;border:1px solid #5b4b72;border-radius:.8rem;background:#1a1428}
  .blueprint figcaption{padding:.65rem .95rem;border-bottom:1px solid #504264;background:#302541;color:#f4edfc;font:650 .75rem/1.4 ui-monospace,monospace}
  .blueprint pre{overflow:auto;margin:0;padding:.85rem .95rem;color:#eee5fc;font:.76rem/1.65 ui-monospace,monospace;white-space:pre}
  .syn-key{color:#d7bcff}.syn-string{color:#bdedc5}.syn-number{color:#ffce9a}.syn-punctuation{color:#d7cbe7}
  .home-footer{display:flex;justify-content:space-between;gap:.75rem;margin-top:clamp(2.5rem,5.5vw,5rem);padding:1.1rem 0 1.5rem;border-top:1px solid var(--line);color:var(--muted);font-size:.82rem}
  .home-footer>span:first-child{color:var(--ink);font-weight:720}.home-footer small{margin-left:.3rem;color:var(--muted);font:inherit;font-weight:500}
  @media(max-width:800px){
    .preview-window{grid-template-columns:minmax(0,1fr) minmax(11.5rem,.58fr)}
    .preview-rail{display:none}
  }
  @media(max-width:660px){
    .benefit-grid{grid-template-columns:1fr}
    .benefit-grid p{max-width:46ch}
  }
  @media(max-width:560px){
    .header-inner{min-height:3.75rem;grid-template-columns:1fr auto;gap:.75rem}
    .brand{gap:.45rem;font-size:1.15rem}.brand svg{width:1.9rem;height:1.9rem}
    .home-header nav{gap:.95rem;font-size:.79rem}.runtime-label{display:none}
    .home .home-hero{padding-top:3.25rem}
    .home h1{font-size:clamp(2.05rem,8.55vw,3.25rem)}
    .hero-summary{font-size:1rem;margin-top:.95rem}
    .hero-actions{gap:.35rem .9rem;margin-top:1.1rem}
    .home .primary-action,.home .outline-action,.home .secondary-action{font-size:.86rem}
    .app-preview{margin-top:2rem}
    .preview-window{grid-template-columns:minmax(0,1fr);border-radius:.9rem}
    .preview-detail,.preview-activity li+li{display:none}
    .preview-metrics{margin:.8rem 0 .95rem}
    .app-preview figcaption{font-size:.76rem;margin-top:.68rem}
    .home .how-section{grid-template-columns:minmax(0,1fr)}
  }
  @media(max-width:380px){
    .header-inner,.home-header nav{gap:.6rem}
  }
`;
