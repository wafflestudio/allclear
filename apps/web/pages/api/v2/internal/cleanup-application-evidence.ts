import { timingSafeEqual } from 'crypto'
import type { NextApiRequest, NextApiResponse } from 'next'
import { ENV } from 'server/ENV'
import { Provider } from 'server/provider'
import { AdminClubService } from 'server/service/admin-club.service'

const hasValidToken = (authorization: string | undefined): boolean => {
  const expected = ENV.EVIDENCE_CLEANUP_TOKEN
  const received = authorization?.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!expected || received.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected))
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end()
  if (!ENV.EVIDENCE_CLEANUP_TOKEN) {
    return res.status(503).send('Evidence cleanup is not configured')
  }
  if (!hasValidToken(req.headers.authorization)) return res.status(401).send('Unauthorized')

  try {
    const result = await Provider.getService(AdminClubService).deleteExpiredApplicationEvidence()
    return res.status(200).json(result)
  } catch (error) {
    console.error('deleteExpiredApplicationEvidence error:', error)
    return res.status(500).send('Internal Server Error')
  }
}
