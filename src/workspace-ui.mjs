export const workspaceCss = `
.workspace-app{--rail:#14233a;--rail-ink:#eef3fb;--rail-muted:#acbdd7;--rail-line:#33455e;min-height:100vh}
.workspace-app *{box-sizing:border-box}
.workspace-app main{max-width:none;margin:0;padding:0;display:grid;grid-template-columns:15rem minmax(0,1fr);min-height:100vh}
.workspace-rail{background:var(--rail);color:var(--rail-ink);padding:1.4rem 1rem;min-width:0}
.workspace-identity{display:flex;gap:.75rem;align-items:center;padding:.4rem .45rem 1.6rem;font-weight:750;line-height:1.25;letter-spacing:-.03em}
.workspace-identity svg{flex:none;background:#f3c78b;color:#16253a;border-radius:12px;padding:8px}
.workspace-identity small{display:block;margin-top:.3rem;color:var(--rail-muted);font-size:.7rem;text-transform:uppercase;letter-spacing:.1em}
.workspace-rail nav{display:grid;gap:.4rem;padding-top:.9rem;border-top:1px solid var(--rail-line)}
.workspace-rail nav a,.workspace-rail>a{color:var(--rail-ink);text-decoration:none;font-size:.92rem;font-weight:600;border-radius:8px;padding:.65rem .75rem;margin:0}
.workspace-rail nav a[aria-current]{background:#30445e;color:#fff;box-shadow:inset .22rem 0 #f3c78b}
.workspace-rail a:hover{text-decoration:underline;text-underline-offset:.2em}
.workspace-rail>a{display:inline-block;margin-top:1rem;color:var(--rail-muted)}
.workspace-app .workspace-rail :focus-visible,.workspace-app .ops-hero :focus-visible{outline-color:#f3c78b}
.workspace-main{width:min(100%,78rem);padding:clamp(1rem,3.5vw,3rem);min-width:0}
.workspace-main>header{display:flex;align-items:center;justify-content:space-between;gap:.8rem;flex-wrap:wrap;margin:0 0 1.1rem}
.workspace-main h1{margin:0;letter-spacing:-.055em;font-size:clamp(1.8rem,4vw,3.05rem);line-height:1.05}
.workspace-context,.ops-eyebrow{font:750 .72rem/1.5 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.11em;color:var(--sin-muted)}
.workspace-main section{padding:clamp(.9rem,2vw,1.5rem);box-shadow:0 8px 25px #152a4010;min-width:0}
.workspace-main section h2{margin-top:0;letter-spacing:-.035em}
.workspace-main section h3{letter-spacing:-.03em}
.ops-overview{margin:1rem 0 1.5rem}
.ops-overview .ops-hero{color:#f6f8fc;background:radial-gradient(ellipse at 100% 0%,#384c6e,#18283e 65%);border:1px solid #273957;border-radius:18px;padding:clamp(1.25rem,4vw,3rem);position:relative;overflow:hidden;isolation:isolate}
.ops-hero::after{content:"";position:absolute;inset:0 0 0 45%;z-index:-1;pointer-events:none;background:linear-gradient(#e8edf51f 1px,transparent 1px),linear-gradient(90deg,#e8edf51f 1px,transparent 1px);background-size:28px 28px;mask-image:linear-gradient(90deg,transparent,#000)}
.ops-hero .ops-eyebrow{margin:0 0 .6rem;color:#f3c78b}
.ops-hero h2{font-size:clamp(1.75rem,4.5vw,3.5rem);line-height:1.04;letter-spacing:-.06em;margin:.15rem 0 .85rem;max-width:19ch}
.ops-hero p{max-width:58ch;color:#e0e9f7;margin:.6rem 0 1rem}
.ops-actions{display:flex;flex-wrap:wrap;gap:.65rem;margin-top:1.25rem}
.ops-actions a{display:inline-block;text-decoration:none;font-weight:740;border:1px solid #8b9dbc;border-radius:9px;color:#f6f8fc;padding:.5rem .85rem}
.ops-actions a:first-child{background:#f3c78b;color:#18283e;border-color:#f3c78b}
.ops-actions a:hover{text-decoration:underline}
.ops-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr));gap:.75rem;margin:.9rem 0 0}
.ops-metrics>div{background:var(--sin-surface);border:1px solid var(--sin-border);border-radius:14px;padding:.85rem 1rem;box-shadow:0 8px 24px #152a4010}
.ops-metrics dt{color:var(--sin-muted);font-size:.84rem;font-weight:670}
.ops-metrics dd{margin:.2rem 0 0;font-size:clamp(1.25rem,3vw,2rem);line-height:1.15;font-weight:780;letter-spacing:-.055em;overflow-wrap:anywhere}
.workspace-main .form-pattern form,.workspace-main .entity-detail form{display:grid;gap:.7rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));align-items:end}
.workspace-main .form-pattern label,.workspace-main .entity-detail label{display:grid;gap:.25rem;font-weight:650}
.workspace-main .form-pattern form button,.workspace-main .entity-detail form button{justify-self:start;margin:0}
.workspace-main .workflow-entry{display:grid;gap:.7rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));align-items:end;margin-bottom:1.4rem}
.workflow-entry label{display:grid;font-weight:650;gap:.25rem}.workflow-entry button{justify-self:start;margin:0}
.workspace-main .workflow-entry input,.workspace-main .workflow-entry select{width:100%;padding:.6rem .7rem}
.workspace-main .workflow-rows{list-style:none;padding:0}
.workspace-main .workflow-rows>li{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;background:var(--sin-canvas);border:1px solid var(--sin-border);border-radius:10px;padding:.75rem .85rem}
.workspace-main .workflow-rows form{flex-basis:100%;margin-top:.15rem}
.workspace-main .workflow-rows>li span{overflow-wrap:anywhere}
.workspace-main .entity-table{border:1px solid var(--sin-border);border-radius:10px}
.workspace-main .entity-table th,.workspace-main .entity-table td{padding:.7rem .85rem}
.workspace-main .entity-table th{background:var(--sin-accent-surface);color:var(--sin-accent-text);font-size:.8rem;white-space:nowrap}
.workspace-main .entity-table caption{padding:.5rem .85rem;text-align:left;font-weight:700}
.workspace-main .entity-table tbody tr:last-child td{border-bottom:0}
.workspace-main .record-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.65rem}
.workspace-main .record-facts>div{padding:.6rem .75rem;background:var(--sin-canvas);border-radius:8px}
.record-facts dt{font-weight:700;font-size:.85rem}.record-facts dd{margin:.2rem 0 0;overflow-wrap:anywhere}
@media(max-width:780px){
 .workspace-app main{display:block}.workspace-rail{padding:.65rem 1rem}.workspace-identity{padding:.15rem 0 .55rem}
 .workspace-identity svg{width:32px;height:32px}.workspace-identity small{display:none}
 .workspace-rail nav{display:flex;flex-wrap:wrap;padding-top:.4rem;gap:.2rem}.workspace-rail nav a{padding:.4rem .55rem;font-size:.86rem}
 .workspace-rail>a{display:none}.workspace-main{padding:1.15rem 1rem}
 .workspace-main .workflow-register-table{display:none}.workspace-main .workflow-register-cards{display:grid;list-style:none;gap:.65rem;padding:0}
 .workflow-register-cards>li{margin:0;border:1px solid var(--sin-border);border-radius:10px;padding:.75rem .85rem}
 .workflow-register-cards a{font-weight:750}.workflow-register-cards p{margin:.2rem 0 .5rem;color:var(--sin-muted);font-size:.86rem}
 .workflow-register-cards dl{display:flex;flex-wrap:wrap;gap:.55rem 1rem;margin:0}.workflow-register-cards dl>div{min-width:0}
 .workflow-register-cards dt{font-size:.76rem;font-weight:700}.workflow-register-cards dd{margin:0;overflow-wrap:anywhere}
}
`;

