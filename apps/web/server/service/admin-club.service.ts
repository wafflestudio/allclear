import {
  type ClubStatus,
  PENDING_CLUB_STATUS,
  PUBLIC_CLUB_STATUS,
  REJECTED_CLUB_STATUS,
} from 'server/domain/constants/club-status'
import { ConflictError, NotFoundError } from 'server/domain/error'
import type {
  AdminClubHistoriesQuery,
  AdminClubManagerRequestStatusUpdate,
  AdminClubManagerRequestsQuery,
  AdminClubStatusUpdate,
  AdminClubsQuery,
  AdminClubVerificationRequestStatusUpdate,
  AdminClubVerificationRequestsQuery,
} from 'server/http/schemas/admin'
import type {
  UserNotificationMetadata,
  UserNotificationType,
} from '../domain/model/UserNotification'
import { Prisma } from '../infra/database/generated/prisma/client'
import { deleteAdminEvidenceImage, getAdminEvidenceImage } from '../infra/client/s3'
import { getPrismaClient } from '../infra/database/prisma'
import { toStringArray, toTimestampString } from '../infra/database/prisma-mapping'
import { Service } from '../provider'

export type AdminClubItem = {
  uuid: string
  name: string
  status: ClubStatus
  category: string
  affiliation: string
  short_description: string
  created_at: string
  manager: {
    name: string
    phone: string
    student_id: string
  }
}

export type AdminClubDetail = {
  club_data: {
    uuid: string
    status: ClubStatus
    name: string
    type: string
    category: string
    affiliation: string
    college_major_id: number | null
    short_description: string
    image_uri: string
    recruit_type: string | null
    min_activity_period: number
    has_dongbang: boolean
    dongbang_location: string
    sns_urls: string[]
    introduction: string | null
    activity_image_urls: string[]
    evidence_image_count: number
    created_at: string
    reject_reason: string | null
  }
  manager_data: {
    name: string
    phone: string
    student_id: string
    service_user_id: string
  }
}

export type AdminClubHistoryItem = {
  id: number
  club_uuid: string
  club_name: string
  updated_by: {
    service_user_id: string
    name: string
  }
  changed_fields: string[]
  before_data: Record<string, unknown>
  after_data: Record<string, unknown>
  created_at: string
}

export type AdminClubManagerRequestItem = {
  id: number
  club_uuid: string
  club_name: string
  has_manager: boolean
  evidence_image_count: number
  applicant: {
    service_user_id: string
    name: string
    phone: string
    student_id: string
  }
  status: ClubStatus
  reject_reason: string | null
  created_at: string
}

export type AdminClubVerificationRequestItem = {
  id: number
  club_uuid: string
  club_name: string
  category: string
  status: ClubStatus
  reject_reason: string | null
  created_at: string
}

type AdminPaginatedList<TItemsKey extends string, TItem> = {
  total_count: number
} & Record<TItemsKey, TItem[]>

const getClubAffiliation = (
  affiliationType: string,
  collegeMajor: { college: string | null; major: string | null } | null | undefined,
): string =>
  affiliationType === '소속동아리'
    ? (collegeMajor?.major ?? collegeMajor?.college ?? '')
    : affiliationType

const EVIDENCE_RETENTION_DAYS = 30
type ExpiredEvidenceOwner = { kind: 'club'; id: string } | { kind: 'manager_request'; id: bigint }
const getEvidenceDeleteAfter = (processedAt: Date): Date =>
  new Date(processedAt.getTime() + EVIDENCE_RETENTION_DAYS * 24 * 60 * 60 * 1000)

