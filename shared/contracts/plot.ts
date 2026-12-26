interface FieldPlot {
  id: PlotId; placeId: PlaceId; ownerFamilyId: FamilyId | null;  // null = village common
  crop: 'grain' | 'fallow';                 //flax future scope
  phase: 'fallow' | 'sown' | 'growing' | 'ripe' | 'harvested' | 'rotted';
  sownTick: number | null;
  sign: 'ram' | 'bull' | 'twins' | 'crab' | 'lion' | 'maid' | 'scales' | 'scorpion' | null;
  moisture: number;                          // 0..1 from weather history
  health: number;                            // 0..1, hit by pests/floods/rot rolls
  tended: number;                            // 0..1, farmer effort accumulated
}
