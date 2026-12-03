// Android page behaviour: show an invite when the link has a valid room code, and detect
// the case where the app did not take over after tapping Open in the app.
import { inviteCode, openAppHref } from './links.js';

const byId = id => document.getElementById(id);
const code = inviteCode(location.search);

if (code) {
  document.body.classList.add('invite');
  byId('invite').hidden = false;
  byId('invite-code').textContent = code;
  byId('play-web').href = '../?room=' + code;
  byId('open-app').href = openAppHref(
    code,
    navigator.userAgent,
    location.origin + location.pathname + '?room=' + code + '#no-app',
  );
  document.title = 'Open your invite \u2013 Bluff Harbour';
  if (location.hash === '#no-app') byId('open-note').hidden = false;

  byId('open-app').addEventListener('click', () => {
    let left = false;
    const gone = () => { left = true; };
    addEventListener('pagehide', gone, { once: true });
    addEventListener('blur', gone, { once: true });
    setTimeout(() => {
      removeEventListener('pagehide', gone);
      removeEventListener('blur', gone);
      if (!left && document.visibilityState === 'visible') byId('open-note').hidden = false;
    }, 1600);
  });
}
