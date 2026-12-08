export interface NeighborhoodNode {
  id: string;
  title: string;
  groupKey: string;
  group: string;
  projectKey?: string;
  parentId?: string;
  counterpartId?: string;
}

export function neighbors<T extends NeighborhoodNode>(nodes: T[]) {
  const ordered = [...nodes].sort((a, b) =>
    (a.projectKey ?? '').localeCompare(b.projectKey ?? '') || a.group.localeCompare(b.group) ||
    a.groupKey.localeCompare(b.groupKey) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const ids = new Set(ordered.map(node => node.id));
  const children = new Map<string, T[]>();
  const roots: T[] = [];
  for (const node of ordered) {
    const anchor = node.parentId ?? node.counterpartId;
    if (anchor && ids.has(anchor)) {
      const family = children.get(anchor) ?? [];
      family.push(node);
      children.set(anchor, family);
    } else roots.push(node);
  }
  const result: { node: T; neighborhood: string }[] = [];
  const seen = new Set<string>();
  for (const root of [...roots, ...ordered]) {
    if (seen.has(root.id)) continue;
    const pending = [root];
    while (pending.length) {
      const node = pending.pop()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      result.push({ node, neighborhood: root.groupKey });
      const family = children.get(node.id) ?? [];
      for (let i = family.length - 1; i >= 0; i--) pending.push(family[i]);
    }
  }
  return result;
}
