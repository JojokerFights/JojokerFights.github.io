/*
 * Settings for third-party services. Fill these in once the accounts exist;
 * while a value is empty the site shows a "coming soon" message instead.
 *
 * MailerLite (newsletter):
 *   Create a form in MailerLite (Forms → Embedded form). In its HTML code the
 *   form action looks like
 *   https://assets.mailerlite.com/jsonp/<accountId>/forms/<formId>/subscribe
 *
 * Giscus (comments, stored in GitHub Discussions):
 *   The repository must be public, with Discussions enabled and the giscus app
 *   installed (https://github.com/apps/giscus). Get the ids at https://giscus.app
 */
window.JOJO_CONFIG = {
  mailerlite: {
    accountId: "",
    formId: ""
  },
  giscus: {
    repo: "JojokerFights/JojokerFights.github.io",
    repoId: "R_kgDOLLB-Uw",
    category: "",    // e.g. "General"
    categoryId: "DIC_kwDOLLB-U84Cc-rC",
    term: "jojoing-project",          // the project discussion on the About page, in every language
    storyTermPrefix: "jojoing-story-" // each story gets its own thread: jojoing-story-1, jojoing-story-2, …
  }
};
