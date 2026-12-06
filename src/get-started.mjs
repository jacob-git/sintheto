import { readFileSync } from 'node:fs';
import manifest from '../package.json' with { type: 'json' };
import { getStartedPath, studioPath } from './application.mjs';
import { esc } from './render.mjs';
import { tokenCss } from './theme.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';

export const starterDownloadPath = getStartedPath + '/welcome.json';
export const setupCopyPath = getStartedPath + '/copy.js';
export const setupCopyScript = readFileSync(new URL('./get-started-client.mjs', import.meta.url), 'utf8');

export const welcomeBlueprint = {
  version: 1,
  id: 'welcome',
  title: 'Welcome',
  blocks: [{ type: 'text', heading: 'Welcome', body: 'Your first Sintheto app is running.' }]
};

const packFile = manifest.name.replace(/^@/, '').replace('/', '-') + '-' + manifest.version + '.tgz';
const install = 'npm install --offline --ignore-scripts --no-audit --no-fund /path/to/' + packFile;
const serve = 'npm exec --offline -- sintheto validate ./blueprints\nnpm exec --offline -- sintheto serve ./blueprints --data-dir ./records';
const embed = `import { createAppServer } from '${manifest.name}';

const server = createAppServer({
  directory: './blueprints',
  dataDirectory: './records'
});

server.listen(3000, '127.0.0.1', () => {
  console.log('Open http://127.0.0.1:' + server.address().port + '/welcome');
});`;

function snippet(id, label, code) {
  return '<div class="snippet"><div class="snippet-bar"><span>' + esc(label) + '</span>' +
    '<button type="button" data-copy="' + esc(id) + '" aria-label="Copy ' + esc(label) +
    '" hidden>Copy</button></div><pre tabindex="0"><code id="' + esc(id) + '">' + esc(code) +
    '</code></pre><p role="status" class="copy-status"></p></div>';
}

const css = `
  :root{color-scheme:light;${tokenCss(lightPalette)}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.55 ${uiFont}}
  a{color:var(--sin-accent-text);text-underline-offset:.2em}
  :focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
  .wrap{width:min(100% - 2rem,62rem);margin-inline:auto}
  .bar{background:var(--sin-surface);border-bottom:1px solid var(--sin-border)}
  .bar .wrap{min-height:4rem;display:flex;justify-content:space-between;align-items:center;gap:.75rem}
  .brand{display:flex;align-items:center;gap:.55rem;color:inherit;text-decoration:none;font-weight:740}
  .brand svg{width:2rem;height:2rem;flex:none}
  main{padding-block:clamp(1.7rem,5vw,3.8rem) 3.5rem}
  .intro{margin-bottom:1.25rem}
  h1,h2{line-height:1.1;overflow-wrap:anywhere}
  h1{font-size:clamp(2.55rem,6vw,4.35rem);letter-spacing:-.055em;margin:0}
  h2{font-size:1.23rem;letter-spacing:-.025em;margin:0 0 .55rem}
  p{margin:.5rem 0 .85rem;overflow-wrap:anywhere}
  .intro p,.muted{color:var(--sin-muted)}
  .paths{display:flex;flex-wrap:wrap;gap:.35rem;width:fit-content;max-width:100%;background:var(--sin-surface);padding:.35rem;border:1px solid var(--sin-border);border-radius:.65rem;margin:0 0 1rem}
  .paths a{padding:.45rem .75rem;border-radius:.4rem;text-decoration:none;font-size:.92rem;font-weight:660}
  .paths a[aria-current]{background:var(--sin-accent-surface)}
  section{min-width:0;margin-bottom:1rem;padding:clamp(1rem,3vw,1.5rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface)}
  .snippet{min-width:0;margin:.9rem 0 .65rem;border:1px solid #d7cce9;border-radius:.65rem;overflow:hidden}
  .snippet-bar{display:flex;justify-content:space-between;align-items:center;gap:.5rem;min-height:2.5rem;padding:.35rem .75rem;background:#f1ebfc;color:var(--sin-accent-text);font-size:.86rem;font-weight:670}
  .snippet button,.download{display:inline-flex;align-items:center;min-height:2.15rem;padding:.32rem .65rem;border:1px solid var(--sin-input-border);border-radius:.45rem;background:#fff;color:var(--sin-accent-text);text-decoration:none;cursor:pointer;font:inherit;font-weight:670}
  button[hidden]{display:none}
  pre{margin:0;background:#241d38;color:#f1ebfc;padding:.85rem 1rem;overflow:auto;font:.87rem/1.65 ui-monospace,Menlo,monospace}
  .copy-status{margin:0;padding:.45rem .75rem;color:var(--sin-muted);font-size:.84rem}
  .copy-status:empty{display:none}
  .local-address{display:inline-block;margin-top:.22rem;font-size:1rem;font-weight:680}
  .guide-footer{margin-top:1.25rem;color:var(--sin-muted);font-size:.91rem}
  @media(max-width:36rem){pre{white-space:pre-wrap;overflow-wrap:anywhere}}
`;

