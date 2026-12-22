// Set these before publishing. SUPPORT_EMAIL receives AI-answer reports and user feedback.
export const SUPPORT_EMAIL = 'aeroxlabs@gmail.com';
export const PRIVACY_URL = 'https://frogity-site.vercel.app/privacy';
export const APP_VERSION = '8.0.20';
/** How a version is named to readers: a zero in the middle is the letter "o", as in "8o.1" (8.0.1) or "8o" (8.0.0); older
 * versions keep their numbers ("7.8"). */
export const displayVersion = (v: string = APP_VERSION) => {
  const m = /^(\d+)\.0(?:\.(\d+))?$/.exec(v);
  if (!m) return v;
  return m[2] && m[2] !== '0' ? `${m[1]}o.${m[2]}` : `${m[1]}o`;
};
export const PLAY_URL = 'https://play.google.com/store/apps/details?id=app.frogity.reader';

/**
 * The daily feed ("Interesting"): one small file for everyone, rebuilt a few times a day (see .github/workflows/feed.yml).
 * The first address that answers is used; a copy ships inside the app as a last resort.
 */
export const FEED_URLS = [
  'https://gbrlmartinlopez-08080808.github.io/frogity/feed/daily.json',
  'https://raw.githubusercontent.com/gbrlmartinlopez-08080808/frogity/main/docs/feed/daily.json',
  // the branch the feed is kept on while the app is developed there (a copy on main is used once it is merged)
];
