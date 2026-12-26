interface FoodContract {
  id: string; familyId: FamilyId; authorizedAdultIds: AgentId[]; source: AccountRef;
  targetDays: number; dailyLimitRations: number; ceilingPfennig: number;
  createdFrame: FrameNo; status: 'active' | 'suspended'; lastDeliveryDay: number;
}
