# Releasing pat-gui

Releases are Git tags. Pushing a `v*` tag makes GitHub Actions test the code, build the package, and publish a GitHub release with the installable tarball attached. Other projects install that tarball by URL, so a release never changes under them.

## Choose the version

pat-gui follows [semantic versioning](https://semver.org):

| Change | Before 1.0 | From 1.0 |
| --- | --- | --- |
| Bug fix, no API change | patch: `0.2.0 → 0.2.1` | patch |
| New control, option, or export | minor: `0.2.0 → 0.3.0` | minor |
| Breaking: renamed or removed API, changed value shape | minor: `0.2.0 → 0.3.0` | major |

## Release

1. Move the entries under `## [Unreleased]` in `CHANGELOG.md` to a new `## [x.y.z] - YYYY-MM-DD` section and update the links at the bottom. Commit.
2. Bump the version. This updates `package.json`, the install URLs in the docs, and the demo badge, then commits and tags:

   ```sh
   npm version minor   # or patch, major
   ```

3. Push the commit and the tag:

   ```sh
   git push --follow-tags
   ```

The **Release** workflow checks that the tag matches `package.json`, runs the type and Node tests, packs `pat-gui-x.y.z.tgz`, and creates the GitHub release with that file and the changelog section as notes. The **Pages** workflow redeploys the docs from `main`.

Before tagging, open the `/tests` page (`pnpm demo`) and check that every browser test passes: CI does not run a browser.

## Upgrade a project that uses pat-gui

```sh
pnpm add https://github.com/patrickheng/pat-gui/releases/download/vX.Y.Z/pat-gui-X.Y.Z.tgz
```

Read the changelog between the two versions first.

## Optional: also publish to npm

Publishing to npm lets projects write `pnpm add pat-gui@^0.3.0` and get update alerts from Dependabot or Renovate. The workflow is ready but off:

1. Check that the name is free (`npm view pat-gui`); if not, rename the package to `@patrickheng/pat-gui` and update the imports in the docs.
2. Publish the first version by hand from a clean checkout: `pnpm install && pnpm test && npm publish`.
3. On npmjs.com, in the package settings, add a **trusted publisher**: GitHub Actions, repository `patrickheng/pat-gui`, workflow `release.yml`. No token is stored in GitHub.
4. In the repository settings, add the Actions variable `NPM_PUBLISH` = `true`.

From then on, each tag also publishes to npm with provenance.
