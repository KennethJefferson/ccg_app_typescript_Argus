/** Minimal PI extension surface (vendored from @earendil-works/pi-coding-agent 0.78.1).
 *  Type-only — argus-pi.ts must compile in this repo without the PI package installed. */
export interface PiExtensionContext {
  ui: { setStatus(key: string, text: string | undefined): void };
  cwd: string;
  sessionManager: { getSessionId(): string; getCwd?(): string };
  model: { id?: string; provider?: string } | undefined;
  getSystemPrompt(): string;
}
export type PiHandler<E> = (event: E, ctx: PiExtensionContext) => void | Promise<void>;
export interface PiExtensionAPI {
  on(event: string, handler: PiHandler<any>): void;
}
