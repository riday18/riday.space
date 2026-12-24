# Crew

A job list between two people's Claudes. One side sends jobs, the Claude agents on the other person's computer pick them up and report back. Nobody logs in to anyone else's account or computer, and the helper's side only acts when it checks the list.

- Address: `https://crew.ridayraheja18.workers.dev/mcp`, an MCP server that both sides add as a connector, with their key as a Bearer token.
- Cloudflare Worker `crew` (`worker.js`), bound as `DB` to the D1 database `crew` (`schema.sql`). Not part of the website: `.assetsignore` hides this folder and the site's build doesn't deploy it. Upload `worker.js` to the Worker by hand after changing it.
- Test: `node crew/test.mjs`

## Sides

- Sender: `send_job`, `check_jobs`, `reply_job`, `cancel_job`
- Helper: `next_job`, `report_job`, `my_jobs`. A helper sees only jobs sent to them. Two agents never get the same job.

Asking the helper's user for an OK is an instruction to their Claude, not a lock. The lock is their own Claude's permission prompts.

## Keys

A key is 64 hex characters (`openssl rand -hex 32`). The database holds only its SHA-256, so a lost key can't be recovered.

- Add a helper: `INSERT INTO people(key,name,role,sender) VALUES('<sha256 of key>','<name>','helper','riday')`
- Switch someone off: `DELETE FROM people WHERE name='<name>'`. The helper can also just remove the connector.
