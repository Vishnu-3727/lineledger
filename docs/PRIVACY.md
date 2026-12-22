# LineLedger privacy policy

Last updated: 22 December 2026

LineLedger is a Forge app for Jira. It runs on Atlassian's platform and sends no data to any outside server run by the developer.

## What it stores
In Atlassian Forge storage, for your site only:
- Deviation records: Jira issue ID and key, part name, unit limit and expiry date.
- The Atlassian account ID and display name of the approver, the last editor and the person who signed off, with the sign-off time.
- Linked changes: Jira issue ID, key and number of units.
- The time, issue key and result of the last release check in each project.

## What it reads
Jira issues, users and projects, and related work from Teamwork Graph, using the permissions of the person using the app. There is one exception: to count units correctly, the app reads the status of linked issues with its own permission. This is used to show status and check releases.

## Rovo and MCP
If you use the Rovo agent, Atlassian processes your chat under its own terms. If an admin turns on MCP tools and you connect an outside client, the results you request are sent to that client.

## Sharing
Data is not sold or used for advertising. The developer can see app error logs that Atlassian makes available, and a site admin can turn off log access.

## Deletion
The app has no button to delete a single record. Uninstalling is how to remove your data: uninstalling removes the app's access, and Atlassian then deletes the stored data under its own retention rules. Questions: https://github.com/Vishnu-3727/lineledger/issues
