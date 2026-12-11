import { tokenCss } from './theme.mjs';
import { lightPalette, uiFont } from './ui-design.mjs';

export const BUILDER_THEME_PRESETS = {
  default: {
    canvas: '#fcfbfe', surface: '#ffffff', text: '#211b34', muted: '#5a5072',
    border: '#e1d9ee', inputBorder: '#7d6ca0', accent: '#6138d1',
    accentSurface: '#f2ecfc', accentText: '#492aa6', font: 'system-ui,-apple-system,sans-serif'
  },
  northline: {
    canvas: '#eef2f8', surface: '#ffffff', text: '#18243a', muted: '#45546b',
    border: '#d3ddec', inputBorder: '#64748b', accent: '#4338ca',
    accentSurface: '#e6eaff', accentText: '#312e81', font: 'system-ui,-apple-system,sans-serif'
  },
  facilities: {
    canvas: '#f0f7f7', surface: '#ffffff', text: '#102c31', muted: '#3e5c60',
    border: '#c9dfe1', inputBorder: '#5c7e85', accent: '#006b68',
    accentSurface: '#dcf2ee', accentText: '#07524e', font: 'Avenir Next,Segoe UI,sans-serif'
  },
  'service-desk': {
    canvas: '#f5f2ed', surface: '#ffffff', text: '#213047', muted: '#49596e',
    border: '#e0d9cf', inputBorder: '#66758a', accent: '#1456a0',
    accentSurface: '#e3edf8', accentText: '#164777', font: 'system-ui,-apple-system,sans-serif'
  },
  editorial: {
    canvas: '#faf8f2', surface: '#ffffff', text: '#2b2418', muted: '#5c5240',
    border: '#e2dac8', inputBorder: '#7d7057', accent: '#7a5311',
    accentSurface: '#f4ead4', accentText: '#5d3e0a', font: 'Iowan Old Style,Palatino Linotype,Georgia,serif'
  },
  midnight: {
    dark: true,
    canvas: '#121626', surface: '#1a2138', text: '#f1f4ff', muted: '#b5c0dc',
    border: '#344162', inputBorder: '#6c7fa3', accent: '#b6a8ff',
    accentSurface: '#2c2452', accentText: '#dcd2ff', font: 'system-ui,-apple-system,sans-serif'
  }
};

