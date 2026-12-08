import { describe, expect, test } from "bun:test";
import { belowFloor, compareVersions } from "../version";

describe("host version against the package engine floor", () => {
  test("a host below the floor is below", () => {
    expect(belowFloor("2.4.4", ">=2.4.5")).toBe(true);
    expect(compareVersions("2.4.4", ">=2.4.5")).toBe(-1);
  });

  test("a host at the floor is not below", () => {
    expect(belowFloor("2.4.5", ">=2.4.5")).toBe(false);
    expect(compareVersions("2.4.5", ">=2.4.5")).toBe(0);
  });

  test("a host above the floor is not below", () => {
    expect(belowFloor("2.5.0", ">=2.4.5")).toBe(false);
    expect(compareVersions("2.5.0", ">=2.4.5")).toBe(1);
  });

  test("2.4.10 is above 2.4.5, because each part is numeric", () => {
    expect(belowFloor("2.4.10", ">=2.4.5")).toBe(false);
    expect(compareVersions("2.4.10", "2.4.5")).toBe(1);
  });

  test("a prerelease host is compared by its release triple", () => {
    expect(belowFloor("2.4.5-beta.1", ">=2.4.5")).toBe(false);
    expect(belowFloor("2.4.4-beta.1", ">=2.4.5")).toBe(true);
  });

  test("a build suffix is ignored", () => {
    expect(belowFloor("2.4.5+build.7", ">=2.4.5")).toBe(false);
  });
});
