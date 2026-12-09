# Run or embed Sintheto

Sintheto requires Node.js 22 or newer. One process can serve multiple
JSON blueprints. Give each app a distinct `id`; that ID determines
its URL and separates its stored records from other apps. You do not
need a repository, package, server, or generated source tree per app.

On the workspace homepage, choose **Run it yourself** or **Embed in Node.js**
for copyable commands and a downloadable `welcome.json`. Both paths begin
with the `@pallattu/sintheto` npm package.

## Install from npm

In an existing Node.js project or a new deployment directory (`npm init -y` if
it needs a `package.json`), install `@pallattu/sintheto`:

```sh
npm install @pallattu/sintheto
```

Keep your blueprints and live records outside `node_modules`; the included
demos are examples, not a data location.

## Serve many blueprints with one command

Create `./blueprints` in your project. Start with `welcome.json` from the
homepage guide or use a blueprint exported from Studio, written by hand,
or copied from the package’s example apps. Then run:

```sh
npx sintheto validate ./blueprints
npx sintheto serve ./blueprints --data-dir ./records
```

Open the printed local address and append the blueprint’s `id`. For
example, `welcome` is available at `/welcome`.
This serves the draft directory directly; edits are picked up without
a restart. To separate mutable drafts from active versions, set up
[managed publish and rollback](releases.md) instead.

## Embed once in an existing Node host

A host imports the package through its public entry point. This code
belongs to the host, not to any individual app:

```js
import { createAppServer } from '@pallattu/sintheto';

const server = createAppServer({
  directory: './blueprints',
  dataDirectory: './records'
});
server.listen(3000, '127.0.0.1', () => {
  console.log('Open http://127.0.0.1:' + server.address().port + '/welcome');
});
```

Save this as `server.mjs` and run `node server.mjs` from your project root.

The package also exposes `validateBlueprint(blueprint, registry)`,
`loadApps(directory, registry)`, `createBuiltinRegistry()`,
`createCapabilityRegistry()`, and `createFileStorage(directory)` for hosts
that need more control. Pass a built-in registry unless deliberately
starting with an empty one. Managed hosting can use
`releaseDefinitions({ directory, registry })` as the server's
`getDefinitions` callback.

See [host sign-in and sessions](host-sessions.md) before enabling protected apps.

## Reverse proxy deployments (`publicOrigin`) and container kit

When embedding or running Sintheto behind TLS termination (such as Caddy or Nginx), pass `publicOrigin: 'https://ops.example.com'` to `createAppServer` so Sintheto accepts requests matching that external `Host` and `Origin` alongside loopback healthchecks on `127.0.0.1`. For a ready-to-run `Dockerfile`, `compose.yaml`, `/healthz` endpoint, audit sink, and upgrade script, see the [production self-hosting starter kit](../examples/self-hosting/README.md).

Use [Studio](studio.md) for local editing and preview, or
[dedicated tenant listeners](tenant-isolation.md) for host-provisioned
workspaces. Embedded servers use the same local HTTP runtime as the CLI;
they are not frontend widget libraries or a public hosting service.
The examples bind to loopback. Do not expose the development server or
Studio to the public internet.
