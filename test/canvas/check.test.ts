import { describe, expect, test } from "bun:test";
import {
  bytesOf,
  deadAnchors,
  externalLoads,
  hasDoctype,
  outboundLinks,
  titleOf,
  unsafeLinks,
} from "../../tools/definitions/canvas/check";

describe("externalLoads", () => {
  test("a CDN script is external", () => {
    expect(externalLoads('<script src="https://cdn.example.com/x.js"></script>', {})).toEqual([
      { target: "https://cdn.example.com/x.js", kind: "remote" },
    ]);
  });

  test("the d3 bundle is allowed when the file map holds it", () => {
    const files = { "index.html": "", "vendor/d3.min.js": "/* d3 */" };
    expect(externalLoads('<script src="vendor/d3.min.js"></script>', files)).toEqual([]);
    expect(externalLoads('<script src="./vendor/d3.min.js"></script>', files)).toEqual([]);
  });

  test("a relative load with no file in the artifact is external", () => {
    expect(externalLoads('<img src="img/logo.png">', { "index.html": "" })).toEqual([
      { target: "img/logo.png", kind: "missing" },
    ]);
  });

  test("a data: image and an in-page fragment are local", () => {
    expect(externalLoads('<img src="data:image/png;base64,AAAA">', {})).toEqual([]);
    expect(externalLoads('<iframe src="#frame"></iframe>', {})).toEqual([]);
  });

  test("a CSS url(https://…) is external", () => {
    expect(
      externalLoads("<style>body { background: url(https://x.test/a.png) }</style>", {}),
    ).toEqual([{ target: "https://x.test/a.png", kind: "remote" }]);
  });

  test("inline style attributes with url(…) are external, but text and non-style attributes are not", () => {
    expect(externalLoads('<div style="background:url(icon.svg)"></div>', {})).toEqual([
      { target: "icon.svg", kind: "missing" },
    ]);
    expect(externalLoads("<div style=background:url(icon.svg)></div>", {})).toEqual([
      { target: "icon.svg", kind: "missing" },
    ]);
    expect(externalLoads("<td>Fix inline style=background:url(icon.svg)</td>", {})).toEqual([]);
    expect(
      externalLoads('<th title="Sort by style=background:url(icon.svg)">Title</th>', {}),
    ).toEqual([]);
  });

  test("entity-quoted inline style url(…) values are decoded once while style blocks stay raw", () => {
    expect(
      externalLoads(
        '<div style="background: url(&quot;data:image/svg+xml,<svg/>&quot;)"></div>',
        {},
      ),
    ).toEqual([]);
    expect(
      externalLoads(
        '<div style="background: url(&quot;https://evil.example/a.png&quot;)"></div>',
        {},
      ),
    ).toEqual([{ target: "https://evil.example/a.png", kind: "remote" }]);
  });

  test("a stylesheet link loads; a canonical link does not", () => {
    expect(externalLoads('<link rel="stylesheet" href="https://x.test/a.css">', {})).toEqual([
      { target: "https://x.test/a.css", kind: "remote" },
    ]);
    expect(externalLoads('<link rel="canonical" href="https://x.test/a">', {})).toEqual([]);
  });

  test("an @import url(…) stylesheet is external", () => {
    expect(externalLoads("<style>@import url(https://x.test/a.css);</style>", {})).toEqual([
      { target: "https://x.test/a.css", kind: "remote" },
    ]);
  });

  test("an @import string stylesheet is external", () => {
    expect(externalLoads('<style>@import "https://x.test/b.css";</style>', {})).toEqual([
      { target: "https://x.test/b.css", kind: "remote" },
    ]);
    expect(externalLoads("<style>@import 'local.css';</style>", { "index.html": "" })).toEqual([
      { target: "local.css", kind: "missing" },
    ]);
  });

  test("a meta refresh target is external", () => {
    expect(
      externalLoads('<meta http-equiv="refresh" content="0; url=https://x.test/page">', {}),
    ).toEqual([{ target: "https://x.test/page", kind: "remote" }]);
    expect(
      externalLoads(
        "<meta http-equiv=\"Refresh\" content=\"0; URL='https://x.test/quoted'\">",
        {},
      ),
    ).toEqual([{ target: "https://x.test/quoted", kind: "remote" }]);
  });

  test("an object data target is external", () => {
    expect(externalLoads('<object data="https://x.test/a.swf"></object>', {})).toEqual([
      { target: "https://x.test/a.swf", kind: "remote" },
    ]);
  });

  test("an embed src target is external", () => {
    expect(externalLoads('<embed src="https://x.test/b.swf">', {})).toEqual([
      { target: "https://x.test/b.swf", kind: "remote" },
    ]);
  });

  test("a video src target is external", () => {
    expect(externalLoads('<video src="https://x.test/c.mp4"></video>', {})).toEqual([
      { target: "https://x.test/c.mp4", kind: "remote" },
    ]);
    expect(externalLoads('<video src="media/c.mp4"></video>', { "index.html": "" })).toEqual([
      { target: "media/c.mp4", kind: "missing" },
    ]);
  });

  test("one target reached through two tags is reported once", () => {
    expect(
      externalLoads(
        '<video src="https://x.test/d.mp4"></video><embed src="https://x.test/d.mp4">',
        {},
      ),
    ).toEqual([{ target: "https://x.test/d.mp4", kind: "remote" }]);
  });
});

