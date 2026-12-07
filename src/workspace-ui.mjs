import { uiFont } from './ui-design.mjs';

export const appCss = `
.app-body{--gutter:clamp(1rem,4vw,3.5rem);--panel-padding:clamp(1rem,2.5vw,1.65rem);margin:0;min-height:100vh;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.55 ${uiFont}}
.app-body[data-typography="humanist"]{font-family:"Avenir Next","Segoe UI",Arial,sans-serif}
.app-body[data-typography="humanist"] :is(h1,.ops-metrics dd,.app-identity,.app-nav a[aria-current="page"]){font-weight:700}
.app-body[data-density="compact"]{--panel-padding:clamp(.9rem,2vw,1.25rem);--app-panel-gap:.85rem;--app-row-gap:.5rem;--app-row-padding:.65rem;--app-cell-padding:.48rem}
.app-body *{box-sizing:border-box}
.app-body main{width:min(100%,74rem);min-width:0;margin-inline:auto;padding:clamp(1.8rem,5vw,4rem) var(--gutter) 4rem}
.app-body h1,.app-body h2,.app-body h3{line-height:1.12;overflow-wrap:anywhere;text-wrap:balance}
.app-body h1{margin:0;font-size:clamp(2.25rem,5vw,3.7rem);font-weight:735;letter-spacing:-.052em;scroll-margin-top:1rem}
.app-body h2{font-size:clamp(1.25rem,2.7vw,1.65rem);font-weight:690;letter-spacing:-.032em}
.app-body h3{font-size:1.12rem;letter-spacing:-.022em}
.app-body p{margin:.65rem 0;color:var(--sin-muted);overflow-wrap:anywhere}
.app-body a{color:var(--sin-accent-text);text-decoration-thickness:1px;text-underline-offset:.2em}
.app-body a:hover{text-decoration-thickness:2px}
.app-body :focus-visible{outline:2px solid var(--sin-focus);outline-offset:4px;border-radius:3px}
.app-body .skip-link{position:absolute;top:.65rem;left:var(--gutter);z-index:2;padding:.6rem .9rem;border:1px solid var(--sin-border);border-radius:.5rem;background:var(--sin-surface)}
.app-body .skip-link:not(:focus){clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
.app-problem{max-width:40rem;padding:var(--panel-padding);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface)}
.app-problem h1{font-size:clamp(1.8rem,4vw,2.65rem);text-wrap:wrap}
.app-problem .problem-code{margin:0 0 .5rem;font-size:.875rem;font-weight:650;font-variant-numeric:tabular-nums}
.app-problem a{display:inline-flex;align-items:center;min-height:44px;margin-top:.55rem;font-weight:650}
.app-page-heading{margin-bottom:clamp(1.25rem,3vw,2rem)}
.app-panels{display:grid;gap:var(--app-panel-gap,1.15rem);min-width:0}
.app-panels section{min-width:0;margin:0;padding:var(--panel-padding);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);color:var(--sin-text)}
.app-panels section>h2:first-child,.app-panels section>h3:first-child{margin:0 0 .8rem}
.app-panels section>p:last-child{margin-bottom:0}
.app-panels .text-block{padding:0;border:0;border-radius:0;background:none}
.app-panels .text-block>h2:first-child{margin-bottom:.35rem}
.text-block p{max-width:66ch}
.app-body .layout-stack,.app-body .layout-regions{padding:0;border:0;background:none}
.layout-content{display:grid;gap:1rem;min-width:0}
.layout-regions>.layout-content{grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))}
.theme-component{display:contents}
.app-body pre{white-space:pre-wrap;overflow-wrap:anywhere}

.app-masthead{background:var(--sin-navigation-surface,var(--sin-surface));border-bottom:1px solid var(--sin-border)}
.app-masthead-inner{display:flex;align-items:center;justify-content:space-between;gap:.6rem 1.2rem;width:min(100%,74rem);min-height:4.5rem;margin-inline:auto;padding:.8rem var(--gutter)}
.app-body .app-identity{display:inline-flex;align-items:center;gap:.65rem;color:var(--sin-text);font-weight:720;letter-spacing:-.025em;text-decoration:none;overflow-wrap:anywhere;line-height:1.28}
.app-identity svg{width:2rem;height:2rem;flex:none}
.app-nav{display:flex;align-items:center;gap:.3rem;flex-wrap:wrap;min-width:0}
.app-body .app-nav a{display:block;padding:.45rem .65rem;border-radius:.55rem;color:var(--sin-muted);text-decoration:none;font-size:.87rem;font-weight:620;overflow-wrap:anywhere}
.app-body .app-nav a:hover,.app-body .app-nav a[aria-current="page"]{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.app-body .app-nav a[aria-current="page"]{font-weight:720}
.app-body .app-nav .back-to-apps{margin-inline-start:.25rem;padding-inline-start:.8rem;border-inline-start:1px solid var(--sin-border);border-start-start-radius:0;border-end-start-radius:0}
.app-body .preview-note{display:table;margin:0 0 .8rem;padding:.25rem .65rem;border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.8rem}

.app-body :is(input,select,textarea,button){max-width:100%;font:inherit}
.app-body :is(input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea){min-width:0;width:100%;min-height:2.65rem;padding:.52rem .68rem;border:1px solid var(--sin-input-border);border-radius:.65rem;background:var(--sin-surface);color:var(--sin-text)}
.app-body :is(input[type=checkbox],input[type=radio]){width:1.05em;height:1.05em;margin:0;vertical-align:middle;accent-color:var(--sin-accent)}
.app-body button{min-height:2.65rem;padding:.52rem .92rem;border:1px solid var(--sin-accent);border-radius:.65rem;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.88rem;font-weight:690;cursor:pointer}
.app-body button:hover{box-shadow:inset 0 0 0 1px var(--sin-accent)}
.app-body :is(.workflow-entry,.entity-entry,.entity-controls,.entity-detail form){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr));align-items:end;gap:.8rem}
.app-body :is(.workflow-entry,.entity-entry,.entity-controls,.entity-detail form) label{display:grid;gap:.3rem;min-width:0;color:var(--sin-text);font-size:.86rem;font-weight:630}
.app-body .workflow-entry label{margin-bottom:.3rem}
.app-body form.workflow-entry{align-items:start}
.workflow-entry button{align-self:end}
.app-body .workflow-entry [aria-invalid="true"]{border-color:#bd5669}
.workflow-field-error{display:block;margin-top:.3rem;color:var(--sin-text);font-size:.82rem;font-weight:650}
.app-body .workflow-confirmation{flex:1 0 100%;margin:0 0 .35rem;padding:.55rem .8rem;border-inline-start:.25rem solid var(--sin-accent-text);border-radius:.35rem;color:var(--sin-text);background:var(--sin-canvas);font-weight:650}
.app-page-heading>.workflow-confirmation{margin-top:.8rem}
.app-body .workflow-form-error{padding:.7rem .85rem;border:1px solid #bd5669;border-radius:.65rem;color:var(--sin-text);background:var(--sin-canvas)}
.app-body :is(.workflow-entry,.entity-entry,.entity-controls,.entity-detail form) button{justify-self:start;background:var(--sin-accent);color:var(--sin-canvas)}
.app-body .workflow-entry{margin:0 0 1.25rem}
.workflow-entry+.empty-state,.entity-entry+.empty-state{margin-top:1rem}
.workflow-rows,.entity-saved,.records-list{display:grid;gap:var(--app-row-gap,.65rem);margin:0;padding:0;list-style:none}
.entity-saved{margin-top:1rem}
.workflow-rows>li,.entity-saved>li,.records-list>li{min-width:0;padding:var(--app-row-padding,.8rem) 1rem;border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-canvas);overflow-wrap:anywhere}
.workflow-record-heading{display:flex;align-items:center;justify-content:space-between;gap:.35rem .8rem;flex-wrap:wrap}
.workflow-record-heading strong{font-size:1.03rem;font-weight:700}
.record-state{display:inline-block;padding:.2rem .55rem;border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.76rem;font-weight:680;line-height:1.4}
.workflow-rows .workflow-run{margin:.55rem 0 0;font-size:.82rem}
.workflow-rows form{display:flex;align-items:center;flex-wrap:wrap;gap:.4rem .6rem;margin:.7rem 0 0}
.workflow-rows form label{display:inline-flex;align-items:center;gap:.4rem;font-size:.84rem;color:var(--sin-text)}
.workflow-rows form.workflow-decision-form{padding:.6rem 0;border-top:1px solid var(--sin-border)}
.workflow-rows .workflow-decision-form label:has(textarea){display:grid;flex-basis:100%;max-width:34rem}
.workflow-deadline-tag{display:inline-block;border:1px solid currentColor;border-radius:.4rem;padding:.12rem .4rem;font-size:.82rem}
.workflow-decision-options{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.65rem}
.workflow-decision-options>details{min-width:0;max-width:100%}
.workflow-decision-options>details[open]{flex-basis:100%}
.workflow-decision-options summary{display:list-item;width:fit-content;min-height:2.65rem;padding:.6rem .75rem;border:1px solid var(--sin-input-border);border-radius:.6rem;background:var(--sin-surface);color:var(--sin-text);cursor:pointer;font-size:.86rem;font-weight:680}
.workflow-decision-options summary:hover,.workflow-decision-options details[open]>summary{border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.workflow-rows .workflow-decision-options form{margin:.35rem 0 0;padding:.5rem 0 0;border-top:0}
.workflow-history{margin-top:1.35rem}
.workflow-history ol{list-style:none;margin:.65rem 0;padding:0;border-inline-start:2px solid var(--sin-border)}
.workflow-history li{padding:.2rem .75rem .7rem;overflow-wrap:anywhere}
.workflow-history li span,.workflow-history time{color:var(--sin-muted);font-size:.83rem}
.app-body .workflow-history li p{margin:.15rem 0}
.workflow-history-reason{white-space:pre-wrap}
.workflow-rows form .workflow-field-error{flex-basis:100%;margin:0}
.workflow-rows>li{scroll-margin-top:1rem}
.empty-state{padding:.75rem .9rem;border:1px dashed var(--sin-border);border-radius:.7rem;background:var(--sin-canvas);font-size:.92rem}

.entity-table{max-width:100%;overflow:auto;margin:.9rem 0;border:1px solid var(--sin-border);border-radius:.75rem}
.app-body table{width:100%;border-collapse:collapse;font-size:.9rem;text-align:start}
.app-body caption{text-align:start;padding:.67rem .8rem;color:var(--sin-muted);font-size:.8rem;font-weight:620}
.app-body :is(th,td){padding:var(--app-cell-padding,.67rem) .75rem;text-align:start;border-bottom:1px solid var(--sin-border);overflow-wrap:anywhere}
.app-body th{background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.8rem;font-weight:700}
.app-body tbody tr:last-child td{border-bottom:0}
.entity-table tr[data-selected]{background:var(--sin-accent-surface)}
.entity-table td a{font-weight:620}
.entity-money-totals{display:grid;grid-template-columns:max-content 1fr;gap:.25rem .8rem;margin:.65rem 0 1rem;font-variant-numeric:tabular-nums}
.entity-money-totals dd{margin:0;font-weight:650}
.entity-pager,.workflow-pagination{display:flex;align-items:center;gap:.75rem;flex-wrap:wrap;color:var(--sin-muted);font-size:.83rem}
.workflow-pagination{margin-top:.8rem}
.workflow-filter-panel{margin:0 0 .75rem;padding:.85rem;border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-canvas)}
.workflow-filters{display:flex;align-items:end;gap:.65rem;flex-wrap:wrap;scroll-margin-top:1rem}
.workflow-filters label{display:grid;gap:.3rem;flex:1 1 11rem;min-width:0;font-size:.86rem;font-weight:630}
.workflow-filters a{align-self:center;font-size:.88rem}
.app-body .workflow-result-count{margin:.55rem 0 0;font-size:.82rem}
.browse-detail-pattern{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,.85fr);align-items:start;gap:1rem}
.browse-detail-pattern>div{min-width:0}
.entity-detail a{display:inline-block;margin-bottom:.5rem;font-size:.88rem}
.entity-detail dl{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1fr);gap:.4rem .85rem;margin:.45rem 0 .9rem}
.entity-conflict ul{display:grid;gap:.45rem;list-style:none;margin:.65rem 0;padding:0}
.entity-conflict li{padding:.6rem .7rem;border:1px solid var(--sin-border);border-radius:.55rem;overflow-wrap:anywhere}
.entity-detail .entity-conflict dl{margin-bottom:0}
.entity-detail dt,.record-facts dt,.workflow-values dt,.workflow-register-cards dt{color:var(--sin-muted);font-size:.78rem;font-weight:650;overflow-wrap:anywhere}
.entity-detail dd,.record-facts dd,.workflow-values dd,.workflow-register-cards dd{margin:0;overflow-wrap:anywhere}
.record-facts,.workflow-values,.workflow-register-cards dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8.75rem),1fr));gap:.5rem .8rem;margin:.55rem 0 0}
.record-facts>div{min-width:0;padding:.65rem .75rem;border:1px solid var(--sin-border);border-radius:.65rem;background:var(--sin-canvas)}
.app-panels .entity-detail{margin-top:.8rem}
.app-panels .browse-detail-panel .entity-detail{margin-top:0}
.entity-mobile-cards,.workflow-register-cards{display:none;list-style:none;margin:.75rem 0;padding:0}
:is(.entity-mobile-cards,.workflow-register-cards)>li{min-width:0;margin:0;padding:var(--app-row-padding,.8rem) .9rem;border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-surface)}
.entity-mobile-cards dl{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:.22rem .65rem;margin:0 0 .5rem}
.entity-mobile-cards dt{color:var(--sin-muted);font-size:.8rem;font-weight:620;overflow-wrap:anywhere}
.entity-mobile-cards dd{margin:0;overflow-wrap:anywhere}
:is(.entity-mobile-cards,.workflow-register-cards) a{display:inline-block;padding:.28rem 0;font-weight:660}
.entity-mobile-cards li[data-selected]{background:var(--sin-accent-surface)}
.workflow-register-cards .record-state{margin-left:.45rem}

.content-index-form{display:grid;gap:.35rem;max-width:38rem}
.content-index-form label{font-weight:650}
.content-index-controls{display:flex;align-items:center;flex-wrap:wrap;gap:.55rem}
.content-index-controls input{flex:1 1 12rem;min-width:0}
.app-body .content-index-controls button{background:var(--sin-accent);color:var(--sin-canvas)}
.content-index-count{font-size:.85rem}
.content-index-cards{list-style:none;margin:.7rem 0 0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}
@media(max-width:38rem){.content-index-cards{grid-template-columns:1fr}}
.content-index-cards li{padding:1rem;border:1px solid var(--sin-border);border-radius:calc(var(--sin-radius) * .75);background:var(--sin-canvas);min-width:0}
.content-index-cards h3{margin:0}
.app-body .content-index-cards .content-index-topic{margin:.4rem 0 0;color:var(--sin-text);font-weight:650;font-size:.84rem}
.app-body .content-index-cards li p:last-child{margin:.4rem 0 0;font-size:.9rem}
.content-pattern{display:grid;gap:1rem;min-width:0}
.content-sections{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem;min-width:0}
.content-pattern>header{padding:clamp(1.2rem,3.8vw,2.7rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-accent-surface)}
.content-pattern>header h2{margin:0;color:var(--sin-text);font-size:clamp(1.4rem,3.6vw,2.5rem)}
.content-pattern>header p{max-width:60ch;margin:.55rem 0 0}
.app-panels:has(.ops-overview) .content-pattern>header{padding:.55rem 0 0;border:0;background:none}
.app-panels:has(.ops-overview) .content-pattern>header h2{font-size:clamp(1.25rem,2.7vw,1.65rem)}
.app-body .form-pattern-intro{max-width:65ch;margin:0 0 .55rem}
.ops-hero{padding:clamp(1.2rem,3.6vw,2.6rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-accent-surface);background:radial-gradient(ellipse at top right,var(--sin-accent-surface),var(--sin-surface) 76%)}
.ops-hero .ops-eyebrow{margin:0 0 .5rem;color:var(--sin-accent-text);font-size:.73rem;font-weight:730;letter-spacing:.09em;text-transform:uppercase}
.ops-hero h2{max-width:24ch;margin:0;font-size:clamp(1.6rem,4vw,3rem);letter-spacing:-.044em}
.ops-hero p{max-width:65ch}
.ops-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.55rem;margin-top:1.05rem}
.app-body .ops-actions a{display:inline-block;padding:.5rem .82rem;border:1px solid var(--sin-input-border);border-radius:.65rem;background:var(--sin-surface);color:var(--sin-accent-text);font-size:.88rem;font-weight:670;text-decoration:none}
.app-body .ops-actions a:first-child{background:var(--sin-accent);color:var(--sin-canvas);border-color:var(--sin-accent)}
.app-body .ops-actions a:hover{text-decoration:underline}
.ops-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.7rem;margin:.85rem 0 0}
.ops-metrics>div{min-width:0;padding:.85rem 1rem;border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface)}
.ops-metrics dt{color:var(--sin-muted);font-size:.82rem;font-weight:635}
.ops-metrics dd{margin:.18rem 0 0;font-size:clamp(1.45rem,3.4vw,2.2rem);letter-spacing:-.05em;font-weight:740;line-height:1.1;overflow-wrap:anywhere}
.ops-metrics .ops-metric-link{margin:.32rem 0 -.22rem;font-size:.82rem;line-height:1.3;letter-spacing:0;font-weight:650}
.ops-metric-link a{display:inline-flex;align-items:center;gap:.25rem;min-height:2.75rem;text-underline-offset:.19em}

[data-table-mount]{min-width:0;--pd-surface:var(--sin-surface);--pd-border:var(--sin-border);--pd-text:var(--sin-text);--pd-accent:var(--sin-accent)}
/* The pinned table pack puts its toolbar first under the root. */
[data-table-mount] .pt-table-root>div:first-child{flex-wrap:wrap}
[data-table-mount] .pt-table-root>div:first-child>div{min-width:0;max-width:100%;flex-wrap:wrap}
.pallattu-chart-mount:not([hidden]),.pallattu-deck-mount:not([hidden]){min-height:250px}
.pallattu-deck-mount .pd-chart-export-bar{display:none}

@media(max-width:650px){
 .app-masthead-inner{flex-wrap:wrap;justify-content:flex-start}
 .app-nav{gap:.2rem}
 .app-body .app-nav a{padding:.4rem .55rem}
 .browse-detail-pattern{grid-template-columns:minmax(0,1fr)}
 .entity-adaptive-table,.workflow-register-table{display:none}
 .entity-mobile-cards,.workflow-register-cards{display:grid;gap:.55rem}
 .browse-detail-pattern[data-selection-active="true"]>.browse-list,.browse-detail-pattern[data-selection-active="false"]>.browse-detail-panel{display:none}
 [data-table-mount] .pt-table-root>div:first-child>div{flex-basis:100%}
 [data-table-mount] .pt-table-root>div:first-child details>div{inset-inline-start:0;inline-size:max-content;max-inline-size:calc(100vw - 4rem)}
}
@media(max-width:430px){
 .app-body,.app-body[data-density="compact"]{--panel-padding:.88rem}
 .app-body main{padding-top:1.55rem}
 .ops-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
 .ops-metrics>div{padding:.7rem}
 .app-body .entity-controls{grid-template-columns:repeat(2,minmax(0,1fr));gap:.65rem}
 .entity-controls:not(.entity-controls-compact) label:has(input[name$=".q"]){grid-column:1/-1}
}
.app-body .entity-controls-compact{display:block}
.entity-primary-controls{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.55rem;align-items:end}
.entity-secondary-controls{display:flex;align-items:start;gap:.35rem .75rem;flex-wrap:wrap;margin-top:.45rem}
.entity-secondary-controls details[open]{flex-basis:100%}
.entity-secondary-controls summary{width:fit-content;max-width:100%;min-height:2.65rem;padding:.6rem .75rem;border:1px solid var(--sin-input-border);border-radius:.6rem;background:var(--sin-surface);cursor:pointer;color:var(--sin-text);font-size:.86rem;font-weight:680}
.entity-secondary-controls summary:hover,.entity-secondary-controls details[open]>summary{border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.entity-secondary-controls a{display:inline-flex;align-items:center;min-height:2.65rem;font-size:.83rem}
.entity-secondary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.6rem;margin-top:.55rem}
`;

