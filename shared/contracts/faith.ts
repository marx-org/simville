interface AltarState {
  built: boolean;
  glow: number;             // 0..1, tracks collective belief
  wishCount: number;
  lastOracleTick: number | null;
  placeId: PlaceId | null;
}

interface HigherBeingState {
  phase: 'latent' | 'rumored' | 'present' | 'fading' | 'vanished';
  power: number;            // 0..1 derived from active worshipper count + mean faith confidence
  wishPowerCost: number;
  noWorshipperTicks: number;
  operatorPowerOffset: number;
  operatorOffsetUntilFrame: FrameNo | null;
  outstandingWishCosts: number;
  lastWishFrame: FrameNo | null;
}
