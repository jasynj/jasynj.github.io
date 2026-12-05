# Portfolio admin

Edits the site's `data/content.json` and pictures from a form. Open `jasynj.github.io/admin` and
sign in with the emailed code. **Publish goes live**: it commits to `main`, and GitHub Pages rebuilds
a minute or so later.

## Using it

1. Edit, then **Save draft** (Cmd+S). The draft is private.
2. **Preview site** shows the saved draft; **Changes** lists what publishing would alter.
3. **Publish**. To undo, use **History**, restore a version, then publish it.

Hidden entries stay in the admin and are left off the site.

## Working on it

Run these from this folder.

| Task | Command |
| --- | --- |
| Tests | `npm test` |
| Deploy (by hand; pushing does not deploy) | `wrangler deploy` |
| New database migration | `wrangler d1 migrations apply portfolio-admin --remote` |
| Replace the GitHub token | `wrangler secret put GITHUB_TOKEN` |

The token is a fine-grained one for this repo only, with Contents read and write. It expires after at
most a year; publishing then fails with "GitHub rejected the token".

After publishing from the admin, run `git pull` before editing the repo by hand.

Design and decisions: `PLAN.md`. Field definitions: `../data/schema.json`.
