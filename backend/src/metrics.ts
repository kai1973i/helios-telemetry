export class Metrics {
  private counters = new Map<string, number>()

  inc(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by)
  }

  set(name: string, value: number): void {
    this.counters.set(name, value)
  }

  get(name: string): number {
    return this.counters.get(name) ?? 0
  }

  snapshot(): Record<string, number> {
    return Object.fromEntries(this.counters.entries())
  }
}
