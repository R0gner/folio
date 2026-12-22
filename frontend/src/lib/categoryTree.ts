/** No category has children, so a tree of them needs no column for the chevrons. */
export function isFlat(categories: readonly { children: readonly unknown[] }[]): boolean {
  return categories.every((category) => category.children.length === 0);
}
