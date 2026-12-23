export declare function withVerifiedAccount(
  handler: (...args: never[]) => unknown,
): (...args: never[]) => Promise<unknown>;

export declare function withDbUser(
  handler: (...args: never[]) => unknown,
): (...args: never[]) => Promise<unknown>;
