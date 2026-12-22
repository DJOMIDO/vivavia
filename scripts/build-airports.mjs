// Regenerates src/assets/data/airports.json from public airport datasets while
// preserving the existing curated records and appending missing scheduled-service
// medium and large airports.
//
// Sources:
//   1. OurAirports airports.csv + countries.csv — airport type, scheduled
//      service, names, municipalities, coordinates and country names.
//      https://github.com/davidmegginson/ourairports-data
//      Public domain: https://ourairports.com/data/
//   2. airportsdata airports.csv — IANA timezones keyed by IATA or ICAO code.
//      https://github.com/mborsetti/airportsdata
//      MIT licensed; attribution is in src/assets/data/AIRPORTS_DATA_LICENSES.md.
//   3. airport-codes airports.json — Wikidata-derived served cities, distinct
//      from the airport's municipality. https://github.com/tine-current/airport-codes
//      CC0-1.0; attribution is in src/assets/data/AIRPORTS_DATA_LICENSES.md.
//
// Usage: node scripts/build-airports.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(DIR, '../src/assets/data')
const OUT = path.join(DATA_DIR, 'airports.json')
const SEED = path.join(DATA_DIR, 'airports.seed.json')

const OURAIRPORTS_BASE = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main'
const AIRPORTSDATA_BASE = 'https://raw.githubusercontent.com/mborsetti/airportsdata/main/airportsdata'
const SERVED_CITIES_URL = 'https://raw.githubusercontent.com/tine-current/airport-codes/main/data/airports.json'
const SOURCE_URLS = {
    airports: `${OURAIRPORTS_BASE}/airports.csv`,
    countries: `${OURAIRPORTS_BASE}/countries.csv`,
    timezones: `${AIRPORTSDATA_BASE}/airports.csv`,
}

function parseCsv(text, source) {
    const rows = []
    let row = []
    let value = ''
    let quoted = false

    for (let i = 0; i < text.length; i += 1) {
        const char = text[i]
        if (char === '"') {
            if (quoted && text[i + 1] === '"') {
                value += '"'
                i += 1
            } else {
                quoted = !quoted
            }
        } else if (char === ',' && !quoted) {
            row.push(value)
            value = ''
        } else if (char === '\n' && !quoted) {
            row.push(value.replace(/\r$/, ''))
            if (row.some(Boolean)) rows.push(row)
            row = []
            value = ''
        } else {
            value += char
        }
    }

    if (quoted) throw new Error(`Unterminated quoted CSV value in ${source}`)
    if (value || row.length) {
        row.push(value.replace(/\r$/, ''))
        if (row.some(Boolean)) rows.push(row)
    }
    if (rows.length < 2) throw new Error(`No data rows in ${source}`)

    const [headers, ...records] = rows
    return records.map((fields, index) => {
        if (fields.length !== headers.length) {
            throw new Error(`Invalid CSV row ${index + 2} in ${source}: expected ${headers.length} fields, got ${fields.length}`)
        }
        return Object.fromEntries(headers.map((header, fieldIndex) => [header, fields[fieldIndex]]))
    })
}

async function fetchCsv(url) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Fetch failed ${response.status} ${response.statusText} — ${url}`)
    return parseCsv(await response.text(), url)
}

async function fetchJson(url) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Fetch failed ${response.status} ${response.statusText} — ${url}`)
    return response.json()
}

const [sourceAirports, sourceCountries, sourceTimezones, servedCityData] = await Promise.all([
    fetchCsv(SOURCE_URLS.airports),
    fetchCsv(SOURCE_URLS.countries),
    fetchCsv(SOURCE_URLS.timezones),
    fetchJson(SERVED_CITIES_URL),
])

if (!Array.isArray(servedCityData.airports)) {
    throw new Error(`Invalid served-city dataset — expected an airports array from ${SERVED_CITIES_URL}`)
}

const servedCityByIata = new Map(
    servedCityData.airports
        .filter(airport => airport.iata && typeof airport.served_city === 'string' && airport.served_city.trim())
        .map(airport => [airport.iata.toUpperCase(), airport.served_city.trim()]),
)