export const workspaceCss = `
.workspace-app{display:grid;grid-template-columns:14rem minmax(0,1fr)}
.workspace-rail{position:sticky;top:0;align-self:start;height:100svh;overflow:auto;min-width:0;padding:1.25rem 1rem;border-inline-end:1px solid var(--sin-border);background:var(--sin-navigation-surface,var(--sin-surface))}
.workspace-rail .app-identity{padding:.2rem .38rem;margin-bottom:1.25rem}
.workspace-rail .app-nav{display:grid;gap:.3rem;padding-top:.85rem;border-top:1px solid var(--sin-border)}
.workspace-rail .app-nav .back-to-apps{margin:.65rem 0 0;padding-inline-start:.65rem;border-inline-start:0;border-radius:.55rem}
@media(max-width:790px){
 .workspace-app{display:block}
 .workspace-rail{position:static;height:auto;padding:.85rem var(--gutter) .65rem;border-inline-end:0;border-bottom:1px solid var(--sin-border)}
 .workspace-rail .app-identity{padding:0;margin-bottom:.65rem}
 .workspace-rail .app-nav{display:flex;padding-top:.45rem}
 .workspace-rail .app-nav a{padding-inline:.45rem}
 .workspace-rail .app-nav .back-to-apps{margin:0}
}
`;

export const editorialCss = `
.editorial-app main{width:min(100%,70rem)}
.editorial-app .content-pattern>header{padding:clamp(1.4rem,6vw,4.1rem);background:radial-gradient(ellipse at top right,var(--sin-accent-surface),var(--sin-surface) 88%)}
.editorial-app .content-pattern>header h2{max-width:20ch;font-size:clamp(2rem,5.5vw,4.15rem);letter-spacing:-.052em}
.editorial-app .content-pattern>header p{font-size:clamp(1rem,1.8vw,1.15rem)}
.editorial-app .app-panels:has(.content-index) .content-pattern>header{padding:clamp(1.15rem,3.5vw,2.5rem)}
.editorial-app .app-panels:has(.content-index) .content-pattern>header h2{max-width:29ch;font-size:clamp(1.8rem,4vw,3.2rem)}
`;
