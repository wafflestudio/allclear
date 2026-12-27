import type { NextApiRequest, NextApiResponse } from 'next'
import { ForbiddenError, NotFoundError } from 'server/domain/error'
import { Provider } from 'server/provider'
import { AdminClubService } from 'server/service/admin-club.service'
import { UserService } from 'server/service/user.service'
import { z } from 'zod'

const ParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  index: z.coerce.number().int().min(0).max(4),
})

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).end()

  try {
    const userService = Provider.getService(UserService)
    const adminClubService = Provider.getService(AdminClubService)
    await userService.assertAdminRole(req.headers.user as string)
    const { id, index } = ParamsSchema.parse(req.query)
    const image = await adminClubService.getAdminClubManagerRequestEvidenceImage(id, index)
    res.setHeader('Content-Type', image.contentType)
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return res.status(200).send(image.body)
  } catch (error) {
    if (error instanceof ForbiddenError) return res.status(403).send('Forbidden')
    if (error instanceof NotFoundError) return res.status(404).send('Not Found')
    if (error instanceof z.ZodError) return res.status(400).json(error.errors)
    console.error('getAdminClubManagerRequestEvidenceImage error:', error)
    return res.status(500).send('Internal Server Error')
  }
}
