// Runs with cwd = dashboard/ (set in ecosystem.config.js) so process.cwd() paths match lib files.
import { pollTeamThreeEmails } from '../dashboard/lib/gmail'
import { insertWF1Batch, wf1GmailIdExists } from '../dashboard/lib/db'
import { parseTeamThreeSchedule } from '../dashboard/lib/wf1-parser'
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'

export async function runTeamThreePoll(force = false): Promise<{ ingested: number; error: string | null }> {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { ingested: 0, error: null }
  }

  const tokensPath = path.join(process.cwd(), 'data', 'google-tokens.json')
  if (!fs.existsSync(tokensPath)) return { ingested: 0, error: null }

  let ingested = 0
  try {
    const messages = await pollTeamThreeEmails(force)
    if (messages.length === 0) return { ingested: 0, error: null }
    console.log(`[poller/team3] Found ${messages.length} Team Three schedule email(s)`)

    for (const msg of messages) {
      if (wf1GmailIdExists(msg.gmailId)) continue

      const containers = parseTeamThreeSchedule(msg.body, msg.subject)
      if (containers.length === 0) {
        console.log(`[poller/team3] No containers parsed from "${msg.subject}" — skipping`)
        continue
      }

      insertWF1Batch({
        id: randomUUID(),
        status: 'pending_review',
        receivedAt: msg.receivedAt,
        sender: msg.sender,
        subject: msg.subject,
        gmailId: msg.gmailId,
        sourceFormat: 'team3',
        containers,
      })
      console.log(`[poller/team3] Stored ${containers.length} containers from "${msg.subject}"`)
      ingested++
    }
    return { ingested, error: null }
  } catch (err) {
    const error = String(err)
    console.error('[poller/team3] Error during Team Three poll:', err)
    return { ingested: 0, error }
  }
}
