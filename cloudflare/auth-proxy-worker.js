// Cloudflare Worker: serves Firebase sign-in pages from jojoing.com.
//
// js/config.js sets authDomain to "jojoing.com", so the Google sign-in popup
// and the hidden auth iframe open https://jojoing.com/__/auth/... GitHub Pages
// has no such pages; this Worker forwards /__/auth/* and /__/firebase/* to
// Firebase (jojo-ing-45269.firebaseapp.com) and returns its answer unchanged.
// This is Firebase's "proxy auth requests to firebaseapp.com" setup:
// https://firebase.google.com/docs/auth/web/redirect-best-practices
//
// Cloudflare dashboard → Workers & Pages → Create → Worker, paste this file,
// deploy, then Settings → Domains & Routes → Add route:
//   jojoing.com/__/*   (zone jojoing.com)
// The rest of the site is not touched by the Worker.
// This folder is not published with the site (see .github/workflows/static.yml).

const FIREBASE_HOST = "jojo-ing-45269.firebaseapp.com";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/__/auth/") && !url.pathname.startsWith("/__/firebase/")) {
      return fetch(request); // anything else under /__/ goes to the site as usual
    }
    const target = new URL(url.pathname + url.search, "https://" + FIREBASE_HOST);
    const headers = new Headers(request.headers);
    headers.delete("host");
    const init = { method: request.method, headers, redirect: "manual" };
    if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
    return fetch(target, init);
  }
};
