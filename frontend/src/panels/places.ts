/**
 * 10 §10.4 place inspector: venue (occupancy, indoor occupants, timed
 * conversations, passers-by), house (tier, capacity, residents, history &
 * repaint log) and workshop (stock, recipe, worker status). Unknown place
 * kinds reject instead of guessing.
 */

export type PlaceInspectorInput =
  | {
      kind: 'venue'; id: string; name: string;
      venue: {
        occupants: string[];
        conversations: { agentIds: string[]; endsFrame: number }[];
        passersby: string[];
      };
    }
  | {
      kind: 'house'; id: string; name: string;
      house: {
        tier: number;
        capacity: number;
        residents: string[];
        history: string[];
        repaintLog: { frame: number; paint: string }[];
      };
    }
  | {
      kind: 'workshop'; id: string; name: string;
      workshop: {
        stock: { item: string; units: number }[];
        recipe: string;
        workers: { agentId: string; status: string }[];
      };
    }
  | { kind: string; id: string; name: string };

export type PlaceInspectorPanel = {
  kind: 'venue' | 'house' | 'workshop';
  id: string;
  name: string;
  venue?: Extract<PlaceInspectorInput, { kind: 'venue' }>['venue'];
  house?: Extract<PlaceInspectorInput, { kind: 'house' }>['house'];
  workshop?: Extract<PlaceInspectorInput, { kind: 'workshop' }>['workshop'];
};

export function buildPlaceInspector(place: PlaceInspectorInput): PlaceInspectorPanel {
  if (place.kind === 'venue' && 'venue' in place) {
    return { kind: 'venue', id: place.id, name: place.name, venue: place.venue };
  }
  if (place.kind === 'house' && 'house' in place) {
    return { kind: 'house', id: place.id, name: place.name, house: place.house };
  }
  if (place.kind === 'workshop' && 'workshop' in place) {
    return { kind: 'workshop', id: place.id, name: place.name, workshop: place.workshop };
  }
  throw new Error(`UNKNOWN_PLACE_KIND: ${place.kind}`);
}
