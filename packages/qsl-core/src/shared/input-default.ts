/** Host-persisted draft initialization marker; a cleared answer must keep initialized=true. */
export type InputInitialization<T> = Readonly<{
  initialized: boolean;
  value: T | null;
}>;

/** Pure initialization only. Hosts resolve/validate defaults before calling this.
 * This draft is not a submitted output snapshot. No expression evaluation,
 * answering, presentation, editability or persistence.
 */
export function initializeInputDefault<T>(
  state: InputInitialization<T>,
  value: T | null,
): InputInitialization<T> {
  if (state.initialized) return state;
  return Object.freeze({
    initialized: true,
    value: state.value !== null ? state.value : value,
  });
}
