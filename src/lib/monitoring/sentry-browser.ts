import { BrowserClient, dedupeIntegration, defaultStackParser, linkedErrorsIntegration, makeFetchTransport, Scope } from "@sentry/browser";
import { sentryOptions } from "@/lib/monitoring/sentry-options";

const client = new BrowserClient({
  ...sentryOptions(),
  integrations: [linkedErrorsIntegration(), dedupeIntegration()],
  stackParser: defaultStackParser,
  transport: makeFetchTransport,
});
client.init();

export function sendFromBrowser(event: string, error: unknown, code: string | undefined): void {
  const scope = new Scope();
  scope.setTags({ event, code });
  client.captureException(error, undefined, scope);
}
