/**
 * Returns a "load" that applies only the newest reply, so a slow old one cannot overwrite a
 * newer one, and tries again after a failure.
 */
export function latestOnly<T>(fetcher: () => Promise<T>, apply: (value: T) => void): () => void {
  let newest = 0;
  const load = () => {
    const mine = ++newest;
    fetcher().then(
      (value) => {
        if (mine === newest) apply(value);
      },
      () => {
        setTimeout(() => {
          if (mine === newest) load();
        }, 3000);
      },
    );
  };
  return load;
}
