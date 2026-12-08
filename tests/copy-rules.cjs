// The emulator reads rules only from inside this folder: copy the site's firestore.rules here.
const fs = require("node:fs");
const path = require("node:path");
const site = path.resolve(process.env.SITE || path.join(__dirname, ".."));
fs.copyFileSync(path.join(site, "firestore.rules"), path.join(__dirname, "firestore.rules"));
