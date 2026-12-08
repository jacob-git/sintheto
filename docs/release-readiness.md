# Private release readiness

These checks are preparation, not approval to make the repository
public or to publish a package. Keep the npm manifest private.

## Verified in private development

- Read the version and package scope from `package.json`. A public
  registry lookup for `@pallattu/sintheto` returned not found on
  December 5, 2026. That does not reserve the name, rule out a private
  package, or verify publishing rights. Recheck in the owner's npm
  account before submitting a release.
- Run `npm test`, including the clean offline install and embed smoke
  test. Run `npm ls --all` to check the default dependency tree.
- Use `npm pack --ignore-scripts --dry-run --json` to inspect what a
  local tarball would contain, then verify only source, approved
  examples, and public-intended docs are included.
- Run `npm run verify:release` (`node scripts/verify-release.mjs --output release-evidence.json`) to execute the repeatable CI gate covering dependency auditing, app and starter validation, `--mock-catalog` export, backwards-compatibility restore checks against `test/fixtures/release-compat/`, dry-run packaging, and the full runtime test suite (also automated in `.github/workflows/release-verification.yml`).

To also verify Northline and Facilities in desktop and phone-width Chromium,
install the browser tools in a temporary directory rather than in the
application package:

```sh
driver=$(mktemp -d)
shots=$(mktemp -d)
npm install --prefix "$driver" --ignore-scripts --no-audit --no-fund \
  playwright@1.49.1 @sparticuz/chromium@131.0.1
npm run verify:release -- --with-browser --browser-driver "$driver" \
  --browser-output "$shots" --output release-evidence.json
```

The opt-in launch records the Chromium version and all four completed
scenarios, or exits nonzero if a check fails. Use a compatible Linux host
for the standalone Chromium build. Phone width does not replace a
physical phone, Safari, or a screen reader. The default push CI job
does not install the browser tools.
- Review the [contributor guide](../CONTRIBUTING.md) and
  [security reporting guidance](../SECURITY.md).

## Before any public release

1. Review the exact proposed commit, release artifact, Git refs and
   full public history for private material. A current-tree signature
   scan does not establish provenance or cover removed material.
2. Confirm the project name and npm authorization. Confirm applicable
   rights and choose a license with the owner. Do not add a license on
   the owner's behalf without a decision.
3. Finish visual and accessibility acceptance for the flagship examples
   and identify which runtime configurations are supported.
4. Choose and enable a private security reporting channel; verify that
   it is visible to the intended audience.
5. Get separate explicit approval for the repository visibility change
   and any npm publication. Do neither as part of a readiness check.
