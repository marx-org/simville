/** #51 knowledge tree: tiered laws with discovery prerequisites and known mechanical mods (21 §21.3). */
export type TreeNode = { id: string; tier: number; requires: string[]; mods?: Record<string, number> };

/** A law can be hypothesized only when every required law has been discovered. */
export function canHypothesize(node: TreeNode, discoveredLawIds: string[]): boolean {
  return node.requires.every((id) => discoveredLawIds.includes(id));
}

/** Mechanical mods apply only while the corresponding law is known. */
export function knownMods(nodes: TreeNode[], knownLawIds: string[]): Record<string, number>[] {
  return nodes.filter((node) => knownLawIds.includes(node.id)).map((node) => node.mods ?? {});
}
