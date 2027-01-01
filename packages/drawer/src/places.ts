import type { Places } from './api';

/** Names as shown everywhere: a zone alone, a country with its zone, a region with its country and zone. */
export function zoneLabel(places: Places, id: number): string {
  return places.zones.find((zone) => zone.id === id)?.name ?? '';
}

export function countryLabel(places: Places, id: number): string {
  const country = places.countries.find((entry) => entry.id === id);
  return country ? `${country.name} / ${zoneLabel(places, country.zone_id)}` : '';
}

export function regionLabel(places: Places, id: number): string {
  const region = places.regions.find((entry) => entry.id === id);
  return region ? `${region.name} / ${countryLabel(places, region.country_id)}` : '';
}

/** A center's place: its region if it has one, otherwise its country. */
export function placeLabel(places: Places, center: { country_id?: number | null; region_id?: number | null }): string {
  if (center.region_id) return regionLabel(places, center.region_id);
  return center.country_id ? countryLabel(places, center.country_id) : '';
}

/** The regions, countries and zones that contain any of these centers. */
export function placesOfCenters(places: Places, centers: { country_id?: number | null; region_id?: number | null }[]) {
  const distinct = (ids: (number | null | undefined)[]) => [...new Set(ids.filter((id): id is number => typeof id === 'number'))];
  const countries = distinct(centers.map((center) => center.country_id));
  return {
    regions: distinct(centers.map((center) => center.region_id)),
    countries,
    zones: distinct(countries.map((id) => places.countries.find((entry) => entry.id === id)?.zone_id)),
  };
}