export const builderCss = `
:root{color-scheme:light dark;${tokenCss(lightPalette)};--builder-code-bg:#211b34;--builder-code-ink:#f2ecff;--builder-panel-bg:#ffffff;--builder-rail-bg:#faf8fd}
@media(prefers-color-scheme:dark){
  :root{--sin-canvas:#101525;--sin-surface:#192237;--sin-text:#f2f4ff;--sin-muted:#c0cbe2;--sin-border:#344363;--sin-input-border:#6c7fa3;--sin-accent:#b6a8ff;--sin-accent-surface:#2e2554;--sin-accent-text:#ece6ff;--sin-focus:#d4caff;--sin-success-surface:#133829;--sin-success-text:#86efac;--sin-danger-surface:#451822;--sin-danger-text:#fda4af;--builder-panel-bg:#161e31;--builder-rail-bg:#141b2c;--builder-code-bg:#0d101c}
  .builder-bar,.builder-toolbar{background:rgba(22,30,49,.92)}
}
*{box-sizing:border-box}
[hidden]{display:none !important}
html,body{margin:0;padding:0;color:var(--sin-text);background:var(--sin-canvas);font:0.95rem/1.5 ${uiFont};max-width:100%}
a{color:var(--sin-accent-text);text-underline-offset:.2em}
:focus-visible{outline:2px solid var(--sin-focus);outline-offset:2px}
.skip-link{position:absolute;left:-9999px;top:0;padding:.55rem .9rem;background:var(--sin-surface);color:var(--sin-accent-text);font-weight:700;border:2px solid var(--sin-focus);border-radius:.5rem;z-index:80}
.skip-link:focus{left:.8rem;top:.75rem}

.builder-bar{position:sticky;top:0;z-index:30;background:rgba(255,255,255,.9);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--sin-border)}
.builder-bar-inner{width:min(100%,96rem);margin-inline:auto;padding:.55rem clamp(.75rem,2vw,1.5rem);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.5rem 1rem}
.builder-brand-wrap{display:inline-flex;align-items:center;gap:.55rem}
.builder-brand{display:inline-flex;align-items:center;gap:.5rem;color:var(--sin-text);text-decoration:none;font-size:1.08rem;font-weight:750;letter-spacing:-.04em}
.builder-brand svg{width:1.75rem;height:1.75rem;flex:none}
.builder-badge{display:inline-flex;align-items:center;padding:.12rem .5rem;border:1px solid var(--sin-border);border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.73rem;font-weight:700}
.builder-top-nav{display:flex;align-items:center;flex-wrap:wrap;gap:.2rem .4rem}
.builder-top-nav a{padding:.32rem .6rem;border-radius:.45rem;color:var(--sin-muted);text-decoration:none;font-size:.87rem;font-weight:620;white-space:nowrap}
.builder-top-nav a:hover,.builder-top-nav a[aria-current="page"]{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.builder-top-nav a[aria-current="page"]{font-weight:700}

.builder-toolbar{border-bottom:1px solid var(--sin-border);background:var(--builder-panel-bg)}
.builder-toolbar-inner{width:min(100%,96rem);margin-inline:auto;padding:.55rem clamp(.75rem,2vw,1.5rem);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.55rem .8rem}
.toolbar-group{display:flex;align-items:center;flex-wrap:wrap;gap:.4rem}
.toolbar-label{font-size:.78rem;font-weight:700;color:var(--sin-muted);margin-inline-end:.15rem}
.builder-select{min-height:2.1rem;padding:.28rem .55rem;border:1px solid var(--sin-input-border);border-radius:.5rem;background:var(--sin-surface);color:var(--sin-text);font:inherit;font-size:.84rem;font-weight:600;max-width:16rem}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.32rem;min-height:2.1rem;padding:.3rem .68rem;border:1px solid var(--sin-input-border);border-radius:.5rem;background:var(--sin-surface);color:var(--sin-text);font:inherit;font-size:.82rem;font-weight:640;cursor:pointer;white-space:nowrap;text-decoration:none}
.btn:hover:not(:disabled){border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn-primary{background:var(--sin-accent);border-color:var(--sin-accent);color:#fff}
.btn-primary:hover:not(:disabled){background:var(--sin-accent);color:#fff;filter:brightness(1.06)}
.btn-sm{min-height:1.75rem;padding:.18rem .48rem;font-size:.75rem}

.segmented{display:inline-flex;padding:.16rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas)}
.segmented button{min-height:1.78rem;padding:.2rem .6rem;border:0;border-radius:.42rem;background:transparent;color:var(--sin-muted);font:inherit;font-size:.8rem;font-weight:640;cursor:pointer}
.segmented button[aria-pressed="true"]{background:var(--builder-panel-bg);color:var(--sin-accent-text);box-shadow:0 1px 2px rgba(15,23,42,.08);font-weight:720}

.validity-pill{display:inline-flex;align-items:center;gap:.3rem;min-height:1.85rem;padding:.18rem .6rem;border-radius:999px;font-size:.76rem;font-weight:700;border:1px solid var(--sin-border)}
.validity-pill.is-valid{background:var(--sin-success-surface,#e8f6ee);color:var(--sin-success-text,#14532d);border-color:color-mix(in srgb,currentColor 25%,transparent)}
.validity-pill.is-invalid{background:var(--sin-danger-surface,#feecec);color:var(--sin-danger-text,#7f1d1d);border-color:color-mix(in srgb,currentColor 25%,transparent)}
.toolbar-status{font-size:.8rem;color:var(--sin-muted);min-width:0}

.builder-shell{width:min(100%,96rem);margin-inline:auto;display:grid;grid-template-columns:17.5rem minmax(0,1fr) 19rem;min-height:calc(100vh - 7.6rem);align-items:stretch}
.builder-left,.builder-right{background:var(--builder-rail-bg);padding:.9rem;display:flex;flex-direction:column;gap:1rem;min-width:0}
.builder-left{border-inline-end:1px solid var(--sin-border)}
.builder-right{border-inline-start:1px solid var(--sin-border)}

.rail-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.2rem;padding:.2rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas)}
.rail-tabs button{min-height:1.95rem;padding:.22rem .35rem;border:0;border-radius:.42rem;background:transparent;color:var(--sin-muted);font:inherit;font-size:.8rem;font-weight:660;cursor:pointer}
.rail-tabs button[aria-selected="true"]{background:var(--builder-panel-bg);color:var(--sin-accent-text);box-shadow:0 1px 2px rgba(15,23,42,.08);font-weight:730}
.rail-tab-panel{display:grid;gap:1rem}
.rail-tab-panel[hidden]{display:none}
.model-card{border:1px solid var(--sin-border);border-radius:.65rem;background:var(--builder-panel-bg);padding:.65rem;display:grid;gap:.48rem}
.state-pill{display:inline-flex;align-items:center;padding:.08rem .42rem;border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.71rem;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.rule-row{display:grid;gap:.35rem;padding:.48rem;border:1px solid var(--sin-border);border-radius:.5rem;background:var(--sin-canvas)}
.rail-section{display:grid;gap:.55rem}
.rail-header{display:flex;align-items:center;justify-content:space-between;gap:.4rem}
.rail-title{margin:0;font-size:.76rem;font-weight:760;letter-spacing:.06em;text-transform:uppercase;color:var(--sin-muted)}
.page-list{list-style:none;margin:0;padding:0;display:grid;gap:.3rem}
.page-row{display:flex;align-items:center;gap:.2rem}
.page-btn{flex:1;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:.4rem;padding:.42rem .55rem;border:1px solid var(--sin-border);border-radius:.5rem;background:var(--builder-panel-bg);color:var(--sin-text);font:inherit;font-size:.83rem;font-weight:620;text-align:left;cursor:pointer}
.page-btn span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.page-btn[aria-current="page"]{border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text);font-weight:720}
.page-count{font-size:.72rem;color:var(--sin-muted);font-variant-numeric:tabular-nums}
.page-move,.page-remove{min-height:1.85rem;padding:.15rem .36rem;font-size:.74rem}

.palette-filter{width:100%;min-height:2.1rem;padding:.32rem .6rem;border:1px solid var(--sin-input-border);border-radius:.5rem;background:var(--builder-panel-bg);color:var(--sin-text);font:inherit;font-size:.84rem}
.palette-group{margin:0 0 .55rem}
.palette-group h3{margin:0 0 .35rem;font-size:.74rem;font-weight:720;color:var(--sin-muted)}
.palette-list{display:grid;gap:.34rem}
.palette-item{display:grid;gap:.1rem;width:100%;padding:.48rem .6rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--builder-panel-bg);color:var(--sin-text);text-align:left;cursor:grab;font:inherit;transition:border-color .12s ease,transform .12s ease}
.palette-item:hover{border-color:var(--sin-accent);background:var(--sin-accent-surface)}
.palette-item:active{cursor:grabbing}
.palette-item strong{font-size:.83rem;font-weight:680;line-height:1.25}
.palette-item span{font-size:.73rem;color:var(--sin-muted);line-height:1.28}
.palette-item-badge{display:inline-flex;align-items:center;justify-self:start;margin-top:.12rem;padding:.04rem .38rem;border:1px solid var(--sin-border);border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.66rem;font-weight:700}

.builder-center{min-width:0;padding:1rem clamp(.75rem,2vw,1.35rem) 2.5rem;display:grid;gap:1rem;align-content:start}
.builder-center.mode-split{grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);align-items:start}
.builder-center.mode-canvas .json-pane{display:none}
.builder-center.mode-json .canvas-pane{display:none}
.builder-center.mode-flow .canvas-pane,.builder-center.mode-flow .json-pane{display:none}
.builder-center:not(.mode-flow) .flow-pane{display:none}

.canvas-pane{min-width:0}
.canvas-frame{border:1px solid var(--sin-border);border-radius:.95rem;background:#ffffff;color:#1b152b;box-shadow:0 6px 20px -10px rgba(15,23,42,.12);padding:clamp(.95rem,2.4vw,1.4rem);min-height:24rem;transition:max-width .18s ease}
.canvas-frame.is-phone{max-width:390px;margin-inline:auto;border-width:2px}
.canvas-frame.is-dark{background:#121626;color:#f1f4ff;border-color:#344162;--sin-surface:#1a2138;--sin-border:#344162;--sin-muted:#b5c0dc;--sin-accent-surface:#2c2452;--sin-accent-text:#dcd2ff}
.canvas-frame.is-light{background:#ffffff;color:#1b152b;--sin-surface:#fcfbfe;--sin-border:#e1d9ee;--sin-muted:#5a5072;--sin-accent-surface:#f2ecfc;--sin-accent-text:#492aa6}
.canvas-app-nav{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem;padding:.45rem .6rem;margin-bottom:.8rem;border:1px solid var(--sin-border);border-radius:.65rem;background:var(--sin-surface)}
.canvas-app-nav-brand{font-size:.8rem;font-weight:750;margin-inline-end:.35rem;color:var(--sin-text)}
.canvas-nav-tab{min-height:1.75rem;padding:.18rem .55rem;border:1px solid transparent;border-radius:.45rem;background:transparent;color:var(--sin-muted);font:inherit;font-size:.78rem;font-weight:640;cursor:pointer}
.canvas-nav-tab:hover{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.canvas-nav-tab[aria-current="page"]{border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text);font-weight:730}
.canvas-detail-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.45rem;margin:-.25rem 0 .7rem;padding:.45rem .65rem;border:1px dashed var(--sin-border);border-radius:.55rem;background:var(--sin-surface);font-size:.78rem;color:var(--sin-muted)}
.canvas-app-header{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:.4rem .8rem;padding-bottom:.75rem;margin-bottom:.75rem;border-bottom:1px solid var(--sin-border)}
.canvas-app-header h1{margin:0;font-size:1.3rem;font-weight:760;letter-spacing:-.03em}
.canvas-app-sub{font-size:.78rem;color:var(--sin-muted)}
.canvas-notice{margin:.5rem 0;padding:.55rem .75rem;border:1px dashed var(--sin-border);border-radius:.6rem;color:var(--sin-muted);font-size:.84rem}

.canvas-stack{display:grid;gap:.38rem}
.builder-dropzone{min-height:.65rem;border-radius:.45rem;border:2px dashed transparent;display:flex;align-items:center;justify-content:center;font-size:.74rem;font-weight:660;color:var(--sin-muted);transition:all .12s ease}
.builder-dropzone.is-empty-zone{min-height:4.2rem;border-color:var(--sin-border);background:color-mix(in srgb,var(--sin-accent-surface) 38%,transparent);padding:.65rem}
.builder-dropzone.is-drop-target{min-height:2.2rem;border-color:var(--sin-accent,#6138d1);background:color-mix(in srgb,var(--sin-accent-surface,#f2ecfc) 85%,transparent);color:var(--sin-accent-text,#492aa6)}
.builder-dropzone.is-drop-target::after{content:"Drop component here"}

.canvas-block{border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-surface,#fcfbfe);padding:.75rem .85rem;cursor:pointer;transition:border-color .12s ease,box-shadow .12s ease}
.canvas-block:hover{border-color:#7d5ce6}
.canvas-block.is-selected{border-color:#6138d1;box-shadow:0 0 0 2px color-mix(in srgb,#6138d1 28%,transparent)}
.canvas-block-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.35rem .5rem}
.canvas-block-meta{display:flex;align-items:center;gap:.45rem;min-width:0}
.canvas-type-tag{display:inline-flex;align-items:center;padding:.1rem .45rem;border-radius:.38rem;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.71rem;font-weight:730;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.canvas-block-title{margin:0;font-size:.96rem;font-weight:710;overflow-wrap:anywhere}
.canvas-block-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.24rem}
.canvas-block-actions .btn{color:inherit;background:transparent;border-color:var(--sin-border)}
.canvas-block-summary{margin:.42rem 0 0;font-size:.81rem;color:var(--sin-muted);overflow-wrap:anywhere}
.canvas-block-children{margin-top:.65rem;padding:.55rem;border-radius:.6rem;border:1px dashed var(--sin-border);background:color-mix(in srgb,var(--sin-accent-surface) 22%,transparent);display:grid;gap:.34rem}
.canvas-block-children.preview-regions>.canvas-stack{grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:.55rem}
.canvas-frame.is-phone .canvas-block-children.preview-regions>.canvas-stack{grid-template-columns:minmax(0,1fr)}

.preview-body{margin-top:.65rem;display:grid;gap:.55rem}
.preview-copy{margin:0;font-size:.86rem;line-height:1.48;color:var(--sin-text);overflow-wrap:anywhere}
.preview-eyebrow{margin:0;font-size:.7rem;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:var(--sin-accent-text)}
.preview-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(8rem,1fr));gap:.48rem}
.preview-kpi-card{padding:.6rem .68rem;border:1px solid var(--sin-border);border-radius:.6rem;background:var(--sin-canvas);display:grid;gap:.16rem;text-align:left;font:inherit;color:inherit}
.preview-kpi-card.is-clickable{cursor:pointer}
.preview-kpi-card.is-clickable:hover{border-color:var(--sin-accent);background:var(--sin-accent-surface)}
.preview-kpi-card strong{font-size:1.18rem;font-weight:760;letter-spacing:-.025em;color:var(--sin-accent-text);font-variant-numeric:tabular-nums}
.preview-kpi-card span{font-size:.75rem;color:var(--sin-muted)}
.preview-form{display:grid;gap:.45rem;padding:.6rem;border:1px solid var(--sin-border);border-radius:.6rem;background:var(--sin-canvas)}
.preview-field{display:grid;gap:.16rem}
.preview-field span{font-size:.75rem;font-weight:650;color:var(--sin-muted)}
.preview-input{min-height:1.9rem;padding:.24rem .5rem;border:1px solid var(--sin-input-border,#8c9bbb);border-radius:.42rem;background:var(--sin-surface);color:var(--sin-muted);font-size:.78rem;display:flex;align-items:center}
.preview-btn{display:inline-flex;align-items:center;justify-self:start;padding:.32rem .72rem;border-radius:.45rem;background:var(--sin-accent,#6138d1);color:#fff;font-size:.76rem;font-weight:700}
.preview-link-btn,.preview-row-link{display:inline-flex;align-items:center;gap:.25rem;padding:.26rem .62rem;border:1px solid var(--sin-border);border-radius:.48rem;background:var(--sin-accent-surface);color:var(--sin-accent-text);font:inherit;font-size:.76rem;font-weight:690;cursor:pointer;justify-self:start}
.preview-link-btn:hover,.preview-row-link:hover{border-color:var(--sin-accent)}
.preview-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}
.preview-search{flex:1;min-width:8rem;min-height:1.85rem;padding:.2rem .55rem;border:1px solid var(--sin-input-border,#8c9bbb);border-radius:.45rem;background:var(--sin-canvas);color:var(--sin-muted);font-size:.76rem;display:flex;align-items:center}
.preview-pill{display:inline-flex;align-items:center;padding:.14rem .48rem;border-radius:999px;border:1px solid var(--sin-border);background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.71rem;font-weight:690;white-space:nowrap}
.preview-table-wrap{overflow:auto;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas)}
.preview-table{width:100%;border-collapse:collapse;font-size:.78rem}
.preview-table th,.preview-table td{text-align:left;padding:.4rem .55rem;border-bottom:1px solid var(--sin-border)}
.preview-table th{font-size:.72rem;color:var(--sin-muted);font-weight:720;background:color-mix(in srgb,var(--sin-accent-surface) 32%,transparent)}
.preview-table tr:last-child td{border-bottom:0}
.preview-split{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.85fr);gap:.55rem}
.canvas-frame.is-phone .preview-split{grid-template-columns:minmax(0,1fr)}
.preview-detail-card{padding:.62rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas);display:grid;gap:.35rem}
.preview-detail-card h4{margin:0;font-size:.84rem;font-weight:730}
.preview-detail-dl{display:grid;gap:.24rem;margin:0;font-size:.76rem}
.preview-detail-dl div{display:flex;justify-content:space-between;gap:.4rem;border-bottom:1px solid color-mix(in srgb,var(--sin-border) 55%,transparent);padding-bottom:.16rem}
.preview-detail-dl dt{color:var(--sin-muted);font-weight:630}
.preview-detail-dl dd{margin:0;font-weight:620;text-align:right}
.preview-queue{display:grid;gap:.4rem}
.preview-queue-row{padding:.52rem .62rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.4rem}
.preview-queue-row strong{font-size:.82rem;font-weight:680}
.preview-chart{display:grid;gap:.45rem;padding:.6rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas)}
.preview-chart svg{width:100%;height:auto;display:block}
.preview-chart-legend{display:flex;flex-wrap:wrap;gap:.45rem .85rem;font-size:.74rem;color:var(--sin-muted)}
.preview-chart-legend span{display:inline-flex;align-items:center;gap:.3rem}
.preview-chart-legend i{display:inline-block;width:.65rem;height:.65rem;border-radius:2px}
.preview-dashboard-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));gap:.55rem}
.preview-widget{padding:.55rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas);display:grid;gap:.4rem}
.preview-widget h4{margin:0;font-size:.8rem;font-weight:720}

.flow-pane{min-width:0;border:1px solid var(--sin-border);border-radius:.95rem;background:var(--builder-panel-bg);padding:1rem;display:grid;gap:.9rem}
.flow-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.5rem}
.flow-head h2{margin:0;font-size:1.05rem;font-weight:750}
.flow-nav-strip{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem;padding:.55rem .65rem;border:1px solid var(--sin-border);border-radius:.65rem;background:var(--sin-canvas)}
.flow-svg-wrap{border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-canvas);padding:.6rem;overflow:auto}
.flow-svg-wrap svg{width:100%;min-width:26rem;height:auto;display:block}
.flow-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:.75rem}
.flow-card{border:1px solid var(--sin-border);border-radius:.7rem;background:var(--sin-canvas);padding:.7rem;display:grid;gap:.48rem;align-content:start}
.flow-card.is-active{border-color:var(--sin-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--sin-accent) 22%,transparent)}
.flow-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:.4rem}
.flow-card-head h3{margin:0;font-size:.9rem;font-weight:730}
.flow-edge-list{display:grid;gap:.3rem}
.flow-edge-btn{display:flex;align-items:center;justify-content:space-between;gap:.35rem;width:100%;padding:.32rem .5rem;border:1px solid var(--sin-border);border-radius:.45rem;background:var(--builder-panel-bg);color:var(--sin-text);font:inherit;font-size:.77rem;text-align:left;cursor:pointer}
.flow-edge-btn:hover{border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.flow-warning{padding:.55rem .72rem;border:1px solid color-mix(in srgb,var(--sin-danger-text,#7f1d1d) 30%,transparent);border-radius:.6rem;background:var(--sin-danger-surface,#feecec);color:var(--sin-danger-text,#7f1d1d);font-size:.8rem}

.json-pane{min-width:0;border:1px solid var(--sin-border);border-radius:.9rem;background:var(--builder-panel-bg);padding:.9rem;display:grid;gap:.75rem}
.json-pane-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.45rem}
.json-pane-head h2{margin:0;font-size:1rem;font-weight:740}
.json-stats{font-size:.78rem;color:var(--sin-muted);font-variant-numeric:tabular-nums}
.validation-box{border-radius:.6rem;padding:.58rem .72rem;font-size:.81rem}
.validation-box.is-valid{background:var(--sin-success-surface,#e8f6ee);color:var(--sin-success-text,#14532d)}
.validation-box.is-invalid{background:var(--sin-danger-surface,#feecec);color:var(--sin-danger-text,#7f1d1d)}
.validation-box ul{margin:.35rem 0 0;padding-left:1.15rem}
.json-pre{margin:0;padding:.85rem;border-radius:.7rem;background:var(--builder-code-bg);color:var(--builder-code-ink);font:400 .8rem/1.52 ui-monospace,SFMono-Regular,Menlo,monospace;max-width:100%;width:100%;max-height:36rem;overflow:auto;white-space:pre;tab-size:2}

.inspector-card{border:1px solid var(--sin-border);border-radius:.75rem;background:var(--builder-panel-bg);padding:.8rem;display:grid;gap:.65rem}
.inspector-card h2{margin:0;font-size:.95rem;font-weight:740}
.field-row{display:grid;gap:.22rem}
.field-row label{font-size:.78rem;font-weight:680;color:var(--sin-muted)}
.field-row input,.field-row textarea,.field-row select{width:100%;min-height:2.15rem;padding:.35rem .55rem;border:1px solid var(--sin-input-border);border-radius:.5rem;background:var(--sin-surface);color:var(--sin-text);font:inherit;font-size:.85rem}
.field-row textarea{min-height:4.5rem;resize:vertical}
.inspector-note{margin:0;font-size:.79rem;color:var(--sin-muted);line-height:1.45}
.inspector-divider{border:0;border-top:1px solid var(--sin-border);margin:.2rem 0}
.inspector-section-head{display:flex;align-items:center;justify-content:space-between;gap:.4rem;font-size:.8rem;font-weight:720;color:var(--sin-muted);margin-top:.15rem}
.check-row{display:flex;align-items:center;gap:.45rem;font-size:.82rem;font-weight:600;color:var(--sin-text);cursor:pointer}
.check-row input[type="checkbox"]{width:1rem;height:1rem;min-height:1rem;margin:0;accent-color:var(--sin-accent)}
.check-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(7rem,1fr));gap:.28rem .5rem;padding:.45rem .55rem;border:1px solid var(--sin-border);border-radius:.5rem;background:var(--sin-canvas)}
.sub-list{display:grid;gap:.45rem}
.sub-card{border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-canvas);padding:.55rem;display:grid;gap:.42rem}
.sub-card-head{display:flex;align-items:center;justify-content:space-between;gap:.4rem;font-size:.78rem;font-weight:720;color:var(--sin-muted)}

@media(max-width:1100px){
  .builder-shell{grid-template-columns:16rem minmax(0,1fr)}
  .builder-right{grid-column:1 / -1;border-inline-start:0;border-top:1px solid var(--sin-border)}
  .builder-center.mode-split{grid-template-columns:minmax(0,1fr)}
}
@media(max-width:780px){
  .builder-shell{grid-template-columns:minmax(0,1fr)}
  .builder-left{border-inline-end:0;border-bottom:1px solid var(--sin-border)}
}
`;
