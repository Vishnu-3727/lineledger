# LineLedger

LineLedger is a Forge app for Jira that makes temporary part approvals run out. It counts units from released changes and blocks moving a change to Done when its deviation is unsigned, expired or short of units. A Rovo agent and MCP server use the same rules to explain status and draft extension requests, without ever changing a limit.

A **deviation** is signed, temporary permission to use a substitute part, with a unit limit, an expiry date and a named approver.

## Docs

- [Testing instructions](docs/JUDGES.md) (try it)
- [Privacy policy](docs/PRIVACY.md)
- [Specification](docs/SPEC.md)

## Code

- `src/rules.js` — release and sign-off rules
- `src/index.js` — workflow gate, issue panel, board and agent actions
- `manifest.yml` — Forge modules and permissions

## Run your own copy

```sh
npm install
npm test
forge register   # creates your own app id in manifest.yml
forge deploy
forge install
```
