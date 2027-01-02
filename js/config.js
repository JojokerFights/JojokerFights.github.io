/*
 * Settings for third-party services. Fill these in once the accounts exist;
 * while a value is empty the site shows a "coming soon" message instead.
 *
 * Newsletter: the address of the Cloudflare Worker that sends the letters
 *   through Brevo (cloudflare/newsletter-worker.js, setup in
 *   cloudflare/newsletter.md). While it is empty the site offers no subscription.
 *
 * Photos: the address of the Cloudflare Worker that keeps readers' profile photos
 *   (cloudflare/photos-worker.js, setup in cloudflare/photos.md). While it is
 *   empty readers pick a drawn avatar or their Google photo.
 *
 * Firebase (accounts, comments, likes):
 *   Firebase console → Project settings → Your apps → Web app → SDK setup and
 *   configuration → Config. Copy apiKey, authDomain, projectId and appId here.
 *   These values are public by design: access is guarded by firestore.rules.
 *   Step-by-step setup: FIREBASE.md
 *
 * Firebase App Check (protection from bots and scripts):
 *   Firebase console → App Check → Apps → register the web app with
 *   reCAPTCHA Enterprise (provider "enterprise") or reCAPTCHA v3
 *   (provider "v3") and paste the site key below. The site key is public too.
 *   While siteKey is empty, App Check is off. Turn on enforcement for
 *   Cloud Firestore in the console only after its metrics show that almost
 *   all requests are verified.
 *
 * Ko-fi (one-time support and monthly subscriptions, support.html):
 *   the address of the Ko-fi page, e.g. "https://ko-fi.com/yourname". Its
 *   subscriptions open at the same address with /tiers. While it is empty the
 *   buttons read "Opening soon", and the footer and stories do not link there.
 *   books: the book of classics in the Ko-fi shop, one product per language, e.g.
 *   "https://ko-fi.com/s/1a2b3c4d5e". While one is empty, its button opens the whole shop.
 */
window.JOJO_CONFIG = {
  newsletter: "/api/newsletter",
  photos: "/api/photos",
  voice: "/api/voice",
  support: {
    kofi: "https://ko-fi.com/jojoing",
    books: {
      ru: "https://ko-fi.com/s/17544c1181",
      en: "https://ko-fi.com/s/16ba574e85",
      he: "https://ko-fi.com/s/497cf63a04"
    }
  },
  firebase: {
    apiKey: "AIzaSyDj3xFpp2GeVDFnJ53i5VW1zzp1EWVVGi4",
    // Sign-in pages are served from the site itself through a Cloudflare
    // Worker (cloudflare/auth-proxy-worker.js); before that it was
    // "jojo-ing-45269.firebaseapp.com".
    authDomain: "jojoing.com",
    projectId: "jojo-ing-45269",
    appId: "1:475184734405:web:bd0af0cb86dea76d2dd0ac",
    appCheck: {
      provider: "enterprise",
      siteKey: "6Ld7BUMuAAAAAKnVPHK0DrS2IDsUGGKOQbymes5p"
    }
  }
};
