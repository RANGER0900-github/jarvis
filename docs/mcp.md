# Connected tools in Jarvis 6.3

Say “Open MCP marketplace” or open **Connections → Explore MCPs**. MCP is the Model Context Protocol. It lets Jarvis use tools from other programs and services in the main conversation.

## First connection

1. Select **Microsoft Learn** in Featured, then **Configure**. Use a short, distinct account name such as Learn.
2. Select **Test & connect**. Check the publisher, endpoint and returned capabilities. Leave everything off except the documentation search tool. Set that tool to **read** and select **Save access**.
3. Choose **Run**, enter a JSON object such as `{"query":"Windows 11 accessibility shortcuts"}`, and select **Run in Jarvis**. Check the displayed argument schema if it differs.
4. From the main assistant try “Search Learn docs for Windows accessibility shortcuts”. For exact control use `MCP Learn/microsoft_docs_search {"query":"Windows accessibility shortcuts"}`. Use Run for names with spaces.

Search **Registry** to query the [public MCP Registry](https://registry.modelcontextprotocol.io/). This sends search terms to the registry. Results cache locally for 24 hours and can be stale offline. Stars mark favourites. Featured entries are suggestions. Listing, publisher information and read-only hints do not establish that software is safe, free or compatible.

## Personal servers

- **Add server** supports Streamable HTTP and legacy SSE. Use HTTPS. Private addresses require explicit opt-in. Plain HTTP is limited to loopback. Put credentials in the bearer or header fields. Redirects and query strings on configured endpoints are blocked.
- For OAuth, sign in in your browser. The provider needs to support a public client with PKCE and a dynamic loopback callback. Supply a client ID if dynamic registration is unavailable. Reconnect if consent expires.
- For stdio use an absolute path to an executable, a JSON array of arguments and a JSON object of environment variables. Review the program before connecting. It runs as your Windows user and is **not sandboxed**.
- **Import** accepts JSON with a servers or mcpServers object. Review one entry at a time. Replace shell wrappers, placeholders and relative commands manually. Save a draft to resume later. Never put secrets in names, arguments, paths, URLs or chat.
- **Runtimes** shows detected tools. The Featured Filesystem and Time installers require Node with npm and uv respectively. Use Configure after installation. For Filesystem replace the folder placeholder with a dedicated working directory. Pinned releases can coexist. Remove associated accounts before uninstalling a managed version.

## How Jarvis uses a connection

Only enable capabilities you trust and classify their actual effect. Roles determine approval and recovery behaviour. They cannot limit what a third-party program does internally. Full access skips routine approval for granted operations. It still asks which account or tool you meant when matches tie. New and changed capabilities need review.

Matching uses names and keywords. For an account called Team with list_issues enabled, try “List Team issues then export as PDF” or “Team issues dikhao”. A simple search may pass your entire clause to a tool. For more complex inputs use Run or opt into model help per account. This sends the request and argument schema to your selected supported chat provider. Review generated values in Ask mode before relying on them. Returned text is treated as data. Binary content is omitted. Exports are separate local files.

Settings and credentials are encrypted using the Jarvis vault for your Windows profile. Treat job history, registry cache and exported artifacts as sensitive. Removing a connection does not erase prior exports or revoke tokens at the provider. **Disconnect all** disables accounts and stops sessions. Re-enable individual accounts in Connected. Check a server directly after an interrupted change before trying again.

## Verification

Run `node --test test/mcp.test.js test/mcp-stress.js` with Node 24. The load tests use simulated calls and do not measure external service throughput. The Windows workflow also runs the Electron import, permission, task and PDF export test on a disposable profile, and checks that MCP dependencies ship in the installer.
