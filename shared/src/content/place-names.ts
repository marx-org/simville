/**
 * Canonical display names for layout place kinds (#47). Shared so backend
 * WS payloads and frontend renderers agree on labels without duplication.
 */
export const PLACE_NAMES: Record<string, string> = {
  house: 'House', tavern: 'The Golden Jug Tavern', church: 'Church', market: 'Market',
  council_hall: 'Council Hall', bakery: 'Bakery', forge: 'Forge', smelter: 'Smelter',
  kiln: 'Kiln', mine: 'Ore Mine', clinic: 'Healer', shelter: 'Shelter', altar: 'Altar',
  field: 'Field', meadow: 'Meadow', forest: 'Forest', forest_edge: 'Forest Edge',
  riverbank: 'Riverbank',
};

export function placeName(kind: string, id: string): string {
  return PLACE_NAMES[kind] ?? id;
}
