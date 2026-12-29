/** Salvamento automático: junta mudanças próximas e guarda a pendência se falhar. */
export class Autosave<T> {
  private pending: T | null = null;
  private running: Promise<boolean> = Promise.resolve(true);
  private timer = 0;

  constructor(
    private readonly write: (value: T) => Promise<void>,
    private readonly status: (s: 'salvando' | 'salvo' | 'erro') => void,
  ) {}

  schedule(value: T): void {
    this.pending = value;
    this.status('salvando');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 600);
  }

  /** Grava agora o que estiver pendente. Devolve false se não conseguiu. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    const value = this.pending;
    if (value === null) return this.running;
    this.pending = null;
    this.running = (async () => {
      try {
        await this.write(value);
        if (this.pending === null) this.status('salvo');
        return true;
      } catch (err) {
        console.error(err);
        this.pending ??= value;
        this.status('erro');
        return false;
      }
    })();
    return this.running;
  }
}
