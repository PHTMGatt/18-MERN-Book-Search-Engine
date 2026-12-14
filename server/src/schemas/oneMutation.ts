import { GraphQLError, Kind, type SelectionNode, type ValidationRule } from 'graphql';

export const oneMutation: ValidationRule = context => ({
  OperationDefinition(operation) {
    if (operation.operation !== 'mutation') return;
    const pending: SelectionNode[] = [...operation.selectionSet.selections];
    const seen = new Set<string>();
    let fields = 0;
    while (pending.length) {
      const selection = pending.pop()!;
      if (selection.kind === Kind.FIELD) {
        if (++fields > 1) {
          context.reportError(new GraphQLError('Send one mutation at a time.', { nodes: operation }));
          return;
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        pending.push(...selection.selectionSet.selections);
      } else if (!seen.has(selection.name.value)) {
        seen.add(selection.name.value);
        const fragment = context.getFragment(selection.name.value);
        if (fragment) pending.push(...fragment.selectionSet.selections);
      }
    }
  },
});
