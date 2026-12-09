// GA4 in the site's own account (G-MWCL4NCVLS), with no cookie box: it loads only where it needs no consent. Not in the EEA,
// the UK or Switzerland, not under Global Privacy Control, and not for the owner's browsers; those visits are counted
// by Umami alone. Ads storage is always denied. gtag stays a no-op where GA4 is off, so pages can call it unchecked.
window.dataLayer = window.dataLayer || [];
window.gtag = function () { dataLayer.push(arguments); };
(function () {
  // ?notrack=1 (or ?notrack=0) on any page turns both counters off (or on) for this browser; Umami reads the same key.
  const flag = new URLSearchParams(location.search).get('notrack');
  try {
    if (flag === '1') localStorage.setItem('umami.disabled', '1');
    if (flag === '0') localStorage.removeItem('umami.disabled');
    if (localStorage.getItem('umami.disabled')) return;
  } catch {}
  // note: the time zone stands in for the country, since a static page has no geo header. A European on a US time
  // zone gets GA4 and a visitor on a European one doesn't; the upgrade path is a worker that reads cf.country.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  if (/^(Europe|Arctic)\/|^Atlantic\/(Azores|Canary|Faroe|Madeira|Reykjavik)$|^Africa\/Ceuta$/.test(zone)) return;
  if (navigator.globalPrivacyControl) return;
  if (location.hostname !== 'seoagentmcp.com') return;
  gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
  gtag('js', new Date());
  gtag('config', 'G-MWCL4NCVLS', { allow_google_signals: false, allow_ad_personalization_signals: false });
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=G-MWCL4NCVLS';
  document.head.appendChild(s);
})();
