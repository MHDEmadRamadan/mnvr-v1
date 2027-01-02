import { expect, test } from "./pages";

test("the health address answers a visitor, without details about the project", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toEqual({ status: "ok", checks: { database: "ok", signIn: "ok", userManagement: "ok" } });
});
