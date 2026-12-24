import { PUBLIC_CLUB_STATUS } from 'server/domain/constants/club-status'
import type { ClubDomainSource } from 'server/domain/model/Club'
import type { Prisma, club as PrismaClub } from 'server/infra/database/generated/prisma/client'
import { getPrismaClient } from 'server/infra/database/prisma'
import { toClubDomainSource } from 'server/infra/database/prisma-club-mapping'
import { Service } from 'server/provider'
import { getCollegeMajorAliasTargets } from './college-major-aliases'
import type { SearchFilters } from './search.types'
import { buildSearchFilter } from './search-filter'

// biome-ignore lint/complexity/useRegexLiterals: The ES5 TypeScript target rejects the Unicode flag in regex literals.
const NON_ALPHANUMERIC = new RegExp('[^\\p{L}\\p{N}]', 'gu')

@Service
export class SearchQueryService {
  async search(query: string, filters: SearchFilters = {}): Promise<ClubDomainSource[]> {
    const prisma = getPrismaClient()
    const filter = await buildSearchFilter(filters)
    const baseWhere: Prisma.clubWhereInput = {
      status: PUBLIC_CLUB_STATUS,
      deleted_at: null,
      ...filter,
    }

    const majorIds = await this.findMatchingCollegeMajorIds(query)
    const [textMatches, majorMatches, normalizedNameIds] = await Promise.all([
      prisma.club.findMany({
        where: {
          AND: [
            baseWhere,
            {
              OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { short_description: { contains: query, mode: 'insensitive' } },
                { description: { contains: query, mode: 'insensitive' } },
                { introduction: { contains: query, mode: 'insensitive' } },
              ],
            },
          ],
        },
      }),
      majorIds.length
        ? prisma.club.findMany({
            where: { AND: [baseWhere, { college_major_id: { in: majorIds } }] },
          })
        : Promise.resolve([]),
      this.findNormalizedClubNameIds(query),
    ])
    const normalizedNameMatches = normalizedNameIds.length
      ? await prisma.club.findMany({
          where: { AND: [baseWhere, { uuid: { in: normalizedNameIds } }] },
        })
      : []

    const uniqueClubs = Array.from(
      new Map(
        [...textMatches, ...majorMatches, ...normalizedNameMatches].map((club) => [club.uuid, club]),
      ).values(),
    )
    return this.toClubDomainSources(uniqueClubs)
  }

  private async findNormalizedClubNameIds(query: string): Promise<string[]> {
    const normalizedQuery = query.replace(NON_ALPHANUMERIC, '').toLowerCase()
    if ([...normalizedQuery].length < 2) return []

    const rows = await getPrismaClient().$queryRaw<Array<{ uuid: string }>>`
      SELECT uuid FROM club
      WHERE status = ${PUBLIC_CLUB_STATUS}
        AND deleted_at IS NULL
        AND strpos(lower(regexp_replace(name, '[^[:alnum:]가-힣ㄱ-ㅎㅏ-ㅣ]+', '', 'g')), ${normalizedQuery}) > 0
    `
    return rows.map(({ uuid }) => uuid)
  }

  async searchAll(filters: SearchFilters = {}): Promise<ClubDomainSource[]> {
    const filter = await buildSearchFilter(filters)
    const clubs = await getPrismaClient().club.findMany({
      where: { status: PUBLIC_CLUB_STATUS, deleted_at: null, ...filter },
    })
    return this.toClubDomainSources(clubs)
  }

  async searchTerms(query: string, filters: SearchFilters = {}): Promise<ClubDomainSource[]> {
    const terms = [...new Set(query.trim().split(/\s+/))].filter(Boolean)
    if (terms.length === 0) return []

    const prisma = getPrismaClient()
    const [filter, collegeMajors] = await Promise.all([
      buildSearchFilter(filters),
      prisma.college_major.findMany({
        where: { deleted_at: null },
        select: { id: true, college: true, major: true },
      }),
    ])
    const majorIdsByTerm = terms.map((term) => {
      const normalized = term.toLowerCase()
      const aliasTargets = new Set(getCollegeMajorAliasTargets(term))
      return collegeMajors
        .filter(
          ({ college, major }) =>
            major?.toLowerCase().includes(normalized) ||
            (major === null && college?.toLowerCase().includes(normalized)) ||
            aliasTargets.has(major ?? college ?? ''),
        )
        .map(({ id }) => id)
    })
    const termConditions: Prisma.clubWhereInput[] = terms.map((term, index) => ({
      OR: [
        { name: { contains: term, mode: 'insensitive' } },
        { short_description: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { introduction: { contains: term, mode: 'insensitive' } },
        ...(majorIdsByTerm[index].length
          ? [{ college_major_id: { in: majorIdsByTerm[index] } }]
          : []),
      ],
    }))
    const clubs = await prisma.club.findMany({
      where: {
        AND: [{ status: PUBLIC_CLUB_STATUS, deleted_at: null, ...filter }, ...termConditions],
      },
    })
    if (clubs.length === 0) return []

    const collegeMajorIds = Array.from(
      new Set(clubs.map((club) => club.college_major_id).filter((id): id is number => id !== null)),
    )
    const matchedMajors = collegeMajors.filter(({ id }) => collegeMajorIds.includes(id))
    const collegeMajorById = new Map(matchedMajors.map((major) => [major.id, major]))
    return clubs.map((club) =>
      toClubDomainSource(
        club,
        club.college_major_id === null
          ? null
          : (collegeMajorById.get(club.college_major_id) ?? null),
      ),
    )
  }

  private async findMatchingCollegeMajorIds(query: string): Promise<number[]> {
    const aliasTargets = getCollegeMajorAliasTargets(query)
    const collegeMajors = await getPrismaClient().college_major.findMany({
      where: {
        deleted_at: null,
        OR: [
          { college: { contains: query, mode: 'insensitive' }, major: null },
          { major: { contains: query, mode: 'insensitive' } },
          ...(aliasTargets.length
            ? [
                { college: { in: [...aliasTargets] }, major: null },
                { major: { in: [...aliasTargets] } },
              ]
            : []),
        ],
      },
      select: { id: true },
    })
    return collegeMajors.map((major) => major.id)
  }

  private async toClubDomainSources(clubs: PrismaClub[]): Promise<ClubDomainSource[]> {
    if (clubs.length === 0) return []

    // Prisma has no relation for college_major in the existing schema.
    const collegeMajorIds = Array.from(
      new Set(clubs.map((club) => club.college_major_id).filter((id): id is number => id !== null)),
    )
    const collegeMajors = collegeMajorIds.length
      ? await getPrismaClient().college_major.findMany({
          where: { id: { in: collegeMajorIds }, deleted_at: null },
          select: { id: true, college: true, major: true },
        })
      : []
    const collegeMajorById = new Map(collegeMajors.map((major) => [major.id, major]))
    return clubs.map((club) =>
      toClubDomainSource(
        club,
        club.college_major_id === null
          ? null
          : (collegeMajorById.get(club.college_major_id) ?? null),
      ),
    )
  }
}
