# Portfolio admin, v1 plan

Planned 2026-12-04 on branch `admin`. Phases 1 to 7 are built and deployed; the admin is at
`https://portfolio-admin.cjason-canvas.workers.dev` behind Cloudflare Access. On the real admin, a
text edit and one picture (1600x1002, 100 KB) have been published to `admin-test`. Outside-change
detection is covered by tests only. Next: phase 8.

Phase 8 note: switching to `main` starts a fresh draft, and `admin-test` content is not carried over.
Before switching, ask which test edits are real (the Jarms Delight screenshot may be).

## Goal

Edit the portfolio from a form on a laptop, without touching code. v1 is done when I can add a
hackathon with a photo, preview the whole site, publish, see it live, and restore the previous
version, all from the admin.

## Scope

In:

- Experience and projects: add, edit, delete, hide, including links, demos, metrics and highlights.
- Reorder projects and project rows. Experience stays sorted by start date, as the site does today.
- Profile (about, hero facts, education, honors, booking link, photos), skills, leadership,
  project row names.
- Image uploads: resized and compressed in the browser, with click-to-set focus.
- Private drafts, whole-site preview, a list of changes, one Publish button.
- History of past publishes with Restore.

Out: resume upload, text written into `index.html` (name, title, tagline, links, email), phone
polish, AI writing help, GitHub prefill, entry duplication, analytics, inbox.

## How it works

```
jasynj.github.io/admin  ── redirect ──▶  Worker on workers.dev
                                         behind Cloudflare Access (emailed code)
                                          ├─ admin UI (static files)
                                          ├─ /api      ─▶ D1: draft and pending images
                                          ├─ /preview  ─▶ branch's site files + draft content
                                          └─ publish   ─▶ GitHub: one commit
                                                           └▶ GitHub Pages rebuilds
```

- **Site code does not change.** The admin writes the same `data/content.json`, valid against
  `data/schema.json`.
- **Admin UI:** plain HTML, CSS and JavaScript modules, using the site's colors, fonts and square
  corners. No framework and no chess decoration.
- **Worker:** plain JavaScript. One dependency, `jose`, to verify the Access token.
- **Storage:** D1 holds the draft (the whole document, plus which repo version it started from) and
  images not yet published. A D1 value is limited to 2 MB, so images must be well under that after
  resizing.
- **Code:** everything in `admin-app/`, deployed by hand with `wrangler deploy`.

### Publish

1. Validate the draft. Block on: a missing required field (the site would silently skip the entry),
   a bad date, a duplicate id, an unknown project row, an image without an alt field, or a newly
   referenced file that is neither on the branch nor waiting to be uploaded.
2. Check that `data/content.json` on GitHub is still the version the draft started from. If not,
   stop, and offer to reload and keep the draft's hidden entries.
3. Remove hidden entries and the `hidden` flag.
4. Make one commit with `content.json` and any newly referenced images. Message: `content: …`, no
   attribution trailer. The branch only moves forward, never by force.

The file keeps its current key order and 2-space formatting, so each commit's diff shows only what
changed.

### History

The last 30 commits that changed `data/content.json` on the branch. Restore loads one as the draft;
publishing it is a separate step and makes a new commit. Versions from before the current file layout
are refused, and files that have since been moved or deleted are reported.

### Hidden entries

They live only in the D1 draft, never in a new publish, so they may be left unfinished (only the id
is checked). They survive reload, discard and restore.
If a restored version contains an entry that is hidden now, it stays hidden. Anything published
before it was hidden remains visible in the public git history, images included.

### Images

Accepted: JPEG, PNG, WebP. No SVG. Photos are saved as JPEG at up to 1600px wide (2400px tall);
logos stay PNG, up to 800px, to keep transparency. One publish carries at most 15 new pictures. Redrawing in the browser also drops photo metadata such as location. Every upload
gets a new file name, so nothing existing is overwritten.

### Preview

The Worker serves the site's files from the branch it publishes to under `/preview`, swapping in the
draft `content.json` and pending images. The real renderers draw it, so there is no second copy to
keep in step. Because those scripts run on the admin's address, the preview's security policy lets
them fetch only from `/preview/`.

### Ids

Generated from the name (organization and year for experience). They follow the name until the
entry is first published, then lock, because `#exp-<id>` and `#project-<id>` links depend on them.

## Security

- Cloudflare Access allows one email, the contact address shown on the site.
- The Worker also verifies the Access token on every request and refuses if it is missing or wrong.
- Version (preview) URLs are turned off.
- GitHub access is a fine-grained token limited to this repo with Contents read and write, stored as
  a Worker secret. It is never committed.
- That permission could write any file, so the Worker itself only writes `data/content.json`,
  `assets/images/` and `assets/logos/`.
- Requests that change anything must come from the admin's own origin.

## Before building (Jason)

1. Done 2026-12-04: Zero Trust on the Free plan, team domain `cjason.cloudflareaccess.com`.
2. Done 2026-12-04: One-time PIN added as a login method; `wrangler login`.
3. Done 2026-12-04: connector reconnected with Access permissions.
4. Done 2026-12-04: Access application created through the API, its AUD tag set as `POLICY_AUD`.
5. Done 2026-12-04: GitHub token set as the `GITHUB_TOKEN` secret. It expires after at most a year.
6. Done 2026-12-04: `admin-test` pushed.

## Phases

One commit each.

| # | Build | Done when |
| --- | --- | --- |
| 1 | Worker skeleton, Access, token check | Only the allowed email gets in; a request without a valid token is refused |
| 2 | Load content into a draft, publish to `admin-test` | Publishing no changes makes no diff; one edit makes a one-field diff; an outside change is detected |
| 3 | Experience and project editors, hide, delete, reorder, validation | Every field in the schema for both can be edited; hidden entries stay out of the commit |
| 4 | Profile, skills, leadership, rows | The rest of `content.json` can be edited |
| 5 | Image upload and focus picker | A large photo is published small, with the chosen focus |
| 6 | Whole-site preview and change list | The preview matches what publishing then shows |
| 7 | History and restore | A past version loads as a draft and can be published |
| 8 | Go live: publish to `main`, add `admin/index.html` redirect, exclude `admin-app/` from Pages in `_config.yml`, update docs | The goal above works end to end |

Logic that can be tested without Cloudflare (validation, hiding, merging, change list) gets
`node --test` tests.

Nothing is pushed or merged to `main` without Jason saying so at that moment.

## To check while building

- Workers Free plan CPU and request limits against a publish with several images. The plan is to
  encode images in the browser to keep Worker work small.
- Current dashboard steps for turning on Access for a workers.dev address.

## Once it is live

- Publishing commits straight to `main`, so run `git pull` before editing the repo by hand.
- `CLAUDE.md` still points to `data/README.md`, which was removed. Fix in phase 8.
