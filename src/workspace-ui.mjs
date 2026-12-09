import { uiFont } from './ui-design.mjs';

export const appCss = `
.app-body{--gutter:clamp(1rem,4vw,3.5rem);--panel-padding:clamp(1rem,2.5vw,1.65rem);margin:0;min-height:100vh;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.55 ${uiFont}}
.app-body[data-typography="humanist"]{font-family:"Avenir Next","Segoe UI",Arial,sans-serif}
.app-body[data-typography="humanist"] :is(h1,.ops-metrics dd,.app-identity,.app-nav a[aria-current="page"]){font-weight:700}
.app-body[data-typography="editorial"]{line-height:1.65}
.app-body[data-typography="editorial"] :is(h1,h2,h3,.app-identity){font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;letter-spacing:-.02em;font-weight:700}
.app-body[data-typography="editorial"] .content-pattern>header h2{letter-spacing:-.025em}
.app-body[data-density="compact"]{--panel-padding:clamp(.9rem,2vw,1.25rem);--app-panel-gap:.85rem;--app-row-gap:.5rem;--app-row-padding:.65rem;--app-cell-padding:.48rem}
.app-body *{box-sizing:border-box}
.app-body main{width:min(100%,74rem);min-width:0;margin-inline:auto;padding:clamp(1.8rem,5vw,4rem) var(--gutter) 4rem}
.app-body h1,.app-body h2,.app-body h3{line-height:1.12;overflow-wrap:anywhere;text-wrap:balance}
.app-body h1{margin:0;font-size:clamp(2.25rem,5vw,3.7rem);font-weight:735;letter-spacing:-.034em;scroll-margin-top:1rem}
.app-body h2{font-size:clamp(1.25rem,2.7vw,1.65rem);font-weight:690;letter-spacing:-.024em}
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
.app-panels section{min-width:0;margin:0;padding:var(--panel-padding);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);color:var(--sin-text);box-shadow:0 1px 2px rgba(15,23,42,.04)}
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
.app-monogram{display:grid;place-items:center;width:2rem;height:2rem;flex:none;border-radius:calc(min(var(--sin-radius),12px) * .72);background:var(--sin-accent);color:var(--sin-canvas);font-size:.82rem;font-weight:780;letter-spacing:-.02em;line-height:1;box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 1px 2px rgba(15,23,42,.12)}
.app-nav{display:flex;align-items:center;gap:.4rem .45rem;flex-wrap:wrap;min-width:0}
.app-body .app-nav a{display:flex;align-items:center;gap:.48rem;padding:.46rem .65rem;border-radius:.55rem;color:var(--sin-muted);text-decoration:none;font-size:.87rem;font-weight:610;overflow-wrap:anywhere;transition:background-color .14s ease,color .14s ease,box-shadow .14s ease}
.app-nav-icon{width:1rem;height:1rem;flex:none;opacity:.7;transition:opacity .14s ease}
.app-nav-count{margin-inline-start:auto;padding:.08rem .44rem;border-radius:999px;background:var(--sin-canvas);border:1px solid var(--sin-border);color:var(--sin-muted);font-size:.72rem;font-weight:690;line-height:1.35;font-variant-numeric:tabular-nums}
.app-nav-count[data-alert="true"]{background:var(--sin-warning-surface);border-color:transparent;color:var(--sin-warning-text)}
.app-nav-count-muted{opacity:.8}
.app-body .app-nav a:hover .app-nav-icon,.app-body .app-nav a[aria-current="page"] .app-nav-icon{opacity:1}
.app-body .app-nav a:hover,.app-body .app-nav a[aria-current="page"]{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.app-body .app-nav a[aria-current="page"]{font-weight:710;box-shadow:inset 0 0 0 1px var(--sin-border)}
.app-body .app-nav a[aria-current="page"] .app-nav-count:not([data-alert="true"]){background:var(--sin-surface);color:var(--sin-accent-text)}
.app-body .app-nav a:focus-visible{outline-offset:2px}
.app-body .app-nav .back-to-apps{margin-inline-start:.25rem;padding-inline-start:.8rem;border-inline-start:1px solid var(--sin-border);border-start-start-radius:0;border-end-start-radius:0}
.app-body .preview-note{display:inline-flex;align-items:center;gap:.45rem;margin:0 0 .8rem;padding:.24rem .68rem;border:1px solid var(--sin-border);border-radius:999px;background:var(--sin-surface);color:var(--sin-muted);font-size:.8rem}
.app-body .preview-note::before{content:"";width:.42rem;height:.42rem;flex:none;border-radius:50%;background:var(--sin-accent)}
.app-body .preview-note strong{color:var(--sin-text)}

.app-body :is(input,select,textarea,button){max-width:100%;font:inherit}
.app-body :is(input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea){min-width:0;width:100%;min-height:2.65rem;padding:.52rem .68rem;border:1px solid var(--sin-input-border);border-radius:.65rem;background:var(--sin-surface);color:var(--sin-text)}
.app-body :is(input[type=checkbox],input[type=radio]){width:1.05em;height:1.05em;margin:0;vertical-align:middle;accent-color:var(--sin-accent)}
.app-body button{min-height:2.65rem;padding:.52rem .92rem;border:1px solid var(--sin-accent);border-radius:.65rem;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.88rem;font-weight:690;cursor:pointer}
.app-body button:hover{box-shadow:inset 0 0 0 1px var(--sin-accent)}
.app-body :is(.workflow-entry,.entity-entry,.entity-controls,.entity-detail form){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr));align-items:end;gap:.8rem}
.app-body :is(.workflow-entry,.entity-entry,.entity-controls,.entity-detail form) label{display:grid;gap:.3rem;min-width:0;color:var(--sin-text);font-size:.86rem;font-weight:630}
.app-body .entity-entry label.entity-checkbox{display:inline-flex;align-items:center;gap:.45rem;grid-column:1/-1}
.app-body .workflow-entry label{margin-bottom:.3rem}
.app-body form.workflow-entry{align-items:start}
.workflow-entry button{align-self:end}
.app-body .workflow-entry [aria-invalid="true"]{border-color:#bd5669}
.workflow-field-error{display:block;margin-top:.3rem;color:var(--sin-text);font-size:.82rem;font-weight:650}
.app-body .workflow-confirmation{flex:1 0 100%;margin:0 0 .35rem;padding:.55rem .8rem;border-inline-start:.25rem solid var(--sin-success-text);border-radius:.35rem;color:var(--sin-text);background:var(--sin-success-surface);font-weight:650}
.app-page-heading>.workflow-confirmation{margin-top:.8rem}
.app-body .workflow-form-error{padding:.7rem .85rem;border:1px solid #bd5669;border-radius:.65rem;color:var(--sin-text);background:var(--sin-canvas)}
.app-body :is(.workflow-entry,.entity-entry,.entity-controls,.entity-detail form) button{justify-self:start;background:var(--sin-accent);color:var(--sin-canvas);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 1px 2px rgba(15,23,42,.12);transition:background-color .14s ease,box-shadow .14s ease}
.app-body .workflow-entry{margin:0 0 1.25rem}
.workflow-entry+.empty-state,.entity-entry+.empty-state{margin-top:1rem}
.workflow-rows,.entity-saved,.records-list{display:grid;gap:var(--app-row-gap,.65rem);margin:0;padding:0;list-style:none}
.entity-saved{margin-top:1rem}
.workflow-rows>li,.entity-saved>li,.records-list>li{min-width:0;padding:var(--app-row-padding,.88rem) 1.05rem;border:1px solid var(--sin-border);border-radius:.8rem;background:var(--sin-surface);box-shadow:0 1px 2px rgba(15,23,42,.03);overflow-wrap:anywhere;transition:border-color .14s ease,box-shadow .14s ease}
.workflow-rows>li[data-tone="warning"]{border-inline-start:3px solid var(--sin-warning-text)}
.workflow-rows>li[data-tone="danger"]{border-inline-start:3px solid var(--sin-danger-text)}
.workflow-rows>li:hover{border-color:color-mix(in srgb,var(--sin-border) 60%,var(--sin-accent))}
.workflow-record-heading{display:flex;align-items:center;justify-content:space-between;gap:.45rem .85rem;flex-wrap:wrap}
.workflow-record-heading strong{font-size:1rem;font-weight:700;letter-spacing:-.015em}
.app-body .workflow-record-heading a{color:var(--sin-text);text-decoration:none}
.app-body .workflow-record-heading a:hover{color:var(--sin-accent-text);text-decoration:underline;text-underline-offset:.18em}
.record-state{display:inline-flex;align-items:center;gap:.35rem;padding:.2rem .58rem;border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.75rem;font-weight:680;line-height:1.4;white-space:nowrap}
.record-state::before{content:"";width:.4rem;height:.4rem;flex:none;border-radius:50%;background:currentColor}
[data-tone="success"] .record-state{background:var(--sin-success-surface);color:var(--sin-success-text)}
[data-tone="warning"] .record-state{background:var(--sin-warning-surface);color:var(--sin-warning-text)}
[data-tone="danger"] .record-state{background:var(--sin-danger-surface);color:var(--sin-danger-text)}
.record-status-pill{display:inline-flex;align-items:center;gap:.4rem;margin:0 0 .65rem;padding:.24rem .68rem;border-radius:999px;background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.82rem;font-weight:680}
.record-status-pill[data-tone="success"]{background:var(--sin-success-surface);color:var(--sin-success-text)}
.record-status-pill[data-tone="warning"]{background:var(--sin-warning-surface);color:var(--sin-warning-text)}
.record-status-pill[data-tone="danger"]{background:var(--sin-danger-surface);color:var(--sin-danger-text)}
.workflow-rows .workflow-run{margin:.5rem 0 0;color:var(--sin-muted);font-size:.8rem}
.workflow-deadline-rel{color:var(--sin-text);font-weight:620}
.workflow-deadline-exact{color:var(--sin-muted);font-size:.78rem}
.workflow-rows form{display:flex;align-items:center;flex-wrap:wrap;gap:.45rem .65rem;margin:.7rem 0 0}
.workflow-rows form label{display:inline-flex;align-items:center;gap:.4rem;font-size:.84rem;color:var(--sin-text)}
.workflow-rows form.workflow-decision-form{padding:.75rem .85rem;border:1px solid var(--sin-border);border-radius:.65rem;background:var(--sin-canvas)}
.workflow-rows .workflow-decision-form label:has(textarea){display:grid;flex-basis:100%;max-width:34rem}
.workflow-deadline-tag{display:inline-block;border:1px solid currentColor;border-radius:.4rem;padding:.12rem .4rem;font-size:.76rem;font-weight:710}
.workflow-deadline-tag[data-tone="warning"]{border-color:transparent;border-radius:999px;padding:.14rem .5rem;background:var(--sin-warning-surface);color:var(--sin-warning-text)}
.workflow-deadline-tag[data-tone="danger"]{border-color:transparent;border-radius:999px;padding:.14rem .5rem;background:var(--sin-danger-surface);color:var(--sin-danger-text)}
.workflow-decision-options{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin-top:.72rem;padding-top:.68rem;border-top:1px solid var(--sin-border)}
.workflow-decision-options>details{min-width:0;max-width:100%}
.workflow-decision-options>details[open]{flex-basis:100%}
.workflow-decision-options summary{list-style:none;display:inline-flex;align-items:center;gap:.42rem;width:fit-content;min-height:2.28rem;padding:.4rem .78rem;border:1px solid var(--sin-border);border-radius:.55rem;background:var(--sin-surface);color:var(--sin-text);cursor:pointer;font-size:.83rem;font-weight:660;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:background-color .14s ease,border-color .14s ease,color .14s ease}
.workflow-decision-options summary::-webkit-details-marker{display:none}
.action-icon{width:.92rem;height:.92rem;flex:none;opacity:.85}
.workflow-decision-options summary:has([data-action-tone="success"]) .action-icon{color:var(--sin-success-text)}
.workflow-decision-options summary:has([data-action-tone="danger"]) .action-icon{color:var(--sin-danger-text)}
.workflow-decision-options summary:hover,.workflow-decision-options details[open]>summary{border-color:var(--sin-accent);background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.workflow-decision-options summary:has([data-action-tone="success"]):hover,.workflow-decision-options details[open]>summary:has([data-action-tone="success"]){border-color:var(--sin-success-text);background:var(--sin-success-surface);color:var(--sin-success-text)}
.workflow-decision-options summary:has([data-action-tone="danger"]):hover,.workflow-decision-options details[open]>summary:has([data-action-tone="danger"]){border-color:var(--sin-danger-text);background:var(--sin-danger-surface);color:var(--sin-danger-text)}
.workflow-decision-options button{display:inline-flex;align-items:center;gap:.4rem;min-height:2.3rem;padding:.42rem .85rem}
.workflow-decision-options button[data-action-tone="success"]{background:var(--sin-success-text);border-color:var(--sin-success-text);color:var(--sin-canvas)}
.workflow-decision-options button[data-action-tone="danger"]{background:var(--sin-danger-text);border-color:var(--sin-danger-text);color:var(--sin-canvas)}
.workflow-rows .workflow-decision-options form{margin:.5rem 0 0}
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
.app-body table{width:100%;border-collapse:collapse;font-size:.9rem;text-align:start;font-variant-numeric:tabular-nums}
.app-body caption{text-align:start;padding:.67rem .8rem;color:var(--sin-muted);font-size:.8rem;font-weight:620}
.app-body :is(th,td){padding:var(--app-cell-padding,.68rem) .85rem;text-align:start;border-bottom:1px solid var(--sin-border);overflow-wrap:break-word}
.app-body th{background:var(--sin-canvas);color:var(--sin-muted);font-size:.73rem;font-weight:700;letter-spacing:.045em;text-transform:uppercase}
.app-body tbody tr:hover{background:var(--sin-canvas)}
.app-body tbody tr:last-child td{border-bottom:0}
.entity-table tr[data-selected]{background:var(--sin-accent-surface)}
.entity-table td a{font-weight:620}
.entity-adaptive-table :is(th,td):last-child{white-space:nowrap;overflow-wrap:normal}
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
.entity-lifecycle-form{margin-top:.85rem}
.entity-portability{margin-top:1.15rem;padding:.75rem .9rem;border:1px solid var(--sin-border);border-radius:.75rem;background:var(--sin-canvas)}
.entity-portability summary{cursor:pointer;font-size:.9rem;font-weight:660}
.entity-export-links{display:flex;flex-wrap:wrap;gap:.75rem;margin:.7rem 0}
.entity-import-form,.entity-import-preview form{display:grid;gap:.65rem;margin-top:.65rem}
.entity-import-issues ul{margin:.3rem 0 .65rem;padding-inline-start:1.2rem}
.entity-detail dl{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1fr);gap:.4rem .85rem;margin:.45rem 0 .9rem}
.entity-conflict ul{display:grid;gap:.45rem;list-style:none;margin:.65rem 0;padding:0}
.entity-conflict li{padding:.6rem .7rem;border:1px solid var(--sin-border);border-radius:.55rem;overflow-wrap:anywhere}
.entity-detail .entity-conflict dl{margin-bottom:0}
.entity-detail dt,.record-facts dt,.workflow-values dt,.workflow-register-cards dt{color:var(--sin-muted);font-size:.78rem;font-weight:650;overflow-wrap:anywhere}
.entity-detail dd,.record-facts dd,.workflow-values dd,.workflow-register-cards dd{margin:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.record-facts,.workflow-values,.workflow-register-cards dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8.75rem),1fr));gap:.5rem .8rem;margin:.55rem 0 0}
.record-facts>div{min-width:0;padding:.65rem .75rem;border:1px solid var(--sin-border);border-radius:.65rem;background:var(--sin-canvas)}
.record-facts>div[data-tone="warning"],.workflow-values>div[data-tone="warning"]{border-inline-start:3px solid var(--sin-warning-text)}
.record-facts>div[data-tone="danger"],.workflow-values>div[data-tone="danger"]{border-inline-start:3px solid var(--sin-danger-text)}
.record-facts>div[data-tone="success"],.workflow-values>div[data-tone="success"]{border-inline-start:3px solid var(--sin-success-text)}
.record-facts>div[data-tone="warning"] dd,.workflow-values>div[data-tone="warning"] dd{color:var(--sin-warning-text);font-weight:660}
.record-facts>div[data-tone="danger"] dd,.workflow-values>div[data-tone="danger"] dd{color:var(--sin-danger-text);font-weight:660}
.record-facts>div[data-tone="success"] dd,.workflow-values>div[data-tone="success"] dd{color:var(--sin-success-text);font-weight:660}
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

.content-pattern{display:grid;gap:1rem;min-width:0}
.content-sections{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem;min-width:0}
.content-pattern>header{padding:clamp(1.2rem,3.8vw,2.7rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-accent-surface)}
.content-pattern>header h2{margin:0;color:var(--sin-text);font-size:clamp(1.4rem,3.6vw,2.5rem)}
.content-pattern>header p{max-width:60ch;margin:.55rem 0 0}
.app-panels:has(.ops-overview) .content-pattern{margin-top:.25rem;padding-top:1rem;border-top:1px solid var(--sin-border)}
.app-panels:has(.ops-overview) .content-pattern>header{padding:0;border:0;background:none}
.app-panels:has(.ops-overview) .content-pattern>header h2{font-size:1.05rem;letter-spacing:-.015em}
.app-panels:has(.ops-overview) .content-pattern>header p{font-size:.86rem;margin:.2rem 0 0}
.app-panels:has(.ops-overview) .content-sections{gap:.75rem}
.app-panels:has(.ops-overview) .content-sections>section{padding:.8rem .95rem;background:var(--sin-canvas);box-shadow:none}
.app-panels:has(.ops-overview) .content-sections h3{font-size:.88rem}
.app-panels:has(.ops-overview) .content-sections p{font-size:.83rem;margin:.25rem 0 0}
.app-body .form-pattern-intro{max-width:65ch;margin:0 0 .55rem}
.ops-hero{padding:clamp(1.2rem,3.6vw,2.6rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-accent-surface);background:radial-gradient(ellipse at top right,var(--sin-accent-surface),var(--sin-surface) 76%)}
.ops-hero .ops-eyebrow{margin:0 0 .4rem;color:var(--sin-accent-text);font-size:.72rem;font-weight:730;letter-spacing:.09em;text-transform:uppercase}
.ops-hero h2{max-width:26ch;margin:0;font-size:clamp(1.6rem,4vw,3rem);letter-spacing:-.044em}
.ops-hero p{max-width:65ch}
.ops-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin-top:1rem}
.app-body .ops-actions a{display:inline-flex;align-items:center;padding:.48rem .85rem;border:1px solid var(--sin-border);border-radius:.6rem;background:var(--sin-surface);color:var(--sin-text);font-size:.84rem;font-weight:650;text-decoration:none;box-shadow:0 1px 2px rgba(15,23,42,.04);transition:background-color .14s ease,border-color .14s ease,color .14s ease}
.app-body .ops-actions a:first-child{background:var(--sin-accent);color:var(--sin-canvas);border-color:var(--sin-accent);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 1px 2px rgba(15,23,42,.12)}
.app-body .ops-actions a:hover{border-color:var(--sin-accent);color:var(--sin-accent-text)}
.app-body .ops-actions a:first-child:hover{color:var(--sin-canvas);filter:brightness(1.06)}
.ops-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10.5rem),1fr));gap:.75rem;margin:.95rem 0 0}
.ops-metrics>div{min-width:0;padding:.95rem 1.05rem;border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);box-shadow:0 1px 2px rgba(15,23,42,.03)}
.ops-metrics>div.ops-metric-linked{position:relative;transition:border-color .15s ease,box-shadow .15s ease,transform .15s ease}
.ops-metrics>div.ops-metric-linked:hover,.ops-metrics>div.ops-metric-linked:has(:focus-visible){border-color:var(--sin-accent);background:var(--sin-surface);box-shadow:0 8px 20px -6px rgba(15,23,42,.1);transform:translateY(-1px)}
.ops-metrics dt{display:flex;align-items:center;gap:.4rem;color:var(--sin-muted);font-size:.8rem;font-weight:620}
.ops-metrics>div[data-tone] dt::before{content:"";width:.45rem;height:.45rem;flex:none;border-radius:50%}
.ops-metrics>div[data-tone="success"] dt::before{background:var(--sin-success-text)}
.ops-metrics>div[data-tone="warning"] dt::before{background:var(--sin-warning-text)}
.ops-metrics>div[data-tone="danger"] dt::before{background:var(--sin-danger-text)}
.ops-metrics dd{margin:.24rem 0 0;font-size:clamp(1.32rem,2.4vw,1.88rem);letter-spacing:-.035em;font-weight:740;line-height:1.1;overflow-wrap:break-word;font-variant-numeric:tabular-nums}
.ops-metrics>div[data-tone="success"] dd:not(.ops-metric-action){color:var(--sin-success-text)}
.ops-metrics>div[data-tone="warning"] dd:not(.ops-metric-action){color:var(--sin-warning-text)}
.ops-metrics>div[data-tone="danger"] dd:not(.ops-metric-action){color:var(--sin-danger-text)}
.ops-metrics .ops-metric-action{margin:.46rem 0 0;font-size:.76rem;font-weight:640;letter-spacing:0;opacity:.88}
.ops-metrics>div.ops-metric-linked:hover .ops-metric-action{opacity:1}
.app-body .ops-metric-link{text-decoration:none}
.ops-metric-link::after{content:"";position:absolute;inset:0;border-radius:var(--sin-radius)}
.ops-metric-link:hover{text-decoration:underline}
.ops-insights{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:.85rem;margin-top:.85rem;align-items:start}
.ops-insights-side{display:grid;gap:.85rem;min-width:0}
.ops-attention,.ops-breakdown{margin-top:.85rem;padding:.95rem 1.05rem;border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);box-shadow:0 1px 2px rgba(15,23,42,.03);min-width:0}
.ops-insights .ops-attention,.ops-insights .ops-breakdown{margin-top:0}
.ops-breakdown-head{display:flex;justify-content:space-between;align-items:baseline;gap:.5rem;margin-bottom:.65rem;font-size:.82rem}
.ops-breakdown-title{font-weight:700;color:var(--sin-text)}
.ops-breakdown-total{color:var(--sin-muted);font-size:.78rem;font-variant-numeric:tabular-nums}
.app-body .ops-attention-all{font-size:.78rem;font-weight:660;text-decoration:none}
.app-body .ops-attention-all:hover{text-decoration:underline}
.ops-attention-list{list-style:none;margin:0;padding:0}
.ops-attention-list li{display:flex;align-items:center;justify-content:space-between;gap:.75rem;padding:.58rem 0;border-top:1px solid var(--sin-border)}
.ops-attention-list li:first-child{border-top:0;padding-top:.1rem}
.ops-attention-list li:last-child{padding-bottom:.1rem}
.ops-attention-main{min-width:0;display:grid;gap:.12rem}
.app-body .ops-attention-title{color:var(--sin-text);font-size:.88rem;font-weight:640;text-decoration:none;overflow-wrap:anywhere}
.app-body a.ops-attention-title:hover{color:var(--sin-accent-text);text-decoration:underline}
.ops-attention-meta{color:var(--sin-muted);font-size:.76rem}
.ops-attention-right{display:flex;align-items:center;gap:.5rem;flex:none}
.ops-attention-amount{font-size:.83rem;font-weight:680;color:var(--sin-text);font-variant-numeric:tabular-nums}
.ops-breakdown-bar{display:flex;gap:2px;height:.5rem;border-radius:999px;overflow:hidden;background:var(--sin-canvas)}
.ops-bar-segment{min-width:6px;background:var(--sin-accent)}
.ops-bar-segment[data-tone="warning"]{background:var(--sin-warning-text)}
.ops-bar-segment[data-tone="danger"]{background:var(--sin-danger-text)}
.ops-bar-segment[data-tone="success"]{background:var(--sin-success-text)}
.ops-breakdown-legend,.ops-cat-list{display:grid;gap:.48rem;margin:.72rem 0 0;padding:0;list-style:none;font-size:.8rem;font-variant-numeric:tabular-nums}
.ops-breakdown-legend li,.ops-cat-list li{display:grid;grid-template-columns:minmax(0,1fr) 4.2rem auto;align-items:center;gap:.65rem;color:var(--sin-muted)}
.ops-legend-meta{display:inline-flex;align-items:center;gap:.4rem;min-width:0}
.ops-legend-dot{width:.48rem;height:.48rem;border-radius:50%;flex:none;background:var(--sin-accent)}
.ops-breakdown-legend li[data-tone="warning"] .ops-legend-dot,.ops-breakdown-legend li[data-tone="warning"] .ops-legend-fill{background:var(--sin-warning-text)}
.ops-breakdown-legend li[data-tone="danger"] .ops-legend-dot,.ops-breakdown-legend li[data-tone="danger"] .ops-legend-fill{background:var(--sin-danger-text)}
.ops-breakdown-legend li[data-tone="success"] .ops-legend-dot,.ops-breakdown-legend li[data-tone="success"] .ops-legend-fill{background:var(--sin-success-text)}
.ops-legend-label,.ops-cat-label{color:var(--sin-text);font-weight:560;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ops-legend-track{height:.34rem;border-radius:999px;background:var(--sin-canvas);overflow:hidden}
.ops-legend-fill{display:block;height:100%;border-radius:999px;background:var(--sin-accent)}
.ops-legend-nums,.ops-cat-nums{display:inline-flex;align-items:baseline;justify-content:flex-end;gap:.38rem;min-width:3.8rem}
.ops-legend-count,.ops-cat-nums strong{color:var(--sin-text);font-weight:700}
.ops-legend-pct,.ops-cat-nums span{color:var(--sin-muted);font-size:.74rem}
@media(max-width:920px){.ops-insights{grid-template-columns:minmax(0,1fr)}}
[data-table-mount]{min-width:0;--pd-surface:var(--sin-surface);--pd-border:var(--sin-border);--pd-text:var(--sin-text);--pd-accent:var(--sin-accent)}
/* The pinned table pack puts its toolbar first under the root. */
[data-table-mount] .pt-table-root>div:first-child{flex-wrap:wrap}
[data-table-mount] .pt-table-root>div:first-child>div{min-width:0;max-width:100%;flex-wrap:wrap}
.pallattu-chart-mount:not([hidden]),.pallattu-deck-mount:not([hidden]){min-height:250px}
.pallattu-deck-mount .pd-chart-export-bar{display:none}

@media(max-width:650px){
 .app-masthead-inner{flex-wrap:wrap;justify-content:flex-start}
 .app-nav{gap:.4rem .35rem}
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
.workspace-app{display:grid;grid-template-columns:15rem minmax(0,1fr)}
.workspace-rail{position:sticky;top:0;align-self:start;height:100svh;overflow:auto;min-width:0;display:flex;flex-direction:column;padding:1.25rem 1rem;border-inline-end:1px solid var(--sin-border);background:var(--sin-navigation-surface,var(--sin-surface))}
.workspace-rail .app-identity{padding:.2rem .38rem;margin-bottom:1.15rem}
.workspace-rail .app-nav{flex:1;display:flex;flex-direction:column;align-items:stretch;gap:.25rem;padding-top:.85rem;border-top:1px solid var(--sin-border)}
.workspace-rail .app-nav a{display:flex;width:100%}
.workspace-rail .app-nav .back-to-apps{margin:auto 0 0;padding:.7rem .65rem .45rem;border-inline-start:0;border-top:1px solid var(--sin-border);border-radius:.55rem;color:var(--sin-muted)}
.workspace-rail .app-nav .back-to-apps::before{content:"← ";font-weight:600}
.workspace-app main{padding-top:clamp(1.35rem,2.8vw,2.1rem)}
.workspace-app .app-page-heading{margin-bottom:.9rem}
.workspace-app h1{font-size:clamp(1.6rem,2.8vw,2.05rem);letter-spacing:-.03em}
.workspace-app .ops-hero{display:flex;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;gap:.85rem 1.5rem;padding:0 0 1.1rem;border:0;border-bottom:1px solid var(--sin-border);border-radius:0;background:none;box-shadow:none}
.workspace-app .ops-hero-copy{min-width:0;flex:1 1 18rem;max-width:100%}
.workspace-app .ops-hero h2{max-width:34ch;font-size:clamp(1.15rem,1.9vw,1.42rem);letter-spacing:-.022em}
.workspace-app .ops-hero p{font-size:.9rem;margin:.3rem 0 0}
.workspace-app .ops-actions{margin-top:0;flex:0 1 auto;min-width:0;max-width:100%}
@media(max-width:790px){
 .workspace-app{display:block}
 .workspace-rail{position:static;height:auto;padding:.85rem var(--gutter) .75rem;border-inline-end:0;border-bottom:1px solid var(--sin-border)}
 .workspace-rail .app-identity{padding:0;margin-bottom:.65rem}
 .workspace-rail .app-nav{flex-direction:row;flex-wrap:wrap;align-items:center;gap:.4rem .35rem;padding-top:.5rem}
 .workspace-rail .app-nav a{display:inline-flex;width:auto;padding:.4rem .55rem}
 .workspace-rail .app-nav .back-to-apps{margin:0;margin-inline-start:.2rem;padding:.4rem .55rem .4rem .75rem;border-top:0;border-inline-start:1px solid var(--sin-border);border-start-start-radius:0;border-end-start-radius:0}
}
`;

export const editorialCss = `
.editorial-app main{width:min(100%,70rem)}
.editorial-app .content-pattern>header{padding:clamp(1.4rem,6vw,4.1rem);background:radial-gradient(ellipse at top right,var(--sin-accent-surface),var(--sin-surface) 88%)}
.editorial-app .content-pattern>header h2{max-width:20ch;font-size:clamp(2rem,5.5vw,4.15rem);letter-spacing:-.052em}
.editorial-app .content-pattern>header p{font-size:clamp(1rem,1.8vw,1.15rem)}
`;
