import type { ClubDomainSource } from '../domain/model/Club'
import { Inject, Service } from '../provider'
import {
  type ClubSearchResponse,
  DEFAULT_SEARCH_SORT,
  type SearchClub,
  type SearchOptions,
} from './search/search.types'
import { SearchLogService } from './search/search-log.service'
import { SearchQueryService } from './search/search-query.service'
import { SearchResultHydratorService } from './search/search-result-hydrator.service'
import { SearchSortService } from './search/search-sort.service'
import { SearchTypoCorrectionService } from './search/search-typo-correction.service'

const IGNORED_SEARCH_TERMS = new Set(['서울대', '서울대학교', '동아리'])
const CENTRAL_AFFILIATION_TYPE = '중앙동아리'
const AFFILIATION_CLUB_TERMS = new Set([CENTRAL_AFFILIATION_TYPE, '연합동아리'])
const GENERAL_SEARCH_ALIASES = new Map([
  ['관악사', '기숙사'],
  ['기숙사', '관악사'],
])

function removeIgnoredSearchTerms(query: string): string {
  const terms = query.trim().split(/\s+/)
  if (!terms.some((term) => IGNORED_SEARCH_TERMS.has(term))) {
    return query
  }
  const remainingTerms = terms.filter((term) => !IGNORED_SEARCH_TERMS.has(term))
  return remainingTerms.length > 0 ? remainingTerms.join(' ') : query
}

function replaceHakgwaSuffix(query: string): string {
  const terms = query.trim().split(/\s+/)
  if (!terms.some((term) => term.length > 2 && term.endsWith('학과'))) {
    return query
  }
  return terms
    .map((term) => (term.length > 2 && term.endsWith('학과') ? term.slice(0, -1) : term))
    .join(' ')
}

function isAttachedClubTerm(term: string): boolean {
  return term.length > 3 && term.endsWith('동아리') && !AFFILIATION_CLUB_TERMS.has(term)
}

function removeAttachedClubSuffix(query: string): string {
  const terms = query.trim().split(/\s+/)
  if (!terms.some(isAttachedClubTerm)) {
    return query
  }
  return terms.map((term) => (isAttachedClubTerm(term) ? term.slice(0, -3) : term)).join(' ')
}

function replaceGeneralSearchAliases(query: string): string {
  const terms = query.trim().split(/\s+/)
  if (!terms.some((term) => GENERAL_SEARCH_ALIASES.has(term))) {
    return query
  }
  return terms.map((term) => GENERAL_SEARCH_ALIASES.get(term) ?? term).join(' ')
}

function getCentralAffiliationQuery(query: string): string | null {
  const trimmedQuery = query.trim()
  const fullTerm = /(?:^|\s)중앙\s*동아리(?=\s|$)/.exec(trimmedQuery)
  if (fullTerm !== null) {
    return `${trimmedQuery.slice(0, fullTerm.index)} ${trimmedQuery.slice(fullTerm.index + fullTerm[0].length)}`
      .trim()
      .replace(/\s+/g, ' ')
  }
  const prefix = /^중앙(?:\s*동아리)?/.exec(trimmedQuery)?.[0]
  return prefix === undefined ? null : trimmedQuery.slice(prefix.length).trim()
}

@Service
export class SearchService {
  @Inject(SearchQueryService)
  private readonly searchQueryService: SearchQueryService

  @Inject(SearchTypoCorrectionService)
  private readonly typoCorrectionService: SearchTypoCorrectionService

  @Inject(SearchResultHydratorService)
  private readonly hydratorService: SearchResultHydratorService

  @Inject(SearchSortService)
  private readonly sortService: SearchSortService

  @Inject(SearchLogService)
  private readonly searchLogService: SearchLogService

