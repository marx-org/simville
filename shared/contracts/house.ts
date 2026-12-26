interface House {
  id: HouseId;
  level: 1 | 2 | 3;             // extension count
  paint: 'timber' | 'ochre' | 'lime' | 'red';
  weddingDecorUntilTick: number | null;
  deathRibbonUntilTick: number | null;
  decay: number;                // 0..1, rises when uncared for
  nailsInstalled: number;
  heatedUntilFrame: number | null;
  festivalGarlandUntilTick: number | null;
  history: { frame: FrameNo; kind: 'repair' | 'repaint' | 'extend' | 'wedding' | 'death'; agentIds: AgentId[] }[];
}
