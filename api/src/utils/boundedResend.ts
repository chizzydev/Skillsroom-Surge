import { Resend } from "resend";
export class BoundedResend extends Resend {
  constructor(
    key: string,
    private readonly timeoutMs = 10000,
  ) {
    super(key);
  }
  override fetchRequest<T>(path: string, options: object = {}) {
    return super.fetchRequest<T>(path, {
      ...options,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }
}
