# Devpost text

**Name:** LineLedger
**Tagline:** Temporary permission that actually runs out: Jira blocks a release when a part deviation is used up, expired or unsigned.
**Category:** Apps for Specialized Industries (manufacturing)
**Bonuses claimed:** Agents, MCP, Teamwork Graph
**App ID:** 474adc7a-4a83-4e9e-a54b-3756cc8ecee8
**Code:** https://github.com/Vishnu-3727/lineledger

## Inspiration
When a factory runs short of a part, quality signs a deviation: use this substitute, for this many units, until this date. The approval is recorded. The counting usually is not. Work carries on past the limit, and the overrun turns up in an audit or a recall.

## What it does
LineLedger treats a deviation as something that gets used up.
- A deviation is a Jira issue with a unit limit, an expiry date and a named approver.
- Changes link to it and state how many units they use.
- Once an admin adds the release gate to a company-managed workflow, it blocks the move to Done if the linked deviation is unsigned, expired or short of units, and says why.
- Editing the limit, date, part or approver cancels the sign-off.
- A Rovo agent explains the status and, when asked, drafts an extension request that Rovo creates only after you confirm. It never changes the limit.

## How I built it
Forge, UI Kit and Forge storage, and it runs entirely on Atlassian.
- **Gate:** a Jira workflow validator with fixed rules and no AI. If it crashes or times out, Jira blocks the release.
- **Agents:** a Rovo agent and a skill with three actions.
- **MCP:** the same three actions exposed through a Forge MCP server.
- **Teamwork Graph:** related work, its status and owner, shown in the panel and given to the agent.
- Usage is worked out from released issues each time, so there is no counter to drift.

I used AI coding tools to write much of the code, and tested the rules on a live Jira site.

## Challenges
- Jira sends the validator a numeric issue ID while storage holds text. The gate blocked valid releases until a live test exposed it.
- A Teamwork Graph filter failed inside the service, so the app uses the unfiltered query.
- Deciding what AI must not do. It explains and drafts. It never decides a release.

## Accomplishments
Tested live: exactly at the limit passes. One unit over, expired, or edited after signing is blocked. Moving the issue through the REST API or a bulk edit hits the same gate, and if the gate crashes or times out, the release is blocked.

## What I learned
An approval is only useful if something checks it at the moment of use.

## What's next
Locking for releases that happen at the same moment, a full audit history, Confluence evidence, and a connector to the factory's stock and planning system (ERP) so real consumption feeds the count.

## Known limits
The main ones: anyone who can edit the deviation can change the approver, anyone who can edit a change can change its units or unlink it, and two releases at the same moment can both pass. The full list is in docs/JUDGES.md.
