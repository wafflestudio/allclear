import Busboy from 'busboy'
import type { NextApiRequest, NextApiResponse, PageConfig } from 'next'
import { BadRequestError, UserNotFoundError } from 'server/domain/error'
import { uploadAdminEvidenceImageStream, deleteAdminEvidenceImage } from 'server/infra/client/s3'
import { Provider } from 'server/provider'
import { UserService } from 'server/service/user.service'
import { v4 as uuidv4 } from 'uuid'
import { z } from 'zod'

const MAX_IMAGE_SIZE = 10 * 1024 * 1024
const IMAGE_EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

export const config: PageConfig = { api: { bodyParser: false } }
export const maxDuration = 300

const uploadEvidenceImage = (req: NextApiRequest, serviceUserId: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const busboy = Busboy({
      headers: req.headers,
      limits: { files: 1, fileSize: MAX_IMAGE_SIZE },
    })
    let hasFile = false
    let uploadPromise: Promise<unknown> | undefined
    let key: string | undefined

    busboy.on('file', (_fieldname, file, { mimeType }) => {
      hasFile = true
      const extension = IMAGE_EXTENSION_BY_MIME_TYPE[mimeType]
      if (!extension) {
        file.resume()
        reject(new BadRequestError('지원하지 않는 이미지 형식입니다.'))
        return
      }

      key = `club-evidence/${serviceUserId}/${uuidv4()}.${extension}`
      file.on('limit', () =>
        file.destroy(new BadRequestError('이미지 크기는 10MB 이하여야 합니다.')),
      )
      uploadPromise = uploadAdminEvidenceImageStream(key, file, mimeType)
    })
    busboy.on('finish', async () => {
      if (!hasFile || !uploadPromise || !key) {
        reject(new BadRequestError('이미지 파일이 필요합니다.'))
        return
      }
      try {
        await uploadPromise
        resolve(key)
      } catch (error) {
        reject(error)
      }
    })
    busboy.on('error', reject)
    req.pipe(busboy)
  })

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const userService = Provider.getService(UserService)
    const user = await userService.getUserByAccountId(req.headers.user as string)

    if (req.method === 'POST') {
      const key = await uploadEvidenceImage(req, user.serviceUserId)
      return res.status(201).json({ key })
    }

    if (req.method === 'DELETE') {
      const rawKeys = req.query.key
      const keys = (Array.isArray(rawKeys) ? rawKeys : rawKeys ? [rawKeys] : []).map(String)
      z.array(z.string()).max(5).parse(keys)
      const prefix = `club-evidence/${user.serviceUserId}/`
      if (keys.some((key) => !key.startsWith(prefix) || key.includes('..'))) {
        throw new BadRequestError('유효하지 않은 증빙자료입니다.')
      }
      await Promise.all(keys.map((key) => deleteAdminEvidenceImage(key)))
      return res.status(204).end()
    }

    return res.status(405).end()
  } catch (error) {
    if (error instanceof UserNotFoundError) return res.status(401).send('Unauthorized')
    if (error instanceof BadRequestError) return res.status(400).send(error.message)
    if (error instanceof z.ZodError) return res.status(400).json(error.errors)
    console.error('club application evidence error: ', error)
    return res.status(500).send('Internal Server Error')
  }
}
