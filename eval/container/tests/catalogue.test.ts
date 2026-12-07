import { describe, expect, test } from "bun:test";
import { parseRegistered, REGISTERED } from "../../catalogue";

describe("parseRegistered", () => {
  test("unpacks the Go-quoted list the server prints", () => {
    const line = 'message="Registered skills" skills="[\\"alpha\\",\\"beta\\"]"';
    expect(REGISTERED.test(line)).toBe(true);
    expect(parseRegistered(line)).toEqual(["alpha", "beta"]);
  });

  test("a log without the line yields nothing", () => {
    expect(parseRegistered("server listening on http://127.0.0.1:4096")).toEqual([]);
  });
});
