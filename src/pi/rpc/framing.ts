import { StringDecoder } from "node:string_decoder";
import { FrameTooLargeError } from "../../logging";

export const maxRpcJsonLineBytes = 64 * 1024 * 1024;

/** Local error identity distinguishes framing failures from untrusted runtime error records. */
export class RpcFrameTooLargeError extends FrameTooLargeError {
  public constructor() {
    super(`Pi RPC emitted a JSON line larger than ${maxRpcJsonLineBytes / (1024 * 1024)} MiB.`);
    this.name = "RpcFrameTooLargeError";
  }
}

export class StrictJsonLineDecoder {
  private readonly decoder = new StringDecoder("utf8");
  private buffer = "";
  private bufferedBytes = 0;
  private newlineIndex = -1;
  private failed = false;

  public constructor(private readonly onLine: (line: string) => void) {}

  public push(chunk: Buffer): void {
    if (this.failed) return;
    const decoded = this.decoder.write(chunk);
    // The retained prefix has already been scanned. Do not flatten and rescan it for every chunk.
    if (this.newlineIndex < 0) {
      const newline = decoded.indexOf("\n");
      if (newline >= 0) this.newlineIndex = this.buffer.length + newline;
    }
    this.buffer += decoded;
    this.bufferedBytes += Buffer.byteLength(decoded, "utf8");
    this.drain();
    this.assertLineSize(this.bufferedBytes);
  }

  public end(): void {
    if (this.failed) return;
    this.buffer += this.decoder.end();
    this.bufferedBytes = Buffer.byteLength(this.buffer, "utf8");
    if (this.buffer.length > 0) {
      this.assertLineSize(this.bufferedBytes);
      this.onLine(stripCarriageReturn(this.buffer));
      this.buffer = "";
      this.bufferedBytes = 0;
      this.newlineIndex = -1;
    }
  }

  private assertLineSize(bytes: number): void {
    if (bytes <= maxRpcJsonLineBytes) return;
    this.failed = true;
    this.buffer = "";
    this.bufferedBytes = 0;
    this.newlineIndex = -1;
    throw new RpcFrameTooLargeError();
  }

  private drain(): void {
    while (this.newlineIndex >= 0) {
      const line = this.buffer.slice(0, this.newlineIndex);
      const lineBytes = Buffer.byteLength(line, "utf8");
      this.assertLineSize(lineBytes);
      this.buffer = this.buffer.slice(this.newlineIndex + 1);
      this.bufferedBytes -= lineBytes + 1;
      this.newlineIndex = this.buffer.indexOf("\n");
      this.onLine(stripCarriageReturn(line));
    }
  }
}

function stripCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}
