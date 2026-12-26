interface MarketOrderInput {
  owner: AccountRef; payer: CashRef; side: 'buy' | 'sell';
  goods: { resource: ResourceId } | { itemId: ItemId; kind: ItemKind };
  quantitySubunits: number; limitPricePfennig: number;
}