  async searchWithTypoCorrection(
    query: string,
    options: SearchOptions = { filters: {} },
  ): Promise<ClubSearchResponse> {
    this.searchLogService.logSearch(query)
    const searchQuery = removeIgnoredSearchTerms(query)
    if (!searchQuery.trim()) {
      return { clubs: [], correctedQuery: null, isTypoCorrected: false }
    }

    const clubs = await this.runSearchRules(query, options)
    if (clubs.length > 0) {
      return {
        clubs,
        correctedQuery: null,
        isTypoCorrected: false,
      }
    }

    const correctedQuery = await this.typoCorrectionService.findCorrectedQuery(searchQuery)
    if (correctedQuery && correctedQuery !== searchQuery) {
      const correctedClubs = await this.runSearchRules(correctedQuery, options)
      if (correctedClubs.length > 0) {
        return {
          clubs: this.mergeClubs(clubs, correctedClubs, searchQuery, options),
          correctedQuery,
          isTypoCorrected: true,
        }
      }
    }

    return {
      clubs,
      correctedQuery: null,
      isTypoCorrected: false,
    }
  }

  private async runSearchRules(query: string, options: SearchOptions): Promise<SearchClub[]> {
    const searchQuery = removeIgnoredSearchTerms(query)
    if (!searchQuery.trim()) return []

    const centralQuery = getCentralAffiliationQuery(query)
    const [keywordClubs, centralClubs] = await Promise.all([
      this.runSearchVariants(searchQuery, options),
      centralQuery === null ? Promise.resolve([]) : this.runCentralSearch(centralQuery, options),
    ])
    return this.mergeClubs(keywordClubs, centralClubs, searchQuery, options)
  }

  private async runSearchVariants(
    query: string,
    options: SearchOptions,
  ): Promise<SearchClub[]> {
    const baseQueries = [query, replaceHakgwaSuffix(query)].flatMap((searchQuery) => [
      searchQuery,
      removeAttachedClubSuffix(searchQuery),
    ])
    const queries = [
      ...new Set(
        baseQueries.flatMap((searchQuery) => [
          searchQuery,
          replaceGeneralSearchAliases(searchQuery),
        ]),
      ),
    ]
    const matches = await Promise.all(
      queries.map(async (searchQuery) => {
        const [phrase, terms] = await Promise.all([
          this.runSearch(searchQuery, options),
          /\s/.test(searchQuery.trim())
            ? this.runTermSearch(searchQuery, options)
            : Promise.resolve([]),
        ])
        return { phrase, terms }
      }),
    )
    return this.mergeClubs(
      matches.flatMap(({ phrase, terms }) => [...phrase, ...terms]),
      [],
      query,
      options,
    )
  }

  private async runCentralSearch(query: string, options: SearchOptions): Promise<SearchClub[]> {
    if (
      options.filters.affiliationType !== undefined &&
      options.filters.affiliationType !== CENTRAL_AFFILIATION_TYPE
    ) {
      return []
    }

    const centralOptions: SearchOptions = {
      ...options,
      filters: { ...options.filters, affiliationType: CENTRAL_AFFILIATION_TYPE },
    }
    if (!query) {
      const entities = await this.searchQueryService.searchAll(centralOptions.filters)
      return this.hydratorService.toClubs(entities)
    }

    const searchQuery = removeIgnoredSearchTerms(query)
    return this.runSearchVariants(searchQuery, centralOptions)
  }

  private async runSearch(query: string, options: SearchOptions): Promise<SearchClub[]> {
    const entities: ClubDomainSource[] = await this.searchQueryService.search(
      query,
      options.filters,
    )
    const clubs = await this.hydratorService.toClubs(entities)
    return this.sortService.sort(clubs, query, options.sort ?? DEFAULT_SEARCH_SORT)
  }

  private async runTermSearch(query: string, options: SearchOptions): Promise<SearchClub[]> {
    const entities = await this.searchQueryService.searchTerms(query, options.filters)
    return this.hydratorService.toClubs(entities)
  }

  private mergeClubs(
    first: SearchClub[],
    second: SearchClub[],
    query: string,
    options: SearchOptions,
  ): SearchClub[] {
    const unique = new Map([...first, ...second].map((club) => [club.uuid, club]))
    return this.sortService.sort([...unique.values()], query, options.sort ?? DEFAULT_SEARCH_SORT)
  }
}
