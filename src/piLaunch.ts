/** Runtime fields only. Feature arguments, credentials and isolation belong to the caller. */
export interface PiLaunchDescription {
  readonly executablePath: string;
  readonly executableArgs?: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
  readonly unsetEnv?: readonly string[];
}

export interface PiInvocationOptions extends PiLaunchDescription {
  readonly cwd: string;
  readonly provider?: string;
  readonly model?: string;
  readonly thinkingLevel?: string;
}
