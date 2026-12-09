/*
 * Settings for third-party services. Fill these in once the accounts exist;
 * while a value is empty the site shows a "coming soon" message instead.
 *
 * MailerLite (newsletter):
 *   Create a form in MailerLite (Forms → Embedded form). In its HTML code the
 *   form action looks like
 *   https://assets.mailerlite.com/jsonp/<accountId>/forms/<formId>/subscribe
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
 */
window.JOJO_CONFIG = {
  mailerlite: {
    accountId: "",
    formId: ""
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
