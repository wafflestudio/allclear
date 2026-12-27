import { disassemble } from 'es-hangul'
import leven from 'leven'
import { PUBLIC_CLUB_STATUS } from 'server/domain/constants/club-status'
import { getPrismaClient } from 'server/infra/database/prisma'
import { Service } from 'server/provider'
import { getCollegeMajorCorrectionTerms } from './college-major-aliases'

const CENTRAL_AFFILIATION_TERM = '중앙동아리'

type ClubCorrectionSource = { name: string; shortDescription: string | null }
type CorrectionCandidate = {
  term: string
  normalizedTerm: string
  decomposedTerm: string
}

@Service
export class SearchTypoCorrectionService {
  async findCorrectedQuery(query: string): Promise<string | null> {
    if (query.trim().length < 2) {
      return null
    }
    const terms = query.trim().split(/\s+/)
    const prisma = getPrismaClient()
    const [clubs, collegeMajors] = await Promise.all([
      prisma.club.findMany({
        select: { name: true, short_description: true },
        where: { status: PUBLIC_CLUB_STATUS, deleted_at: null },
      }),
      prisma.college_major.findMany({
        where: { deleted_at: null },
        select: { college: true, major: true },
      }),
    ])
    const clubSources = clubs.map((club) => ({
      name: club.name,
      shortDescription: club.short_description,
    }))
    const collegeMajorTerms = getCollegeMajorCorrectionTerms(
      collegeMajors
        .map(({ college, major }) => major ?? college)
        .filter((name): name is string => !!name),
    )

    const suggestions = terms.flatMap((term, index) => {
      // Short words in a multi-word query are too easy to miscorrect.
      if (terms.length > 1 && term.length < 3) return []

      const normalizedTerm = this.normalizeSearchTerm(term)
      const decomposedTerm = this.decomposeToJamo(normalizedTerm)
      const candidateTerms = this.collectCorrectionCandidates(clubSources, term.length)
      for (const collegeMajorTerm of collegeMajorTerms) {
        if (!/\s/.test(collegeMajorTerm)) {
          this.registerCandidate(candidateTerms, collegeMajorTerm)
        }
      }
      this.registerCandidate(candidateTerms, CENTRAL_AFFILIATION_TERM)

      // A known word should be preserved even if another word looks similar.
      if (candidateTerms.has(normalizedTerm)) return []

      const bestCandidate = [...candidateTerms.values()]
        .map((candidate) => ({
          ...candidate,
          similarity: this.calculateJamoSimilarity(decomposedTerm, candidate.decomposedTerm),
          lengthDiff: Math.abs(candidate.decomposedTerm.length - decomposedTerm.length),
        }))
        .sort(
          (a, b) =>
            b.similarity - a.similarity ||
            a.lengthDiff - b.lengthDiff ||
            a.normalizedTerm.length - b.normalizedTerm.length,
        )[0]

      if (
        !bestCandidate ||
        bestCandidate.similarity < this.minimumJamoSimilarity(decomposedTerm.length)
      ) {
        return []
      }
      return [{ index, term: bestCandidate.term, similarity: bestCandidate.similarity }]
    })

    const bestSuggestion = suggestions.sort((a, b) => b.similarity - a.similarity)[0]
    if (!bestSuggestion) return null
    terms[bestSuggestion.index] = bestSuggestion.term
    return terms.join(' ')
  }

  private normalizeSearchTerm(term: string): string {
    return term.trim().toLowerCase().replace(/\s+/g, '')
  }

  private decomposeToJamo(term: string): string {
    return disassemble(term).replace(/\s+/g, '')
  }

  private calculateJamoSimilarity(query: string, candidate: string): number {
    const maxLength = Math.max(query.length, candidate.length)
    if (maxLength === 0) {
      return 0
    }
    return 1 - leven(query, candidate) / maxLength
  }

  private minimumJamoSimilarity(jamoLength: number): number {
    if (jamoLength <= 4) {
      return 0.8
    }
    if (jamoLength <= 8) {
      return 0.75
    }
    return 0.7
  }

  private registerCandidate(candidates: Map<string, CorrectionCandidate>, term: string): void {
    const normalizedTerm = this.normalizeSearchTerm(term)
    const decomposedTerm = this.decomposeToJamo(normalizedTerm)
    if (normalizedTerm && decomposedTerm && !candidates.has(normalizedTerm)) {
      candidates.set(normalizedTerm, { term: term.trim(), normalizedTerm, decomposedTerm })
    }
  }

  private collectCorrectionCandidates(
    clubs: ClubCorrectionSource[],
    queryLength: number,
  ): Map<string, CorrectionCandidate> {
    const splitSearchTerms = (value: string | null | undefined) => {
      if (!value) {
        return []
      }

      return value
        .split(/[\s,./()[\]{}\-_:;!?'"`~|]+/g)
        .map((term) => term.trim())
        .filter((term) => term.length >= 2)
    }

    const candidates = new Map<string, CorrectionCandidate>()
    const registerExpandedTerms = (value: string | null | undefined) => {
      for (const term of splitSearchTerms(value)) {
        this.registerCandidate(candidates, term)

        if (term.length <= queryLength + 1) {
          continue
        }

        for (const windowLength of [queryLength, queryLength + 1]) {
          if (windowLength < 2 || windowLength > term.length) {
            continue
          }

          for (let start = 0; start + windowLength <= term.length; start += 1) {
            this.registerCandidate(candidates, term.slice(start, start + windowLength))
          }
        }
      }
    }

    for (const club of clubs) {
      this.registerCandidate(candidates, club.name)
      registerExpandedTerms(club.name)
      registerExpandedTerms(club.shortDescription)
    }

    return candidates
  }
}
