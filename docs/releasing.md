# Releasing

OSL ships in two channels, both as GitHub releases of this repository:

| Channel     | What it is                                                      | Tag       | Changes                        |
| ----------- | --------------------------------------------------------------- | --------- | ------------------------------ |
| **Release** | A deliberate, immutable snapshot of the language and tooling    | `vX.Y.Z`  | Never: a fix is a new version  |
| **Nightly** | `main` as it stood last night, verified. Unstable by definition | `nightly` | Replaced by each night's build |

A release is also published to npm as `@questra-ai/osl`. A nightly is not, and
neither goes to a marketplace.

## What a release carries

| Asset                      | What                                                                     |
| -------------------------- | ------------------------------------------------------------------------ |
| `questra-ai-osl-X.Y.Z.tgz` | The `@questra-ai/osl` package, as `npm pack` writes it (`build:package`) |
| `osl-X.Y.Z.vsix`           | The VS Code extension (releases only)                                    |
| `SHA256SUMS`               | Checksums of the above: `sha256sum -c SHA256SUMS`                        |

A nightly carries `questra-ai-osl-X.Y.Z-nightly.YYYYMMDD.N.tgz`, the same file
as `questra-ai-osl-nightly.tgz` (a name that never changes), and `SHA256SUMS`.

## Cutting a release

A release is cut by a person, on purpose, in two steps.

1. **Prepare it in a pull request.** Set the version in `package.json` and
   `packages/osl-vscode/package.json` (and run `npm install` so the lock file
   agrees), and give `CHANGELOG.md` a `## X.Y.Z` section. Its text becomes the
   release notes: as [governance](../GOVERNANCE.md) requires, it calls out
   every acceptance, diagnostic or answer-shape change. Before 1.0, an
   incompatible change to the dialect or the API increments the minor version;
   a compatible fix increments the patch. Merge it.
2. **Tag the merged commit and push the tag.**

   ```sh
   git switch main && git pull
   git tag -a vX.Y.Z -m "OSL X.Y.Z"
   git push origin vX.Y.Z
   ```

The [release workflow](../.github/workflows/release.yml) then:

- refuses the tag unless it is on `main`, it is exactly `vMAJOR.MINOR.PATCH`,
  both manifests say that version, `CHANGELOG.md` has its section, and no
  release of that tag exists yet;
- runs the full verification (`verify.yml`: check, lint, tests, spec check,
  browser, source and packaged VS Code tests);
- builds the tarball and the extension and writes their checksums;
- publishes the GitHub release with the changelog section as its notes;
- publishes the same tarball to npm.

If a step before the GitHub release fails, nothing is published. Fix it in a pull request, delete the
tag (`git push origin :vX.Y.Z`, `git tag -d vX.Y.Z`) and tag again. Once a
release is published it is never replaced: cut the next version instead. If only
the npm step fails, fix its cause and re-run that job.

npm accepts the package because it trusts `release.yml` in this repository (the
package's **Trusted publishing** settings on npmjs.com, or `npm trust list
@questra-ai/osl`). No token is stored. Renaming the workflow file or the
repository means setting that up again.

## The nightly build

The [nightly workflow](../.github/workflows/nightly.yml) runs at 06:00 UTC.
When `main` has moved since the last nightly, it runs the same verification,
builds the tarball at version `<next>-nightly.YYYYMMDD.N`, and replaces the
`nightly` pre-release with it. `<next>` is the manifests' version while that is
unreleased, and the next patch once it has been tagged, so a nightly sorts
after the last release and before the next one. Run it by hand from the
Actions tab (**Nightly → Run workflow**); tick **force** to build even if
`main` has not changed.

A nightly is for trying what is coming. Anything that must keep working pins a
`v*` release, because the next nightly may change the language under it.

## Consuming a build

```sh
npm install @questra-ai/osl
```

Or take the artifacts from the release page and check them:

```sh
gh release download vX.Y.Z --repo Questra-ai/open-survey-language --pattern '*.tgz' --pattern SHA256SUMS
sha256sum -c --ignore-missing SHA256SUMS
```

## Repository settings that make this deliberate

Pushing a `v*` tag is the decision to release, so who can push one matters.
GitHub can enforce that, but not for a private repository on the free plan,
which this one is. Once the repository is public or on a paid plan:

- **Protect release tags** (Settings → Rules → Rulesets → New tag ruleset,
  target `v*`): restrict creation and deletion to the release maintainers
  (so a tag whose release failed can be removed and pushed again), and block
  updates so a tag can never be moved to another commit.
- **Require an approval** (Settings → Environments → New environment
  `release`, with required reviewers), and add `environment: release` to the
  `publish` job of the release workflow, so a second person approves each
  release before it is published.
