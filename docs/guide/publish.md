# Publish with GitHub Actions

Releases go out **only from GitHub CI**. Do not publish from your laptop.

Current version: **`1.4.0`** (npm dist-tag `latest`).

```bash
pnpm add velo-text
```

## 1. One-time: npm token in GitHub

1. [npm Access Tokens](https://www.npmjs.com/settings/~/) → **Generate New Token** (Granular or Automation) with **publish**.
2. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**.
3. Name: **`NPM_TOKEN`**
4. Value: the npm token.

Nothing else. No `.npmrc` in the repo.

## 2. Ship a version (this is the release)

On `main`, bump version then push the matching tag (that starts **Publish npm**):

```bash
pnpm version:set 1.4.0
# edit CHANGELOG.md if needed
git add -A && git commit -m "release: 1.4.0"
git tag v1.4.0
git push origin HEAD      # wait for CI to pass: a version cannot be published twice
git push origin v1.4.0
```

`scripts/set-version.sh` writes `package.json` and the current-version docs. The git tag must equal `package.json` `version` (`v` + version).

1. Runs checks (types, lint, unit, integration, security, PDF smoke).
2. Publishes to [npmjs.com/package/velo-text](https://www.npmjs.com/package/velo-text) with dist-tag `latest` for a clean version (`1.4.0`) or `beta` for a prerelease (any version with a `-`, e.g. `1.4.0-beta.0`).
3. Creates a **GitHub Release** for that tag.

Watch it: **Actions → Publish npm**. After it finishes, npm may take up to ten minutes to serve the new version; until then it answers 404. Do not publish again: check with `npm view velo-text version`.

## Docs on GitHub Pages

CI (`verify`) builds VitePress with `DOCS_BASE=/velo-text/` and uploads the static site. On push to `main`/`master`, the `deploy-docs` job publishes it to GitHub Pages.

One-time: repo **Settings → Pages → Source: GitHub Actions**. Site URL: `https://<owner>.github.io/velo-text/`.

The git tag must equal `package.json` `version` (`v` + version).

## 3. Manual run (no new tag)

**Actions → Publish npm → Run workflow** publishes whatever version is on the branch you pick. Use this only if the package is not on npm yet and you already bumped `package.json`. Prefer a git tag.

## After it is green

- Install: `pnpm add velo-text` (`latest`); prereleases with `pnpm add velo-text@beta`.
- Next release: `pnpm version:set <x.y.z>`, commit, merge, then tag `v<x.y.z>` and push the tag.
- Prerelease: `pnpm version:set <x.y.z>-beta.N` → CI publishes it under `beta`, `latest` is untouched.
