export type Transport = Record<string, (...args: unknown[]) => Promise<unknown>>;

/**
 * Wails rejette avec le texte de l'erreur Go, pas avec un `Error` : l'interface,
 * qui lit `err.message`, n'affichait alors que « l'opération a échoué ».
 */
export const withErrors = (svc: Transport): Transport =>
  new Proxy(svc, {
    get: (target, name: string) => async (...args: unknown[]) => {
      try {
        return await target[name](...args);
      } catch (err) {
        throw err instanceof Error ? err : new Error(String(err));
      }
    }
  });