@Service
export class AdminClubService {
  async deleteExpiredApplicationEvidence(now = new Date()): Promise<{
    processed_rows: number
    deleted_objects: number
  }> {
    const prisma = getPrismaClient()
    const expiredKeys = new Map<string, ExpiredEvidenceOwner>()
    const processedRows = await prisma.$transaction(async (tx) => {
      const [clubs, requests] = await Promise.all([
        tx.club.findMany({
          where: {
            status: { in: [PUBLIC_CLUB_STATUS, REJECTED_CLUB_STATUS] },
            evidence_delete_after: { lte: now },
          },
          select: { uuid: true, evidence_image_keys: true },
        }),
        tx.club_manager_request.findMany({
          where: {
            status: { in: [PUBLIC_CLUB_STATUS, REJECTED_CLUB_STATUS] },
            evidence_delete_after: { lte: now },
          },
          select: { id: true, evidence_image_keys: true },
        }),
      ])
      let processed = 0

      for (const club of clubs) {
        const result = await tx.club.updateMany({
          where: {
            uuid: club.uuid,
            status: { in: [PUBLIC_CLUB_STATUS, REJECTED_CLUB_STATUS] },
            evidence_delete_after: { lte: now },
          },
          data: { evidence_image_keys: [], evidence_delete_after: null },
        })
        if (result.count > 0) {
          processed += result.count
          toStringArray(club.evidence_image_keys).forEach((key) => {
            if (!expiredKeys.has(key)) expiredKeys.set(key, { kind: 'club', id: club.uuid })
          })
        }
      }

      for (const request of requests) {
        const result = await tx.club_manager_request.updateMany({
          where: {
            id: request.id,
            status: { in: [PUBLIC_CLUB_STATUS, REJECTED_CLUB_STATUS] },
            evidence_delete_after: { lte: now },
          },
          data: { evidence_image_keys: [], evidence_delete_after: null },
        })
        if (result.count > 0) {
          processed += result.count
          toStringArray(request.evidence_image_keys).forEach((key) => {
            if (!expiredKeys.has(key)) {
              expiredKeys.set(key, { kind: 'manager_request', id: request.id })
            }
          })
        }
      }
      return processed
    })

    const deletionResults = await Promise.allSettled(
      Array.from(expiredKeys.entries()).map(async ([key, owner]) => {
        const rows = await prisma.$queryRaw<Array<{ linked: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM club
            WHERE evidence_image_keys @> jsonb_build_array(${key}::text)
            UNION ALL
            SELECT 1 FROM club_manager_request
            WHERE evidence_image_keys @> jsonb_build_array(${key}::text)
          ) AS linked
        `
        if (rows[0]?.linked) return false
        try {
          await deleteAdminEvidenceImage(key)
          return true
        } catch (error) {
          const retryAt = new Date(now.getTime() + 24 * 60 * 60 * 1000)
          if (owner.kind === 'club') {
            await prisma.club.updateMany({
              where: {
                uuid: owner.id,
                status: { in: [PUBLIC_CLUB_STATUS, REJECTED_CLUB_STATUS] },
                evidence_image_keys: { equals: [] },
                evidence_delete_after: null,
              },
              data: { evidence_image_keys: [key], evidence_delete_after: retryAt },
            })
          } else {
            await prisma.club_manager_request.updateMany({
              where: {
                id: owner.id,
                status: { in: [PUBLIC_CLUB_STATUS, REJECTED_CLUB_STATUS] },
                evidence_image_keys: { equals: [] },
                evidence_delete_after: null,
              },
              data: { evidence_image_keys: [key], evidence_delete_after: retryAt },
            })
          }
          throw error
        }
      }),
    )
    const deletedObjects = deletionResults.filter(
      (result) => result.status === 'fulfilled' && result.value,
    ).length
    deletionResults.forEach((result) => {
      if (result.status === 'rejected') {
        console.error('expired application evidence deletion failed', result.reason)
      }
    })

    return { processed_rows: processedRows, deleted_objects: deletedObjects }
  }

  async getAdminClubs({
    status,
    affiliation_type: affiliationType,
    exclude_affiliation_type: excludeAffiliationType,
    offset,
    limit,
  }: AdminClubsQuery): Promise<AdminPaginatedList<'clubs', AdminClubItem>> {
    const where: Prisma.clubWhereInput = { deleted_at: null }
    if (status) {
      where.status = status
    }
    if (affiliationType) {
      where.affiliation_type = affiliationType
    }
    if (excludeAffiliationType) {
      where.affiliation_type = { not: excludeAffiliationType }
    }

    const prisma = getPrismaClient()
    const [clubs, totalCount] = await Promise.all([
      prisma.club.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { uuid: 'asc' }],
        skip: offset,
        take: limit,
      }),
      prisma.club.count({ where }),
    ])

    if (clubs.length === 0) {
      return {
        total_count: totalCount,
        clubs: [],
      }
    }

    const majorIds = Array.from(
      new Set(clubs.map((club) => club.college_major_id).filter((id): id is number => id !== null)),
    )
    const [managers, majors] = await Promise.all([
      prisma.club_manager.findMany({
        where: { club_id: { in: clubs.map((club) => club.uuid) }, deleted_at: null },
        select: { club_id: true, name: true, phone: true, student_id: true },
      }),
      majorIds.length
        ? prisma.college_major.findMany({
            where: { id: { in: majorIds }, deleted_at: null },
            select: { id: true, college: true, major: true },
          })
        : Promise.resolve([]),
    ])
    const managerMap = new Map(managers.map((manager) => [manager.club_id, manager]))
    const majorMap = new Map(majors.map((major) => [major.id, major] as const))

    return {
      total_count: totalCount,
      clubs: clubs.map((club) => {
        const manager = managerMap.get(club.uuid)
        return {
          uuid: club.uuid,
          name: club.name,
          status: club.status as ClubStatus,
          category: club.category,
          affiliation: getClubAffiliation(
            club.affiliation_type,
            club.college_major_id === null ? null : majorMap.get(club.college_major_id),
          ),
          short_description: club.short_description,
          created_at: toTimestampString(club.created_at),
          manager: {
            name: manager?.name ?? '',
            phone: manager?.phone ?? '',
            student_id: manager?.student_id ?? '',
          },
        }
      }),
    }
  }

  async getAdminClubDetail(clubUuid: string): Promise<AdminClubDetail> {
    const prisma = getPrismaClient()
    const club = await prisma.club.findFirst({
      where: { uuid: clubUuid, deleted_at: null },
    })

    if (!club) {
      throw new NotFoundError('club not found')
    }

    const [manager, collegeMajor] = await Promise.all([
      prisma.club_manager.findFirst({
        where: { club_id: clubUuid, deleted_at: null },
        select: { name: true, phone: true, student_id: true, service_user_id: true },
      }),
      club.college_major_id === null
        ? Promise.resolve(null)
        : prisma.college_major.findFirst({
            where: { id: club.college_major_id, deleted_at: null },
            select: { college: true, major: true },
          }),
    ])

    return {
      club_data: {
        uuid: club.uuid,
        status: club.status as ClubStatus,
        name: club.name,
        type: club.type,
        category: club.category,
        affiliation: getClubAffiliation(club.affiliation_type, collegeMajor),
        college_major_id: club.college_major_id,
        short_description: club.short_description,
        image_uri: club.image_uri,
        recruit_type: club.recruit_type,
        min_activity_period: club.min_activity_period,
        has_dongbang: club.has_dongbang,
        dongbang_location: club.dongbang_location ?? '',
        sns_urls: toStringArray(club.sns_urls),
        introduction: club.introduction,
        activity_image_urls: toStringArray(club.activity_image_urls),
        evidence_image_count: toStringArray(club.evidence_image_keys).length,
        created_at: toTimestampString(club.created_at),
        reject_reason: club.reject_reason,
      },
      manager_data: {
        name: manager?.name ?? '',
        phone: manager?.phone ?? '',
        student_id: manager?.student_id ?? '',
        service_user_id: manager?.service_user_id ?? '',
      },
    }
  }

  async getAdminClubEvidenceImage(clubUuid: string, index: number) {
    const club = await getPrismaClient().club.findFirst({
      where: { uuid: clubUuid, deleted_at: null },
      select: { evidence_image_keys: true },
    })
    if (!club) throw new NotFoundError('club not found')
    const key = toStringArray(club.evidence_image_keys)[index]
    if (!key) throw new NotFoundError('evidence image not found')
    return getAdminEvidenceImage(key)
  }

  async getAdminClubManagerRequestEvidenceImage(requestId: number, index: number) {
    const request = await getPrismaClient().club_manager_request.findUnique({
      where: { id: BigInt(requestId) },
      select: { evidence_image_keys: true },
    })
    if (!request) throw new NotFoundError('manager request not found')
    const key = toStringArray(request.evidence_image_keys)[index]
    if (!key) throw new NotFoundError('evidence image not found')
    return getAdminEvidenceImage(key)
  }

  async updateAdminClubStatus(
    clubUuid: string,
    decision: AdminClubStatusUpdate,
  ): Promise<{ club_uuid: string; status: AdminClubStatusUpdate['status']; processed_at: string }> {
    return getPrismaClient().$transaction(async (tx) => {
      const clubs = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status FROM club
        WHERE uuid = ${clubUuid}::uuid AND deleted_at IS NULL
        FOR UPDATE
      `
      const club = clubs[0]

      if (!club) {
        throw new NotFoundError('club not found')
      }

      const processedAt = new Date()
      const isApproved = decision.status === PUBLIC_CLUB_STATUS
      const isRejected = decision.status === REJECTED_CLUB_STATUS
      const isPending = decision.status === PENDING_CLUB_STATUS
      const notificationType = this.getClubRegistrationNotificationType(decision.status)
      const shouldCreateNotification = club.status !== decision.status && notificationType !== null

      await tx.club.updateMany({
        where: { uuid: clubUuid, deleted_at: null },
        data: {
          status: decision.status,
          approved_at: isApproved ? processedAt : null,
          reject_reason: isRejected ? (decision.reject_reason?.trim() ?? '') : '',
          is_official_verified: isApproved ? decision.is_official_verified : false,
          verified_at: isApproved && decision.is_official_verified ? processedAt : null,
          evidence_delete_after:
            isApproved || isRejected ? getEvidenceDeleteAfter(processedAt) : null,
          updated_at: processedAt,
        },
      })

      if (isPending) {
        await tx.user_notification.deleteMany({
          where: {
            source_type: 'CLUB',
            source_id: clubUuid,
            type: { in: this.getClubRegistrationResultNotificationTypes() },
          },
        })
      }

      if (shouldCreateNotification) {
        const clubManagers = await tx.club_manager.findMany({
          where: { club_id: clubUuid, deleted_at: null },
          select: { service_user_id: true },
        })
        const serviceUserIds = Array.from(new Set(clubManagers.map((it) => it.service_user_id)))
        const metadata = this.getNotificationMetadata(notificationType, decision.reject_reason)
        if (serviceUserIds.length > 0) {
          await tx.user_notification.createMany({
            data: serviceUserIds.map((serviceUserId) => ({
              service_user_id: serviceUserId,
              type: notificationType,
              club_id: clubUuid,
              source_type: 'CLUB',
              source_id: clubUuid,
              ...(metadata && { metadata }),
            })),
          })
        }
      }

      return {
        club_uuid: clubUuid,
        status: decision.status,
        processed_at: processedAt.toISOString(),
      }
    })
  }

  async getAdminClubHistories({
    club_uuid: clubUuid,
    query,
    affiliation_type: affiliationType,
    exclude_affiliation_type: excludeAffiliationType,
    offset,
    limit,
  }: AdminClubHistoriesQuery): Promise<{ total_count: number; histories: AdminClubHistoryItem[] }> {
    const trimmedQuery = query?.trim()
    const conditions: Prisma.Sql[] = []
    if (clubUuid) conditions.push(Prisma.sql`history.club_id = ${clubUuid}::uuid`)
    if (affiliationType) conditions.push(Prisma.sql`club.affiliation_type = ${affiliationType}`)
    if (excludeAffiliationType)
      conditions.push(Prisma.sql`club.affiliation_type != ${excludeAffiliationType}`)
    if (trimmedQuery) {
      const pattern = `%${trimmedQuery}%`
      conditions.push(Prisma.sql`(
        club.name ILIKE ${pattern} OR manager.name ILIKE ${pattern} OR app_user.name ILIKE ${pattern}
      )`)
    }

    const from = Prisma.sql`
      FROM club_history AS history
      LEFT JOIN club ON club.uuid = history.club_id AND club.deleted_at IS NULL
      LEFT JOIN club_manager AS manager
        ON manager.club_id = history.club_id
        AND manager.service_user_id = history.service_user_id
        AND manager.deleted_at IS NULL
      LEFT JOIN allclear_user AS service_user
        ON service_user.id = history.service_user_id AND service_user.deleted_at IS NULL
      LEFT JOIN "user" AS app_user
        ON app_user.id = service_user.user_id AND app_user.deleted_at IS NULL
      ${conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty}
    `
    const prisma = getPrismaClient()
    const [counts, histories] = await Promise.all([
      prisma.$queryRaw<Array<{ total_count: bigint }>>`
        SELECT COUNT(DISTINCT history.id) AS total_count ${from}
      `,
      prisma.$queryRaw<
        Array<{
          id: bigint
          club_uuid: string
          club_name: string
          service_user_id: string
          updated_by_name: string
          changed_fields: string[]
          before_data: Record<string, unknown>
          after_data: Record<string, unknown>
          created_at: Date
        }>
      >`
        SELECT history.id, history.club_id AS club_uuid,
          COALESCE(club.name, '') AS club_name,
          history.service_user_id,
          COALESCE(NULLIF(manager.name, ''), NULLIF(app_user.name, ''), '') AS updated_by_name,
          history.changed_fields, history.before_data, history.after_data, history.created_at
        ${from}
        ORDER BY history.created_at DESC, history.id DESC
        OFFSET ${offset} LIMIT ${limit}
      `,
    ])

    return {
      total_count: Number(counts[0]?.total_count ?? 0),
      histories: histories.map((history) => ({
        id: Number(history.id),
        club_uuid: history.club_uuid,
        club_name: history.club_name,
        updated_by: {
          service_user_id: history.service_user_id,
          name: history.updated_by_name,
        },
        changed_fields: history.changed_fields,
        before_data: history.before_data,
        after_data: history.after_data,
        created_at: toTimestampString(history.created_at),
      })),
    }
  }

  async getAdminClubManagerRequests({
    status,
    affiliation_type: affiliationType,
    exclude_affiliation_type: excludeAffiliationType,
    offset,
    limit,
  }: AdminClubManagerRequestsQuery): Promise<
    AdminPaginatedList<'requests', AdminClubManagerRequestItem>
  > {
    const conditions: Prisma.Sql[] = []
    if (status) conditions.push(Prisma.sql`manager_request.status = ${status}`)
    if (affiliationType) conditions.push(Prisma.sql`club.affiliation_type = ${affiliationType}`)
    if (excludeAffiliationType)
      conditions.push(Prisma.sql`club.affiliation_type != ${excludeAffiliationType}`)

    const from = Prisma.sql`
      FROM club_manager_request AS manager_request
      LEFT JOIN club ON club.uuid = manager_request.club_id AND club.deleted_at IS NULL
      ${conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty}
    `
    const prisma = getPrismaClient()
    const [counts, requests] = await Promise.all([
      prisma.$queryRaw<Array<{ total_count: bigint }>>`
        SELECT COUNT(*) AS total_count ${from}
      `,
      prisma.$queryRaw<
        Array<{
          id: bigint
          club_uuid: string
          club_name: string
          has_manager: boolean
          evidence_image_count: number
          service_user_id: string
          applicant_name: string
          applicant_phone: string
          applicant_student_id: string
          status: ClubStatus
          reject_reason: string | null
          created_at: Date
        }>
      >`
        SELECT manager_request.id, manager_request.club_id AS club_uuid,
          COALESCE(club.name, '') AS club_name,
          EXISTS (
            SELECT 1 FROM club_manager WHERE club_manager.club_id = manager_request.club_id
          ) AS has_manager,
          manager_request.service_user_id,
          jsonb_array_length(manager_request.evidence_image_keys) AS evidence_image_count,
          manager_request.name AS applicant_name,
          manager_request.phone AS applicant_phone,
          manager_request.student_id AS applicant_student_id,
          manager_request.status, manager_request.reject_reason, manager_request.created_at
        ${from}
        ORDER BY manager_request.created_at DESC, manager_request.id DESC
        OFFSET ${offset} LIMIT ${limit}
      `,
    ])

    return {
      total_count: Number(counts[0]?.total_count ?? 0),
      requests: requests.map((request) => ({
        id: Number(request.id),
        club_uuid: request.club_uuid,
        club_name: request.club_name,
        has_manager: request.has_manager,
        evidence_image_count: request.evidence_image_count,
        applicant: {
          service_user_id: request.service_user_id,
          name: request.applicant_name,
          phone: request.applicant_phone,
          student_id: request.applicant_student_id,
        },
        status: request.status,
        reject_reason: request.reject_reason,
        created_at: toTimestampString(request.created_at),
      })),
    }
  }

  async getAdminClubVerificationRequests({
    status,
    affiliation_type: affiliationType,
    exclude_affiliation_type: excludeAffiliationType,
    offset,
    limit,
  }: AdminClubVerificationRequestsQuery): Promise<
    AdminPaginatedList<'requests', AdminClubVerificationRequestItem>
  > {
    const conditions: Prisma.Sql[] = []
    if (status) conditions.push(Prisma.sql`verification_request.status = ${status}`)
    if (affiliationType) conditions.push(Prisma.sql`club.affiliation_type = ${affiliationType}`)
    if (excludeAffiliationType)
      conditions.push(Prisma.sql`club.affiliation_type != ${excludeAffiliationType}`)

    const from = Prisma.sql`
      FROM club_verification_request AS verification_request
      LEFT JOIN club ON club.uuid = verification_request.club_id AND club.deleted_at IS NULL
      ${conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty}
    `
    const prisma = getPrismaClient()
    const [counts, requests] = await Promise.all([
      prisma.$queryRaw<Array<{ total_count: bigint }>>`
        SELECT COUNT(*) AS total_count ${from}
      `,
      prisma.$queryRaw<
        Array<{
          id: bigint
          club_uuid: string
          club_name: string
          category: string
          status: ClubStatus
          reject_reason: string | null
          created_at: Date
        }>
      >`
        SELECT verification_request.id, verification_request.club_id AS club_uuid,
          COALESCE(club.name, '') AS club_name,
          COALESCE(club.category, '') AS category,
          verification_request.status, verification_request.reject_reason,
          verification_request.created_at
        ${from}
        ORDER BY verification_request.created_at DESC, verification_request.id DESC
        OFFSET ${offset} LIMIT ${limit}
      `,
    ])

    return {
      total_count: Number(counts[0]?.total_count ?? 0),
      requests: requests.map((request) => ({
        id: Number(request.id),
        club_uuid: request.club_uuid,
        club_name: request.club_name,
        category: request.category,
        status: request.status,
        reject_reason: request.reject_reason,
        created_at: toTimestampString(request.created_at),
      })),
    }
  }

  async updateAdminClubManagerRequestStatus(
    requestId: number,
    decision: AdminClubManagerRequestStatusUpdate,
  ): Promise<{
    request_id: number
    club_uuid: string
    status: AdminClubManagerRequestStatusUpdate['status']
    processed_at: string
  }> {
    return getPrismaClient().$transaction(async (tx) => {
      const requests = await tx.$queryRaw<
        Array<{
          id: bigint
          club_id: string
          service_user_id: string
          name: string
          phone: string
          student_id: string
          status: string
        }>
      >`
        SELECT id, club_id, service_user_id, name, phone, student_id, status
        FROM club_manager_request
        WHERE id = ${BigInt(requestId)}::bigint
        FOR UPDATE
      `
      const request = requests[0]
      if (!request) {
        throw new NotFoundError('manager request not found')
      }

      const processedAtDate = new Date()
      const processedAt = processedAtDate.toISOString()
      const isApproved = decision.status === PUBLIC_CLUB_STATUS
      const isRejected = decision.status === REJECTED_CLUB_STATUS
      const isPending = decision.status === PENDING_CLUB_STATUS
      const notificationType = this.getManagerRequestNotificationType(decision.status)
      const shouldCreateNotification =
        request.status !== decision.status && notificationType !== null

      if (isApproved) {
        if (request.status !== PENDING_CLUB_STATUS) {
          throw new ConflictError('can only approve from PENDING status')
        }
        const existingManager = await tx.club_manager.findFirst({
          where: { club_id: request.club_id, deleted_at: null },
          select: { id: true },
        })
        if (existingManager) {
          throw new ConflictError('club already has a manager')
        }

        await tx.club_manager.create({
          data: {
            club_id: request.club_id,
            service_user_id: request.service_user_id,
            name: request.name,
            phone: request.phone,
            student_id: request.student_id,
          },
        })
      }

      if (isPending && request.status === PUBLIC_CLUB_STATUS) {
        await tx.club_manager.deleteMany({
          where: {
            club_id: request.club_id,
            service_user_id: request.service_user_id,
          },
        })
      }

      await tx.club_manager_request.update({
        where: { id: request.id },
        data: {
          status: decision.status,
          reject_reason: isRejected ? (decision.reject_reason?.trim() ?? '') : '',
          evidence_delete_after:
            isApproved || isRejected ? getEvidenceDeleteAfter(processedAtDate) : null,
        },
      })

      if (isPending) {
        await tx.user_notification.deleteMany({
          where: {
            source_type: 'CLUB_MANAGER_REQUEST',
            source_id: request.id.toString(),
            type: { in: this.getManagerRequestResultNotificationTypes() },
          },
        })
      }

      if (shouldCreateNotification) {
        const metadata = this.getNotificationMetadata(notificationType, decision.reject_reason)
        await tx.user_notification.create({
          data: {
            service_user_id: request.service_user_id,
            type: notificationType,
            club_id: request.club_id,
            source_type: 'CLUB_MANAGER_REQUEST',
            source_id: request.id.toString(),
            ...(metadata && { metadata }),
          },
        })
      }

      return {
        request_id: requestId,
        club_uuid: request.club_id,
        status: decision.status,
        processed_at: processedAt,
      }
    })
  }

  private getClubRegistrationNotificationType(status: ClubStatus): UserNotificationType | null {
    if (status === PUBLIC_CLUB_STATUS) {
      return 'CLUB_REGISTRATION_APPROVED'
    }
    if (status === REJECTED_CLUB_STATUS) {
      return 'CLUB_REGISTRATION_REJECTED'
    }
    return null
  }

  private getClubRegistrationResultNotificationTypes(): UserNotificationType[] {
    return ['CLUB_REGISTRATION_APPROVED', 'CLUB_REGISTRATION_REJECTED']
  }

  private getManagerRequestNotificationType(status: ClubStatus): UserNotificationType | null {
    if (status === PUBLIC_CLUB_STATUS) {
      return 'MANAGER_REQUEST_APPROVED'
    }
    if (status === REJECTED_CLUB_STATUS) {
      return 'MANAGER_REQUEST_REJECTED'
    }
    return null
  }

  private getManagerRequestResultNotificationTypes(): UserNotificationType[] {
    return ['MANAGER_REQUEST_APPROVED', 'MANAGER_REQUEST_REJECTED']
  }

  private getNotificationMetadata(
    type: UserNotificationType,
    rejectReason?: string | null,
  ): UserNotificationMetadata | null {
    if (type !== 'CLUB_REGISTRATION_REJECTED' && type !== 'MANAGER_REQUEST_REJECTED') {
      return null
    }

    const trimmedRejectReason = rejectReason?.trim()
    if (!trimmedRejectReason) {
      return null
    }

    return {
      rejectReason: trimmedRejectReason,
    }
  }

  async updateAdminClubVerificationRequestStatus(
    requestId: number,
    decision: AdminClubVerificationRequestStatusUpdate,
  ): Promise<{
    request_id: number
    club_uuid: string
    status: AdminClubVerificationRequestStatusUpdate['status']
    is_official_verified: boolean
    processed_at: string
  }> {
    return getPrismaClient().$transaction(async (tx) => {
      const requests = await tx.$queryRaw<Array<{ id: bigint; club_id: string; status: string }>>`
        SELECT id, club_id, status FROM club_verification_request
        WHERE id = ${BigInt(requestId)}::bigint
        FOR UPDATE
      `
      const request = requests[0]
      if (!request) {
        throw new NotFoundError('verification request not found')
      }

      const processedAt = new Date()
      const isApproved = decision.status === PUBLIC_CLUB_STATUS
      const isRejected = decision.status === REJECTED_CLUB_STATUS
      const isPending = decision.status === PENDING_CLUB_STATUS

      if (isApproved) {
        if (request.status !== PENDING_CLUB_STATUS) {
          throw new ConflictError('can only approve from PENDING status')
        }
        await tx.club.updateMany({
          where: { uuid: request.club_id },
          data: {
            is_official_verified: true,
            verified_at: processedAt,
            updated_at: processedAt,
          },
        })
      }

      if (isPending && request.status === PUBLIC_CLUB_STATUS) {
        await tx.club.updateMany({
          where: { uuid: request.club_id },
          data: {
            is_official_verified: false,
            verified_at: null,
            updated_at: processedAt,
          },
        })
      }

      await tx.club_verification_request.update({
        where: { id: request.id },
        data: {
          status: decision.status,
          reject_reason: isRejected ? (decision.reject_reason?.trim() ?? '') : '',
        },
      })

      return {
        request_id: requestId,
        club_uuid: request.club_id,
        status: decision.status,
        is_official_verified: isApproved,
        processed_at: processedAt.toISOString(),
      }
    })
  }
}
