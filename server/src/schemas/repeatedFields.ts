import { GraphQLError, Kind, type SelectionSetNode, type ValidationRule } from 'graphql';

const maxRepeats = 2;

// A shelf holds up to 100 books, so each repeat of a field can cost 100 more copies.
// Count every field by its path, through aliases and fragments, and stop at the first one over the limit.
// Fragments are counted by name too, so fragments that contain each other cannot loop.
export const repeatedFields: ValidationRule = context => ({
  OperationDefinition(operation) {
    const counts = new Map<string, number>();
    const pending: { set: SelectionSetNode; path: string }[] = [{ set: operation.selectionSet, path: '' }];
    while (pending.length) {
      const { set, path } = pending.pop()!;
      for (const selection of set.selections) {
        if (selection.kind === Kind.INLINE_FRAGMENT) {
          pending.push({ set: selection.selectionSet, path });
          continue;
        }
        const spread = selection.kind === Kind.FRAGMENT_SPREAD;
        const key = spread ? '...' + selection.name.value : `${path}.${selection.name.value}`;
        const count = (counts.get(key) ?? 0) + 1;
        if (count > maxRepeats) {
          context.reportError(new GraphQLError('Ask for each field no more than twice.', { nodes: selection }));
          return;
        }
        counts.set(key, count);
        const inner = spread ? context.getFragment(selection.name.value)?.selectionSet : selection.selectionSet;
        if (inner) pending.push({ set: inner, path: spread ? path : key });
      }
    }
  },
});