const countryNameByCode = new Map(
    sourceCountries.map(country => [country.code.toUpperCase(), country.name]),
)
const timezoneAirportByCode = new Map()
for (const airport of sourceTimezones) {
    if (!airport.tz) continue
    for (const code of [airport.iata, airport.icao]) {
        const key = code?.toUpperCase()
        if (key && !timezoneAirportByCode.has(key)) timezoneAirportByCode.set(key, airport)
    }
}
// These airports have no timezone record in airportsdata. The country entries
// are single-zone countries; the IATA entries cover Russia's regional zones.
const timezoneByCountry = new Map([
    ['AG', 'America/Antigua'],
    ['BZ', 'America/Belize'],
    ['CN', 'Asia/Shanghai'],
    ['GQ', 'Africa/Malabo'],
    ['GY', 'America/Guyana'],
    ['KH', 'Asia/Phnom_Penh'],
    ['KP', 'Asia/Pyongyang'],
    ['LA', 'Asia/Vientiane'],
    ['UG', 'Africa/Kampala'],
])
const timezoneByIata = new Map([
    ['EYK', 'Asia/Yekaterinburg'],
    ['RMZ', 'Asia/Yekaterinburg'],
    ['SEK', 'Asia/Srednekolymsk'],
])

// Keep curated rows first (and unchanged); remove duplicate IATA codes in the
// seed before adding the current upstream records.
const existing = JSON.parse(readFileSync(SEED, 'utf8'))
const seen = new Set()
const airports = existing.filter(airport => {
    const code = airport.iata?.toUpperCase()
    if (!code || seen.has(code)) return false
    seen.add(code)
    return true
})

const added = []
let missingTimezone = 0
const selectedCodes = new Set()
for (const airport of sourceAirports) {
    const iata = airport.iata_code?.toUpperCase()
    if (
        !['large_airport', 'medium_airport'].includes(airport.type) ||
        airport.scheduled_service !== 'yes' ||
        !/^[A-Z0-9]{3}$/.test(iata || '') ||
        seen.has(iata)
    ) continue

    if (selectedCodes.has(iata)) {
        throw new Error(`OurAirports has multiple scheduled medium/large airports with IATA code ${iata}`)
    }
    selectedCodes.add(iata)

    const timezoneRecord =
        timezoneAirportByCode.get(iata) ||
        timezoneAirportByCode.get(airport.icao_code?.toUpperCase())
    const timezone = timezoneRecord?.tz ||
        timezoneByIata.get(iata) ||
        timezoneByCountry.get(airport.iso_country?.toUpperCase())
    if (!timezone) {
        missingTimezone += 1
        continue
    }

    const country = countryNameByCode.get(airport.iso_country?.toUpperCase())
    const lat = Number(airport.latitude_deg)
    const lng = Number(airport.longitude_deg)
    if (!country) throw new Error(`Missing country name for ${iata}: ${airport.iso_country}`)
    if (!airport.name || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw new Error(`Invalid airport record for ${iata}`)
    }

    const city = airport.municipality || timezoneRecord?.city
    added.push({
        iata,
        name: airport.name,
        ...(city ? { city } : {}),
        country,
        lat,
        lng,
        timezone,
    })
}

added.sort((a, b) =>
    a.country.localeCompare(b.country) ||
    (a.city || '').localeCompare(b.city || '') ||
    a.iata.localeCompare(b.iata),
)

airports.push(...added)
let servedCityUpdates = 0
for (const airport of airports) {
    const servedCity = servedCityByIata.get(airport.iata.toUpperCase())
    if (servedCity && airport.city !== servedCity) {
        airport.city = servedCity
        servedCityUpdates += 1
    }
}

writeFileSync(OUT, `${JSON.stringify(airports, null, 2)}\n`)

console.log(`Added ${added.length} airports; updated ${servedCityUpdates} served-city labels; ${missingTimezone} eligible airports had no timezone match.`)
console.log(`Wrote ${airports.length} unique IATA records to ${OUT}`)
