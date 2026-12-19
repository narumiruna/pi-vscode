export class ExclusiveOperationGate {
  private pending = false;

  public constructor(private readonly conflictMessage: string) {}

  public get isPending(): boolean {
    return this.pending;
  }

  public acquire(): () => void {
    if (this.pending) {
      throw new Error(this.conflictMessage);
    }
    this.pending = true;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.pending = false;
      }
    };
  }
}

export class ConversationRequestGate extends ExclusiveOperationGate {
  public constructor() {
    super("Pi is already working. Cancel or wait for the active request before starting another one.");
  }
}
