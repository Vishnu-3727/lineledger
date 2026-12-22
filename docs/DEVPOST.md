# Devpost text

**Name:** LineLedger
**Tagline:** Temporary permission that actually runs out: Jira blocks a release when a part deviation is used up, expired or unsigned.
**Category:** Apps for Specialized Industries (manufacturing)
**Bonuses claimed:** Agents, MCP, Teamwork Graph
**App ID:** 474adc7a-4a83-4e9e-a54b-3756cc8ecee8

## Inspiration
When a factory runs short of a part, quality signs a deviation: use this substitute, for this many units, until this date. The approval is recorded. The counting usually is not. Work carries on past the limit, and the overrun turns up in an audit or a recall.

## What it does
LineLedger treats a deviation as something that gets used up.
- A deviation is a Jira issue with a unit limit, an expiry date and a named approver.
- Changes link to it and state how many units they use.
- A release gate on the workflow blocks the move to Done if the deviation is unsigned, expired or short of units. It says how many are missing and who signed the limit.
- Editing the limit, date, part or approver cancels the sign-off.
- A Rovo agent explains the status and drafts an extension request. A person must confirm it, and it never changes the limit.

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
Tested live: exactly at the limit passes. One unit over, expired, or edited after signing is blocked. The REST API and bulk edit cannot get around it, and a crashed or timed-out gate fails closed.

## What I learned
An approval is only useful if something checks it at the moment of use.

## What's next
Locking for releases that happen at the same moment, a full audit history, Confluence evidence, and an ERP connector so real consumption feeds the count.

## Known limits
See the testing instructions. They are listed there in full.
