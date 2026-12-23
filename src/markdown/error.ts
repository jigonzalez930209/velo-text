/** A problem in the Markdown source, always with the line it is on and how to fix it. */
export class MarkdownError extends Error {
  readonly line: number;

  constructor(line: number, message: string) {
    super(`Line ${line}: ${message}`);
    this.name = "MarkdownError";
    this.line = line;
  }
}
