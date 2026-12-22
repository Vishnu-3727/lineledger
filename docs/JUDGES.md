# LineLedger: testing instructions for judges

Time needed: about 10 minutes. You need a Jira Cloud site where you are a site admin. Rovo must be on for step 6.

1. **Install.** Open the install link, choose your site, accept the permissions. LineLedger runs on Atlassian only and calls no outside service. The two Teamwork Graph permissions may need an organization admin.

2. **Get a company-managed project.** Release gates on Jira transitions work only there. If you have none: Spaces > + > Kanban > Company-managed.

3. **Add the release gate.** In the project: Space settings > Workflows > **Edit workflow**. In the diagram, select the arrow into **Done** (labelled Any). Choose **Add Rule** > **LineLedger release gate** > Select > Add. Then choose **Update workflow**.

4. **Load the sample.** Apps > LineLedger board > Load sample data > choose the project. It creates one deviation (500 units of a substitute bolt) and three changes that use 200, 200 and 150. It releases the first two through the gate.

5. **See the block.** Open **Pump line C build**. Under the title choose the Apps button > LineLedger. In the panel menu you can choose **Show for all work items**.
   - The panel says Blocked: 150 needed, 100 left, and who signed the limit.
   - Try to move the issue to Done. Jira refuses with the same reason. Bulk edit and the REST API are refused too.
   - Choose Edit units and save 100. The panel says Can release, and moving to Done works. Exactly at the limit is allowed.
   - To see sign-off, open the deviation, edit the limit or date and save. The sign-off is cancelled and linked releases stop until the approver signs again.

6. **Ask the agent.** Open Rovo, choose the LineLedger agent, and ask on the blocked change: `Can this change be released?` Then: `Draft an extension request for 50 more units because line C is short.` Rovo shows a review card. Cancel writes nothing. Confirm creates a linked request for the approver. The limit does not change.

7. **MCP (optional).** As an admin: admin.atlassian.com > Apps > Sites > your site > Connected apps > LineLedger > View app details. Under **Tools**, choose **Enable tools**. Then connect an MCP client to:

   `https://mcp.atlassian.com/forge/474adc7a-4a83-4e9e-a54b-3756cc8ecee8`

   For example: `claude mcp add --transport http lineledger https://mcp.atlassian.com/forge/474adc7a-4a83-4e9e-a54b-3756cc8ecee8`, then `/mcp` to sign in.

## Known limits

- Two releases at the same moment can both pass, because each one checks before the other is counted.
- A change with no linked deviation is not checked, and someone with edit rights can unlink a change before releasing it.
- Deleted changes still count as used. Reopening a released change gives its units back.
- The gate works in company-managed projects only, on transitions where an admin added it.