describe("link scans", () => {
  test("a javascript: link is unsafe", () => {
    expect(unsafeLinks('<a href="javascript:alert(1)">x</a>')).toEqual(["javascript:alert(1)"]);
    expect(unsafeLinks('<a href="JaVaScRiPt:alert(1)">x</a>')).toEqual(["JaVaScRiPt:alert(1)"]);
    expect(unsafeLinks('<a href="vbscript:msgbox(1)">x</a>')).toEqual(["vbscript:msgbox(1)"]);
    expect(unsafeLinks('<a href="data:text/html,<script>x</script>">x</a>')).toEqual([
      "data:text/html,<script>x</script>",
    ]);
  });

  test("a named-entity spelling of a dangerous scheme is unsafe", () => {
    expect(unsafeLinks('<a href="javascript&colon;alert(1)">x</a>')).toEqual([
      "javascript:alert(1)",
    ]);
    expect(unsafeLinks('<a href="java&Tab;script:alert(1)">x</a>')).toEqual([
      "java\tscript:alert(1)",
    ]);
    expect(unsafeLinks('<a href="java&NewLine;script:alert(1)">x</a>')).toEqual([
      "java\nscript:alert(1)",
    ]);
    expect(unsafeLinks('<a href="data&colon;text&sol;html;base64,xx">x</a>')).toEqual([
      "data:text/html;base64,xx",
    ]);
  });

  test("an ordinary link stays allowed", () => {
    for (const href of ["#anchor", "./relative", "https://example.com", "mailto:a@b"])
      expect(unsafeLinks(`<a href="${href}">x</a>`)).toEqual([]);
  });

  test("a plain and a numeric-entity javascript: link is unsafe", () => {
    expect(unsafeLinks('<a href="javascript:alert(1)">x</a>')).toEqual(["javascript:alert(1)"]);
    expect(unsafeLinks('<a href="java&#x73;cript:alert(1)">x</a>')).toEqual([
      "javascript:alert(1)",
    ]);
  });

  test("a dead anchor is found and a resolved one is not", () => {
    expect(deadAnchors('<a href="#missing">x</a><p id="there"></p>')).toEqual(["missing"]);
    expect(deadAnchors('<a href="#there">x</a><p id="there"></p>')).toEqual([]);
  });

  test("a scheme and a root-absolute path are outbound; a fragment is not", () => {
    expect(
      outboundLinks(
        '<a href="https://x.test">x</a><a href="/local">y</a><a href="#a">z</a><a href="page.html">w</a>',
      ),
    ).toEqual(["https://x.test", "/local"]);
  });
});

describe("document facts", () => {
  test("bytesOf counts UTF-8 bytes across the file map", () => {
    expect(bytesOf({ "a.html": "é" })).toBe(2);
    expect(bytesOf({ "a.html": "ab", "b.html": "c" })).toBe(3);
    expect(bytesOf({})).toBe(0);
  });

  test("titleOf collapses whitespace and reports an absent title", () => {
    expect(titleOf("<title> A   b </title>")).toBe("A b");
    expect(titleOf("<html></html>")).toBeUndefined();
  });

  test("hasDoctype only accepts a document that starts with one", () => {
    expect(hasDoctype("<!doctype html><html></html>")).toBe(true);
    expect(hasDoctype("<!DOCTYPE html>")).toBe(true);
    expect(hasDoctype("<html></html>")).toBe(false);
  });
});