export const editorialCss = `
.editorial-app{min-height:100vh}
.editorial-app *{box-sizing:border-box}
.editorial-app main{max-width:72rem;padding:1.25rem clamp(1rem,4vw,3rem) 4rem}
.editorial-masthead{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;border-bottom:1px solid var(--sin-border);padding:.5rem 0 1rem}
.editorial-masthead>a{font-size:1.08rem;font-weight:780;text-decoration:none;letter-spacing:-.045em}
.editorial-masthead nav{display:flex;gap:.35rem;flex-wrap:wrap}
.editorial-masthead nav a{border-radius:7px;padding:.4rem .65rem;margin:0;text-decoration:none;font-size:.9rem;font-weight:650}
.editorial-masthead nav a[aria-current]{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
.editorial-masthead nav a:hover{text-decoration:underline}
.editorial-app h1{color:var(--sin-muted);font-size:.76rem;text-transform:uppercase;letter-spacing:.12em;margin:1.6rem 0 .8rem}
.editorial-app .content-pattern{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:1rem}
.editorial-app .content-pattern header{grid-column:1/-1;color:#25213f;background:linear-gradient(120deg,#eeeafd,#f8f2fd 70%,#e5dffa);border:1px solid #d7cbed;border-radius:20px;padding:clamp(1.35rem,6vw,4.5rem)}
.editorial-app .content-pattern header h2{font-size:clamp(2rem,6vw,4.8rem);line-height:1;letter-spacing:-.075em;margin:0 0 1rem;max-width:17ch}
.editorial-app .content-pattern header p{max-width:53ch;margin:0;color:#4a405d}
.editorial-app .content-pattern section{margin:0;padding:1.2rem;border-radius:12px}
.editorial-app .content-pattern section h3{line-height:1.22;letter-spacing:-.025em;margin:0 0 .5rem}
.editorial-app .content-pattern section p{margin:0;color:var(--sin-muted)}
`;
