type SimTime = {
  tick: number;          // monotonic hour counter since world creation
  step: number;          // 0..59 inside the current tick (minute of the hour)
  hour: number;          // 0..23
  dayOfYear: number;     // 1..360
  season: 'spring' | 'summer' | 'autumn' | 'winter';
  year: number;          // 1-based
};
