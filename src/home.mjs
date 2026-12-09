import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import northlineFixtures from '../examples/northline-fixtures.json' with { type: 'json' };
import { appPages, docsPath, getStartedPath } from './application.mjs';
import { showcaseStarters, starterInfo } from './starter-entries.mjs';
import { appMonogram, lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';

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
        <div class="preview-chrome" aria-hidden="true">
          <span class="preview-dots"><i></i><i></i><i></i></span>
          <span class="preview-url">127.0.0.1:3000/northline</span>
          <span class="preview-chip">Live runtime</span>
        </div>
        <aside class="preview-rail" aria-hidden="true">
          <span class="preview-identity"><span class="preview-monogram">NS</span><span>Northline</span></span>
          <span class="preview-current">Overview</span><span>Requests <em>${pendingCount}</em></span><span>Register</span>
        </aside>
        <div class="preview-main">
          <div class="preview-heading"><p>Procurement workspace</p><h2>Spend overview</h2></div>
          <dl class="preview-metrics">
            <div><dt>Approved spend</dt><dd>${money.format(approvedSpend)}</dd></div>
            <div><dt>Awaiting review</dt><dd>${pendingCount}</dd></div>
          </dl>
          <div class="preview-mix" aria-hidden="true"><span style="flex:10"></span><span class="mix-warn" style="flex:4"></span><span class="mix-ok" style="flex:7"></span><span class="mix-bad" style="flex:3"></span></div>
          <div class="preview-activity"><h3>Needs attention</h3><ul>${rows}</ul></div>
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

export function homeContent({ apps, errors, blueprints = new Map(), appThemes = {}, studioHref }, escape) {
  const count = apps.size;
  const featured = apps.get('northline');
  const facilities = apps.get('hospital-facilities');
  const bothFlagships = featured && facilities;
  const demo = featured ?? facilities;
  const demoHref = demo && !bothFlagships ? '/' + escape(demo.id) : '#apps';
  const demoLabel = bothFlagships ? 'Explore demos' : demo ? 'Explore the demo' : 'Browse apps';
  const renderCard = app => {
    const overview = studioHref && appPages(app).find(page => page.id === 'home')?.blocks.find(block => block.type === 'operations-overview');
    const starterId = showcaseStarters.get(app.id);
    const meta = starterId ? starterInfo(starterId) : null;
    const type = overview?.eyebrow ?? (app === featured ? 'Procurement workflow' : app === facilities ? 'Equipment operations' : appType(app));
    const description = studioHref ? (meta?.job ?? overview?.body ?? '') : '';
    const audience = studioHref && meta ? `<span class="card-audience">For ${escape(meta.audience)}</span>` : '';
    const appTheme = appThemes?.[app.id]?.tokens ?? flagshipThemes[app.id]?.tokens;
    const themeVars = appTheme ? [
      '--card-accent:' + appTheme.accent,
      '--card-accent-surface:' + appTheme.accentSurface,
      '--card-accent-text:' + appTheme.accentText,
      '--card-border:' + appTheme.border,
      '--card-canvas:' + appTheme.canvas
    ].join(';') : '';
    const swatches = appTheme ? '<span class="card-swatches" aria-hidden="true">' +
      '<span style="background:var(--card-canvas)"></span>' +
      '<span style="background:var(--card-accent-surface)"></span>' +
      '<span style="background:var(--card-accent)"></span></span>' : '';
    const actions = blueprints.has(app.id) || (studioHref && starterId) ? '<div class="card-footer">' +
      (blueprints.has(app.id) ? '<a class="app-blueprint" href="' + escape(blueprints.get(app.id)) + '" aria-label="View blueprint for ' + escape(app.title) + '">View blueprint</a>' : '') +
      (studioHref && starterId ? '<a class="app-customize" href="' + escape(studioHref + '/starter-preview/' + starterId) + '" aria-label="Customize ' + escape(app.title) + ' in Studio">Customize in Studio</a>' : '') +
      '</div>' : '';
    return `
    <li${actions ? ' class="with-blueprint"' : ''}${themeVars ? ' style="' + escape(themeVars) + '"' : ''}><a class="app-card" href="/${escape(app.id)}">
      <span class="card-title">${escape(app.title)}</span>
      <span class="card-monogram" aria-hidden="true">${escape(appMonogram(app.title))}</span>
      <span class="card-type">${escape(type)}</span>
      ${description ? `<span class="card-description">${escape(description)}</span>` : ''}
      ${audience}
      ${swatches}
      ${arrow}
    </a>${actions}</li>`;
  };
  const allApps = [...apps.values()];
  const flagshipApps = !studioHref ? allApps.filter(app => showcaseStarters.has(app.id)) : [];
  const referenceApps = !studioHref ? allApps.filter(app => !showcaseStarters.has(app.id)) : [];
  const splitGroups = !studioHref && flagshipApps.length > 0 && referenceApps.length > 0;
  const cards = allApps.map(renderCard).join('');
  const directoryMarkup = splitGroups ?
    '<h3 class="directory-group">Flagship walkthroughs</h3><ul class="app-grid">' + flagshipApps.map(renderCard).join('') + '</ul>' +
    '<h3 class="directory-group">Reference examples</h3><ul class="app-grid">' + referenceApps.map(renderCard).join('') + '</ul>' :
    (cards ? '<ul class="app-grid">' + cards + '</ul>' :
      '<div class="home-empty"><h3>No apps yet</h3><p>Add a <code>.json</code> definition to your apps directory and refresh.</p></div>');
  const warnings = errors.length ?
    '<details class="home-warning"><summary>Skipped definitions <span class="warning-count">' + errors.length +
    '</span></summary><p>Valid apps are still available. Fix the following definitions and refresh.</p><pre>' +
    escape(errors.join('\n')) + '</pre></details>' : '';
  return `
    <a class="skip-link" href="#apps">Skip to apps</a>
    <header class="home-header">
      <div class="header-inner">
        <a class="brand" href="/" aria-label="Sintheto home">${sinthetoMark}<span>Sintheto</span></a>
        <nav aria-label="Workspace"><a href="#apps">Apps</a>${studioHref ? '<a href="' + escape(studioHref) + '">Open Studio</a>' : ''}<a href="${docsPath}">Docs</a><a href="#how-it-works">How it works</a></nav>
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
        ${studioHref ? '<p class="demo-intro">Work through a scenario with sample data, then open the blueprint to see the rules behind it.</p>' : ''}
        ${warnings}
        ${bothFlagships && !studioHref ? `<nav class="flagship-links" aria-label="Flagship demos"><a href="/northline">Open Northline ${arrow}</a>
          <a href="/hospital-facilities">Open Facilities Desk ${arrow}</a></nav>` : ''}
        ${directoryMarkup}
      </section>
      <section id="how-it-works" class="home-section how-section" aria-labelledby="how-title">
        <div>
          <h2 id="how-title">From definition<br>to working app.</h2>
          <p>This blueprint defines a complete one-page app. Save it in your apps directory and refresh to open it.</p>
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
  :root{color-scheme:light dark;--ink:${lightPalette.text};--muted:${lightPalette.muted};--paper:#fcfbfe;--line:${lightPalette.border};--accent:${lightPalette.accent};--accent-dark:${lightPalette.accentText};--gutter:clamp(1rem,4.5vw,4rem)}
  *{box-sizing:border-box}
  body.home{margin:0;background:var(--paper);color:var(--ink);font:1rem/1.55 ${uiFont}}
  .home a{color:inherit;text-decoration:none}
  .home :focus-visible{outline:3px solid var(--accent);outline-offset:4px}
  .home .skip-link{display:block;position:absolute;top:.625rem;left:var(--gutter);z-index:2;padding:.6rem 1rem;border-radius:.5rem;background:white}
  .home .skip-link:not(:focus){clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
  .header-inner,.home-section,.home-footer{width:min(69rem,calc(100% - var(--gutter) * 2));margin-inline:auto}
  .home-header{position:sticky;top:0;z-index:20;background:rgba(252,251,254,.84);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid #eae7f0}
  .header-inner{min-height:4.2rem;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:1.25rem}
  .brand{display:inline-flex;align-items:center;justify-self:start;gap:.65rem;font-size:1.32rem;letter-spacing:-.055em;font-weight:780}
  .brand svg{flex:none}
  .home-header nav{display:flex;gap:1.65rem;color:#474056;font-size:.9rem;font-weight:620}
  .home-header nav a:hover,.secondary-action:hover{text-decoration:underline;text-underline-offset:4px}
  .runtime-label{justify-self:end;display:inline-flex;align-items:center;gap:.45rem;padding:.24rem .65rem;border:1px solid #eae7f0;border-radius:999px;background:#fff;color:#575061;font-size:.76rem;font-weight:600}
  .runtime-label>span{width:.45rem;height:.45rem;flex:none;border-radius:50%;background:#428260}
  .home .home-main{max-width:none;margin:0;padding:0}
  .home .home-hero{border:0;border-radius:0;margin:0;padding:clamp(3.25rem,5.6vw,5.25rem) var(--gutter) 2.2rem;text-align:center;background:radial-gradient(ellipse 70% 78% at 50% 87%,#e3dcff 0%,#f4efff 48%,var(--paper) 100%),radial-gradient(#dcd6ea 1px,transparent 1px);background-size:auto,24px 24px}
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
  .preview-window{display:grid;grid-template-columns:8.8rem minmax(0,1fr) minmax(12rem,.56fr);gap:1px;align-items:stretch;border:1px solid #d8cfea;border-radius:1.15rem;background:#e9e3f3;box-shadow:0 2.2rem 4.2rem -1.5rem #3c286a42,0 .45rem 1.25rem #44316b14;overflow:hidden}
  .preview-chrome{grid-column:1 / -1;display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.52rem .95rem;background:#f8f6fc;color:#5d5370;font-size:.7rem;font-weight:600}
  .preview-dots{display:inline-flex;gap:.34rem;align-items:center}
  .preview-dots i{width:.48rem;height:.48rem;border-radius:50%;background:#d1c8e3}
  .preview-url{padding:.14rem .65rem;border-radius:999px;background:#efeaf7;color:#473d5c;font-family:ui-monospace,monospace;font-size:.67rem}
  .preview-chip{color:#4d7a5e;font-weight:650}
  .preview-rail{display:flex;flex-direction:column;gap:.26rem;padding:1.1rem .8rem;background:#f7f5fb;color:#645976;font-size:.78rem;font-weight:570}
  .preview-rail>span{display:flex;align-items:center;justify-content:space-between;padding:.45rem .55rem;border-radius:.45rem}
  .preview-rail em{font-style:normal;padding:.05rem .36rem;border-radius:999px;background:#fff;border:1px solid #e1d9ee;font-size:.66rem;font-weight:700;color:#452881}
  .preview-rail .preview-identity{justify-content:flex-start;gap:.45rem;margin-bottom:.85rem;padding:.1rem .4rem;color:#292143;font-size:.85rem;font-weight:750}
  .preview-monogram{display:grid;place-items:center;width:1.55rem;height:1.55rem;border-radius:.42rem;background:#3d2a70;color:white;font-size:.72rem;font-weight:780}
  .preview-rail .preview-current{color:#452881;background:#ebe3fb;font-weight:690}
  .preview-main{min-width:0;padding:clamp(1rem,2.5vw,1.9rem);background:#fff}
  .preview-heading p,.preview-detail-top p{margin:0 0 .35rem;color:#685a7a;font-size:.73rem;font-weight:660;text-transform:uppercase;letter-spacing:.06em}
  .preview-heading h2{margin:0;font-size:clamp(1.4rem,3vw,2.2rem);letter-spacing:-.04em}
  .preview-metrics{display:grid;grid-template-columns:1fr 1fr;gap:.65rem;margin:.95rem 0 .85rem}
  .preview-metrics>div{min-width:0;padding:.71rem .8rem;border:1px solid #eee9f6;border-radius:.65rem;background:#faf8fd}
  .preview-metrics dt,.preview-detail dt{color:#605773;font-size:.74rem;font-weight:600}
  .preview-metrics dd{margin:.12rem 0 0;font-size:clamp(1.25rem,2.5vw,1.75rem);font-weight:740;letter-spacing:-.05em;line-height:1.16;font-variant-numeric:tabular-nums}
  .preview-mix{display:flex;gap:2px;height:.38rem;border-radius:999px;overflow:hidden;margin:0 0 1rem;background:#f3effa}
  .preview-mix span{background:#5234bc}
  .preview-mix .mix-warn{background:#9a580c}
  .preview-mix .mix-ok{background:#15703d}
  .preview-mix .mix-bad{background:#b91c1c}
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
  .preview-detail .preview-price{font-size:1.6rem;letter-spacing:-.065em;line-height:1.1;font-variant-numeric:tabular-nums}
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
  .app-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17.5rem),1fr));gap:.85rem;margin:0;padding:0;list-style:none}
  .app-grid li{min-width:0;margin:0;border-radius:.9rem;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease}
  .app-grid li:hover{transform:translateY(-2px);box-shadow:0 14px 28px -12px rgba(33,27,52,.14)}
  .app-card{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-content:center;gap:.2rem .9rem;height:100%;min-height:5.3rem;padding:.95rem 1.2rem;border:1px solid var(--card-border,var(--line));border-radius:.9rem;background:#fff}
  .app-card:hover{background:color-mix(in srgb,var(--card-accent-surface,#f9f6ff) 52%,#fff);border-color:var(--card-accent,#b9a8e3)}
  .with-blueprint{display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--card-border,var(--line));border-radius:.9rem;background:#fff}
  .with-blueprint:hover{border-color:color-mix(in srgb,var(--card-accent,#b9a8e3) 65%,var(--line))}
  .with-blueprint .app-card{flex:1;border:0;border-radius:0}
  .card-monogram{grid-column:1;grid-row:1 / 3;align-self:center;display:grid;place-items:center;width:2.15rem;height:2.15rem;border-radius:.55rem;background:var(--card-accent,var(--accent));color:var(--card-canvas,#fff);font-size:.82rem;font-weight:780;letter-spacing:-.02em;line-height:1;box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 1px 2px rgba(15,23,42,.12)}
  .card-swatches{grid-column:3;grid-row:1;align-self:center;justify-self:end;display:inline-flex;align-items:center;gap:.24rem}
  .card-swatches>span{width:.5rem;height:.5rem;border-radius:50%;border:1px solid rgba(15,23,42,.12)}
  .home .app-blueprint,.home .app-customize{display:inline-flex;align-items:center;min-height:2.35rem;padding:.35rem .55rem;border-radius:.45rem;color:var(--card-accent-text,var(--accent-dark));font-size:.83rem;font-weight:640}
  .home .app-blueprint:hover,.home .app-customize:hover{background:var(--card-accent-surface,#f1ebfc);text-decoration:none}
  .card-footer{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.25rem .75rem;border-top:1px solid var(--card-border,var(--line));border-radius:0 0 .9rem .9rem;padding:.2rem .7rem;background:#faf9fc}
  .card-audience{grid-column:1/-1;color:var(--muted);font-size:.8rem;font-weight:580}
  .directory-group{margin:1.5rem 0 .75rem;font-size:1.12rem;letter-spacing:-.02em}
  .card-type{grid-column:2;grid-row:2;color:#605578;font-size:.8rem}
  .card-title{grid-column:2;grid-row:1;font-size:1.04rem;font-weight:670;letter-spacing:-.025em;overflow-wrap:anywhere}
  .app-card .arrow{grid-column:3;grid-row:2;align-self:center;justify-self:end;color:var(--card-accent,var(--accent))}
  .demo-intro{max-width:63ch;margin:-.35rem 0 1.3rem;color:var(--muted);text-wrap:pretty}
  .showcase-demos .app-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:1.05rem}
  .showcase-demos .with-blueprint{border-radius:1rem}
  .showcase-demos .app-card{align-content:start;gap:.45rem .9rem;padding:clamp(1rem,2.6vw,1.65rem)}
  .showcase-demos .card-monogram{grid-column:1;grid-row:1 / 3;align-self:start;width:2.55rem;height:2.55rem;border-radius:.65rem;font-size:.92rem}
  .showcase-demos .card-type{grid-column:2;grid-row:1;font-size:.72rem;font-weight:730;letter-spacing:.075em;text-transform:uppercase;color:var(--card-accent-text,#605578)}
  .showcase-demos .card-title{grid-column:2;grid-row:2;font-size:clamp(1.3rem,2.5vw,1.8rem);line-height:1.15}
  .showcase-demos .card-description{grid-column:1/-1;grid-row:3;color:var(--muted);max-width:47ch;font-size:.94rem;text-wrap:pretty;margin-top:.2rem}
  .showcase-demos .card-audience{grid-row:4}
  .showcase-demos .app-card .arrow{grid-column:3;grid-row:2}
  .showcase-demos .card-footer{padding:.25rem clamp(.65rem,2vw,1.15rem);border-radius:0 0 1rem 1rem}
  @media(max-width:600px){.showcase-demos .app-grid{grid-template-columns:minmax(0,1fr)}}
  .home-warning,.home-empty{padding:1rem 1.2rem;border:1px solid var(--line);border-radius:.8rem;background:white}
  .home-warning{margin-bottom:1rem;background:#fff8e8;border-color:#eadbb7;color:#65481d}
  .home-warning summary{cursor:pointer;font-weight:700}.warning-count{margin-left:.4rem}
  .home-warning p,.home-warning pre{margin:.5rem 0 0}.home-warning pre{white-space:pre-wrap;overflow-wrap:anywhere}
  .home-empty h3{margin:0 0 .3rem}.home-empty p{margin:0;color:var(--muted)}
  .home .how-section{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1fr);align-items:center;gap:clamp(1.8rem,7vw,6rem);padding:clamp(1.3rem,5.5vw,4rem);background:radial-gradient(ellipse at top right,#3a2a64,#231b38 68%);color:#f7f2ff;border-radius:1.15rem}
  .how-section p{max-width:27rem;margin:1rem 0 0;color:#d7cde7;font-size:1.03rem;text-wrap:pretty}
  .blueprint{min-width:0;overflow:hidden;margin:0;border:1px solid #5b4b72;border-radius:.8rem;background:#1a1428;box-shadow:0 16px 36px -14px rgba(10,6,24,.55)}
  .blueprint figcaption{display:flex;align-items:center;gap:.45rem;padding:.65rem .95rem;border-bottom:1px solid #504264;background:#302541;color:#f4edfc;font:650 .75rem/1.4 ui-monospace,monospace}
  .blueprint figcaption::before{content:"";width:.5rem;height:.5rem;border-radius:50%;background:#8c6ff7;box-shadow:.8rem 0 0 #5b4b72,1.6rem 0 0 #5b4b72;margin-right:1.7rem;flex:none}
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
  @media(prefers-color-scheme:dark){
    :root{--paper:#101525;--ink:#f2f4ff;--muted:#c0cbe2;--line:#344363;--accent:#b6a8ff;--accent-dark:#f2eeff}
    .home-header{background:rgba(16,21,37,.84);border-bottom-color:#27334d}
    .runtime-label{background:#192237;border-color:#2e3d5c}
    .home-header nav,.runtime-label{color:#c0cbe2}
    .home .skip-link{background:#192237;color:#f2f4ff}
    .home .home-hero{background:radial-gradient(ellipse 70% 78% at 50% 87%,#261c4b 0%,#181430 48%,var(--paper) 100%)}
    .home .primary-action{color:#101525;box-shadow:0 6px 18px rgba(0,0,0,.35)}
    .home .primary-action:hover{background:#d4caff;color:#101525}
    .home .outline-action{background:#192237;border-color:#465675;color:#f2eeff}
    .preview-window{border-color:#2e3d5c;background:#2e3d5c;box-shadow:0 2rem 4rem -1.5rem rgba(0,0,0,.65)}
    .preview-chrome{background:#141c2f;color:#c0cbe2}
    .preview-dots i{background:#344363}
    .preview-url{background:#192237;color:#f2eeff}
    .preview-chip{color:#86efac}
    .preview-rail,.preview-detail{background:#141c2f;color:#c0cbe2}
    .preview-rail .preview-identity{color:#f2f4ff}
    .preview-rail em{background:#192237;border-color:#344363;color:#f2eeff}
    .preview-monogram{background:#b6a8ff;color:#101525}
    .preview-rail .preview-current{background:#322858;color:#f2eeff}
    .preview-main{background:#192237}
    .preview-heading p,.preview-detail-top p,.preview-metrics dt,.preview-detail dt,.preview-request small,.app-preview figcaption{color:#c0cbe2}
    .preview-metrics>div{background:#141c2f;border-color:#2e3d5c}
    .preview-activity li,.preview-detail dl>div+div{border-top-color:#2e3d5c}
    .preview-approved{background:#133829;color:#86efac}
    .preview-escalated{background:#322858;color:#d4caff}
    .home .flagship-links a{background:#322858;border-color:#465675;color:#f2eeff}
    .app-grid li{box-shadow:0 2px 10px rgba(0,0,0,.3)}
    .app-card,.with-blueprint{background:#192237;border-color:#344363}
    .app-card:hover{background:#222c44;border-color:var(--card-accent,var(--accent))}
    .card-type{color:#c0cbe2}
    .card-footer{background:#141c2f;border-top-color:#344363}
    .showcase-demos .card-type,.home .app-blueprint,.home .app-customize{color:#f2eeff}
    .home-empty{background:#192237;border-color:#344363}
    .home-warning{background:#332612;border-color:#6d5126;color:#fde68a}
  }
`;
