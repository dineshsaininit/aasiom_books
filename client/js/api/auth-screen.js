'use strict';
/* ================= Sign-in / sign-up screen ================= */
async function authScreen(onDone) {
  // show the form at once; the sign-up link follows when the server has answered
  let cfg = null;
  const el = document.createElement('div'); el.className = 'full';
  let mode = 'login';
  // empty until the server has said whether sign-up is open
  const alt = () => cfg === null ? '' : !cfg.allowRegistration ? '<p class="muted sm mt">Need an account? Ask your administrator.</p>'
    : `<p class="muted sm mt">${mode === 'login' ? "New here? <a href='#' data-m='register'>Create an account</a>" : "Already registered? <a href='#' data-m='login'>Sign in</a>"}</p>`;
  const draw = () => {
    el.innerHTML = `<div class="welcome" style="width:min(430px,100%)">${Knot.html()}<h1>AASIOM Books</h1>
    <p class="muted" style="margin-top:6px">${mode === 'login' ? 'Sign in to your books' : 'Create your account'}</p>
    <form class="card" id="auth-form" autocomplete="on"><div class="form-g" style="grid-template-columns:1fr">
      ${mode === 'register' ? `<label class="fld"><span>Your name</span><input name="name" autocomplete="name" required></label>` : ''}
      <label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="fld"><span>Password${mode === 'register' ? ' (min 8 characters)' : ''}</span><input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="${mode === 'register' ? 8 : 1}" required></label></div>
      <div class="bad sm mt" id="auth-err" style="min-height:18px"></div>
      <button class="btn primary mt" style="width:100%" type="submit">${mode === 'login' ? 'Sign in' : 'Create account'}</button></form>
    <div id="auth-alt">${alt()}</div><div id="install-slot" class="mt">${AppInstall.button('btn sm')}</div></div>`;
    const f = $('#auth-form', el); f.elements.email.focus();
    f.onsubmit = async (e) => {
      e.preventDefault(); const btn = $('button[type=submit]', f), err = $('#auth-err', el); btn.disabled = true; err.textContent = '';
      try {
        const body = Object.fromEntries(new FormData(f));
        const r = await API.post(mode === 'login' ? '/auth/login' : '/auth/register', body);
        API.token = r.token; el.remove(); onDone();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; $('.welcome', el).classList.remove('shake'); void el.offsetWidth; $('.welcome', el).classList.add('shake'); }
    };
  };
  el.addEventListener('click', (e) => { const a = e.target.closest('[data-m]'); if (a) { e.preventDefault(); mode = a.dataset.m; draw(); Knot.mount(); } });
  API.get('/config').then((c) => { cfg = c; const s = $('#auth-alt', el); if (s) s.innerHTML = alt(); }).catch(() => { /* offline: the sign-in attempt will say so */ });
  document.body.appendChild(el); draw(); hideSplash(); Knot.mount();
}
