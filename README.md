<div align="center">

# LineLedger

### Temporary permission that actually runs out.

**Factories sign off substitute parts for a limited number of units. LineLedger counts them, and Jira refuses the release that goes over.**

[![Forge](https://img.shields.io/badge/built%20on-Atlassian%20Forge-0052CC?style=flat-square&logo=atlassian&logoColor=white)](manifest.yml)
[![Jira](https://img.shields.io/badge/Jira-workflow%20validator-0052CC?style=flat-square&logo=jira&logoColor=white)](#how-it-works)
[![Rovo](https://img.shields.io/badge/Rovo-agent%20%2B%20skill-3d3a4b?style=flat-square)](#what-the-ai-can-and-cannot-do)
[![MCP](https://img.shields.io/badge/MCP-3%20tools-3d3a4b?style=flat-square)](#use-it-from-another-ai-tool-mcp)
[![Teamwork Graph](https://img.shields.io/badge/Teamwork%20Graph-related%20work-3d3a4b?style=flat-square)](#how-it-works)
[![Tests](https://img.shields.io/badge/tests-28%20passing-4a6b5a?style=flat-square)](test/)
[![License: MIT](https://img.shields.io/badge/license-MIT-3d3a4b?style=flat-square)](LICENSE)

*Built for Codegeist 2026: Apps for Specialized Industries (manufacturing)*

<img src="docs/images/jira-refuses.png" width="860" alt="Jira refuses to move a change to Done: it needs 150 units, but only 100 are left">

</div>

---

## The problem

A pump factory runs out of its normal bolt. A quality engineer signs a **deviation**: temporary permission to use a different bolt, for 500 units, until 15 January.

The signature gets recorded. Usually, nobody counts. Three builds later, 550 units have shipped, and 50 of them never had permission. That turns up in an audit or a recall.

LineLedger keeps the permission in Jira, counts it down with every release, and checks it at the only moment that matters: when someone moves the work to **Done**.

## At a glance

Each case below was run on a live Jira site, with a deviation of 500 units and 400 already used:

| Someone tries to release | Result |
|:---|:---|
| 150 units, with 100 left | **Blocked.** Jira says how many are needed, how many are left and who signed the limit |
| 150 units, after the limit is raised to 550 and signed again | **Released.** Exactly at the limit is allowed |
| Anything, after the limit was edited but not signed again | **Blocked.** An edit cancels the signature |
| The same blocked change through the REST API or a bulk edit | **Blocked.** Same gate, same reason |
| An approver signs from an out-of-date page | **Refused.** The new values are shown first |

If the check itself crashes or times out, the release is blocked, not waved through.

## Quick start for judges

1. Install LineLedger from the link in the Devpost submission.
2. In a **company-managed** project, open Space settings > Workflows > **Edit workflow**. Select the arrow into **Done**, choose **Add Rule** > **LineLedger release gate**, then **Update workflow**.
3. Open Apps > **LineLedger board** and choose **Load sample data**. It creates one deviation and three changes.
4. Try to move **Pump line C build** to Done. Jira refuses and says why.

The full walkthrough takes about 10 minutes and covers the agent, sign-off and MCP: **[docs/JUDGES.md](docs/JUDGES.md)**.

## Screenshots

| The panel says no | The agent explains |
|---|---|
| <img src="docs/images/panel-blocked.png" alt="LineLedger panel: Blocked, 150 units needed, 100 left"> | <img src="docs/images/rovo-agent.png" alt="Rovo agent explaining why the change cannot be released"> |
| Units used, expiry date, who signed, and why this change cannot go. | The Rovo agent runs the same check and gives the same answer. |

| An edit cancels the signature | Every deviation in one place |
|---|---|
| <img src="docs/images/signature-cancelled.png" alt="Deviation raised to 550 units and shown as not signed"> | <img src="docs/images/board.png" alt="LineLedger board listing deviations by units left"> |
| Nobody can sign for 500 and quietly change the number to 550. | The board puts the deviation with the fewest units left at the top. |

## How it works

<img src="docs/images/gate.png" width="860" alt="The gate asks three questions: is the deviation signed, is it still in date, are there enough units left. All yes: released. Any no: blocked.">

When a change is blocked, the Rovo agent can draft a request for more units. A person then raises the limit and signs again.

A change with no linked deviation is released as normal.

- **The gate** is a Jira workflow validator. It uses fixed rules and no AI.
- **Usage is never stored.** It is worked out from the released changes each time, so there is no counter to drift. If a change's status cannot be read, its units count as used.
- **A signature covers exact values.** Changing the part, limit, date or approver cancels it, and the app refuses a signature made on values that have since changed.
- **Teamwork Graph** adds related work, with its status and owner, to the panel and the agent's answers. The release decision never depends on it.
- **People only see what they may see.** Issue details are read with each person's own Jira permissions. Someone who cannot open a deviation is told that one applies, and nothing more.

## What the AI can and cannot do

| | Rovo agent and MCP tools | A person |
|:---|:---:|:---:|
| Explain why a release is blocked | Yes | Yes |
| Draft a request for more units | Yes | Yes |
| Raise a limit | **No** | Yes |
| Sign a deviation | **No** | Yes, only the named approver |
| Override the gate | **No** | **No** |

In Rovo, the request is created only after you press Confirm.

<details>
<summary><b>The three actions</b></summary>

<br>

| Action | What it does |
|:---|:---|
| `get-deviation-status` | Limit, usage, expiry, signer, linked changes and related work |
| `check-release` | The gate's own rules, run for one change without moving it |
| `draft-extension-request` | Creates a linked Jira issue asking for more units. It changes no limit |

They are defined once in [`manifest.yml`](manifest.yml) and shared by the agent, the skill and the MCP server.

</details>

### Use it from another AI tool (MCP)

A site admin first turns the tools on ([step 8](docs/JUDGES.md)). Then, for example in Claude Code:

```bash
claude mcp add --transport http lineledger https://mcp.atlassian.com/forge/474adc7a-4a83-4e9e-a54b-3756cc8ecee8
```

## Run your own copy

Needs Node.js 24, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) and a Jira Cloud site.

```bash
git clone https://github.com/Vishnu-3727/lineledger.git
cd lineledger
npm install
npm test            # 28 tests, no Jira site needed
forge register      # puts your own app id in manifest.yml
forge deploy
forge install
```

## Project layout

```text
manifest.yml               Forge modules, actions and permissions
src/rules.js               The release rules: pure functions, no Jira calls
src/index.js               Release gate, panel and board backend, agent actions
src/jira.js                Jira and Teamwork Graph calls
src/store.js               Forge storage
src/frontend/              Issue panel and board (UI Kit)
src/agent-prompt.txt       Rovo agent instructions
skills/deviation-review/   Rovo skill
test/                      Rules and backend tests
```

## Documentation

| Document | What it covers |
|:---|:---|
| [JUDGES](docs/JUDGES.md) | **Start here.** Step-by-step testing, and every known limit |
| [SPEC](docs/SPEC.md) | The contract the code was written against |
| [PRIVACY](docs/PRIVACY.md) | What is stored, what is read and how to remove it |
| [DEVPOST](docs/DEVPOST.md) | The project story |

## Known limitations

- **Two releases at the same moment can both pass.** Each is checked before the other is counted.
- **Units are typed in, not measured.** Anyone who can edit a change can lower its units or unlink it.
- **Anyone who can edit a deviation can make themselves the approver.** The panel shows when the same person edited and signed.
- **Company-managed projects only**, on the workflow arrows where an admin has added the gate.

The full list is in [docs/JUDGES.md](docs/JUDGES.md#known-limits).

## Licence

MIT. See [LICENSE](LICENSE).
