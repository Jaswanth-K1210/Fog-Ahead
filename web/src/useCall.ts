import { ApiError } from '@fogahead/shared';
import { useRef, useState } from 'react';

type State = { is: 'idle' } | { is: 'loading'; slow: boolean } | { is: 'failed'; error: ApiError };

/** The loading, slow and failed states of one kind of API call. */
export function useCall() {
  const [state, setState] = useState<State>({ is: 'idle' });
  const latest = useRef(0);

  /** The answer, or undefined when the call failed or a newer one has started. */
  async function run<T>(call: () => Promise<T>): Promise<{ data: T } | undefined> {
    const id = ++latest.current;
    const set = (next: State) => { if (id === latest.current) setState(next); };
    set({ is: 'loading', slow: false });
    const timer = setTimeout(() => set({ is: 'loading', slow: true }), 6000);
    try {
      const data = await call();
      set({ is: 'idle' });
      return id === latest.current ? { data } : undefined;
    } catch (e) {
      set({
        is: 'failed',
        error: e instanceof ApiError ? e : new ApiError(0, 'unexpected', 'Something went wrong on this page. Try again.'),
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return { state, run };
}
