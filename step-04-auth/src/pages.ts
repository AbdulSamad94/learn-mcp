/**
 * The two small pages the OAuth flow sends people to: /login and /consent.
 * Better Auth redirects here with a signed query (it ends in &sig=...). We send that
 * query back as oauth_query, so Better Auth can resume the flow it started.
 */

const STYLE = `
  body{font-family:system-ui,sans-serif;background:#f5f5f4;display:grid;place-items:center;min-height:100vh;margin:0}
  main{background:#fff;padding:2rem;border-radius:12px;box-shadow:0 2px 12px #0001;width:min(360px,90vw)}
  h1{font-size:1.3rem;margin:0 0 .3rem} p{color:#555;font-size:.9rem}
  label{display:block;font-size:.85rem;margin-top:.8rem} input{width:100%;padding:.55rem;box-sizing:border-box;border:1px solid #ccc;border-radius:6px}
  button{margin-top:1rem;width:100%;padding:.6rem;border:0;border-radius:6px;background:#1f6feb;color:#fff;font-size:1rem;cursor:pointer}
  button.secondary{background:#e5e5e5;color:#222} #err{color:#b42318;font-size:.85rem;min-height:1.2em}
  a{color:#1f6feb;cursor:pointer;font-size:.85rem}`;

// Rebuilds the signed part of the query the same way Better Auth's own client does.
const SIGNED_QUERY = `
  function signedQuery(){
    const p=new URLSearchParams(location.search); if(!p.has("sig")) return undefined;
    const names=new Set(p.getAll("ba_param")); const out=new URLSearchParams();
    for(const [k,v] of p.entries()) if(k==="sig"||k==="ba_param"||names.has(k)) out.append(k,v);
    return out.toString();
  }
  async function post(path, body){
    const r=await fetch("/api/auth"+path,{method:"POST",headers:{"content-type":"application/json"},credentials:"include",
      body:JSON.stringify({...body,oauth_query:signedQuery()})});
    const data=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(data.message||data.error_description||data.error||("Error "+r.status));
    return data;
  }
  function go(data){ if(data&&data.url){ location.href=data.url; return true } return false }`;

function page(title: string, body: string, script: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>${STYLE}</style></head><body><main>${body}</main><script>${SIGNED_QUERY}${script}</script></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Nobody may frame these pages (clickjacking), and only our own script runs.
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'",
      "cache-control": "no-store",
    },
  });
}

export function loginPage(): Response {
  return page(
    "Sign in to Stockroom notes",
    `<h1>Stockroom notes</h1><p id="mode">Sign in to connect your notes.</p>
     <form id="f"><label id="nl" hidden>Name<input id="name" autocomplete="name"></label>
     <label>Email<input id="email" type="email" required autocomplete="email"></label>
     <label>Password<input id="password" type="password" required minlength="8" autocomplete="current-password"></label>
     <div id="err"></div><button id="btn">Sign in</button></form>
     <p><a id="toggle">New here? Create an account</a></p>`,
    `let signup=false; const $=id=>document.getElementById(id);
     $("toggle").onclick=()=>{signup=!signup;$("nl").hidden=!signup;$("btn").textContent=signup?"Create account":"Sign in";
       $("mode").textContent=signup?"Create an account. You get your own company.":"Sign in to connect your notes.";
       $("toggle").textContent=signup?"Have an account? Sign in":"New here? Create an account"};
     $("f").onsubmit=async e=>{e.preventDefault();$("err").textContent="";
       try{const email=$("email").value,password=$("password").value;
         const data=signup?await post("/sign-up/email",{email,password,name:$("name").value||email.split("@")[0]})
                          :await post("/sign-in/email",{email,password});
         if(!go(data)) go(await post("/oauth2/continue",{created:signup||undefined,selected:signup?undefined:true}));
       }catch(err){$("err").textContent=err.message}};`,
  );
}

export function consentPage(url: URL): Response {
  const client = url.searchParams.get("client_id") ?? "an app";
  const scopes = (url.searchParams.get("scope") ?? "").split(" ").filter(Boolean);
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return page(
    "Allow access to Stockroom notes",
    `<h1>Allow access?</h1><p><b>${esc(client)}</b> wants to use your Stockroom notes on your behalf.</p>
     <p>Permissions: ${scopes.map(esc).join(", ") || "basic access"}</p>
     <div id="err"></div><button id="yes">Allow</button><button id="no" class="secondary">Deny</button>`,
    `const answer=async accept=>{try{go(await post("/oauth2/consent",{accept}))}catch(e){document.getElementById("err").textContent=e.message}};
     document.getElementById("yes").onclick=()=>answer(true); document.getElementById("no").onclick=()=>answer(false);`,
  );
}