export function getStartedPage(path, studio) {
  const embedding = path === 'embed';
  const title = embedding ? 'Embed in Node.js' : 'Run it yourself';
  const description = embedding ? 'Add the Sintheto runtime to a Node.js project and serve blueprints from that project.' :
    'Run the Sintheto CLI on your own machine and serve a folder of app blueprints.';
  const localHost = 'http://127.0.0.1:3000/welcome';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + title + ' | Sintheto</title><style>' + css + '</style></head><body>' +
    '<header class="bar"><div class="wrap"><a class="brand" href="/">' + sinthetoMark + '<span>Sintheto</span></a>' +
    '<a href="/">Back to homepage</a></div></header><main class="wrap">' +
    '<header class="intro"><h1>' + title + '</h1><p>' + description + '</p></header>' +
    '<nav class="paths" aria-label="Setup paths"><a href="' + getStartedPath + '"' + (!embedding ? ' aria-current="page"' : '') +
    '>Run it yourself</a><a href="' + getStartedPath + '?path=embed"' + (embedding ? ' aria-current="page"' : '') +
    '>Embed in Node.js</a></nav>' +
    '<section><h2>Install Sintheto</h2><p>You’ll need Node.js 22 or newer and a private Sintheto package build. ' +
    'If you have a checkout of Sintheto, run <code>npm pack --ignore-scripts</code> there to build the package.</p>' +
    '<p>In the project that will host your apps, run <code>npm init -y</code> if it needs a <code>package.json</code>. ' +
    'Replace the path below with the location of your package file.</p>' + snippet('install-code', 'install command', install) + '</section>' +
    '<section><h2>Add a blueprint</h2><p>In the same project, create a <code>blueprints</code> folder and save the starter as ' +
    '<code>blueprints/welcome.json</code>. You can also use a JSON blueprint you exported from Studio.</p>' +
    '<a class="download" href="' + starterDownloadPath + '">Download welcome.json</a></section>' +
    '<section><h2>' + (embedding ? 'Start the runtime from Node.js' : 'Start the runtime with the CLI') + '</h2>' +
    (embedding ? '<p>Save this as <code>server.mjs</code> in the project root.</p>' + snippet('embed-code', 'server.mjs', embed) +
      '<p>Start it from the project root.</p>' + snippet('start-code', 'start command', 'node server.mjs') :
      '<p>Run these commands from the project root.</p>' + snippet('serve-code', 'CLI commands', serve)) +
    '<p>With port 3000 available, the local app opens at<br><a class="local-address" href="' + localHost + '">' + localHost + '</a>. ' +
    'The blueprint’s <code>id</code> sets the URL path.</p></section>' +
    '<p class="guide-footer">Keep blueprints in your repository and app records in <code>./records</code> outside version control. ' +
    (studio ? '<a href="' + studioPath + '">Open Studio</a> to customize or export a blueprint.' : '') + '</p></main>' +
    '<script type="module" src="' + setupCopyPath + '"></script></body></html>';
}
