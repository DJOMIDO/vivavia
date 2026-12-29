import { describe, expect, it } from 'vitest'
import { splitJourneysByDate } from '../homeJourneys'
import type { RecentJourney } from '@/types/journeys'

const journey = (id: string, date: string): RecentJourney => ({
    id,
    type: 'flight',
    routeLabel: id,
    date,
})

describe('splitJourneysByDate', () => {
    it('separates past and upcoming trips and orders each toward the nearest date', () => {
        const result = splitJourneysByDate([
            journey('past-old', '2026-01-01'),
            journey('future-far', '2027-02-25'),
            journey('today', '2026-12-29'),
            journey('past-recent', '2026-12-28'),
            journey('future-near', '2027-01-24'),
        ], '2026-12-29')

        expect(result.upcoming.map(item => item.id)).toEqual(['today', 'future-near', 'future-far'])
        expect(result.recent.map(item => item.id)).toEqual(['past-recent', 'past-old'])
    })

    it('limits each group to the three journeys nearest today', () => {
        const result = splitJourneysByDate([
            journey('u4', '2027-04-04'),
            journey('u3', '2027-03-03'),
            journey('u2', '2027-02-02'),
            journey('u1', '2027-01-01'),
            journey('p4', '2026-08-08'),
            journey('p3', '2026-09-09'),
            journey('p2', '2026-10-10'),
            journey('p1', '2026-11-11'),
        ], '2026-12-29')

        expect(result.upcoming.map(item => item.id)).toEqual(['u1', 'u2', 'u3'])
        expect(result.recent.map(item => item.id)).toEqual(['p1', 'p2', 'p3'])
    })
})
