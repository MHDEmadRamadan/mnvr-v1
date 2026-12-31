import { createStackParser, createTransport, linkedErrorsIntegration, Scope } from "@sentry/core";
import { nodeStackLineParser, ServerRuntimeClient } from "@sentry/core/server";
import { sentryOptions } from "@/lib/monitoring/sentry-options";

/**
 * Sentry's core client only. The full Node package also watches requests, queries and the console,
 * which this app does not want to send.
 */
let client: ServerRuntimeClient | null = null;

function getClient(): ServerRuntimeClient {
  if (client) return client;
  client = new ServerRuntimeClient({
    ...sentryOptions(),
    platform: "node",
    // No removal of duplicates: it would hide the same timeout in a second route. The hourly limit caps the number.
    integrations: [linkedErrorsIntegration()],
    stackParser: createStackParser(nodeStackLineParser()),
    transport: (options) =>
      createTransport(options, async ({ body }) => {
        const response = await fetch(options.url, { method: "POST", body: body as BodyInit, signal: AbortSignal.timeout(2000) });
        return {
          statusCode: response.status,
          headers: {
            "x-sentry-rate-limits": response.headers.get("x-sentry-rate-limits"),
            "retry-after": response.headers.get("retry-after"),
          },
        };
      }),
  });
  client.init();
  return client;
}

export async function sendFromServer(error: unknown, tags: Record<string, string | undefined>): Promise<void> {
  const scope = new Scope();
  scope.setTags(tags);
  const sentry = getClient();
  sentry.captureException(error, undefined, scope);
  await sentry.flush(2000);
}
