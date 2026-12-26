type Fact =
  | { k: 'weather'; v: 'clear'|'rain'|'fog'|'storm'|'snow' }
   | { k: 'rainedWithinHours'; v: number }              // threshold predicate: elapsed hours <= v; missing rain never matches
  | { k: 'timeOfDay'; v: 'dawn'|'day'|'dusk'|'night' }
   | { k: 'moon'; v: 'new'|'waxing'|'full'|'waning' }
   | { k: 'skyEvent'; v: 'none'|'shootingStar' }
   | { k: 'pendulumSpin'; v: 'left'|'right' }
  | { k: 'sign'; v: 'ram'|'bull'|'twins'|'crab'|'lion'|'maid'|'scales'|'scorpion' }   // sowing sign
  | { k: 'place'; v: PlaceKind | PlaceId }
   | { k: 'item'; v: 'salt'|'ash'|'silverBell'|'ravenFeather'|'copperRing'|'luckyCoin'|'amulet'|'oakBark'|'tinCharm'|'pendulum'|'herb' }
  | { k: 'itemPlacement'; v: 'threshold'|'doorOfStable'|'hearth'|'field'|'body' }
  | { k: 'activity'; v: ActionId }
  | { k: 'season'; v: Season }
  | { k: 'companion'; v: 'alone'|'withPriest'|'withChild'|'withCrowd' };

type Outcome =
   | { k: 'recovered'; v?: 'fever'|'gout' } | { k: 'sickened'; v?: 'fever'|'gout' } | { k: 'seedRotted' } | { k: 'seedSprouted' }
  | { k: 'wolfAttack' } | { k: 'toolBroke' } | { k: 'quarrel' } | { k: 'goodHarvest' }
  | { k: 'ironQuality'; v: 'good'|'poor' } | { k: 'luckyDay' } | { k: 'badWell' } | { k: 'pregnant' };

interface FactPredicate { all: Fact[] }          // conjunction; max 3 facts in v1
interface Claim { when: FactPredicate; then: Outcome; direction: 'raises' | 'lowers' }
