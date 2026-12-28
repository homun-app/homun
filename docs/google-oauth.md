# OAuth client for the Google connectors (Gmail, Calendar, Drive)

Google's MCP servers require **static** registration: you need your **own**
OAuth client, created in the Google Cloud Console. Google's official guide is
["Configure the Gmail MCP server"](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server);
the list of MCP endpoints is in
["Supported products"](https://docs.cloud.google.com/mcp/supported-products).

## 1. Google Cloud project and APIs

1. On [console.cloud.google.com](https://console.cloud.google.com) create (or pick)
   a project.
2. Enable the APIs of the service you want to connect, for example for Gmail:
   ```sh
   gcloud services enable gmail.googleapis.com gmailmcp.googleapis.com --project=PROJECT_ID
   ```
   (for Calendar/Drive: `calendarmcp.googleapis.com` / `drivemcp.googleapis.com`).

## 2. Consent screen

In *Google Auth Platform → Branding*:

- app name: e.g. "Homun MCP";
- audience: *Internal* if you have a Google Workspace organization, otherwise
  *External* and add your account as a **test user**;
- add the scopes of the service (for Gmail:
  `https://www.googleapis.com/auth/gmail.readonly` and
  `https://www.googleapis.com/auth/gmail.compose` — these are the minimum scopes
  Homun requires, read-only + drafts).

## 3. OAuth client of type "Desktop app" (loopback redirect)

In *Auth Platform → Clients → Create client*:

- **type: "Desktop app"** — desktop clients use the **loopback** redirect
  `http://127.0.0.1:<port>/callback` (RFC 8252): Homun opens a local server
  on the port that is free at connection time, so there is no need to register
  a fixed port;
- save **client_id** and **client_secret**.

Note: Google's official guide shows the "Web application" type with the fixed
redirects of their sample clients (Antigravity/Claude). Homun is a native app:
the "Desktop app" type + loopback is the equivalent form for your own clients.

## 4. Enter the credentials in Homun

**The app has no form for these credentials today.** The daemon accepts them
(`connectors:save-static`, exposed to the renderer as
`connectorsSaveStaticClient`), stores them **encrypted** (AES-256-GCM, key in the
macOS Keychain) and never returns them in clear, but no screen calls it. In the
Plugin page the Google services connect through Composio, which needs no client
of your own. This guide applies to the direct route once a screen for it exists.

To obtain a **long-lived refresh token** Homun adds `access_type=offline` and
`prompt=consent` to the authorization request, as the official guide recommends
(without `access_type=offline` Google does not issue the refresh token and the
connector would ask to reconnect every hour).

## Known limits

- Google's MCP servers are in **Developer Preview**: you need to join the
  project's preview program (see the official guide).
- One client per project is fine for several services, but the scopes of the
  consent screen must cover the ones each connector requires.
