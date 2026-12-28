/**
 * File des modifications à écrire, une entrée par note.
 *
 * Une écriture en échec reste dans la file jusqu'à ce qu'elle réussisse :
 * modifier une autre note, ou un autre champ de la même note, ne la remplace
 * jamais. Les patchs d'une même note sont fusionnés.
 *
 * Aucune dépendance au store ni au pont Wails : testé par
 * scripts/test-savequeue.ts.
 */
export type QueueState = 'saved' | 'dirty' | 'saving' | 'error';

export interface SaveQueueOptions<P extends object, R> {
  write: (id: string, patch: P) => Promise<R>;
  /** `superseded` : une saisie plus récente attend déjà pour cette note. */
  onSaved: (id: string, result: R, superseded: boolean) => void;
  onState: (state: QueueState) => void;
  /** Délai sans saisie avant écriture. */
  delayMs: number;
  /** Attente maximale, même si la saisie ne s'arrête pas. */
  maxWaitMs: number;
}

export class SaveQueue<P extends object, R> {
  private readonly pending = new Map<string, P>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Début de la saisie pas encore écrite, pour borner l'attente. */
  private dirtySince: number | null = null;
  /**
   * Les écritures sont jouées l'une après l'autre : deux appels simultanés du
   * pont Wails pourraient être validés dans le désordre, et l'ancien état
   * écraserait le plus récent.
   */
  private chain: Promise<unknown> = Promise.resolve();
  private readonly options: SaveQueueOptions<P, R>;

  constructor(options: SaveQueueOptions<P, R>) {
    this.options = options;
  }

  get hasPending(): boolean {
    return this.pending.size > 0;
  }

  pendingFor(id: string): P | undefined {
    return this.pending.get(id);
  }

  schedule(id: string, patch: P): void {
    this.pending.set(id, { ...this.pending.get(id), ...patch });
    this.options.onState('dirty');
    this.clearTimer();
    const now = Date.now();
    this.dirtySince ??= now;
    const left = this.dirtySince + this.options.maxWaitMs - now;
    this.timer = setTimeout(() => void this.flush(), Math.min(this.options.delayMs, Math.max(left, 0)));
  }

  /** Oublie les modifications d'une note qui n'existe plus. */
  discard(id: string): void {
    this.pending.delete(id);
  }

  /** Écrit tout ce qui attend. `false` : il reste des modifications non écrites. */
  flush(): Promise<boolean> {
    const run = this.chain.then(() => this.writeAll());
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async writeAll(): Promise<boolean> {
    if (!this.hasPending) {
      // Une note en échec a pu être supprimée : l'erreur n'a plus d'objet.
      this.options.onState('saved');
      return true;
    }
    this.clearTimer();
    this.dirtySince = null;
    this.options.onState('saving');
    let failed = false;
    for (const id of [...this.pending.keys()]) {
      const patch = this.pending.get(id);
      if (!patch) continue; // note supprimée entre-temps
      try {
        const result = await this.options.write(id, patch);
        // Une saisie arrivée pendant l'écriture a remplacé l'objet : elle reste.
        if (this.pending.get(id) === patch) this.pending.delete(id);
        this.options.onSaved(id, result, this.pending.has(id));
      } catch {
        failed = true;
      }
    }
    this.options.onState(failed ? 'error' : this.hasPending ? 'dirty' : 'saved');
    return !this.hasPending;
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
