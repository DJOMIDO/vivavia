import type { RecentJourney } from '@/types/journeys'

export function splitJourneysByDate(journeys: RecentJourney[], today: string) {
    return {
        upcoming: journeys
            .filter(journey => journey.date >= today)
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(0, 3),
        recent: journeys
            .filter(journey => journey.date < today)
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, 3),
    }
}
