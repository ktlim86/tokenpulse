import { describe, expect, it } from "vitest";
import { getVersion } from "../src/version.js";

describe("getVersion", () => {
  it("returns the package version string", () => {
    expect(getVersion()).toBe("0.1.0");
  });
});
