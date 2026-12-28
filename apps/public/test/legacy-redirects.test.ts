import { describe, expect, it } from "vitest";
import worker, { legacyRedirectTarget } from "../worker/index";

describe("legacy /en and /fa redirects", () => {
  it("maps known legacy paths to their live equivalents", () => {
    expect(legacyRedirectTarget("/en")).toBe("/");
    expect(legacyRedirectTarget("/en/")).toBe("/");
    expect(legacyRedirectTarget("/fa")).toBe("/");
    expect(legacyRedirectTarget("/fa/")).toBe("/");
    expect(legacyRedirectTarget("/en/about")).toBe("/about/");
    expect(legacyRedirectTarget("/en/about/")).toBe("/about/");
    expect(legacyRedirectTarget("/en/businesses")).toBe("/businesses/");
    expect(legacyRedirectTarget("/en/categories")).toBe("/categories/");
    expect(legacyRedirectTarget("/en/login")).toBe("/login/");
  });

  it("sends unknown legacy paths home instead of 404", () => {
    expect(legacyRedirectTarget("/en/whatever")).toBe("/");
    expect(legacyRedirectTarget("/fa/dashboard/businesses/new")).toBe("/");
  });

  it("ignores non-legacy paths", () => {
    expect(legacyRedirectTarget("/")).toBeNull();
    expect(legacyRedirectTarget("/about/")).toBeNull();
    expect(legacyRedirectTarget("/english")).toBeNull();
  });

  it("answers a single-hop 301 to the https apex", () => {
    const response = worker.fetch(new Request("https://arshiasdrl.ir/en/about"));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(
      "https://arshiasdrl.ir/about/",
    );
  });
});
